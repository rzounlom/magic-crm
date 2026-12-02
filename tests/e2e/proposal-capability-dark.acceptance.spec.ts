import { expect, test } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  resolveE2ERoleAuth,
  resolveE2EWpInquiry,
} from "./helpers/e2e-auth";
import { switchToTestCenterB } from "./helpers/quote-acceptance";

/**
 * Phase 13H.1 dark-deploy check. Run against a production build (`next start`, Production
 * runtime identity) with capability settings absent or off for the E2E organization: the
 * Proposals workspace must not render, while legacy surfaces keep working.
 */
const auth = resolveE2ERoleAuth("administrator");
const inquiry = resolveE2EWpInquiry();
const darkExpected = process.env.E2E_EXPECT_PROPOSAL_WORKSPACE === "off";

test.describe("Proposal workspace dark deploy", { tag: ["@proposal-dark"] }, () => {
  test.skip(!darkExpected, "Set E2E_EXPECT_PROPOSAL_WORKSPACE=off when the server has the workspace disabled.");
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("omits the Proposals tab and keeps Staff quote, Home, Bookings and Schedule", async ({ page }) => {
    test.setTimeout(150_000);
    const baseURL = assertLocalhostBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000");
    if (!inquiry.ok) throw new Error("Fixture resolution failed.");

    await switchToTestCenterB(page, baseURL);
    await page.goto(`${baseURL}${inquiry.fixture.inquiryPath}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    const tabs = page.getByRole("tablist");
    await expect(tabs.getByRole("tab", { name: /^Overview$/i })).toBeVisible({ timeout: 30_000 });
    await expect(tabs.getByRole("tab", { name: /^Staff quote$/i })).toBeVisible();
    await expect(tabs.getByRole("tab", { name: /^Proposals$/i })).toHaveCount(0);
    await expect(page.locator("[data-proposal-workspace]")).toHaveCount(0);
    await page.screenshot({ path: screenshotPath("01-inquiry-no-proposals-tab.png"), fullPage: true });

    await tabs.getByRole("tab", { name: /^Staff quote$/i }).click();
    await expect(page.locator("body")).not.toContainText(/This page couldn.?t load|A server error occurred/i);
    await page.screenshot({ path: screenshotPath("02-inquiry-staff-quote-still-available.png"), fullPage: true });

    for (const [route, file] of [
      ["/app", "03-home.png"],
      ["/app/bookings", "04-bookings.png"],
      ["/app/schedule", "05-schedule.png"],
    ] as const) {
      await page.goto(`${baseURL}${route}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await expect(page.locator("main")).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("body")).not.toContainText(/This page couldn.?t load|A server error occurred/i);
      await page.screenshot({ path: screenshotPath(file), fullPage: true });
    }

    const preview = await page.goto(
      `${baseURL}/proposal-preview/${inquiry.fixture.inquiryId}`,
      { waitUntil: "domcontentloaded", timeout: 45_000 },
    );
    expect(preview?.status()).toBe(404);
    await page.screenshot({ path: screenshotPath("06-proposal-preview-not-found.png"), fullPage: true });
  });
});

function screenshotPath(file: string): string {
  return `${process.env.SCREENSHOT_OUT_DIR ?? "docs/design/phase-13h1-screenshots"}/${file}`;
}
