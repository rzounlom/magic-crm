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
  addItineraryEntryViaUi,
  checkAvailabilityViaUi,
  createBlankProposal,
  expectProposalWorkspaceDark,
  isProposalWorkspaceExpectedOff,
  prepareProposalWorkspace,
  probeProposalUnauthorized,
  PROPOSAL_WORKSPACE_OFF_SKIP,
  readProposalSnapshot,
} from "./helpers/proposal-acceptance";
import { readClerkIdentity } from "./helpers/quote-acceptance";

const auth = resolveE2ERoleAuth("event_sales");
const identities = resolveE2EIdentities();
const inquiry = resolveE2EWpInquiry();

test.describe("Event Sales proposal builder", { tag: ["@proposals", "@proposal-event-sales"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("dark build: Event Sales sees no Proposals tab and preview returns 404", async ({ page }) => {
    test.skip(!isProposalWorkspaceExpectedOff(), "Runs only with E2E_EXPECT_PROPOSAL_WORKSPACE=off.");
    test.setTimeout(120_000);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!identities.ok || !inquiry.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "event_sales");
    if (!expected) throw new Error("Missing Event Sales identity.");

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Event Sales storage expired — re-run pnpm test:e2e:auth");
    }
    const identity = await readClerkIdentity(page);
    expect(identity.clerkUserId).toBe(expected.clerkUserId);
    await expectProposalWorkspaceDark(page, baseURL, {
      inquiryPath: inquiry.fixture.inquiryPath,
      inquiryId: inquiry.fixture.inquiryId,
    });
  });

  test("multi-proposal catalog edits without custom/override powers", async ({ page }) => {
    test.skip(isProposalWorkspaceExpectedOff(), PROPOSAL_WORKSPACE_OFF_SKIP);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!identities.ok || !inquiry.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "event_sales");
    if (!expected) throw new Error("Missing Event Sales identity.");

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Event Sales storage expired — re-run pnpm test:e2e:auth");
    }
    const identity = await readClerkIdentity(page);
    expect(identity.clerkUserId).toBe(expected.clerkUserId);

    await prepareProposalWorkspace(page, baseURL, inquiry.fixture.inquiryPath);
    const workspace = page.locator("[data-proposal-workspace]");

    await createBlankProposal(page, "Sales Package");
    await addFirstCatalogItem(page);

    await expect(workspace.locator("[data-proposal-custom-item-form]")).toHaveCount(0);
    await expect(workspace.getByRole("button", { name: /^Override$/i })).toHaveCount(0);
    await expect(workspace.locator('[aria-label="Price locked"]').first()).toBeVisible();

    const qty = workspace.locator('input[aria-label^="Quantity for"]').first();
    await qty.fill("3");
    await qty.blur();
    await page.waitForTimeout(1500);

    await addItineraryEntryViaUi(page, {
      title: `E2E sales arrival ${Date.now().toString(36)}`,
      durationMinutes: "30",
      startOffsetMinutes: "0",
    });
    const availabilityStatus = await checkAvailabilityViaUi(page);
    expect(["AVAILABLE", "PARTIAL", "UNAVAILABLE", "INCOMPLETE"]).toContain(availabilityStatus);
    await expect(
      workspace.locator("[data-proposal-approval-panel] [data-readiness-item]").first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(workspace.getByRole("button", { name: /^(Send|Pay|Book)\b/i })).toHaveCount(0);

    await workspace.getByRole("button", { name: /^Duplicate$/i }).click();
    await page.waitForTimeout(2000);

    await workspace.getByRole("button", { name: /Preview customer view/i }).click();
    await expect(page.locator("[data-proposal-customer-preview]")).toBeVisible({ timeout: 15_000 });

    const adhoc = probeProposalUnauthorized({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
      clerkUserId: expected.clerkUserId,
      mode: "adhoc",
    });
    expect(adhoc.rejected).toBeTruthy();
    expect(adhoc.code).toMatch(/ADHOC_FORBIDDEN|FORBIDDEN/);

    const override = probeProposalUnauthorized({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
      clerkUserId: expected.clerkUserId,
      mode: "override",
    });
    expect(override.rejected).toBeTruthy();

    const snap = readProposalSnapshot({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
    });
    expect((snap?.optionCount ?? 0) >= 1).toBeTruthy();
    expect(snap?.options.some((row) => row.itineraryTitles.length >= 1)).toBeTruthy();
    expect(snap?.options.some((row) => (row.totalCents ?? 0) > 0)).toBeTruthy();
  });
});
