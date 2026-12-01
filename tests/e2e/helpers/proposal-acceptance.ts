import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import { switchToTestCenterB } from "./quote-acceptance";

export type ProposalDbSnapshot = {
  proposalSetId: string;
  recommendedOptionId: string | null;
  optionCount: number;
  options: Array<{
    optionId: string;
    title: string;
    revisionId: string | null;
    version: number | null;
    totalCents: number | null;
    subtotalCents: number | null;
    depositPercentSnapshot: number | null;
    depositPreviewCents: number | null;
    lineNames: string[];
    lineOrigins: string[];
    lineSortOrders: number[];
    unitPriceCents: number[];
    itineraryTitles: string[];
    availabilityStatus: string | null;
  }>;
  approvedRevisionCount: number;
  reservationCount: number;
};

function runTsx(scriptRel: string, args: string[]): string {
  const script = path.join(process.cwd(), scriptRel);
  return execFileSync(
    "corepack",
    ["pnpm", "exec", "tsx", "--tsconfig", "tsconfig.json", script, ...args],
    {
      encoding: "utf8",
      env: process.env,
      cwd: process.cwd(),
      maxBuffer: 2 * 1024 * 1024,
    },
  ).trim();
}

export function ensureProposalCatalogSeeded(): {
  ok: boolean;
  organizationId?: string;
  activeProducts?: number;
} {
  const raw = runTsx("scripts/e2e-ensure-proposal-catalog.ts", []);
  return JSON.parse(raw) as {
    ok: boolean;
    organizationId?: string;
    activeProducts?: number;
  };
}

export function readProposalSnapshot(options: {
  organizationId: string;
  inquiryId: string;
}): ProposalDbSnapshot | null {
  const raw = runTsx("scripts/e2e-read-proposal-cents.ts", [
    options.organizationId,
    options.inquiryId,
  ]);
  if (!raw || raw === "null") return null;
  return JSON.parse(raw) as ProposalDbSnapshot;
}

export function probeProposalUnauthorized(options: {
  organizationId: string;
  inquiryId: string;
  clerkUserId: string;
  mode: "adhoc" | "override";
}): { ok: boolean; rejected?: boolean; code?: string | null; reason?: string } {
  const raw = runTsx("scripts/e2e-probe-proposal-auth.ts", [
    options.organizationId,
    options.inquiryId,
    options.clerkUserId,
    options.mode,
  ]);
  return JSON.parse(raw) as {
    ok: boolean;
    rejected?: boolean;
    code?: string | null;
    reason?: string;
  };
}

export async function openProposalWorkspace(
  page: Page,
  baseURL: string,
  inquiryPath: string,
) {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await page.goto(`${baseURL}${inquiryPath}`, {
        waitUntil: "domcontentloaded",
        timeout: 45_000,
      });
      const body = await page.locator("body").innerText().catch(() => "");
      if (/This page couldn.?t load|A server error occurred/i.test(body)) {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 });
      }
      const proposalsTab = page.getByRole("tab", { name: /^Proposals$/i });
      await proposalsTab.waitFor({ timeout: 25_000 });
      await proposalsTab.click();
      await page.locator("[data-proposal-workspace]").waitFor({ timeout: 15_000 });
      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      await page.waitForTimeout(1500 * attempt);
    }
  }
  throw lastError ?? new Error("openProposalWorkspace failed");
}

export async function prepareProposalWorkspace(
  page: Page,
  baseURL: string,
  inquiryPath: string,
) {
  await switchToTestCenterB(page, baseURL);
  ensureProposalCatalogSeeded();
  await openProposalWorkspace(page, baseURL, inquiryPath);
}

export async function createBlankProposal(page: Page, title = "E2E Proposal A") {
  const workspace = page.locator("[data-proposal-workspace]");
  const uniqueTitle = `${title} ${Date.now().toString(36)}`;
  if (await workspace.locator("[data-proposal-option-selector]").count()) {
    await workspace.getByRole("button", { name: /^\+ New alternative$/i }).click();
    const titleInput = workspace.getByPlaceholder(/e\.g\. Party package/i);
    await titleInput.waitFor({ timeout: 10_000 });
    await titleInput.fill(uniqueTitle);
    await workspace.getByRole("button", { name: /^Add alternative$/i }).click();
    const chip = workspace
      .locator("[data-proposal-option-selector] button")
      .filter({ hasText: uniqueTitle });
    await chip.waitFor({ timeout: 20_000 });
    // Workspace auto-selects newly created alternatives; click as a safety net.
    if ((await chip.getAttribute("aria-pressed")) !== "true") {
      await chip.click();
    }
    return;
  }
  const titleInput = workspace.locator('input[name="title"]').first();
  await titleInput.waitFor({ timeout: 10_000 });
  await titleInput.fill(uniqueTitle);
  await workspace.getByRole("button", { name: /^New proposal$/i }).click();
  await workspace.locator("[data-proposal-option-selector]").waitFor({ timeout: 20_000 });
}

