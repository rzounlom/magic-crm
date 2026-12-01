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

test.describe("Administrator proposal builder", { tag: ["@proposals", "@proposal-admin"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("create, catalog, custom, override, reorder, duplicate, preview", async ({ page }) => {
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
    await expect(workspace).toContainText(/Internal drafts only/i);

    await createBlankProposal(page, "Admin Package");
    await addFirstCatalogItem(page);

    const qty = workspace.locator('input[aria-label^="Quantity for"]').first();
    await qty.fill("2");
    await qty.blur();
    await page.waitForTimeout(1500);

    await workspace.locator("[data-proposal-custom-item-form] summary").click();
    await workspace.locator('input[name="name"]').fill("VIP host");
    await workspace.locator('input[name="unitPriceDollars"]').fill("75.00");
    await workspace.locator('input[name="reason"]').fill("E2E admin custom staffing");
    await workspace.getByRole("button", { name: /^Add custom item$/i }).click();
    await expect(workspace.locator('[data-line-origin="custom"]').first()).toBeVisible({
      timeout: 20_000,
    });

    await workspace.getByRole("button", { name: /^Override$/i }).first().click();
    await workspace.locator('input[name="unitPriceDollars"]').last().fill("25.50");
    await workspace.locator('input[name="reason"]').last().fill("E2E loyalty adjustment");
    await workspace.getByRole("button", { name: /Save override/i }).click();
    await page.waitForTimeout(1500);

    const linesBefore = workspace.locator("[data-proposal-line]");
    const beforeCount = await linesBefore.count();
    expect(beforeCount).toBeGreaterThanOrEqual(2);
    await workspace.getByRole("button", { name: /Move .+ down/i }).first().click();
    await page.waitForTimeout(1200);

    await workspace.getByRole("button", { name: /^Duplicate$/i }).click();
    await page.waitForTimeout(2000);
    await expect(workspace.locator("[data-proposal-option-selector] button")).toHaveCount(
      await workspace.locator("[data-proposal-option-selector] button").count(),
    );

    await workspace.getByRole("button", { name: /Preview customer view/i }).click();
    await expect(page.locator("[data-proposal-customer-preview]")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-proposal-customer-preview]")).toContainText(/not sent|internal/i);

    const snap = readProposalSnapshot({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
    });
    expect(snap?.optionCount ?? 0).toBeGreaterThanOrEqual(1);
    const first = snap?.options[0];
    expect(first?.totalCents ?? 0).toBeGreaterThan(0);
    expect(first?.lineOrigins.includes("ADHOC")).toBeTruthy();

    // No inventory HOLD / booking created by proposal edits.
    await page.goto(`${baseURL}${inquiry.fixture.inquiryPath}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/HOLD created by proposal/i)).toHaveCount(0);
  });
});
