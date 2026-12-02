/**
 * Capture Phase 13F proposal delivery & communication screenshots (synthetic org, localhost).
 *
 * PLAYWRIGHT_BASE_URL must be a non-production server with synthetic delivery enabled
 * (`next dev` + MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1 + scoped org ids + EMAIL_PROVIDER=capture).
 * Optional PRODUCTION_BUILD_BASE_URL (a `next start` server) captures the fail-closed panel.
 */
import fs from "node:fs";
import path from "node:path";

import { chromium, devices, type Locator, type Page } from "@playwright/test";

import { E2E_ROLE_STORAGE, assertLocalhostBaseUrl, resolveE2ERoleAuth } from "../tests/e2e/helpers/e2e-auth";
import {
  addFirstCatalogItem,
  approveSelectedAlternative,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  ensureProposalCommsInquiry,
  openProposalWorkspace,
} from "../tests/e2e/helpers/proposal-acceptance";
import {
  deliverPrepared,
  deliveryPanel,
  isSyntheticDeliveryAvailable,
  openCustomer,
  prepareProposal,
  selectAlternative,
  submitCustomerRequest,
  waitForDeliveryPanel,
  confirmDialog,
} from "../tests/e2e/helpers/proposal-delivery";
import { switchToTestCenterB } from "../tests/e2e/helpers/quote-acceptance";

const OUT = path.join("docs", "design", "phase-13f-screenshots");
const written: string[] = [];

async function shot(target: Page | Locator, name: string, fullPage = false) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  if ("goto" in target) {
    await target.screenshot({ path: file, fullPage });
  } else {
    await target.scrollIntoViewIfNeeded();
    await target.screenshot({ path: file });
  }
  written.push(file);
  console.log(`wrote ${file}`);
}

