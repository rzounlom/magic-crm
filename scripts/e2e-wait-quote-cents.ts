/**
 * Poll stored draft unitPriceCents / quantity in-process (one Prisma client).
 * Usage:
 *   tsx scripts/e2e-wait-quote-cents.ts unit <organizationId> <inquiryId> <unitPriceCents> [lineIndex] [timeoutMs]
 *   tsx scripts/e2e-wait-quote-cents.ts qty <organizationId> <inquiryId> <quantity> [lineIndex] [timeoutMs]
 */
import { config } from "dotenv";

import { createPrismaClient } from "@/lib/db/create-client";
import { parseRuntimeEnv } from "@/lib/env/validation";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });
config({ path: ".env.e2e", override: true, quiet: true });

type Stored = {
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

async function readOnce(
  db: ReturnType<typeof createPrismaClient>,
  organizationId: string,
  inquiryId: string,
  lineIndex: number,
): Promise<Stored | null> {
  const draft = await db.eventPlanRecommendation.findFirst({
    where: { organizationId, inquiryId, kind: "AGENT_WORKING" },
    orderBy: { updatedAt: "desc" },
    select: { id: true, estimatedTotalCents: true, payload: true },
  });
  if (!draft) return null;
  const payload =
    draft.payload && typeof draft.payload === "object"
      ? (draft.payload as {
          lineItems?: Array<{ unitPriceCents?: number; quantity?: number }>;
          guestCount?: number;
        })
      : {};
  const lines = Array.isArray(payload.lineItems) ? payload.lineItems : [];
  const line = lines[lineIndex];
  return {
    planId: draft.id,
    estimatedTotalCents: draft.estimatedTotalCents,
    unitPriceCents: typeof line?.unitPriceCents === "number" ? line.unitPriceCents : null,
    quantity: typeof line?.quantity === "number" ? line.quantity : null,
    guestCount: typeof payload.guestCount === "number" ? payload.guestCount : null,
    lineCount: lines.length,
  };
}

async function main() {
  const mode = process.argv[2];
  const organizationId = process.argv[3];
  const inquiryId = process.argv[4];
  const expected = Number(process.argv[5]);
  const lineIndex = Number(process.argv[6] ?? "0");
  const timeoutMs = Number(process.argv[7] ?? "20000");
  if (
    (mode !== "unit" && mode !== "qty") ||
    !organizationId ||
    !inquiryId ||
    !Number.isInteger(expected)
  ) {
    throw new Error(
      "Usage: e2e-wait-quote-cents <unit|qty> <organizationId> <inquiryId> <expected> [lineIndex] [timeoutMs]",
    );
  }

  const env = parseRuntimeEnv(process.env);
  const db = createPrismaClient(env.DATABASE_URL);
  const started = Date.now();
  let last: Stored | null = null;
  try {
    while (Date.now() - started < timeoutMs) {
      last = await readOnce(db, organizationId, inquiryId, lineIndex);
      if (mode === "unit" && last?.unitPriceCents === expected) {
        console.log(JSON.stringify(last));
        return;
      }
      if (mode === "qty" && last?.quantity === expected) {
        console.log(JSON.stringify(last));
        return;
      }
      await sleep(250);
    }
  } finally {
    await db.$disconnect();
  }
  throw new Error(
    `Timed out waiting for ${mode}=${expected}; last=${JSON.stringify(last)}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