export async function addFirstCatalogItem(page: Page) {
  const workspace = page.locator("[data-proposal-workspace]");
  const before = await workspace.locator("[data-proposal-line]").count();
  await workspace.getByRole("button", { name: /Add from catalog/i }).click();
  const picker = page.locator("[data-proposal-catalog-picker]");
  await picker.waitFor({ timeout: 10_000 });
  const addButtons = picker.getByRole("button", { name: /^Add$/i });
  await addButtons.first().waitFor({ timeout: 15_000 });
  await addButtons.first().click();
  await workspace.locator("[data-proposal-line]").nth(before).waitFor({ timeout: 30_000 });
  if (await picker.isVisible().catch(() => false)) {
    await picker.getByRole("button", { name: /Close catalog|Close/i }).click();
  }
  await expectPickerClosed(page);
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout: 20_000 })
    .catch(() => undefined);
}

async function expectPickerClosed(page: Page) {
  await page.locator("[data-proposal-catalog-picker]").waitFor({ state: "hidden", timeout: 10_000 }).catch(async () => {
    await page.keyboard.press("Escape");
  });
}

export async function addItineraryEntryViaUi(
  page: Page,
  entry: { title: string; durationMinutes: string; startOffsetMinutes?: string },
) {
  const workspace = page.locator("[data-proposal-workspace]");
  // Close overlays that intercept pointer events (preview / catalog).
  const preview = page.locator("[data-proposal-customer-preview]");
  if (await preview.isVisible().catch(() => false)) {
    await preview.getByRole("button", { name: /^Close$/i }).click();
    await preview.waitFor({ state: "hidden", timeout: 10_000 });
  }
  // Wait out in-flight mutations so itinerary controls are enabled.
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout: 30_000 })
    .catch(() => undefined);
  const details = workspace.locator("[data-proposal-itinerary]");
  await details.waitFor({ timeout: 15_000 });
  if (!(await details.evaluate((node) => (node as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
  const addButton = details.getByRole("button", { name: /^Add itinerary entry$/i });
  await expect(addButton).toBeEnabled({ timeout: 30_000 });
  await addButton.click();
  const form = details.locator("[data-itinerary-form]").first();
  await form.waitFor({ timeout: 10_000 });
  await form.locator('input[name="title"]').fill(entry.title);
  await form.locator('select[name="kind"]').selectOption("NON_BILLABLE");
  await form.locator('input[name="durationMinutes"]').fill(entry.durationMinutes);
  if (entry.startOffsetMinutes !== undefined) {
    const offset = form.locator('input[name="startOffsetMinutes"]');
    if (await offset.count()) {
      await offset.fill(entry.startOffsetMinutes);
    }
  }
  await form.locator('button[type="submit"]').click();
  await expect(details.locator("[data-itinerary-entry]", { hasText: entry.title }).first()).toBeVisible({
    timeout: 20_000,
  });
}

export async function checkAvailabilityViaUi(page: Page) {
  const workspace = page.locator("[data-proposal-workspace]");
  const panel = workspace.locator("[data-proposal-availability-panel]");
  await panel.waitFor({ timeout: 15_000 });
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout: 30_000 })
    .catch(() => undefined);
  const button = panel.getByRole("button", { name: /^Check availability$/i });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const before = (await panel.getAttribute("data-availability-status")) ?? "UNCHECKED";
  await button.click();
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "visible", timeout: 5_000 })
    .catch(() => undefined);
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout: 45_000 })
    .catch(() => undefined);
  try {
    await page.waitForFunction(
      () => {
        const status = document
          .querySelector("[data-proposal-availability-panel]")
          ?.getAttribute("data-availability-status");
        return Boolean(status) && status !== "UNCHECKED" && status !== "STALE";
      },
      undefined,
      { timeout: 45_000 },
    );
  } catch {
    const status = (await panel.getAttribute("data-availability-status")) ?? "UNCHECKED";
    const saveState = await page.locator("[data-proposal-save-state]").getAttribute("data-proposal-save-state");
    throw new Error(
      `Availability check did not complete (status=${status}, saveState=${saveState}, before=${before})`,
    );
  }
  return (await panel.getAttribute("data-availability-status")) ?? "UNCHECKED";
}
