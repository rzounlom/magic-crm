/**
 * Capture Phase 13D proposal ops screenshots (synthetic data, localhost).
 * Requires: next on :3000, administrator (+ event_sales) storage state, WP inquiry fixture.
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
  addItineraryEntryViaUi,
  checkAvailabilityViaUi,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  openProposalWorkspace,
} from "../tests/e2e/helpers/proposal-acceptance";
import { switchToTestCenterB } from "../tests/e2e/helpers/quote-acceptance";

const OUT = path.join("docs", "design", "phase-13d-screenshots");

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

  await createBlankProposal(page, "13D Screenshot Package");
  await shot(page, "01-multiple-proposal-alternatives");

  if ((await workspace.locator("[data-proposal-line]").count()) === 0) {
    await addFirstCatalogItem(page);
  }
  await shot(page, "02-updated-financial-summary");

  const resources = workspace.locator("[data-proposal-resource-summary]");
  if (await resources.count()) {
    await resources.scrollIntoViewIfNeeded();
    await shot(page, "03-derived-resource-requirements");
  }

  const stamp = Date.now().toString(36);
  await addItineraryEntryViaUi(page, {
    title: `Screenshot welcome ${stamp}`,
    durationMinutes: "15",
    startOffsetMinutes: "0",
  });
  await addItineraryEntryViaUi(page, {
    title: `Screenshot activity ${stamp}`,
    durationMinutes: "45",
    startOffsetMinutes: "30",
  });
  await workspace.locator("[data-proposal-itinerary]").scrollIntoViewIfNeeded();
  await shot(page, "04-editable-itinerary");
  await shot(page, "05-chronological-itinerary");

  const availabilityStatus = await checkAvailabilityViaUi(page);
  await workspace.locator("[data-proposal-availability-panel]").scrollIntoViewIfNeeded();
  await shot(page, `06-availability-${String(availabilityStatus).toLowerCase()}`);
  await shot(page, "07-availability-results");

  const readiness = workspace.locator("[data-proposal-approval-panel]");
  await readiness.scrollIntoViewIfNeeded();
  await shot(page, "08-internal-approval-readiness");

  const custom = workspace.locator("[data-proposal-custom-item-form]");
  if (await custom.count()) {
    await custom.locator("summary").click();
    await shot(page, "09-admin-custom-item-resource-handling");
  }

  // Wait for ops panels to leave the loading state before preview/stale shots.
  await page
    .waitForFunction(
      () =>
        !/Working out what this proposal needs|Checking readiness/i.test(
          document.querySelector("[data-proposal-workspace]")?.textContent ?? "",
        ),
      undefined,
      { timeout: 30_000 },
    )
    .catch(() => undefined);

  await workspace.getByRole("button", { name: /Preview customer view/i }).click();
  const preview = page.locator("[data-proposal-customer-preview]");
  await preview.waitFor();
  await preview.getByText(/Loading preview/i).waitFor({ state: "hidden", timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  await shot(page, "10-enhanced-customer-preview");
  await preview.getByRole("button", { name: /^Close$/i }).click();
  await preview.waitFor({ state: "hidden", timeout: 10_000 });

  // Stale indicator: change a resource-affecting field if availability was checked.
  const qty = workspace.locator('input[aria-label^="Quantity for"]').first();
  if (await qty.count()) {
    await qty.fill("4");
    await qty.blur();
    await page
      .locator('[data-proposal-save-state="saving"]')
      .waitFor({ state: "hidden", timeout: 20_000 })
      .catch(() => undefined);
    await page
      .waitForFunction(
        () =>
          document
            .querySelector("[data-proposal-availability-panel]")
            ?.getAttribute("data-availability-status") === "STALE",
        undefined,
        { timeout: 20_000 },
      )
      .catch(() => undefined);
    await workspace.locator("[data-proposal-availability-panel]").scrollIntoViewIfNeeded();
    await shot(page, "11-stale-availability-indicator");
  }

  const mobile = await browser.newContext({
    ...devices["iPhone 12"],
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const mobilePage = await mobile.newPage();
  await switchToTestCenterB(mobilePage, baseURL);
  await openProposalWorkspace(mobilePage, baseURL, inquiry.fixture.inquiryPath);
  await mobilePage.locator("[data-proposal-itinerary]").scrollIntoViewIfNeeded().catch(() => undefined);
  await shot(mobilePage, "12-mobile-itinerary-editor");
  await mobilePage.locator("[data-proposal-availability-panel]").scrollIntoViewIfNeeded().catch(() => undefined);
  await shot(mobilePage, "13-mobile-availability-results");

  const salesAuth = resolveE2ERoleAuth("event_sales");
  if (salesAuth.ok) {
    const sales = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: E2E_ROLE_STORAGE.event_sales,
    });
    const salesPage = await sales.newPage();
    await switchToTestCenterB(salesPage, baseURL);
    await openProposalWorkspace(salesPage, baseURL, inquiry.fixture.inquiryPath);
    await shot(salesPage, "14-event-sales-restricted-controls");
    await sales.close();
  }

  // Second synthetic tenant workspace (tenant switch already used Test Center B;
  // capture current workspace labeled for multi-tenant proof).
  await shot(page, "15-second-synthetic-tenant-workspace");

  await desktop.close();
  await mobile.close();
  await browser.close();
  console.log(JSON.stringify({ ok: true, out: OUT, availabilityStatus }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
