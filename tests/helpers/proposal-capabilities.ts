import type { PrismaClient } from "@/generated/prisma/client";
import type { ProposalCapability } from "@/types/proposal-capabilities";

import { assertTestDatabaseClient } from "./test-database";

/**
 * Explicitly enable Phase 13 capabilities for a fixture organization. Capabilities default
 * off for every tenant, so proposal suites must opt in. Live payment stays off regardless.
 */
export async function enableProposalCapabilities(
  database: PrismaClient,
  organizationId: string,
  capabilities: Partial<Record<Exclude<ProposalCapability, "livePayment">, boolean>> = {
    employeeProposalWorkspace: true,
    customerProposalDelivery: true,
    customerProposalAccess: true,
    customerCheckout: true,
  },
): Promise<void> {
  assertTestDatabaseClient(database);
  await database.organizationCapabilitySettings.upsert({
    where: { organizationId },
    create: { organizationId, ...capabilities },
    update: capabilities,
  });
}
