import { execFileSync } from "node:child_process";
import path from "node:path";

export type StoredQuoteCents = {
  planId: string;
  estimatedTotalCents: number | null;
  unitPriceCents: number | null;
  quantity: number | null;
  guestCount: number | null;
  lineCount: number;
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

export function readStoredUnitCents(options: {
  organizationId: string;
  inquiryId: string;
  lineIndex?: number;
}): StoredQuoteCents | null {
  const raw = runTsx("scripts/e2e-read-quote-cents.ts", [
    options.organizationId,
    options.inquiryId,
    String(options.lineIndex ?? 0),
  ]);
  if (!raw || raw === "null") return null;
  return JSON.parse(raw) as StoredQuoteCents;
}

export function resetStoredUnitCents(options: {
  organizationId: string;
  inquiryId: string;
  unitPriceCents: number;
  lineIndex?: number;
}): { ok: boolean; reason?: string } {
  const raw = runTsx("scripts/e2e-reset-quote-unit-cents.ts", [
    options.organizationId,
    options.inquiryId,
    String(options.unitPriceCents),
    String(options.lineIndex ?? 0),
  ]);
  return JSON.parse(raw) as { ok: boolean; reason?: string };
}

export function waitForStoredUnitCents(
  options: {
    organizationId: string;
    inquiryId: string;
    unitPriceCents: number;
    lineIndex?: number;
  },
  timeoutMs = 15_000,
): StoredQuoteCents {
  const started = Date.now();
  let last: StoredQuoteCents | null = null;
  while (Date.now() - started < timeoutMs) {
    last = readStoredUnitCents(options);
    if (last?.unitPriceCents === options.unitPriceCents) return last;
    execFileSync("sleep", ["0.25"], { stdio: "ignore" });
  }
  throw new Error(
    `Timed out waiting for unitPriceCents=${options.unitPriceCents}; last=${JSON.stringify(last)}`,
  );
}

export function waitForStoredQuantity(
  options: {
    organizationId: string;
    inquiryId: string;
    quantity: number;
    lineIndex?: number;
  },
  timeoutMs = 20_000,
): StoredQuoteCents {
  const started = Date.now();
  let last: StoredQuoteCents | null = null;
  while (Date.now() - started < timeoutMs) {
    last = readStoredUnitCents(options);
    if (last?.quantity === options.quantity) return last;
    execFileSync("sleep", ["0.25"], { stdio: "ignore" });
  }
  throw new Error(`Timed out waiting for quantity=${options.quantity}; last=${JSON.stringify(last)}`);
}

export function probeEventSalesOverride(options: {
  organizationId: string;
  inquiryId: string;
  clerkUserId: string;
}): {
  rejected: boolean;
  code: string | null;
  beforeCents: number | null;
  afterCents: number | null;
  ok: boolean;
} {
  const raw = runTsx("scripts/e2e-probe-event-sales-override.ts", [
    options.organizationId,
    options.inquiryId,
    options.clerkUserId,
  ]);
  return JSON.parse(raw) as {
    rejected: boolean;
    code: string | null;
    beforeCents: number | null;
    afterCents: number | null;
    ok: boolean;
  };
}
