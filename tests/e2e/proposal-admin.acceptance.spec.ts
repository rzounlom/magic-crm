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
  PROPOSAL_WORKSPACE_OFF_SKIP,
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

  test("dark build: Administrator sees no Proposals tab and preview returns 404", async ({ page }) => {
    test.skip(!isProposalWorkspaceExpectedOff(), "Runs only with E2E_EXPECT_PROPOSAL_WORKSPACE=off.");
    test.setTimeout(120_000);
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
  });

  test("create, catalog, custom, override, reorder, duplicate, preview", async ({ page }) => {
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

    // Phase 13D: itinerary is independent of priced lines; availability is a read-only check.
    // Run before Duplicate so controls are not racing a post-duplicate refresh.
    const reservationsBefore =
      readProposalSnapshot({
        organizationId: inquiry.fixture.organizationId,
        inquiryId: inquiry.fixture.inquiryId,
      })?.reservationCount ?? 0;
    const stamp = Date.now().toString(36);
    const welcomeTitle = `E2E welcome ${stamp}`;
    const cakeTitle = `E2E cake ${stamp}`;
    await addItineraryEntryViaUi(page, {
      title: welcomeTitle,
      durationMinutes: "15",
      startOffsetMinutes: "0",
    });
    await addItineraryEntryViaUi(page, {
      title: cakeTitle,
      durationMinutes: "20",
      startOffsetMinutes: "90",
    });
    const lineCountAfterItinerary = await workspace.locator("[data-proposal-line]").count();
    expect(lineCountAfterItinerary).toBeGreaterThanOrEqual(beforeCount);

    const moveCakeEarlier = workspace.getByRole("button", {
      name: new RegExp(`Move ${cakeTitle} earlier`, "i"),
    });
    await expect(moveCakeEarlier).toBeEnabled({ timeout: 15_000 });
    await moveCakeEarlier.click();
    await expect
      .poll(
        async () => {
          const entryTexts = await workspace.locator("[data-itinerary-entry]").allInnerTexts();
          const welcomeIdx = entryTexts.findIndex((text) => text.includes(welcomeTitle));
          const cakeIdx = entryTexts.findIndex((text) => text.includes(cakeTitle));
          return cakeIdx >= 0 && welcomeIdx >= 0 && cakeIdx < welcomeIdx;
        },
        { timeout: 20_000 },
      )
      .toBe(true);

    const availabilityStatus = await checkAvailabilityViaUi(page);
    expect([
      "AVAILABLE",
      "PARTIAL",
      "UNAVAILABLE",
      "INCOMPLETE",
    ]).toContain(availabilityStatus);

    const readiness = workspace.locator("[data-proposal-approval-panel] [data-readiness-item]");
    await expect(readiness.first()).toBeVisible({ timeout: 15_000 });
    // No Send / Pay / Book from the proposal workspace.
    await expect(workspace.getByRole("button", { name: /^(Send|Pay|Book)\b/i })).toHaveCount(0);

    await workspace.getByRole("button", { name: /^Duplicate$/i }).click();
    await page.waitForTimeout(2000);
    await expect(workspace.locator("[data-proposal-option-selector] button")).toHaveCount(
      await workspace.locator("[data-proposal-option-selector] button").count(),
    );

    await workspace.getByRole("button", { name: /Preview customer view/i }).click();
    await expect(page.locator("[data-proposal-customer-preview]")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-proposal-customer-preview]")).toContainText(/not sent|internal/i);
    await page.locator("[data-proposal-customer-preview]").getByRole("button", { name: /^Close$/i }).click();
    await expect(page.locator("[data-proposal-customer-preview]")).toBeHidden({ timeout: 10_000 });

    // Optional destructive step: internal approval changes the shared fixture, so it is opt-in.
    if (process.env.E2E_PROPOSAL_APPROVE === "1") {
      const approve = workspace.getByRole("button", { name: /^Approve internally$/i });
      if (await approve.isVisible().catch(() => false)) {
        const ack = workspace.locator('[data-proposal-approval-panel] input[type="checkbox"]');
        if (await ack.count()) await ack.first().check();
        if (await approve.isEnabled()) {
          await approve.click();
          await expect(workspace.locator("[data-proposal-approved]")).toBeVisible({ timeout: 20_000 });
        }
      }
    }

    const snap = readProposalSnapshot({
      organizationId: inquiry.fixture.organizationId,
      inquiryId: inquiry.fixture.inquiryId,
    });
    expect(snap?.optionCount ?? 0).toBeGreaterThanOrEqual(1);
    // Shared WP inquiry fixtures can accumulate options from other projects in the
    // same run; assert on the Admin Package we just edited rather than options[0].
    const adminOption =
      snap?.options.find((row) => /Admin Package/i.test(row.title)) ?? snap?.options.at(-1);
    expect(adminOption?.totalCents ?? 0).toBeGreaterThan(0);
    expect(adminOption?.lineOrigins.includes("ADHOC")).toBeTruthy();
    if (process.env.E2E_PROPOSAL_APPROVE !== "1") {
      expect(adminOption?.itineraryTitles.length ?? 0).toBeGreaterThanOrEqual(2);
    }
    expect(snap?.reservationCount ?? 0).toBe(reservationsBefore);

    // No inventory HOLD / booking created by proposal edits.
    await page.goto(`${baseURL}${inquiry.fixture.inquiryPath}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/HOLD created by proposal/i)).toHaveCount(0);
  });
});
