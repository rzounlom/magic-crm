import { expect, test, type Page } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  identityForRole,
  resolveE2EIdentities,
  resolveE2ERoleAuth,
} from "./helpers/e2e-auth";
import {
  approveSelectedAlternative,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  expectProposalWorkspaceDark,
  isProposalWorkspaceExpectedOff,
  openProposalWorkspace,
  PROPOSAL_WORKSPACE_OFF_SKIP,
} from "./helpers/proposal-acceptance";
import {
  addCatalogItemByName,
  addOptionalEnhancement,
  ensureProposalCheckoutInquiry,
  readProposalCheckout,
  type ProposalCheckoutInquiryFixture,
} from "./helpers/proposal-checkout";
import {
  deliverPrepared,
  openCustomer,
  prepareProposal,
  submitCustomerRequest,
  waitForDeliveryPanel,
} from "./helpers/proposal-delivery";
import { readClerkIdentity, switchToTestCenterB } from "./helpers/quote-acceptance";

/**
 * Phase 13G — optional enhancements → synthetic delivery → customer checkout → temporary HOLD →
 * synthetic payment (failure, then success) → confirmed booking via the booking engine →
 * Bookings / Master Schedule. Synthetic org only; no real card, payment, or email.
 *
 * The full flow needs `next dev` with MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1,
 * MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=<synthetic org id>, EMAIL_PROVIDER=capture,
 * MAGICCRM_SYNTHETIC_CHECKOUT=1 and MAGICCRM_SYNTHETIC_PAYMENT_SECRET. A production build
 * (`next start`) must fail closed: the blocked-path test asserts that and the happy path skips.
 */

const auth = resolveE2ERoleAuth("administrator");
const identities = resolveE2EIdentities();
const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000");

type ServerMode = "synthetic" | "blocked";
let detectedMode: ServerMode | null = null;

async function buildApprovedAlternative(page: Page, fixture: ProposalCheckoutInquiryFixture, expectedUserId: string) {
  await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
  if (page.url().includes("sign-in")) {
    throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
  }
  const identity = await readClerkIdentity(page);
  expect(identity.clerkUserId).toBe(expectedUserId);
  await switchToTestCenterB(page, baseURL);
  ensureProposalCatalogSeeded();
  await openProposalWorkspace(page, baseURL, fixture.inquiryPath);

  await createBlankProposal(page, "Checkout Alt A");
  await addCatalogItemByName(page, fixture.laneProductName);
  await addOptionalEnhancement(page, fixture.enhancementProductName, 3);
  const enhancements = page.locator("[data-proposal-workspace] [data-proposal-enhancements]");
  await expect(enhancements).toContainText(/customer max qty 3/i);
  await approveSelectedAlternative(page);
  // Approved revisions are read-only: enhancements are frozen into the approval snapshot.
  await expect(enhancements.getByRole("button", { name: /^Add enhancement$/i })).toHaveCount(0);

  const panel = await waitForDeliveryPanel(page);
  await expect(panel.getByRole("button", { name: /^Prepare proposal$/i })).toBeEnabled({ timeout: 30_000 });
  const eligibility = panel.locator("[data-delivery-eligibility]");
  detectedMode = (await eligibility.getAttribute("data-delivery-eligibility")) === "synthetic" ? "synthetic" : "blocked";
  return { panel, mode: detectedMode };
}

