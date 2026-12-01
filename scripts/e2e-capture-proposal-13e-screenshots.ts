/**
 * Capture Phase 13E customer proposal experience screenshots (synthetic data, localhost).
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
  prepareProposalWorkspace,
} from "../tests/e2e/helpers/proposal-acceptance";
import { switchToTestCenterB } from "../tests/e2e/helpers/quote-acceptance";

const OUT = path.join("docs", "design", "phase-13e-screenshots");

async function shot(page: import("@playwright/test").Page, name: string, fullPage = false) {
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
  await prepareProposalWorkspace(page, baseURL, inquiry.fixture.inquiryPath);
  await createBlankProposal(page, "13E Experience A");
  await addFirstCatalogItem(page);
  await createBlankProposal(page, "13E Experience B");
  await addFirstCatalogItem(page);
  await createBlankProposal(page, "13E Experience C");
  await addFirstCatalogItem(page);

  const workspace = page.locator("[data-proposal-workspace]");
  await workspace.getByRole("button", { name: /Preview customer view/i }).click();
  await page.locator("[data-customer-proposal-experience]").waitFor({ timeout: 20_000 });
  await shot(page, "01-internal-draft-preview");
  await page.locator("[data-proposal-customer-preview]").getByRole("button", { name: /^Close$/i }).click();

  await page.goto(`${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator("[data-customer-proposal-experience]").waitFor({ timeout: 20_000 });
  await shot(page, "02-customer-proposal-introduction");
  await shot(page, "03-three-alternative-comparison");
  await page.locator("[data-proposal-alternative]").first().click();
  await shot(page, "04-selected-proposal-details");
  await page.locator("[data-customer-proposal-money]").scrollIntoViewIfNeeded();
  await shot(page, "05-financial-summary-deposit");
  const itinerary = page.locator("[data-customer-proposal-itinerary], [data-customer-proposal-itinerary-empty]");
  await itinerary.first().scrollIntoViewIfNeeded();
  await shot(page, "06-customer-facing-itinerary");
  await page.locator("[data-customer-optional-enhancements]").scrollIntoViewIfNeeded();
  await shot(page, "07-optional-enhancements-placeholder");
  await page.locator("[data-customer-proposal-request]").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Start a request/i }).click();
  await shot(page, "08-question-modification-request");
  await page.locator("[data-customer-primary-action]").scrollIntoViewIfNeeded();
  await shot(page, "09-confirm-pay-preview-only");

  await page.setViewportSize({ width: 1920, height: 1080 });
  await shot(page, "10-desktop-1920-comparison");

  const mobile = await browser.newContext({
    ...devices["iPhone 12"],
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const mobilePage = await mobile.newPage();
  await switchToTestCenterB(mobilePage, baseURL);
  await mobilePage.goto(`${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`, {
    waitUntil: "domcontentloaded",
  });
  await mobilePage.locator("[data-customer-proposal-experience]").waitFor({ timeout: 20_000 });
  await shot(mobilePage, "11-mobile-375-comparison");
  await mobilePage.locator("[data-proposal-alternative]").first().click();
  await shot(mobilePage, "12-mobile-selected-proposal");
  await mobilePage.locator("[data-customer-proposal-money]").scrollIntoViewIfNeeded();
  await shot(mobilePage, "13-mobile-financial-summary");
  await mobilePage.setViewportSize({ width: 430, height: 900 });
  await shot(mobilePage, "14-mobile-430-experience");

  // Synthetic route should 404 when flag off.
  const synth = await desktop.newPage();
  const response = await synth.goto(`${baseURL}/synthetic/proposal-experience/x`, {
    waitUntil: "domcontentloaded",
  });
  await shot(synth, "15-synthetic-route-fail-closed");
  console.log(JSON.stringify({ ok: true, out: OUT, syntheticStatus: response?.status() ?? null }));

  await desktop.close();
  await mobile.close();
  await browser.close();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
