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

export type ProposalCommsInquiryFixture = {
  organizationId: string;
  organizationSlug: string;
  inquiryId: string;
  inquiryPath: string;
};

/** Fresh synthetic-org inquiry per run (Phase 13F). Returns a skip reason when unavailable. */
export function ensureProposalCommsInquiry():
  | { ok: true; fixture: ProposalCommsInquiryFixture }
  | { ok: false; reason: string } {
  try {
    const raw = runTsx("scripts/e2e-ensure-proposal-comms-inquiry.ts", []);
    const line = raw.split("\n").reverse().find((row) => row.trim().startsWith("{"));
    const parsed = line ? (JSON.parse(line) as { ok?: boolean } & Partial<ProposalCommsInquiryFixture>) : null;
    if (
      !parsed?.ok ||
      parsed.organizationSlug !== "magiccrm-test-center-b" ||
      !parsed.organizationId ||
      !parsed.inquiryId ||
      !parsed.inquiryPath
    ) {
      return { ok: false, reason: "Proposal-communications fixture script did not return a synthetic inquiry." };
    }
    return {
      ok: true,
      fixture: {
        organizationId: parsed.organizationId,
        organizationSlug: parsed.organizationSlug,
        inquiryId: parsed.inquiryId,
        inquiryPath: parsed.inquiryPath,
      },
    };
  } catch (error) {
    return {
      ok: false,
      reason: `Proposal-communications fixture unavailable: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}`,
    };
  }
}

export type ProposalDeliveryDbSnapshot = {
  manifests: Array<{
    id: string;
    status: string;
    hasAccessToken: boolean;
    supersededByManifestId: string | null;
    supersedesManifestId: string | null;
    communicationEventId: string | null;
  }>;
  events: Array<{
    id: string;
    kind: string;
    status: string;
    provider: string | null;
    providerMessageIdPrefix: string | null;
  }>;
  requests: Array<{ id: string; manifestId: string; kind: string; status: string }>;
  reservationCount: number;
};

export function readProposalDelivery(options: {
  organizationId: string;
  inquiryId: string;
}): ProposalDeliveryDbSnapshot {
  const raw = runTsx("scripts/e2e-read-proposal-delivery.ts", [options.organizationId, options.inquiryId]);
  return JSON.parse(raw) as ProposalDeliveryDbSnapshot;
}

async function waitForSaveIdle(page: Page, timeout = 30_000) {
  await page
    .locator('[data-proposal-save-state="saving"]')
    .waitFor({ state: "hidden", timeout })
    .catch(() => undefined);
}

/**
 * Clear readiness for the selected alternative and approve it internally.
 * Throws with the outstanding readiness items when approval cannot be reached.
 */
export async function approveSelectedAlternative(page: Page) {
  const workspace = page.locator("[data-proposal-workspace]");
  const panel = workspace.locator("[data-proposal-approval-panel]");
  await panel.waitFor({ timeout: 20_000 });
  await checkAvailabilityViaUi(page);
  await waitForSaveIdle(page);

  const recalc = panel.getByRole("button", { name: /^Recalculate totals$/i });
  if (await recalc.isVisible().catch(() => false)) {
    await recalc.click();
    await waitForSaveIdle(page, 45_000);
  }
  const refresh = panel.getByRole("button", { name: /^Refresh checklist$/i });
  if (await refresh.isVisible().catch(() => false)) {
    await refresh.click();
  }
  await panel.locator("[data-readiness-item]").first().waitFor({ timeout: 20_000 });
  const advisory = panel.getByLabel(/Treat unmapped resource needs as advisory/i);
  if (await advisory.isVisible().catch(() => false)) {
    await advisory.check();
  }

  const approve = panel.getByRole("button", { name: /^Approve internally$/i });
  try {
    await expect(approve).toBeEnabled({ timeout: 20_000 });
  } catch {
    const blockers = await panel.locator('[data-readiness-item][data-ok="false"]').allInnerTexts();
    throw new Error(`Approval blocked by readiness: ${blockers.join(" | ") || "unknown"}`);
  }
  await approve.click();
  await expect(panel.locator("[data-proposal-approved]")).toBeVisible({ timeout: 30_000 });
  await waitForSaveIdle(page);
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

/**
 * `E2E_EXPECT_PROPOSAL_WORKSPACE=off` declares that the server under test has the proposal
 * workspace capability disabled for the E2E organization (a dark production build). Any other
 * value expects it enabled. The expectation is explicit so that a hidden tab can never be
 * mistaken for a passing skip.
 */
export function isProposalWorkspaceExpectedOff(): boolean {
  return process.env.E2E_EXPECT_PROPOSAL_WORKSPACE === "off";
}

export const PROPOSAL_WORKSPACE_OFF_SKIP =
  "E2E_EXPECT_PROPOSAL_WORKSPACE=off: the workspace is disabled on this server; the dark assertions in this spec cover it.";

/**
 * Disabled workspace: the inquiry renders without a Proposals tab or workspace element, and
 * (when an inquiry id is given) the internal customer preview returns 404 without rendering.
 */
export async function expectProposalWorkspaceDark(
  page: Page,
  baseURL: string,
  options: { inquiryPath: string; inquiryId?: string },
) {
  await switchToTestCenterB(page, baseURL);
  await page.goto(`${baseURL}${options.inquiryPath}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  const tabs = page.getByRole("tablist");
  await expect(tabs.getByRole("tab", { name: /^Overview$/i })).toBeVisible({ timeout: 30_000 });
  await expect(tabs.getByRole("tab", { name: /^Proposals$/i })).toHaveCount(0);
  await expect(page.locator("[data-proposal-workspace]")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/This page couldn.?t load|A server error occurred/i);

  if (options.inquiryId) {
    const preview = await page.goto(`${baseURL}/proposal-preview/${options.inquiryId}`, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    expect(preview?.status()).toBe(404);
    await expect(page.locator("[data-customer-proposal-experience]")).toHaveCount(0);
  }
}

export async function openProposalWorkspace(
  page: Page,
  baseURL: string,
  inquiryPath: string,
) {
  if (isProposalWorkspaceExpectedOff()) {
    throw new Error(
      "openProposalWorkspace called with E2E_EXPECT_PROPOSAL_WORKSPACE=off. Use expectProposalWorkspaceDark instead.",
    );
  }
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
  throw new Error(
    `openProposalWorkspace failed: the Proposals workspace did not open. If the server has the workspace capability disabled (dark build), run with E2E_EXPECT_PROPOSAL_WORKSPACE=off. Last error: ${lastError?.message ?? "unknown"}`,
  );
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
