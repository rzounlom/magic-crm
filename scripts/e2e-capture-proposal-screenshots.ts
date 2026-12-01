/**
 * Capture Phase 13C proposal workspace screenshots (synthetic data, localhost).
 * Requires: next start on :3000, administrator storage state, WP inquiry fixture.
 */
import fs from "node:fs";
import path from "node:path";

import { chromium, devices } from "@playwright/test";

import {
  E2E_ROLE_STORAGE,
  assertLocalhostBaseUrl,
  resolveE2ERoleAuth,
  resolveE2EWpInquiry,
} from "../tests/e2e/helpers/e2e-auth";
import {
  addFirstCatalogItem,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  openProposalWorkspace,
} from "../tests/e2e/helpers/proposal-acceptance";
import { switchToTestCenterB } from "../tests/e2e/helpers/quote-acceptance";

const OUT = path.join("docs", "design", "phase-13c-screenshots");

async function shot(
  page: import("@playwright/test").Page,
  name: string,
  fullPage = false,
) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  console.log(`wrote ${file}`);
}

async function main() {
  const baseURL = assertLocalhostBaseUrl(
    process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
  );
  const auth = resolveE2ERoleAuth("administrator");
  const inquiry = resolveE2EWpInquiry();
  if (!auth.ok) throw new Error(auth.reason);
  if (!inquiry.ok) throw new Error(inquiry.reason);
  ensureProposalCatalogSeeded();

  const browser = await chromium.launch();
  const desktop = await browser.newContext({
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const page = await desktop.newPage();
  await switchToTestCenterB(page, baseURL);
  await openProposalWorkspace(page, baseURL, inquiry.fixture.inquiryPath);
  const workspace = page.locator("[data-proposal-workspace]");

  if (!(await workspace.locator("[data-proposal-option-selector]").count())) {
    await shot(page, "01-empty-proposal-workspace");
    await createBlankProposal(page, "Screenshot Package");
  }
  await shot(page, "02-multiple-proposal-alternatives");
  await shot(page, "03-active-proposal-editor");

  await workspace.getByRole("button", { name: /Add from catalog/i }).click();
  await page.locator("[data-proposal-catalog-picker]").waitFor();
  await shot(page, "04-catalog-picker");
  const category = page.locator("[data-proposal-catalog-picker] select");
  if (await category.count()) {
    const options = await category.locator("option").allTextContents();
    const firstReal = options.find((label) => label && !/all categories/i.test(label));
    if (firstReal) {
      await category.selectOption({ label: firstReal });
      await page.waitForTimeout(500);
      await shot(page, "05-catalog-category-filter");
    }
  }
  await page.locator("[data-proposal-catalog-picker]").getByRole("button", { name: /Close/i }).click();

  if ((await workspace.locator("[data-proposal-line]").count()) === 0) {
    await addFirstCatalogItem(page);
  }
  await shot(page, "06-line-items-before-reorder");

  const custom = workspace.locator("[data-proposal-custom-item-form]");
  if (await custom.count()) {
    await custom.locator("summary").click();
    await shot(page, "07-admin-custom-item-form");
    await custom.locator('input[name="name"]').fill("Screenshot host");
    await custom.locator('input[name="unitPriceDollars"]').fill("40.00");
    await custom.locator('input[name="reason"]').fill("Screenshot capture");
    await custom.getByRole("button", { name: /^Add custom item$/i }).click();
    await page.waitForTimeout(1500);
  }

  if ((await workspace.locator("[data-proposal-line]").count()) >= 2) {
    await workspace.getByRole("button", { name: /Move .+ down/i }).first().click();
    await page.waitForTimeout(1000);
    await shot(page, "08-line-items-after-reorder");
  }

  await workspace.getByRole("button", { name: /^Duplicate$/i }).click();
  await page.waitForTimeout(1500);
  await shot(page, "09-proposal-duplication");
  await shot(page, "10-financial-summary");

  await workspace.getByRole("button", { name: /Preview customer view/i }).click();
  await page.locator("[data-proposal-customer-preview]").waitFor();
  await shot(page, "11-internal-customer-preview");
  await page.keyboard.press("Escape");

  const mobile = await browser.newContext({
    ...devices["iPhone 12"],
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const mobilePage = await mobile.newPage();
  await switchToTestCenterB(mobilePage, baseURL);
  await openProposalWorkspace(mobilePage, baseURL, inquiry.fixture.inquiryPath);
  await shot(mobilePage, "12-mobile-375-proposal-editor");
  await mobilePage.setViewportSize({ width: 430, height: 900 });
  await shot(mobilePage, "13-mobile-430-proposal-editor");

  const tablet = await browser.newContext({
    viewport: { width: 768, height: 1024 },
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const tabletPage = await tablet.newPage();
  await switchToTestCenterB(tabletPage, baseURL);
  await openProposalWorkspace(tabletPage, baseURL, inquiry.fixture.inquiryPath);
  await shot(tabletPage, "14-tablet-768-proposal-editor");

  const salesAuth = resolveE2ERoleAuth("event_sales");
  if (salesAuth.ok) {
    const sales = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: E2E_ROLE_STORAGE.event_sales,
    });
    const salesPage = await sales.newPage();
    await switchToTestCenterB(salesPage, baseURL);
    await openProposalWorkspace(salesPage, baseURL, inquiry.fixture.inquiryPath);
    await shot(salesPage, "15-event-sales-locked-pricing");
    await sales.close();
  }

  await desktop.close();
  await mobile.close();
  await tablet.close();
  await browser.close();
  console.log(JSON.stringify({ ok: true, out: OUT }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
