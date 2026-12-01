/**
 * Direct unauthorized mutation probes for proposal E2E. DEV database only.
 * Args: organizationId inquiryId clerkUserId mode
 * mode: adhoc | override
 */
import { config } from "dotenv";

config({ path: ".env", quiet: true });
config({ path: ".env.local", override: true, quiet: true });

import { createPrismaClient } from "../src/lib/db/create-client";
import { isAuthorizationError, isProposalError } from "../src/server/errors";
import { resolveRequestContext } from "../src/server/request-context";
import {
  addAdhocLineItem,
  ensureProposalSetForInquiry,
  getProposalSet,
  overrideCatalogLineUnitPrice,
} from "../src/server/services/proposal";
import { PROPOSAL_REVISION_STATUSES } from "../src/types/proposal";

async function main() {
  const [organizationId, inquiryId, clerkUserId, mode] = process.argv.slice(2);
  if (!organizationId || !inquiryId || !clerkUserId || !mode) {
    throw new Error(
      "Usage: e2e-probe-proposal-auth.ts <organizationId> <inquiryId> <clerkUserId> <adhoc|override>",
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  const db = createPrismaClient(databaseUrl);
  try {
    const org = await db.organization.findFirstOrThrow({
      where: { id: organizationId },
      select: { clerkOrganizationId: true },
    });
    const ctx = await resolveRequestContext(
      {
        clerkUserId,
        clerkOrganizationId: org.clerkOrganizationId,
      },
      db,
    );
    const set = await ensureProposalSetForInquiry(ctx, db, { inquiryId }).catch(async () => {
      // Event Sales can manage; if ensure fails for other reasons rethrow.
      return getProposalSet(ctx, db, { inquiryId });
    });
    const loaded = await getProposalSet(ctx, db, { proposalSetId: set.id });
    const draft = loaded.options
      .flatMap((option) => option.revisions)
      .find((revision) => revision.status === PROPOSAL_REVISION_STATUSES.DRAFT);
    if (!draft) {
      console.log(JSON.stringify({ ok: false, reason: "no_draft" }));
      return;
    }

    try {
      if (mode === "adhoc") {
        await addAdhocLineItem(ctx, db, {
          revisionId: draft.id,
          name: "E2E unauthorized custom",
          quantity: 1,
          unitPriceCents: 100,
          reason: "probe",
          expectedVersion: draft.version,
        });
        console.log(JSON.stringify({ ok: false, rejected: false, code: null }));
        return;
      }
      const line = draft.lineItems[0];
      if (!line) {
        console.log(JSON.stringify({ ok: false, reason: "no_line" }));
        return;
      }
      await overrideCatalogLineUnitPrice(ctx, db, {
        lineItemId: line.id,
        unitPriceCents: 1,
        reason: "probe",
        expectedVersion: draft.version,
      });
      console.log(JSON.stringify({ ok: false, rejected: false, code: null }));
    } catch (error) {
      const code = isProposalError(error)
        ? error.code
        : isAuthorizationError(error)
          ? error.code
          : "UNKNOWN";
      console.log(JSON.stringify({ ok: true, rejected: true, code }));
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
