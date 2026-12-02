/**
 * Capture Phase 13G proposal checkout & booking screenshots (synthetic org, localhost).
 *
 * PLAYWRIGHT_BASE_URL must be a non-production server with synthetic checkout enabled
 * (`next dev` + MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1 + scoped org ids + EMAIL_PROVIDER=capture
 * + MAGICCRM_SYNTHETIC_CHECKOUT=1 + MAGICCRM_SYNTHETIC_PAYMENT_SECRET).
 * Optional PRODUCTION_BUILD_BASE_URL (a `next start` server) captures the fail-closed states.
 */
import fs from "node:fs";
import path from "node:path";

import { chromium, devices, type Locator, type Page } from "@playwright/test";

import { E2E_ROLE_STORAGE, assertLocalhostBaseUrl, resolveE2ERoleAuth } from "../tests/e2e/helpers/e2e-auth";
import {
  approveSelectedAlternative,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  openProposalWorkspace,
} from "../tests/e2e/helpers/proposal-acceptance";
import {
  addCatalogItemByName,
  addOptionalEnhancement,
  ensureProposalCheckoutInquiry,
} from "../tests/e2e/helpers/proposal-checkout";
import {
  deliverPrepared,
  isSyntheticDeliveryAvailable,
  openCustomer,
  prepareProposal,
  waitForDeliveryPanel,
} from "../tests/e2e/helpers/proposal-delivery";
import { switchToTestCenterB } from "../tests/e2e/helpers/quote-acceptance";

const OUT = process.env.SCREENSHOT_OUT_DIR ?? path.join("docs", "design", "phase-13g-screenshots");
const written: string[] = [];

async function shot(target: Page | Locator, name: string, fullPage = false) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  const page = "goto" in target ? target : target.page();
  // `next dev` renders an issues badge; it is not part of the product UI.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  // caret "hide" injects inline styles that React reports as a hydration mismatch.
  if ("goto" in target) {
    await target.screenshot({ path: file, fullPage, caret: "initial" });
  } else {
    await target.scrollIntoViewIfNeeded();
    await target.screenshot({ path: file, caret: "initial" });
  }
  written.push(file);
  console.log(`wrote ${file}`);
}

async function backToProposal(customer: Page) {
  await customer.getByRole("link", { name: /Back to proposal to try again/i }).click();
  await customer.waitForURL((url) => !url.pathname.includes("/checkout/"), { timeout: 45_000 });
}

async function startCheckout(customer: Page, quantity: string, paymentOption: "DEPOSIT" | "FULL" = "DEPOSIT") {
  const form = customer.locator("[data-customer-checkout-form]");
  await form.waitFor({ timeout: 45_000 });
  await form.locator("[data-enhancement-quantity]").first().selectOption(quantity);
  if (paymentOption === "FULL") {
    await form.locator('input[name="paymentOption"][value="FULL"]').check();
  }
  await form.locator("[data-customer-checkout-summary]").getByText(new RegExp(`× ${quantity}`)).waitFor({ timeout: 30_000 });
  await form.getByLabel(/I have read and accept these test terms/i).check();
  await form.getByRole("button", { name: /^Reserve and continue to payment$/i }).click();
  await customer.locator('[data-customer-checkout-status="PAYMENT_PENDING"]').waitFor({ timeout: 60_000 });
}

