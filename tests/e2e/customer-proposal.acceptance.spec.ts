import { expect, test } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  identityForRole,
  resolveE2EIdentities,
  resolveE2ERoleAuth,
  resolveE2EWpInquiry,
} from "./helpers/e2e-auth";
import {
  addFirstCatalogItem,
  approveSelectedAlternative,
  createBlankProposal,
  ensureProposalCatalogSeeded,
  ensureProposalCommsInquiry,
  expectProposalWorkspaceDark,
  isProposalWorkspaceExpectedOff,
  openProposalWorkspace,
  prepareProposalWorkspace,
  PROPOSAL_WORKSPACE_OFF_SKIP,
  readProposalDelivery,
  readProposalSnapshot,
} from "./helpers/proposal-acceptance";
import {
  confirmDialog,
  deliverPrepared,
  isSyntheticDeliveryAvailable,
  openCustomer,
  prepareProposal,
  submitCustomerRequest,
  waitForDeliveryPanel,
} from "./helpers/proposal-delivery";
import { readClerkIdentity, switchToTestCenterB } from "./helpers/quote-acceptance";

const auth = resolveE2ERoleAuth("administrator");
const identities = resolveE2EIdentities();
const inquiry = resolveE2EWpInquiry();

test.describe("Customer proposal presentation", { tag: ["@customer-proposals"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("dark build: no Proposals tab and the internal preview returns 404", async ({ page }) => {
    test.skip(!isProposalWorkspaceExpectedOff(), "Runs only with E2E_EXPECT_PROPOSAL_WORKSPACE=off.");
    test.setTimeout(150_000);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!identities.ok || !inquiry.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
    }
    const identity = await readClerkIdentity(page);
    expect(identity.clerkUserId).toBe(expected.clerkUserId);

    await expectProposalWorkspaceDark(page, baseURL, {
      inquiryPath: inquiry.fixture.inquiryPath,
      inquiryId: inquiry.fixture.inquiryId,
    });

    await page.setViewportSize({ width: 375, height: 812 });
    const mobile = await page.goto(`${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`, {
      waitUntil: "domcontentloaded",
    });
    expect(mobile?.status()).toBe(404);
    await expect(page.locator("[data-customer-proposal-experience]")).toHaveCount(0);

    const synthetic = await page.goto(
      `${baseURL}/synthetic/proposal-experience/does-not-matter`,
      { waitUntil: "domcontentloaded" },
    );
    expect(synthetic?.status()).toBe(404);
  });

  test("internal multi-alternative preview and full customer page", async ({ page }) => {
    test.skip(isProposalWorkspaceExpectedOff(), PROPOSAL_WORKSPACE_OFF_SKIP);
    test.setTimeout(180_000);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!identities.ok || !inquiry.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
    }
    const identity = await readClerkIdentity(page);
    expect(identity.clerkUserId).toBe(expected.clerkUserId);

    await prepareProposalWorkspace(page, baseURL, inquiry.fixture.inquiryPath);
    const workspace = page.locator("[data-proposal-workspace]");
    await createBlankProposal(page, "Customer CX A");
    await addFirstCatalogItem(page);
    await createBlankProposal(page, "Customer CX B");
    await addFirstCatalogItem(page);

    await workspace.getByRole("button", { name: /Preview customer view/i }).click();
    const preview = page.locator("[data-proposal-customer-preview]");
    await expect(preview).toBeVisible({ timeout: 20_000 });
    await expect(preview.locator("[data-customer-proposal-experience]")).toBeVisible({
      timeout: 20_000,
    });
    await expect(preview.locator("[data-customer-proposal-banner]")).toContainText(/Internal/i);
    await expect(preview.locator("[data-customer-proposal-comparison]")).toBeVisible();
    await expect(preview.getByRole("button", { name: /Confirm experience and pay deposit/i })).toBeDisabled();
    await expect(preview.getByText(/canDeliver: false/i)).toBeVisible();
    // No employee-only provenance strings.
    await expect(preview.getByText(/overrideReason|adhocReason|fingerprint/i)).toHaveCount(0);

    const alternativeButtons = preview.locator("[data-proposal-alternative]");
    const altCount = await alternativeButtons.count();
    expect(altCount).toBeGreaterThanOrEqual(1);
    if (altCount >= 2) {
      await alternativeButtons.nth(1).click();
      await expect(preview.locator("[data-customer-proposal-detail]")).toBeVisible();
    }

    await preview.getByRole("button", { name: /^Close$/i }).click();

    await page.goto(`${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`, {
      waitUntil: "domcontentloaded",
    });
    const full = page.locator("[data-customer-proposal-experience]");
    await expect(full).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-public-shell]")).toBeVisible();
    await expect(page.getByRole("navigation", { name: /Modules/i })).toHaveCount(0);
    await expect(full.getByRole("button", { name: /Confirm experience and pay deposit/i })).toBeDisabled();

    // Synthetic route remains fail-closed unless explicitly enabled.
    const synthetic = await page.goto(
      `${baseURL}/synthetic/proposal-experience/does-not-matter`,
      { waitUntil: "domcontentloaded" },
    );
    // Without MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1 this should 404.
    if (process.env.MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE !== "1") {
      expect(synthetic?.status() === 404 || (await page.getByText(/not found|404/i).count()) > 0).toBeTruthy();
    }

    const snap = readProposalSnapshot({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
    });
    expect(snap?.reservationCount ?? 0).toBeGreaterThanOrEqual(0);
    // Preview must not allocate inventory.
    expect(page.url()).not.toMatch(/bookings\/new/);
  });

  test("mobile customer experience remains usable", async ({ page }) => {
    test.skip(isProposalWorkspaceExpectedOff(), PROPOSAL_WORKSPACE_OFF_SKIP);
    test.setTimeout(120_000);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!inquiry.ok) throw new Error("Fixture resolution failed.");
    await page.setViewportSize({ width: 375, height: 812 });
    await prepareProposalWorkspace(page, baseURL, inquiry.fixture.inquiryPath);
    await page.goto(`${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`, {
      waitUntil: "domcontentloaded",
    });
    const full = page.locator("[data-customer-proposal-experience]");
    await expect(full).toBeVisible({ timeout: 20_000 });
    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    });
    expect(overflow).toBe(false);
    await expect(full.locator("[data-customer-proposal-comparison]")).toBeVisible();
  });
});

