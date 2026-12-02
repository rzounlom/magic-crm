/**
 * Read authoritative proposal draft totals for E2E assertions. DEV database only.
 * Args: organizationId inquiryId
 */
import { config } from "dotenv";

config({ path: ".env", quiet: true });
config({ path: ".env.local", override: true, quiet: true });

import { Prisma } from "../src/generated/prisma/client";
import { createPrismaClient } from "../src/lib/db/create-client";
import { PROPOSAL_REVISION_STATUSES } from "../src/types/proposal";

import { assertDevelopmentFixtureDatabase } from "./lib/guard-dev-database";

async function main() {
  const [organizationId, inquiryId] = process.argv.slice(2);
  if (!organizationId || !inquiryId) {
    throw new Error("Usage: e2e-read-proposal-cents.ts <organizationId> <inquiryId>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  assertDevelopmentFixtureDatabase({
    DATABASE_URL: databaseUrl,
    DIRECT_URL: process.env.DIRECT_URL,
  });
  const db = createPrismaClient(databaseUrl);
  try {
    const set = await db.proposalSet.findFirst({
      where: { organizationId, inquiryId },
      include: {
        options: {
          where: { archivedAt: null },
          orderBy: { displayOrder: "asc" },
          include: {
            revisions: {
              where: { status: PROPOSAL_REVISION_STATUSES.DRAFT },
              orderBy: { revisionNumber: "desc" },
              take: 1,
              include: {
                lineItems: { orderBy: { sortOrder: "asc" } },
                itineraryEntries: { orderBy: { sortOrder: "asc" } },
              },
            },
          },
        },
      },
    });
    if (!set) {
      console.log("null");
      return;
    }
    const options = set.options.map((option) => {
      const revision = option.revisions[0] ?? null;
      return {
        optionId: option.id,
        title: option.title,
        revisionId: revision?.id ?? null,
        version: revision?.version ?? null,
        totalCents: revision?.totalCents ?? null,
        subtotalCents: revision?.subtotalCents ?? null,
        depositPercentSnapshot: revision?.depositPercentSnapshot ?? null,
        depositPreviewCents: revision?.depositPreviewCents ?? null,
        lineNames: revision?.lineItems.map((line) => line.name) ?? [],
        lineOrigins: revision?.lineItems.map((line) => line.origin) ?? [],
        lineSortOrders: revision?.lineItems.map((line) => line.sortOrder) ?? [],
        unitPriceCents: revision?.lineItems.map((line) => line.unitPriceCents) ?? [],
        itineraryTitles: revision?.itineraryEntries.map((entry) => entry.title) ?? [],
        availabilityStatus: revision?.availabilityStatus ?? null,
      };
    });
    const approvedRevisionCount = await db.proposalRevision.count({
      where: {
        organizationId,
        proposalOptionId: { in: set.options.map((option) => option.id) },
        approvalSnapshot: { not: Prisma.DbNull },
      },
    });
    const reservationCount = await db.resourceReservation.count({
      where: { organizationId, inquiryId },
    });
    console.log(
      JSON.stringify({
        approvedRevisionCount,
        reservationCount,
        proposalSetId: set.id,
        recommendedOptionId: set.recommendedOptionId,
        optionCount: options.length,
        options,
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
