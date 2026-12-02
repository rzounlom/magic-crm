import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

/** Phase 13G proposal-checkout fixture, DB reads, and employee enhancement helpers. */

export type ProposalCheckoutInquiryFixture = {
  organizationId: string;
  organizationSlug: string;
  inquiryId: string;
  inquiryPath: string;
  eventDate: string;
  laneProductName: string;
  enhancementProductName: string;
};

export type ProposalCheckoutDbSnapshot = {
  attempts: Array<{
    id: string;
    status: string;
    failureCode: string | null;
    paymentOption: string;
    amountDueCents: number;
    verifiedPaymentAmountCents: number | null;
    bookingId: string | null;
    paymentProvider: string | null;
  }>;
  paymentEvents: Array<{ checkoutAttemptId: string; status: string; amountCents: number }>;
  bookings: Array<{ id: string; bookingNumber: string; status: string; totalCents: number; depositPaidCents: number }>;
  reservations: Array<{ status: string; active: boolean; checkoutHold: boolean }>;
  requests: Array<{ kind: string; status: string }>;
  confirmations: Array<{ status: string; providerMessageIdPrefix: string | null }>;
};

function runTsx(scriptRel: string, args: string[]): string {
  return execFileSync(
    "corepack",
    ["pnpm", "exec", "tsx", "--tsconfig", "tsconfig.json", path.join(process.cwd(), scriptRel), ...args],
    { encoding: "utf8", env: process.env, cwd: process.cwd(), maxBuffer: 2 * 1024 * 1024 },
  ).trim();
}

function lastJsonLine(raw: string): unknown {
  const line = raw.split("\n").reverse().find((row) => row.trim().startsWith("{"));
  return line ? JSON.parse(line) : null;
}

/** Fresh synthetic-org inquiry per run. Returns a skip reason when unavailable. */
export function ensureProposalCheckoutInquiry():
  | { ok: true; fixture: ProposalCheckoutInquiryFixture }
  | { ok: false; reason: string } {
  try {
    const parsed = lastJsonLine(runTsx("scripts/e2e-ensure-proposal-checkout-inquiry.ts", [])) as
      | ({ ok?: boolean } & Partial<ProposalCheckoutInquiryFixture>)
      | null;
    if (
      !parsed?.ok ||
      parsed.organizationSlug !== "magiccrm-test-center-b" ||
      !parsed.organizationId ||
      !parsed.inquiryId ||
      !parsed.inquiryPath ||
      !parsed.eventDate ||
      !parsed.laneProductName ||
      !parsed.enhancementProductName
    ) {
      return { ok: false, reason: "Proposal-checkout fixture script did not return a synthetic inquiry." };
    }
    return { ok: true, fixture: parsed as ProposalCheckoutInquiryFixture };
  } catch (error) {
    return {
      ok: false,
      reason: `Proposal-checkout fixture unavailable: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}`,
    };
  }
}

export function readProposalCheckout(fixture: { organizationId: string; inquiryId: string }): ProposalCheckoutDbSnapshot {
  return JSON.parse(
    runTsx("scripts/e2e-read-proposal-checkout.ts", [fixture.organizationId, fixture.inquiryId]),
  ) as ProposalCheckoutDbSnapshot;
}

async function waitForSaveIdle(page: Page) {
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout: 30_000 })
    .catch(() => undefined);
}

/** Add a named catalog product as a regular line on the selected draft. */
export async function addCatalogItemByName(page: Page, name: string) {
  const workspace = page.locator("[data-proposal-workspace]");
  const before = await workspace.locator("[data-proposal-line]").count();
  await workspace.getByRole("button", { name: /Add from catalog/i }).click();
  const picker = page.locator("[data-proposal-catalog-picker]");
  await picker.waitFor({ timeout: 10_000 });
  await picker.getByRole("searchbox").fill(name);
  const row = picker.locator("li").filter({ hasText: name }).first();
  await row.waitFor({ timeout: 20_000 });
  await row.getByRole("button", { name: /^Add$/i }).click();
  await workspace.locator("[data-proposal-line]").nth(before).waitFor({ timeout: 30_000 });
  await picker.waitFor({ state: "hidden", timeout: 10_000 }).catch(async () => {
    await page.keyboard.press("Escape");
  });
  await waitForSaveIdle(page);
}

/** Offer a catalog product as an optional enhancement with a customer max quantity. */
export async function addOptionalEnhancement(page: Page, name: string, maxQuantity: number) {
  const workspace = page.locator("[data-proposal-workspace]");
  const panel = workspace.locator("[data-proposal-enhancements]");
  await panel.getByRole("button", { name: /^Add enhancement$/i }).click();
  const picker = page.locator("[data-proposal-catalog-picker]");
  await picker.waitFor({ timeout: 10_000 });
  await expect(picker.getByRole("heading", { name: /Add optional enhancement/i })).toBeVisible();
  await picker.getByRole("searchbox").fill(name);
  const row = picker.locator("li").filter({ hasText: name }).first();
  await row.waitFor({ timeout: 20_000 });
  await row.getByLabel(new RegExp(`Customer max quantity for ${name}`, "i")).fill(String(maxQuantity));
  await row.getByRole("button", { name: /^Add$/i }).click();
  await expect(panel.locator("[data-proposal-enhancement]").filter({ hasText: name })).toBeVisible({
    timeout: 30_000,
  });
  await picker.waitFor({ state: "hidden", timeout: 10_000 }).catch(async () => {
    await page.keyboard.press("Escape");
  });
  await waitForSaveIdle(page);
}
