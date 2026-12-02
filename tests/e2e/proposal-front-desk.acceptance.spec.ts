import { expect, test } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  resolveE2EIdentities,
  resolveE2ERoleAuth,
  resolveE2EWpInquiry,
} from "./helpers/e2e-auth";
import { isProposalWorkspaceExpectedOff } from "./helpers/proposal-acceptance";
import { switchToTestCenterB } from "./helpers/quote-acceptance";

const auth = resolveE2ERoleAuth("front_desk");
const identities = resolveE2EIdentities();
const inquiry = resolveE2EWpInquiry();

test.describe("Front Desk proposal restrictions", { tag: ["@proposals", "@proposal-front-desk"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("does not expose proposal builder editing on inquiry", async ({ page }) => {
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!inquiry.ok) throw new Error("Fixture resolution failed.");

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Front Desk storage expired — re-run pnpm test:e2e:auth");
    }

    await switchToTestCenterB(page, baseURL);
    await page.goto(`${baseURL}${inquiry.fixture.inquiryPath}`, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });

    const proposalsTab = page.getByRole("tab", { name: /^Proposals$/i });
    if (isProposalWorkspaceExpectedOff()) {
      // Front Desk may be refused the inquiry by RBAC; wait for the rendered page either way.
      await expect(page.getByRole("heading", { level: 1, name: /^Inquiry/i })).toBeVisible({ timeout: 30_000 });
      await expect(proposalsTab).toHaveCount(0);
      await expect(page.locator("[data-proposal-workspace]")).toHaveCount(0);
    } else if (await proposalsTab.count()) {
      await proposalsTab.click();
      await expect(page.getByText(/do not have permission to build proposals/i)).toBeVisible();
      await expect(page.getByRole("button", { name: /^New proposal$/i })).toHaveCount(0);
    } else {
      // Tab hidden when CRM_INQUIRIES_MANAGE is absent — also acceptable.
      await expect(page.locator("[data-proposal-workspace]")).toHaveCount(0);
    }

    // Existing schedule / bookings navigation still reachable for Front Desk.
    await page.goto(`${baseURL}/app/schedule`, { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/sign-in/);
  });
});
