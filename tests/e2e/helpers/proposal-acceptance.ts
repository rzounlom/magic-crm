import { execFileSync } from "node:child_process";
import path from "node:path";

import type { Page } from "@playwright/test";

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
  }>;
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
  if (await workspace.locator("[data-proposal-option-selector]").count()) {
    return;
  }
  const titleInput = workspace.locator('input[name="title"]').first();
  await titleInput.waitFor({ timeout: 10_000 });
  await titleInput.fill(title);
  await workspace.getByRole("button", { name: /^New proposal$/i }).click();
  await workspace.locator("[data-proposal-option-selector]").waitFor({ timeout: 20_000 });
}

export async function addFirstCatalogItem(page: Page) {
  const workspace = page.locator("[data-proposal-workspace]");
  await workspace.getByRole("button", { name: /Add from catalog/i }).click();
  const picker = page.locator("[data-proposal-catalog-picker]");
  await picker.waitFor({ timeout: 10_000 });
  const addButtons = picker.getByRole("button", { name: /^Add$/i });
  await addButtons.first().waitFor({ timeout: 15_000 });
  await addButtons.first().click();
  await workspace.locator("[data-proposal-line]").first().waitFor({ timeout: 20_000 });
  if (await picker.isVisible().catch(() => false)) {
    await picker.getByRole("button", { name: /Close catalog|Close/i }).click();
  }
  await expectPickerClosed(page);
}

async function expectPickerClosed(page: Page) {
  await page.locator("[data-proposal-catalog-picker]").waitFor({ state: "hidden", timeout: 10_000 }).catch(async () => {
    await page.keyboard.press("Escape");
  });
}