test.describe("Proposal checkout & booking", { tag: ["@proposal-checkout"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("production build: synthetic delivery and checkout fail closed", async ({ page }) => {
    test.setTimeout(300_000);
    const result = ensureProposalCheckoutInquiry();
    test.skip(!result.ok, result.ok ? "" : result.reason);
    if (!result.ok || !identities.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    if (isProposalWorkspaceExpectedOff()) {
      // Dark build: no workspace means no approval, delivery panel or checkout offer at all.
      await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
      if (page.url().includes("sign-in")) {
        throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
      }
      const identity = await readClerkIdentity(page);
      expect(identity.clerkUserId).toBe(expected.clerkUserId);
      await expectProposalWorkspaceDark(page, baseURL, {
        inquiryPath: result.fixture.inquiryPath,
        inquiryId: result.fixture.inquiryId,
      });
      await expect(page.getByRole("button", { name: /^Deliver \(synthetic\)$/i })).toHaveCount(0);
      detectedMode = "blocked";
    } else {
      const { panel, mode } = await buildApprovedAlternative(page, result.fixture, expected.clerkUserId);
      test.skip(mode === "synthetic", "Server has synthetic flags (next dev); the happy-path test covers it.");

      const eligibility = panel.locator("[data-delivery-eligibility]");
      await expect(eligibility).toContainText(/Delivery is blocked/i);
      await expect(eligibility).toContainText(/never available in Production|not enabled in this environment/i);
      await expect(panel.getByRole("button", { name: /^Deliver \(synthetic\)$/i })).toHaveCount(0);
    }

    // No issued link can exist, and an arbitrary token or checkout URL resolves to the generic page.
    const fake = `${baseURL}/proposal/${"x".repeat(43)}`;
    const customer = await page.context().browser()!.newContext();
    try {
      const anon = await customer.newPage();
      await anon.goto(fake, { waitUntil: "domcontentloaded" });
      await expect(anon.locator("[data-customer-checkout]")).toHaveCount(0);
      await anon.goto(`${fake}/checkout/not-a-real-attempt`, { waitUntil: "domcontentloaded" });
      await expect(anon.locator("[data-customer-checkout-unavailable]")).toBeVisible({ timeout: 30_000 });
      await expect(anon.locator("[data-synthetic-payment]")).toHaveCount(0);
    } finally {
      await customer.close();
    }
    const db = readProposalCheckout(result.fixture);
    expect(db.attempts).toHaveLength(0);
    expect(db.bookings).toHaveLength(0);
    expect(db.reservations).toHaveLength(0);
  });

  test("enhancements, synthetic checkout, failed then successful payment, confirmed booking", async ({
    page,
    browser,
  }) => {
    test.setTimeout(600_000);
    test.skip(isProposalWorkspaceExpectedOff(), PROPOSAL_WORKSPACE_OFF_SKIP);
    test.skip(detectedMode === "blocked", "Synthetic checkout is fail-closed on this server (production build); blocked path verified above.");
    const result = ensureProposalCheckoutInquiry();
    test.skip(!result.ok, result.ok ? "" : result.reason);
    if (!result.ok || !identities.ok) throw new Error("Fixture resolution failed.");
    const fixture = result.fixture;
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    const { mode } = await test.step("employee: lane line + optional enhancement, approve", () =>
      buildApprovedAlternative(page, fixture, expected.clerkUserId),
    );
    test.skip(mode !== "synthetic", "Synthetic checkout is fail-closed on this server (production build or flags unset).");

    const url = await test.step("prepare + synthetic deliver", async () => {
      await prepareProposal(page, "Your Phase 13G proposal", "Book online with an optional pizza add-on.");
      return deliverPrepared(page, baseURL);
    });

    const { context, page: customer } = await openCustomer(browser, url);
    try {
      await test.step("customer sees enhancement and a live server quote", async () => {
        await expect(customer.locator("[data-issued-customer-proposal]")).toBeVisible({ timeout: 45_000 });
        await expect(customer.locator("[data-customer-optional-enhancements]")).toContainText(
          fixture.enhancementProductName,
        );
        await submitCustomerRequest(customer, "QUESTION", "Is parking free?");
        const form = customer.locator("[data-customer-checkout-form]");
        await expect(form).toBeVisible({ timeout: 30_000 });
        const summary = form.locator("[data-customer-checkout-summary]");
        await expect(summary).toContainText(/Due today/, { timeout: 30_000 });
        await form.locator("[data-enhancement-quantity]").first().selectOption("2");
        await expect(summary).toContainText(new RegExp(`${fixture.enhancementProductName} × 2`), { timeout: 30_000 });
        await expect(summary).toContainText(/Remaining balance/);
        // The quantity list never exceeds the employee's customer max quantity.
        await expect(form.locator("[data-enhancement-quantity] option")).toHaveCount(4);
      });

      await test.step("reserve → synthetic payment page with a temporary HOLD", async () => {
        const form = customer.locator("[data-customer-checkout-form]");
        await form.getByLabel(/I have read and accept these test terms/i).check();
        await form.getByRole("button", { name: /^Reserve and continue to payment$/i }).click();
        await expect(customer).toHaveURL(/\/proposal\/[^/]+\/checkout\/[^/]+$/, { timeout: 60_000 });
        await expect(customer.locator('[data-customer-checkout-status="PAYMENT_PENDING"]')).toBeVisible({
          timeout: 30_000,
        });
        await expect(customer.getByText(/no real card is charged/i)).toBeVisible();
        const db = readProposalCheckout(fixture);
        expect(db.attempts.map((row) => row.status)).toEqual(["PAYMENT_PENDING"]);
        expect(db.attempts[0]?.paymentProvider).toBe("synthetic");
        expect(db.reservations.filter((row) => row.active && row.status === "HOLD" && row.checkoutHold)).toHaveLength(1);
        expect(db.bookings).toHaveLength(0);
      });

      await test.step("failed payment releases the HOLD; customer can try again", async () => {
        await customer.getByRole("button", { name: /^Simulate failed payment$/i }).click();
        await expect(customer.locator('[data-customer-checkout-status="FAILED"]')).toBeVisible({ timeout: 30_000 });
        await expect(customer.getByText(/payment did not go through/i)).toBeVisible();
        const db = readProposalCheckout(fixture);
        expect(db.attempts[0]).toMatchObject({ status: "FAILED", failureCode: "PAYMENT_FAILED" });
        expect(db.reservations.filter((row) => row.active)).toHaveLength(0);
        await customer.getByRole("link", { name: /Back to proposal to try again/i }).click();
        await customer.waitForURL((next) => !next.pathname.includes("/checkout/"), { timeout: 45_000 });
        await expect(customer.locator("[data-customer-checkout-form]")).toBeVisible({ timeout: 45_000 });
      });

      const bookingNumber = await test.step("successful payment confirms one booking", async () => {
        const form = customer.locator("[data-customer-checkout-form]");
        await form.locator("[data-enhancement-quantity]").first().selectOption("2");
        await expect(form.locator("[data-customer-checkout-summary]")).toContainText(/× 2/, { timeout: 30_000 });
        await form.getByLabel(/I have read and accept these test terms/i).check();
        await form.getByRole("button", { name: /^Reserve and continue to payment$/i }).click();
        await expect(customer.locator('[data-customer-checkout-status="PAYMENT_PENDING"]')).toBeVisible({
          timeout: 60_000,
        });
        await customer.getByRole("button", { name: /^Simulate successful payment$/i }).click();
        await expect(customer.locator('[data-customer-checkout-status="CONFIRMED"]')).toBeVisible({ timeout: 60_000 });
        const text = (await customer.locator("[data-customer-booking-number]").innerText()).trim();
        const match = /Booking number (\S+?)\./.exec(text);
        expect(match?.[1]).toBeTruthy();

        const db = readProposalCheckout(fixture);
        const confirmed = db.attempts.find((row) => row.status === "CONFIRMED");
        expect(confirmed).toBeTruthy();
        expect(db.attempts.filter((row) => row.status === "CONFIRMED")).toHaveLength(1);
        expect(db.bookings).toHaveLength(1);
        expect(db.bookings[0]).toMatchObject({ status: "CONFIRMED", bookingNumber: match![1] });
        expect(db.bookings[0]?.depositPaidCents).toBe(confirmed?.verifiedPaymentAmountCents);
        expect(confirmed?.bookingId).toBe(db.bookings[0]?.id);
        expect(db.reservations.filter((row) => row.active && row.status === "BOOKED")).toHaveLength(1);
        expect(db.reservations.filter((row) => row.active && row.status === "HOLD")).toHaveLength(0);
        expect(db.confirmations).toEqual([{ status: "SENT", providerMessageIdPrefix: "capture" }]);
        expect(db.requests).toEqual([{ kind: "QUESTION", status: "RESOLVED" }]);
        expect(db.paymentEvents.map((row) => row.status).sort()).toEqual(["FAILURE", "SUCCESS"]);
        return match![1]!;
      });

      await test.step("proposal page shows the booking; no second checkout offered", async () => {
        await customer.goto(url, { waitUntil: "domcontentloaded" });
        await expect(customer.locator('[data-customer-checkout-complete="CONFIRMED"]')).toContainText(bookingNumber, {
          timeout: 45_000,
        });
        await expect(customer.locator("[data-customer-checkout-form]")).toHaveCount(0);
      });

      await test.step("employee Bookings and Master Schedule show the booking", async () => {
        await page.goto(`${baseURL}/app/bookings?search=${encodeURIComponent(bookingNumber)}`, {
          waitUntil: "domcontentloaded",
        });
        // Soft-nav under next dev can leave a duplicate bookings list; scope to main + first row.
        const row = page
          .locator("main")
          .locator("[data-booking-row]")
          .filter({ hasText: bookingNumber })
          .first();
        await expect(row).toBeVisible({ timeout: 45_000 });
        await expect(row).toHaveAttribute("data-booking-status", "CONFIRMED");
        await page.goto(`${baseURL}/app/schedule?date=${fixture.eventDate}`, { waitUntil: "domcontentloaded" });
        await expect(page.locator('[data-schedule-block="booked"]').first()).toBeVisible({ timeout: 45_000 });
      });
    } finally {
      await context.close();
    }
  });
});
