/**
 * Phase 13G — Create a fresh WP inquiry for proposal-checkout E2E on the synthetic org.
 *
 * Also ensures one synthetic catalog product that needs a bowling lane, so the approved
 * alternative has scheduled resources (checkout refuses alternatives without them). The product
 * sorts after the 13C seeds so other suites' "first catalog item" is unchanged.
 *
 * Each run gets its own inquiry on a randomized future date so HOLD/BOOKED lanes from earlier
 * runs do not collide. Refuses Generations, the test-role database, and any non-DEV host.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { config } from "dotenv";

import { createMemoryRateLimiter } from "@/lib/ai/rate-limiter";
import { createPrismaClient } from "@/lib/db/create-client";
import { parseRuntimeEnv } from "@/lib/env/validation";
import { createPublicWpEventInquiry } from "@/server/services/inquiry-service";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES, PRODUCT_QUANTITY_RULES } from "@/types/catalog";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });

const DEV_HOST = "ep-bold-art-avjy5nt4";
const SYNTHETIC_SLUG = "magiccrm-test-center-b";
const GENERATIONS_ID = "mdutc2nkvpafezukeem8942v";
const LANE_PRODUCT_SLUG = "e2e-checkout-lane";
const LANE_PRODUCT_NAME = "E2E Checkout Lane";
const LANE_RESOURCE_TYPE_SLUG = "bowling-lane";
const ENHANCEMENT_PRODUCT_SLUG = "e2e-proposal-pizza";
const OUT = path.join("playwright", ".fixtures", "phase-13g-proposal-checkout-inquiry.json");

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
      include: { locations: { take: 1, orderBy: { createdAt: "asc" } } },
    });
    if (!org) throw new Error("Synthetic org not found.");
    if (org.id === GENERATIONS_ID) throw new Error("Refused: Generations org.");
    const locationId = org.locations[0]?.id ?? null;

    const laneType = await db.resourceType.findFirst({
      where: { organizationId: org.id, slug: LANE_RESOURCE_TYPE_SLUG },
      include: { _count: { select: { resources: true } } },
    });
    if (!laneType || laneType._count.resources === 0) {
      throw new Error("Synthetic org has no bowling-lane resources.");
    }
    const enhancement = await db.product.findFirst({
      where: { organizationId: org.id, slug: ENHANCEMENT_PRODUCT_SLUG, active: true },
      select: { id: true, name: true },
    });
    if (!enhancement) {
      throw new Error("Enhancement product missing — run scripts/e2e-ensure-proposal-catalog.ts first.");
    }

    const category = await db.productCategory.upsert({
      where: { organizationId_slug: { organizationId: org.id, slug: "e2e-general" } },
      create: { organizationId: org.id, slug: "e2e-general", name: "General", sortOrder: 0 },
      update: {},
    });
    const existing = await db.product.findFirst({ where: { organizationId: org.id, slug: LANE_PRODUCT_SLUG } });
    const lane = existing
      ? await db.product.update({
          where: { id: existing.id },
          data: { active: true, name: LANE_PRODUCT_NAME, categoryId: category.id, locationId, durationMinutes: 60, sortOrder: 10 },
        })
      : await db.product.create({
          data: {
            organizationId: org.id,
            locationId,
            categoryId: category.id,
            slug: LANE_PRODUCT_SLUG,
            name: LANE_PRODUCT_NAME,
            kind: PRODUCT_KINDS.ADD_ON,
            audience: "ALL",
            durationMinutes: 60,
            active: true,
            sortOrder: 10,
            shortDescription: "Synthetic lane for proposal checkout E2E",
          },
        });
    const price = await db.productPrice.findFirst({ where: { productId: lane.id } });
    if (!price) {
      await db.productPrice.create({
        data: {
          organizationId: org.id,
          productId: lane.id,
          strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
          amountCents: 9_000,
          unitLabel: "each",
        },
      });
    }
    const requirement = await db.productResourceRequirement.findFirst({
      where: { organizationId: org.id, productId: lane.id, resourceTypeId: laneType.id },
    });
    if (!requirement) {
      await db.productResourceRequirement.create({
        data: {
          organizationId: org.id,
          productId: lane.id,
          resourceTypeId: laneType.id,
          quantityRule: PRODUCT_QUANTITY_RULES.FIXED,
          quantity: 1,
          durationMinutes: 60,
        },
      });
    }

    const runId = crypto.randomUUID();
    const eventDate = futureDate(60 + Math.floor(Math.random() * 120));
    const created = await createPublicWpEventInquiry(
      db,
      {
        organizationSlug: SYNTHETIC_SLUG,
        rateLimitKey: `phase13g-proposal-checkout:${runId}`,
        firstName: "Phase13G",
        lastName: "Checkout",
        company: "MagicCRM QA",
        phone: "5555550199",
        email: `phase13g-checkout+${runId.slice(0, 8)}@example.com`,
        eventType: "Corporate or Team Event",
        dates: [eventDate],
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
        description: "Phase 13G proposal-checkout E2E inquiry (isolated fixture).",
        comments: null,
        referral: "Phase13GProposalCheckout",
        submissionId: `phase13g_proposal_checkout_${runId}`,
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
      eventDate,
      laneProductName: LANE_PRODUCT_NAME,
      enhancementProductName: enhancement.name,
      note: "Fresh per-run proposal-checkout fixture on the synthetic org.",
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
