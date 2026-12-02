import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

import { config as loadEnv } from "dotenv";
import { Client } from "pg";

import { isProtectedProductionEndpoint } from "@/lib/env/database-environment";

const execFileAsync = promisify(execFile);

loadEnv({ quiet: true });
loadEnv({ path: ".env.local", override: true, quiet: true });
loadEnv({ path: ".env.e2e", override: true, quiet: true });

export type StoredQuoteCents = {
  planId: string;
  estimatedTotalCents: number | null;
  unitPriceCents: number | null;
  quantity: number | null;
  guestCount: number | null;
  lineCount: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is required for quote DB helpers.");
  }
  const host = new URL(url).hostname;
  if (isProtectedProductionEndpoint(host)) {
    throw new Error(`Refused: quote DB helper cannot use Production host ${host}.`);
  }
  if (process.env.MAGICCRM_DATABASE_ROLE === "test") {
    throw new Error("Refused: quote DB helpers target the browser DEV database, not MAGICCRM_DATABASE_ROLE=test.");
  }
  return url;
}

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

type DraftRow = {
  id: string;
  estimatedTotalCents: number | null;
  guestCount: number | null;
  payload: {
    lineItems?: Array<{ unitPriceCents?: number; quantity?: number }>;
    guestCount?: number;
  } | null;
};

async function loadDraft(
  client: Client,
  organizationId: string,
  inquiryId: string,
): Promise<DraftRow | null> {
  const result = await client.query<DraftRow>(
    `SELECT id, "estimatedTotalCents", "guestCount", payload
     FROM event_plan_recommendations
     WHERE "organizationId" = $1 AND "inquiryId" = $2 AND kind = 'AGENT_WORKING'
     ORDER BY "updatedAt" DESC
     LIMIT 1`,
    [organizationId, inquiryId],
  );
  return result.rows[0] ?? null;
}

function toStored(draft: DraftRow, lineIndex: number): StoredQuoteCents {
  const payload = draft.payload && typeof draft.payload === "object" ? draft.payload : {};
  const lines = Array.isArray(payload.lineItems) ? payload.lineItems : [];
  const line = lines[lineIndex];
  return {
    planId: draft.id,
    estimatedTotalCents: draft.estimatedTotalCents,
    unitPriceCents: typeof line?.unitPriceCents === "number" ? line.unitPriceCents : null,
    quantity: typeof line?.quantity === "number" ? line.quantity : null,
    guestCount:
      typeof payload.guestCount === "number" ? payload.guestCount : draft.guestCount,
    lineCount: lines.length,
  };
}

export async function readStoredUnitCents(options: {
  organizationId: string;
  inquiryId: string;
  lineIndex?: number;
}): Promise<StoredQuoteCents | null> {
  const lineIndex = options.lineIndex ?? 0;
  return withClient(async (client) => {
    const draft = await loadDraft(client, options.organizationId, options.inquiryId);
    return draft ? toStored(draft, lineIndex) : null;
  });
}

export async function resetStoredUnitCents(options: {
  organizationId: string;
  inquiryId: string;
  unitPriceCents: number;
  lineIndex?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const lineIndex = options.lineIndex ?? 0;
  return withClient(async (client) => {
    const draft = await loadDraft(client, options.organizationId, options.inquiryId);
    if (!draft) return { ok: false, reason: "no_draft" };
    const payload =
      draft.payload && typeof draft.payload === "object"
        ? { ...draft.payload }
        : { lineItems: [] as Array<Record<string, unknown>> };
    const lines = Array.isArray(payload.lineItems) ? [...payload.lineItems] : [];
    if (!lines[lineIndex]) {
      return { ok: false, reason: "missing_line" };
    }
    lines[lineIndex] = { ...lines[lineIndex], unitPriceCents: options.unitPriceCents };
    payload.lineItems = lines;
    await client.query(
      `UPDATE event_plan_recommendations
       SET payload = $1::jsonb, "updatedAt" = NOW()
       WHERE id = $2`,
      [JSON.stringify(payload), draft.id],
    );
    return { ok: true };
  });
}

export async function waitForStoredUnitCents(
  options: {
    organizationId: string;
    inquiryId: string;
    unitPriceCents: number;
    lineIndex?: number;
  },
  timeoutMs = 20_000,
): Promise<StoredQuoteCents> {
  const started = Date.now();
  let last: StoredQuoteCents | null = null;
  while (Date.now() - started < timeoutMs) {
    last = await readStoredUnitCents(options);
    if (last?.unitPriceCents === options.unitPriceCents) return last;
    await sleep(200);
  }
  throw new Error(
    `Timed out waiting for unitPriceCents=${options.unitPriceCents}; last=${JSON.stringify(last)}`,
  );
}

export async function waitForStoredQuantity(
  options: {
    organizationId: string;
    inquiryId: string;
    quantity: number;
    lineIndex?: number;
  },
  timeoutMs = 20_000,
): Promise<StoredQuoteCents> {
  const started = Date.now();
  let last: StoredQuoteCents | null = null;
  while (Date.now() - started < timeoutMs) {
    last = await readStoredUnitCents(options);
    if (last?.quantity === options.quantity) return last;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for quantity=${options.quantity}; last=${JSON.stringify(last)}`);
}

export async function probeEventSalesOverride(options: {
  organizationId: string;
  inquiryId: string;
  clerkUserId: string;
}): Promise<{
  rejected: boolean;
  code: string | null;
  beforeCents: number | null;
  afterCents: number | null;
  ok: boolean;
}> {
  const script = path.join(process.cwd(), "scripts/e2e-probe-event-sales-override.ts");
  const { stdout } = await execFileAsync(
    "corepack",
    [
      "pnpm",
      "exec",
      "tsx",
      "--tsconfig",
      "tsconfig.json",
      script,
      options.organizationId,
      options.inquiryId,
      options.clerkUserId,
    ],
    {
      encoding: "utf8",
      env: process.env,
      cwd: process.cwd(),
      maxBuffer: 2 * 1024 * 1024,
    },
  );
  return JSON.parse(stdout.trim()) as {
    rejected: boolean;
    code: string | null;
    beforeCents: number | null;
    afterCents: number | null;
    ok: boolean;
  };
}
