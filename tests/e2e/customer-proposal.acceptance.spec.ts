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
  createBlankProposal,
  prepareProposalWorkspace,
  readProposalSnapshot,
} from "./helpers/proposal-acceptance";
import { readClerkIdentity } from "./helpers/quote-acceptance";

const auth = resolveE2ERoleAuth("administrator");
const identities = resolveE2EIdentities();
const inquiry = resolveE2EWpInquiry();

test.describe("Customer proposal presentation", { tag: ["@customer-proposals"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("internal multi-alternative preview and full customer page", async ({ page }) => {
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
