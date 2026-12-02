import { expect, test } from "@playwright/test";

import {
  assertLocalhostBaseUrl,
  identityForRole,
  resolveE2EIdentities,
  resolveE2EQuoteAdminInquiry,
  resolveE2ERoleAuth,
} from "./helpers/e2e-auth";
import {
  ensureStaffQuoteDraft,
  openStaffQuoteEditor,
  readClerkIdentity,
  switchToTestCenterB,
} from "./helpers/quote-acceptance";
import {
  readStoredUnitCents,
  resetStoredUnitCents,
  waitForStoredUnitCents,
} from "./helpers/quote-db";

const auth = resolveE2ERoleAuth("administrator");
const identities = resolveE2EIdentities();
const inquiry = resolveE2EQuoteAdminInquiry();

/** Known starting cents for this suite — restored before and after each run. */
const BASELINE_UNIT_CENTS = 4999;

test.describe("Administrator quote acceptance", { tag: ["@quote", "@quote-admin"] }, () => {
  test.skip(!auth.ok, auth.ok ? "" : auth.reason);
  test.skip(!identities.ok, identities.ok ? "" : identities.reason);
  test.skip(!inquiry.ok, inquiry.ok ? "" : inquiry.reason);

  test.use({ storageState: auth.ok ? auth.storageStatePath : undefined });

  test("dollar save/reload, invalid rejection, override + edit reason", async ({ page }) => {
    test.setTimeout(300_000);
    const baseURL = assertLocalhostBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    );
    if (!identities.ok || !inquiry.ok) throw new Error("Fixture resolution failed.");
    const expected = identityForRole(identities.fixture, "administrator");
    if (!expected) throw new Error("Missing Administrator identity.");

    const orgId = inquiry.fixture.organizationId;
    const inquiryId = inquiry.fixture.inquiryId;
    const inquiryPath = inquiry.fixture.inquiryPath;

    await page.goto(`${baseURL}/app`, { waitUntil: "domcontentloaded" });
    if (page.url().includes("sign-in")) {
      throw new Error("Administrator storage expired — re-run pnpm test:e2e:auth");
    }

    const identity = await readClerkIdentity(page);
    expect(identity.clerkUserId).toBe(expected.clerkUserId);

    await switchToTestCenterB(page, baseURL);
    await ensureStaffQuoteDraft(page, baseURL, inquiryPath);

    // Deterministic isolation: reset shared mutable draft cents before assertions.
    await resetStoredUnitCents({
      organizationId: orgId,
      inquiryId,
      unitPriceCents: BASELINE_UNIT_CENTS,
    });
    await openStaffQuoteEditor(page, baseURL, inquiryPath);

    const draft = () => page.locator("[data-wp-staff-quote-draft]").last();
    const unit = () => draft().locator("input[name='lineUnitPriceDollars_0']");
    const reason = () => draft().locator("input[name='editReason']");
    await unit().waitFor({ timeout: 15_000 });
    const editable =
      (await unit().getAttribute("readonly")) === null && !(await unit().isDisabled());
    expect(editable, "Administrator must edit unit price dollars").toBeTruthy();
    await expect(reason()).toHaveAttribute("required", "");

    async function saveDollars(value: string, editReason: string, expectedCents: number) {
      await unit().scrollIntoViewIfNeeded();
      await unit().fill(value);
      await reason().fill(editReason);
      await draft().getByRole("button", { name: /Save staff edits/i }).click({ timeout: 15_000 });
      await waitForStoredUnitCents({
        organizationId: orgId,
        inquiryId,
        unitPriceCents: expectedCents,
      });
      // Hard navigation clears any stuck form-pending state from router.refresh().
      await openStaffQuoteEditor(page, baseURL, inquiryPath);
      await unit().waitFor({ timeout: 15_000 });
    }

    await saveDollars("49.99", "E2E admin baseline $49.99 → 4999¢", 4999);
    expect(await unit().inputValue()).toBe("49.99");
    expect(
      (
        await readStoredUnitCents({
          organizationId: orgId,
          inquiryId,
        })
      )?.unitPriceCents,
    ).toBe(4999);

    await saveDollars("55.00", "E2E admin save $55.00 → 5500¢", 5500);
    expect(await unit().inputValue()).toBe("55.00");
    expect(
      (
        await readStoredUnitCents({
          organizationId: orgId,
          inquiryId,
        })
      )?.unitPriceCents,
    ).toBe(5500);

    const beforeInvalid = await readStoredUnitCents({
      organizationId: orgId,
      inquiryId,
    });
    for (const bad of ["abc", "-5", "12.345", ""]) {
      await unit().fill(bad);
      await reason().fill(`E2E reject ${bad || "(blank)"}`);
      await draft().getByRole("button", { name: /Save staff edits/i }).click({ timeout: 15_000 });
      await page.waitForTimeout(800);
    }
    await openStaffQuoteEditor(page, baseURL, inquiryPath);
    const afterInvalid = await readStoredUnitCents({
      organizationId: orgId,
      inquiryId,
    });
    expect(afterInvalid?.unitPriceCents).toBe(beforeInvalid?.unitPriceCents);

    // Authorized override after invalids — restore known good.
    await saveDollars("55.00", "E2E admin authorized override restore $55.00", 5500);
    expect(await unit().inputValue()).toBe("55.00");
    expect(
      (
        await readStoredUnitCents({
          organizationId: orgId,
          inquiryId,
        })
      )?.unitPriceCents,
    ).toBe(5500);

    // Empty reason blocked by HTML required (authorized override path still gated).
    await unit().fill("56.00");
    await reason().fill("");
    await draft().getByRole("button", { name: /Save staff edits/i }).click({ timeout: 5_000 });
    await page.waitForTimeout(500);
    expect(await unit().inputValue()).toBe("56.00");
    expect(
      (
        await readStoredUnitCents({
          organizationId: orgId,
          inquiryId,
        })
      )?.unitPriceCents,
    ).toBe(5500);

    // Leave fixture at baseline so a crashed mid-run cannot poison the next execution.
    await resetStoredUnitCents({
      organizationId: orgId,
      inquiryId,
      unitPriceCents: BASELINE_UNIT_CENTS,
    });
  });
});