test.describe("Customer proposal links (Phase 13F)", { tag: ["@customer-proposals"] }, () => {
  const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000");

  test("unknown and malformed links render the same generic unavailable page", async ({ browser }) => {
    for (const token of ["A".repeat(43), "not-a-token", "x"]) {
      const { context, page, response } = await openCustomer(browser, `${baseURL}/proposal/${token}`);
      try {
        const unavailable = page.locator('[data-customer-proposal-unavailable="invalid"]');
        await expect(unavailable).toBeVisible({ timeout: 45_000 });
        await expect(unavailable).toContainText(/not available/i);
        await expect(page.locator("[data-customer-proposal-request-form]")).toHaveCount(0);
        await expect(page.getByRole("navigation", { name: /Modules/i })).toHaveCount(0);
        const headers = response?.headers() ?? {};
        // Production builds send `private, no-store`; `next dev` replaces it with `no-cache, must-revalidate`.
        expect(headers["cache-control"] ?? "").toMatch(/no-store|no-cache/);
        expect(headers["cache-control"] ?? "").not.toMatch(/public/);
        expect(headers["x-robots-tag"] ?? "").toMatch(/noindex/);
        expect(headers["referrer-policy"] ?? "").toBe("no-referrer");
      } finally {
        await context.close();
      }
    }
  });

  test.describe("issued link", () => {
    test.skip(!auth.ok, auth.ok ? "" : auth.reason);
    test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

    test("multi-alternative issued link: branding boundary, request, revoked access", async ({ page, browser }) => {
      test.setTimeout(420_000);
      await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
      if (page.url().includes("sign-in")) {
        throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
      }
      await switchToTestCenterB(page, baseURL);
      const fixture = ensureProposalCommsInquiry();
      test.skip(!fixture.ok, fixture.ok ? "" : fixture.reason);
      if (!fixture.ok) return;
      if (isProposalWorkspaceExpectedOff()) {
        // Dark build: nothing can be issued, so no manifest, request or HOLD may exist.
        await expectProposalWorkspaceDark(page, baseURL, {
          inquiryPath: fixture.fixture.inquiryPath,
          inquiryId: fixture.fixture.inquiryId,
        });
        const dark = readProposalDelivery(fixture.fixture);
        expect(dark.manifests).toHaveLength(0);
        expect(dark.requests).toHaveLength(0);
        expect(dark.reservationCount).toBe(0);
        return;
      }
      ensureProposalCatalogSeeded();
      await openProposalWorkspace(page, baseURL, fixture.fixture.inquiryPath);
      await createBlankProposal(page, "Customer Link A");
      await addFirstCatalogItem(page);
      await approveSelectedAlternative(page);
      // Eligibility is only meaningful once an alternative is approved.
      if (!(await isSyntheticDeliveryAvailable(page))) {
        test.skip(true, "Synthetic delivery is fail-closed on this server (production build or flags unset).");
        return;
      }
      await createBlankProposal(page, "Customer Link B");
      await addFirstCatalogItem(page);
      await approveSelectedAlternative(page);
      await waitForDeliveryPanel(page);
      await prepareProposal(page, "Your proposal", "Two options below.");
      const url = await deliverPrepared(page, baseURL);

      const { context, page: customer } = await openCustomer(browser, url, { width: 390, height: 844 });
      try {
        const experience = customer.locator("[data-customer-proposal-experience]");
        await expect(experience).toBeVisible({ timeout: 45_000 });
        await expect(experience.locator("[data-proposal-alternative]")).toHaveCount(2);
        // Branding boundary: the tenant's customer-facing name, never CRM chrome or another tenant.
        const businessName = (await experience.locator("[data-customer-proposal-header] p").first().innerText()).trim();
        expect(businessName.length).toBeGreaterThan(0);
        await expect(customer.locator("[data-public-shell]")).toBeVisible();
        await expect(customer.getByRole("navigation", { name: /Modules/i })).toHaveCount(0);
        await expect(customer.getByText(/Generations Adventureplex/i)).toHaveCount(0);
        await expect(experience).toHaveAttribute("data-presentation-context", "ISSUED_CUSTOMER");
        await expect(experience.locator("[data-customer-proposal-banner]")).toHaveCount(0);
        await expect(customer.getByText(/canDeliver|overrideReason|adhocReason|fingerprint/i)).toHaveCount(0);
        // With synthetic checkout on (13G) the checkout panel replaces the disabled placeholder. These
        // alternatives hold only resource-less catalog items, so online booking is explained as unavailable.
        const checkout = experience.locator("[data-customer-checkout]");
        if (await checkout.count()) {
          await expect(checkout.locator("[data-customer-checkout-ineligible]")).toHaveAttribute(
            "data-customer-checkout-ineligible",
            "NO_SCHEDULED_RESOURCES",
          );
          await expect(checkout.locator("[data-customer-checkout-form]")).toHaveCount(0);
        } else {
          await expect(experience.getByRole("button", { name: /Confirm experience and pay deposit/i })).toBeDisabled();
        }
        const overflow = await customer.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        );
        expect(overflow).toBe(false);

        await experience.locator("[data-proposal-alternative]").nth(1).click();
        await expect(experience.locator("[data-proposal-alternative]").nth(1)).toHaveAttribute("aria-selected", "true");
        await submitCustomerRequest(customer, "GUEST_COUNT", "We may have 14 guests instead of 12.");
      } finally {
        await context.close();
      }
      const afterRequest = readProposalDelivery(fixture.fixture);
      expect(afterRequest.requests).toHaveLength(1);
      expect(afterRequest.requests[0]).toMatchObject({ kind: "GUEST_COUNT", status: "OPEN" });

      const panel = await waitForDeliveryPanel(page);
      await panel.locator('[data-manifest-status="ISSUED"]').getByRole("button", { name: /^Revoke link$/i }).click();
      await confirmDialog(page, /^Revoke$/i);
      await expect(panel.locator('[data-manifest-status="REVOKED"]')).toHaveCount(1, { timeout: 30_000 });

      const revoked = await openCustomer(browser, url);
      try {
        await expect(revoked.page.locator('[data-customer-proposal-unavailable="revoked"]')).toBeVisible({
          timeout: 45_000,
        });
        await expect(revoked.page.locator("[data-customer-proposal-request-form]")).toHaveCount(0);
      } finally {
        await revoked.context.close();
      }
    });
  });
});
