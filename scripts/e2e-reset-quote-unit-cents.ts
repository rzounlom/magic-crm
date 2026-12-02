/**
 * Resets working-draft line unitPriceCents for quote E2E isolation.
 * Usage: tsx scripts/e2e-reset-quote-unit-cents.ts <organizationId> <inquiryId> <unitPriceCents> [lineIndex]
 */
import { config } from "dotenv";

import { createPrismaClient } from "@/lib/db/create-client";
import { parseRuntimeEnv } from "@/lib/env/validation";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });
config({ path: ".env.e2e", override: true, quiet: true });

async function main() {
  const organizationId = process.argv[2];
  const inquiryId = process.argv[3];
  const unitPriceCents = Number(process.argv[4]);
  const lineIndex = Number(process.argv[5] ?? "0");
  if (!organizationId || !inquiryId || !Number.isInteger(unitPriceCents) || unitPriceCents < 0) {
    throw new Error(
      "Usage: e2e-reset-quote-unit-cents <organizationId> <inquiryId> <unitPriceCents> [lineIndex]",
    );
  }

  const env = parseRuntimeEnv(process.env);
  const db = createPrismaClient(env.DATABASE_URL);
  try {
    const draft = await db.eventPlanRecommendation.findFirst({
      where: { organizationId, inquiryId, kind: "AGENT_WORKING" },
      orderBy: { updatedAt: "desc" },
    });
    if (!draft) {
      console.log(JSON.stringify({ ok: false, reason: "no_draft" }));
      return;
    }
    const payload =
      draft.payload && typeof draft.payload === "object"
        ? ({ ...(draft.payload as Record<string, unknown>) } as {
            lineItems?: Array<Record<string, unknown>>;
          })
        : { lineItems: [] as Array<Record<string, unknown>> };
    const lines = Array.isArray(payload.lineItems) ? [...payload.lineItems] : [];
    if (!lines[lineIndex]) {
      console.log(JSON.stringify({ ok: false, reason: "missing_line", lineCount: lines.length }));
      return;
    }
    const previous = lines[lineIndex]?.unitPriceCents ?? null;
    lines[lineIndex] = { ...lines[lineIndex], unitPriceCents };
    payload.lineItems = lines;
    await db.eventPlanRecommendation.update({
      where: { id: draft.id },
      data: { payload: payload as object },
    });
    console.log(
      JSON.stringify({
        ok: true,
        planId: draft.id,
        lineIndex,
        previousUnitPriceCents: previous,
        unitPriceCents,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