async function main() {
  const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3001");
  const productionBuildURL = process.env.PRODUCTION_BUILD_BASE_URL
    ? assertLocalhostBaseUrl(process.env.PRODUCTION_BUILD_BASE_URL)
    : null;
  const auth = resolveE2ERoleAuth("administrator");
  if (!auth.ok) throw new Error(auth.reason);
  ensureProposalCatalogSeeded();
  const result = ensureProposalCheckoutInquiry();
  if (!result.ok) throw new Error(result.reason);
  const fixture = result.fixture;

  const browser = await chromium.launch();
  const desktop = await browser.newContext({
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const page = await desktop.newPage();
  await switchToTestCenterB(page, baseURL);
  await openProposalWorkspace(page, baseURL, fixture.inquiryPath);

  await createBlankProposal(page, "Team Bowling Party");
  await addCatalogItemByName(page, fixture.laneProductName);
  const workspace = page.locator("[data-proposal-workspace]");
  await workspace.locator("[data-proposal-enhancements]").getByRole("button", { name: /^Add enhancement$/i }).click();
  const picker = page.locator("[data-proposal-catalog-picker]");
  await picker.getByRole("searchbox").fill(fixture.enhancementProductName);
  const row = picker.locator("li").filter({ hasText: fixture.enhancementProductName }).first();
  await row.waitFor({ timeout: 20_000 });
  await row.getByLabel(/Customer max quantity/i).fill("3");
  await shot(page, "01-employee-enhancement-picker-max-qty");
  await picker.getByRole("button", { name: /Close catalog/i }).click();
  await addOptionalEnhancement(page, fixture.enhancementProductName, 3);
  await shot(workspace.locator("[data-proposal-enhancements]"), "02-employee-enhancements-panel");
  await approveSelectedAlternative(page);
  const panel = await waitForDeliveryPanel(page);
  if (!(await isSyntheticDeliveryAvailable(page))) {
    throw new Error("Synthetic delivery is not enabled on PLAYWRIGHT_BASE_URL.");
  }
  await prepareProposal(page, "Your team bowling proposal", "Book online and add pizza if you like.");
  const url = await deliverPrepared(page, baseURL);
  await shot(panel, "03-employee-delivered-checkout-ready");

  const customer = await openCustomer(browser, url, { width: 1440, height: 900 });
  const cp = customer.page;
  await cp.locator("[data-issued-customer-proposal]").waitFor({ timeout: 45_000 });
  await shot(cp.locator("[data-customer-optional-enhancements]"), "04-customer-optional-enhancements");
  const form = cp.locator("[data-customer-checkout-form]");
  await form.locator("[data-customer-checkout-summary]").getByText(/Due today/).waitFor({ timeout: 30_000 });
  await form.locator("[data-enhancement-quantity]").first().selectOption("2");
  await form.locator("[data-customer-checkout-summary]").getByText(/× 2/).waitFor({ timeout: 30_000 });
  await shot(cp.locator("[data-customer-checkout]"), "05-customer-checkout-deposit");
  const full = form.locator('input[name="paymentOption"][value="FULL"]');
  if (await full.count()) {
    await full.check();
    await cp.waitForTimeout(1500);
    await shot(cp.locator("[data-customer-checkout]"), "06-customer-checkout-pay-in-full");
    await form.locator('input[name="paymentOption"][value="DEPOSIT"]').check();
  }
  await shot(cp, "07-customer-proposal-checkout-full-page", true);

  const mobile = await openCustomer(browser, url, { width: 390, height: 844 });
  await mobile.page.locator("[data-customer-checkout-form]").waitFor({ timeout: 45_000 });
  await mobile.page.locator("[data-customer-checkout-summary]").getByText(/Due today/).waitFor({ timeout: 30_000 });
  await shot(mobile.page.locator("[data-customer-checkout]"), "08-mobile-customer-checkout");
  await mobile.context.close();

  await startCheckout(cp, "2");
  await shot(cp, "09-synthetic-payment-pending");

  await page.goto(`${baseURL}/app/schedule?date=${fixture.eventDate}&start=14:00`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-schedule-block="hold"]').first().waitFor({ timeout: 45_000 });
  await page.locator('[data-schedule-block="hold"]').first().scrollIntoViewIfNeeded();
  await shot(page, "10-master-schedule-checkout-hold");

  await cp.getByRole("button", { name: /^Simulate failed payment$/i }).click();
  await cp.locator('[data-customer-checkout-status="FAILED"]').waitFor({ timeout: 30_000 });
  await shot(cp, "11-payment-failed");
  await backToProposal(cp);

  await startCheckout(cp, "1");
  await cp.getByRole("button", { name: /^Cancel payment$/i }).click();
  await cp.locator('[data-customer-checkout-status="CANCELED"]').waitFor({ timeout: 30_000 });
  await shot(cp, "12-payment-canceled");
  await backToProposal(cp);

  await startCheckout(cp, "2");
  await cp.getByRole("button", { name: /^Simulate successful payment$/i }).click();
  await cp.locator('[data-customer-checkout-status="CONFIRMED"]').waitFor({ timeout: 60_000 });
  await shot(cp, "13-booking-confirmed");
  const confirmedUrl = cp.url();
  const bookingText = await cp.locator("[data-customer-booking-number]").innerText();
  const bookingNumber = /Booking number (\S+?)\./.exec(bookingText)?.[1] ?? "";

  await cp.goto(url, { waitUntil: "domcontentloaded" });
  await cp.locator('[data-customer-checkout-complete="CONFIRMED"]').waitFor({ timeout: 45_000 });
  await shot(cp.locator("[data-customer-checkout]"), "14-customer-proposal-booked");
  await customer.context.close();

  const mobileDone = await openCustomer(browser, confirmedUrl, { width: 390, height: 844 });
  await mobileDone.page.locator('[data-customer-checkout-status="CONFIRMED"]').waitFor({ timeout: 45_000 });
  await shot(mobileDone.page, "15-mobile-booking-confirmed", true);
  await mobileDone.context.close();

  await page.goto(`${baseURL}/app/bookings?search=${encodeURIComponent(bookingNumber)}`, { waitUntil: "domcontentloaded" });
  const bookingRow = page.locator("[data-booking-row]").filter({ hasText: bookingNumber });
  await bookingRow.waitFor({ timeout: 45_000 });
  await shot(page, "16-employee-bookings-list");
  await bookingRow.click();
  await page.waitForURL(/\/app\/bookings\/[^/?]+/, { timeout: 45_000 });
  await page.getByText(bookingNumber).first().waitFor({ timeout: 45_000 });
  await shot(page, "17-employee-booking-detail", true);

  await page.goto(`${baseURL}/app/schedule?date=${fixture.eventDate}&start=14:00`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-schedule-block="booked"]').first().waitFor({ timeout: 45_000 });
  await page.locator('[data-schedule-block="booked"]').first().scrollIntoViewIfNeeded();
  await shot(page, "18-master-schedule-booked");

  const invalid = await openCustomer(browser, `${url}/checkout/not-a-real-attempt`, { width: 1280, height: 800 });
  await invalid.page.locator("[data-customer-checkout-unavailable]").waitFor({ timeout: 45_000 });
  await shot(invalid.page, "19-checkout-link-unavailable");
  await invalid.context.close();

  if (productionBuildURL) {
    const prod = await browser.newContext({
      ...devices["Desktop Chrome"],
      viewport: { width: 1440, height: 900 },
      storageState: E2E_ROLE_STORAGE.administrator,
    });
    const prodPage = await prod.newPage();
    await switchToTestCenterB(prodPage, productionBuildURL);
    await openProposalWorkspace(prodPage, productionBuildURL, fixture.inquiryPath);
    const blocked = await waitForDeliveryPanel(prodPage);
    await blocked.locator('[data-delivery-eligibility="blocked"]').waitFor({ timeout: 30_000 });
    await shot(blocked, "20-production-build-delivery-blocked");
    const prodCustomer = await openCustomer(browser, url.replace(baseURL, productionBuildURL), { width: 1280, height: 800 });
    await prodCustomer.page.locator("[data-customer-proposal-unavailable]").waitFor({ timeout: 45_000 });
    await shot(prodCustomer.page, "21-production-build-customer-link-invalid");
    await prodCustomer.context.close();
    await prod.close();
  }

  console.log(JSON.stringify({ ok: true, out: OUT, count: written.length, inquiryId: fixture.inquiryId }));
  await desktop.close();
  await browser.close();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
