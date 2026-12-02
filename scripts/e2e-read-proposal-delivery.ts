/**
 * Read proposal delivery state for Phase 13F E2E assertions. DEV database only.
 * Never prints access token hashes or raw message bodies.
 * Args: organizationId inquiryId
 */
import { config } from "dotenv";

config({ path: ".env", quiet: true });
config({ path: ".env.local", override: true, quiet: true });

import { createPrismaClient } from "../src/lib/db/create-client";
import { PROPOSAL_COMMUNICATION_KINDS } from "../src/types/communications";
import { assertDevelopmentFixtureDatabase } from "./lib/guard-dev-database";

function readProvider(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const value = (payload as Record<string, unknown>).emailProvider;
  return typeof value === "string" ? value : null;
}

async function main() {
  const [organizationId, inquiryId] = process.argv.slice(2);
  if (!organizationId || !inquiryId) {
    throw new Error("Usage: e2e-read-proposal-delivery.ts <organizationId> <inquiryId>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Refused: DATABASE_URL is required.");
  }
  assertDevelopmentFixtureDatabase({ DATABASE_URL: databaseUrl, DIRECT_URL: process.env.DIRECT_URL });
  const db = createPrismaClient(databaseUrl);
  try {
    const where = { organizationId, inquiryId };
    const [manifests, events, requests, reservations] = await Promise.all([
      db.proposalDeliveryManifest.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.communicationEvent.findMany({
        where: { ...where, kind: { in: [...PROPOSAL_COMMUNICATION_KINDS] } },
        orderBy: { createdAt: "asc" },
      }),
      db.proposalCustomerRequest.findMany({ where, orderBy: { createdAt: "asc" } }),
      db.resourceReservation.count({ where: { organizationId, inquiryId } }),
    ]);
    console.log(
      JSON.stringify({
        manifests: manifests.map((row) => ({
          id: row.id,
          status: row.status,
          hasAccessToken: row.accessTokenHash != null,
          supersededByManifestId: row.supersededByManifestId,
          supersedesManifestId: row.supersedesManifestId,
          communicationEventId: row.communicationEventId,
        })),
        events: events.map((row) => ({
          id: row.id,
          kind: row.kind,
          status: row.status,
          provider: readProvider(row.payload),
          providerMessageIdPrefix: row.providerMessageId?.split(":")[0] ?? null,
        })),
        requests: requests.map((row) => ({
          id: row.id,
          manifestId: row.manifestId,
          kind: row.kind,
          status: row.status,
        })),
        reservationCount: reservations,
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