async function main() {
  const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3001");
  const productionBuildURL = process.env.PRODUCTION_BUILD_BASE_URL
    ? assertLocalhostBaseUrl(process.env.PRODUCTION_BUILD_BASE_URL)
    : null;
  const auth = resolveE2ERoleAuth("administrator");
  if (!auth.ok) throw new Error(auth.reason);
  const fixture = ensureProposalCommsInquiry();
  if (!fixture.ok) throw new Error(fixture.reason);
  const inquiry = fixture.fixture;
  ensureProposalCatalogSeeded();

  const browser = await chromium.launch();
  const desktop = await browser.newContext({
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    storageState: E2E_ROLE_STORAGE.administrator,
  });
  const page = await desktop.newPage();
  await switchToTestCenterB(page, baseURL);
  await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);

  await createBlankProposal(page, "Team Bowling Party");
  await addFirstCatalogItem(page);
  await shot(await waitForDeliveryPanel(page), "01-deliver-panel-nothing-approved");
  await approveSelectedAlternative(page);
  await createBlankProposal(page, "Premium Team Package");
  await addFirstCatalogItem(page);
  await approveSelectedAlternative(page);
  const panel = await waitForDeliveryPanel(page);
  if (!(await isSyntheticDeliveryAvailable(page))) {
    throw new Error("Synthetic delivery is not enabled on PLAYWRIGHT_BASE_URL.");
  }
  await shot(panel, "02-deliver-panel-synthetic-ready");

  await panel.getByRole("button", { name: /^Prepare proposal$/i }).click();
  const form = panel.locator("[data-prepare-proposal-form]");
  await form.getByLabel(/^Subject/i).fill("Your team event proposal");
  await form
    .getByLabel(/^Introduction/i)
    .fill("Thanks for reaching out! Here are two options for your team event.\nReply with any questions.");
  await shot(form, "03-prepare-proposal-form");
  await panel.getByRole("button", { name: /^Cancel$/i }).click();

  const preview = await prepareProposal(
    page,
    "Your team event proposal",
    "Thanks for reaching out! Here are two options for your team event.\nReply with any questions.",
  );
  await page.waitForTimeout(500);
  await shot(preview, "04-email-preview-desktop");
  await preview.getByRole("button", { name: /^Mobile$/i }).click();
  await page.waitForTimeout(300);
  await shot(preview, "05-email-preview-mobile");

  await panel.locator('[data-manifest-status="PREPARED"]').first().getByRole("button", { name: /^Deliver \(synthetic\)$/i }).click();
  await page.getByRole("dialog").waitFor();
  await shot(page, "06-deliver-synthetic-confirm");
  await page.getByRole("dialog").getByRole("button", { name: /^Cancel$/i }).click();
  const firstUrl = await deliverPrepared(page, baseURL);
  await shot(deliveryPanel(page), "07-delivered-history-and-timeline");

  const customer = await openCustomer(browser, firstUrl, { width: 1440, height: 900 });
  await customer.page.locator("[data-issued-customer-proposal]").waitFor({ timeout: 45_000 });
  await shot(customer.page, "08-customer-issued-desktop");
  await shot(customer.page, "09-customer-issued-desktop-full", true);
  const requestForm = customer.page.locator("[data-customer-proposal-request-form]");
  await requestForm.locator('select[name="kind"]').selectOption("MODIFICATION");
  await requestForm.locator('textarea[name="message"]').fill("Could we add a second lane for the kids?");
  await shot(customer.page.locator("[data-customer-proposal-request]"), "10-customer-request-form");
  await submitCustomerRequest(customer.page, "MODIFICATION", "Could we add a second lane for the kids?");
  await shot(customer.page.locator("[data-customer-proposal-request]"), "11-customer-request-acknowledged");
  await submitCustomerRequest(customer.page, "QUESTION", "Is there parking on site?");
  await customer.context.close();

  const mobile = await openCustomer(browser, firstUrl, { width: 390, height: 844 });
  await mobile.page.locator("[data-issued-customer-proposal]").waitFor({ timeout: 45_000 });
  await shot(mobile.page, "12-customer-issued-mobile");
  await mobile.context.close();

  await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);
  const reloaded = await waitForDeliveryPanel(page);
  const timeline = reloaded.locator("[data-proposal-communication-timeline]");
  await timeline.locator('[data-customer-request="OPEN"]').first().waitFor({ timeout: 30_000 });
  await shot(timeline, "13-employee-timeline-open-requests");
  const question = timeline.locator('[data-customer-request="OPEN"]').filter({ hasText: /parking/ });
  await question.getByRole("button", { name: /^Reply$/i }).click();
  await question.getByLabel(/Reply message/i).fill("Yes — free parking right out front.");
  await shot(question, "14-employee-reply-form");
  await question.getByLabel(/Mark resolved after replying/i).check();
  await question.getByRole("button", { name: /^Send synthetic reply$/i }).click();
  await timeline.locator('[data-customer-request="RESOLVED"]').first().waitFor({ timeout: 30_000 });

  await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
  await page.locator(".attention-tile").filter({ hasText: /Proposal requests/i }).waitFor({ timeout: 30_000 });
  await shot(page, "15-home-proposal-requests-attention");

  await openProposalWorkspace(page, baseURL, inquiry.inquiryPath);
  const revisePanel = await waitForDeliveryPanel(page);
  await revisePanel
    .locator('[data-manifest-status="ISSUED"]')
    .first()
    .getByRole("button", { name: /^New draft from Team Bowling Party/i })
    .click();
  await selectAlternative(page, "Team Bowling Party");
  await addFirstCatalogItem(page);
  await approveSelectedAlternative(page);
  await waitForDeliveryPanel(page);
  await prepareProposal(page, "Your updated team event proposal", "Updated with a second lane as requested.");
  const secondUrl = await deliverPrepared(page, baseURL);
  await shot(deliveryPanel(page).locator("[data-delivery-manifests]"), "16-history-replacement-supersedes");

  const superseded = await openCustomer(browser, firstUrl, { width: 1280, height: 800 });
  await superseded.page.locator('[data-customer-proposal-unavailable="superseded"]').waitFor({ timeout: 45_000 });
  await shot(superseded.page, "17-customer-superseded-link");
  await superseded.context.close();

  await deliveryPanel(page)
    .locator('[data-manifest-status="ISSUED"]')
    .first()
    .getByRole("button", { name: /^Revoke link$/i })
    .click();
  await confirmDialog(page, /^Revoke$/i);
  await deliveryPanel(page).locator('[data-manifest-status="REVOKED"]').first().waitFor({ timeout: 30_000 });
  const revoked = await openCustomer(browser, secondUrl, { width: 1280, height: 800 });
  await revoked.page.locator('[data-customer-proposal-unavailable="revoked"]').waitFor({ timeout: 45_000 });
  await shot(revoked.page, "18-customer-revoked-link");
  await revoked.context.close();

  const invalid = await openCustomer(browser, `${baseURL}/proposal/${"A".repeat(43)}`, { width: 1280, height: 800 });
  await invalid.page.locator('[data-customer-proposal-unavailable="invalid"]').waitFor({ timeout: 45_000 });
  await shot(invalid.page, "19-customer-invalid-link");
  await invalid.context.close();

  if (productionBuildURL) {
    const prod = await browser.newContext({
      ...devices["Desktop Chrome"],
      viewport: { width: 1440, height: 900 },
      storageState: E2E_ROLE_STORAGE.administrator,
    });
    const prodPage = await prod.newPage();
    await switchToTestCenterB(prodPage, productionBuildURL);
    await openProposalWorkspace(prodPage, productionBuildURL, inquiry.inquiryPath);
    const blocked = await waitForDeliveryPanel(prodPage);
    await blocked.locator('[data-delivery-eligibility="blocked"]').waitFor({ timeout: 30_000 });
    await shot(blocked, "20-blocked-delivery-production-build");
    await prod.close();
  }

  console.log(JSON.stringify({ ok: true, out: OUT, count: written.length, inquiryId: inquiry.inquiryId }));
  await desktop.close();
  await browser.close();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
