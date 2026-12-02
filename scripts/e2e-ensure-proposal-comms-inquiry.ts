/**
 * Phase 13F — Create a fresh WP inquiry for proposal-communications E2E.
 * Each run gets its own inquiry so delivery manifests and customer requests never leak
 * between suites. Refuses Generations, the test-role database, and any non-DEV host.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { config } from "dotenv";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { createPrismaClient } from "@/lib/db/create-client";
import { parseRuntimeEnv } from "@/lib/env/validation";
import { createPublicWpEventInquiry } from "@/server/services/inquiry-service";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });

const DEV_HOST = "ep-bold-art-avjy5nt4";
const SYNTHETIC_SLUG = "magiccrm-test-center-b";
const GENERATIONS_ID = "mdutc2nkvpafezukeem8942v";
const OUT = path.join("playwright", ".fixtures", "phase-13f-proposal-comms-inquiry.json");

function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

async function main() {
  if (process.env.MAGICCRM_DATABASE_ROLE === "test") {
    throw new Error("Refused: MAGICCRM_DATABASE_ROLE=test.");
  }
  const env = parseRuntimeEnv(process.env);
  const host = new URL(env.DATABASE_URL).hostname;
  if (!host.includes(DEV_HOST)) {
    throw new Error(`Refused: unexpected host ${host}`);
  }
  const db = createPrismaClient(env.DATABASE_URL);
  try {
    const org = await db.organization.findFirst({
      where: { slug: SYNTHETIC_SLUG },
      select: { id: true },
    });
    if (!org) throw new Error("Synthetic org not found.");
    if (org.id === GENERATIONS_ID) throw new Error("Refused: Generations org.");

    const runId = crypto.randomUUID();
    const created = await createPublicWpEventInquiry(
      db,
      {
        organizationSlug: SYNTHETIC_SLUG,
        rateLimitKey: `phase13f-proposal-comms:${runId}`,
        firstName: "Phase13F",
        lastName: "Comms",
        company: "MagicCRM QA",
        phone: "5555550198",
        email: `phase13f-comms+${runId.slice(0, 8)}@example.com`,
        eventType: "Corporate or Team Event",
        dates: [futureDate(45)],
        time: "15:00",
        adults: 12,
        children: 0,
        duration: "2 hours",
        attractions: {
          bowling: "yes",
          axe: "no",
          laser: "no",
          golf: "no",
          climbing: "no",
          arcade: "no",
        },
        food: "no",
        privateRoom: "no",
        craft: "no",
        hasBudget: "no",
        description: "Phase 13F proposal-communications E2E inquiry (isolated fixture).",
        comments: null,
        referral: "Phase13FProposalComms",
        submissionId: `phase13f_proposal_comms_${runId}`,
      },
      createMemoryRateLimiter(),
    );
    if (created.organizationSlug !== SYNTHETIC_SLUG) {
      throw new Error("Created inquiry org mismatch — abort.");
    }

    mkdirSync(path.dirname(OUT), { recursive: true });
    const payload = {
      createdAt: new Date().toISOString(),
      organizationId: org.id,
      organizationSlug: created.organizationSlug,
      inquiryId: created.inquiryId,
      inquiryPath: `/app/inquiries/${created.inquiryId}`,
      privateCalculationStatus: created.privateCalculationStatus,
      note: "Fresh per-run proposal-communications fixture on the synthetic org.",
    };
    writeFileSync(OUT, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    console.log(JSON.stringify({ ok: true, ...payload }));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
