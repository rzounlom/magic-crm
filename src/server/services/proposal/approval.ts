import type { PrismaClient } from "@/generated/prisma/client";

import { ProposalError } from "@/server/errors";
import { requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { requireProposalWorkspace } from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import {
  isAvailabilityCurrent,
  loadRevisionOpsContext,
  toJsonValue,
} from "@/server/services/proposal/availability";
import { listRevisionEnhancements } from "@/server/services/proposal/optional-enhancements";
import { describeResourceRequirement } from "@/server/services/proposal/resources";
import {
  computeProposalTax,
  taxCentsForTotals,
  taxLinesFromRows,
  type ProposalTaxOutcome,
} from "@/server/services/proposal/tax";
import { PERMISSIONS } from "@/types/permissions";
import {
  PROPOSAL_AVAILABILITY_STATUSES,
  PROPOSAL_PRICING_SOURCES,
  PROPOSAL_REVISION_STATUSES,
  PROPOSAL_TAX_STATES,
} from "@/types/proposal";

type Db = PrismaClient;

export const APPROVAL_READINESS_KEYS = {
  EDITABLE: "editable",
  VERSION: "version",
  LINES: "lines",
  PRICING: "pricing",
  TAX: "tax",
  RESOURCES: "resources",
  AVAILABILITY: "availability",
} as const;

export type ApprovalReadinessKey =
  (typeof APPROVAL_READINESS_KEYS)[keyof typeof APPROVAL_READINESS_KEYS];

export type ApprovalReadinessItem = {
  key: ApprovalReadinessKey;
  label: string;
  ok: boolean;
  /** Plain-language explanation shown to staff. */
  detail: string;
};

export type ProposalApprovalReadiness = {
  revisionId: string;
  version: number;
  ready: boolean;
  items: ApprovalReadinessItem[];
  blockers: ApprovalReadinessItem[];
  /** True when unmapped resource needs were explicitly accepted as advisory. */
  advisoryResourcesAcknowledged: boolean;
};

export type ApprovalReadinessInput = {
  revisionId: string;
  /** When supplied, the checklist fails if the draft has changed since the caller loaded it. */
  expectedVersion?: number;
  /** Explicitly accept resource needs that cannot be mapped (e.g. custom items) as advisory. */
  acknowledgeAdvisoryResources?: boolean;
};

type ReadinessEvaluation = {
  readiness: ProposalApprovalReadiness;
  tax: ProposalTaxOutcome;
  context: Awaited<ReturnType<typeof loadRevisionOpsContext>>;
};

async function evaluateReadiness(
  database: Db,
  organizationId: string,
  input: ApprovalReadinessInput,
): Promise<ReadinessEvaluation> {
  const context = await loadRevisionOpsContext(database, organizationId, input.revisionId);
  const { revision, derived } = context;
  const acknowledged = input.acknowledgeAdvisoryResources === true;
  const items: ApprovalReadinessItem[] = [];

  items.push({
    key: APPROVAL_READINESS_KEYS.EDITABLE,
    label: "Draft revision",
    ok: revision.status === PROPOSAL_REVISION_STATUSES.DRAFT,
    detail:
      revision.status === PROPOSAL_REVISION_STATUSES.DRAFT
        ? "This revision is an editable draft."
        : `This revision is already ${revision.status.toLowerCase()}.`,
  });

  const versionOk = input.expectedVersion == null || input.expectedVersion === revision.version;
  items.push({
    key: APPROVAL_READINESS_KEYS.VERSION,
    label: "Latest version",
    ok: versionOk,
    detail: versionOk
      ? "You are looking at the latest saved draft."
      : "Someone changed this draft. Reload to see the latest version before approving.",
  });

  items.push({
    key: APPROVAL_READINESS_KEYS.LINES,
    label: "Priced lines",
    ok: revision.lineItems.length > 0,
    detail:
      revision.lineItems.length > 0
        ? `${revision.lineItems.length} line${revision.lineItems.length === 1 ? "" : "s"} on this proposal.`
        : "Add at least one priced line.",
  });

  const pricingIncomplete =
    revision.pricingSource === PROPOSAL_PRICING_SOURCES.INCOMPLETE ||
    revision.lineItems.some((line) => line.pricingSource === PROPOSAL_PRICING_SOURCES.INCOMPLETE);
  items.push({
    key: APPROVAL_READINESS_KEYS.PRICING,
    label: "Pricing complete",
    ok: !pricingIncomplete,
    detail: pricingIncomplete
      ? "One or more lines do not have an authoritative price."
      : "Every line has an authoritative price.",
  });

  const tax = await computeProposalTax(database, {
    organizationId,
    locationId: context.locationId,
    eventDate: context.eventDate,
    lines: taxLinesFromRows(revision.lineItems),
  });
  const appliedTax = taxCentsForTotals(tax);
  const taxStale = tax.state !== PROPOSAL_TAX_STATES.UNRESOLVED && appliedTax !== revision.taxCents;
  let taxDetail: string;
  let taxOk = true;
  if (tax.state === PROPOSAL_TAX_STATES.UNRESOLVED) {
    taxOk = false;
    taxDetail = "Tax is enabled but could not be calculated. Resolve the tax setup before approving.";
  } else if (taxStale) {
    taxOk = false;
    taxDetail = "Tax settings changed since the last edit. Recalculate totals before approving.";
  } else if (tax.state === PROPOSAL_TAX_STATES.DISABLED) {
    taxDetail = "Tax calculation is not enabled for this organization.";
  } else {
    taxDetail = tax.chargeable
      ? "Tax is calculated and included in the total."
      : "Tax was calculated but is not being collected, so it is not in the total.";
  }
  items.push({ key: APPROVAL_READINESS_KEYS.TAX, label: "Tax", ok: taxOk, detail: taxDetail });

  const resourcesOk = !derived.incomplete || acknowledged;
  items.push({
    key: APPROVAL_READINESS_KEYS.RESOURCES,
    label: "Resource needs",
    ok: resourcesOk,
    detail: derived.incomplete
      ? acknowledged
        ? "Some lines have no resource mapping. Staff accepted these as advisory."
        : `${derived.unmappedLines.length} line${derived.unmappedLines.length === 1 ? " has" : "s have"} no resource mapping. Map them or accept them as advisory.`
      : derived.requirements.length === 0
        ? "No finite resources are needed."
        : "Resource needs are mapped from the catalog.",
  });

  const needsAvailability = derived.requirements.length > 0;
  const availabilityCurrent = isAvailabilityCurrent({
    status: revision.availabilityStatus,
    storedFingerprint: revision.availabilityFingerprint,
    currentFingerprint: context.availabilityFingerprint,
  });
  let availabilityDetail: string;
  if (!needsAvailability) {
    availabilityDetail = "No finite resources are needed, so no availability check is required.";
  } else if (availabilityCurrent) {
    availabilityDetail =
      revision.availabilityStatus === PROPOSAL_AVAILABILITY_STATUSES.PARTIAL
        ? "Availability is current but some inventory is not configured, so it is advisory."
        : "Availability was checked and still matches this draft.";
  } else if (revision.availabilityStatus === PROPOSAL_AVAILABILITY_STATUSES.UNAVAILABLE) {
    availabilityDetail = "The last check found a conflict. Adjust the proposal and check again.";
  } else if (!revision.availabilityStatus) {
    availabilityDetail = "Check availability before approving.";
  } else {
    availabilityDetail = "The proposal changed since the last availability check. Check again.";
  }
  items.push({
    key: APPROVAL_READINESS_KEYS.AVAILABILITY,
    label: "Availability",
    ok: !needsAvailability || availabilityCurrent,
    detail: availabilityDetail,
  });

  const blockers = items.filter((item) => !item.ok);
  return {
    context,
    tax,
    readiness: {
      revisionId: revision.id,
      version: revision.version,
      ready: blockers.length === 0,
      items,
      blockers,
      advisoryResourcesAcknowledged: acknowledged && derived.incomplete,
    },
  };
}

/** Read-only approval checklist for one revision. Writes nothing. */
export async function getProposalApprovalReadiness(
  ctx: RequestContext,
  database: Db,
  input: ApprovalReadinessInput,
): Promise<ProposalApprovalReadiness> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const { readiness } = await evaluateReadiness(database, ctx.organizationId, input);
  return readiness;
}

export type ProposalOpsSummary = {
  readiness: ProposalApprovalReadiness;
  resources: {
    /** Plain-language lines such as "2 × Bowling lane". */
    lines: string[];
    unmappedLines: { lineId: string; name: string; reason: string }[];
    incomplete: boolean;
    needsInventoryConfiguration: boolean;
    eventDurationMinutes: number;
  };
  tax: {
    state: ProposalTaxOutcome["state"];
    status: string;
    pricingIncomplete: boolean;
    chargeable: boolean;
    reasons: string[];
  };
};

/** One read for the workspace: approval checklist plus derived resource needs and live tax state. */
export async function getProposalOpsSummary(
  ctx: RequestContext,
  database: Db,
  input: ApprovalReadinessInput,
): Promise<ProposalOpsSummary> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const { readiness, tax, context } = await evaluateReadiness(database, ctx.organizationId, input);
  const { derived } = context;
  return {
    readiness,
    resources: {
      lines: derived.requirements.map((row) =>
        describeResourceRequirement({
          resourceTypeName: row.resourceTypeName,
          quantity: row.quantity,
          locationExclusive: row.locationExclusive,
          requiresStaffConfiguration: row.requiresStaffConfiguration,
        }),
      ),
      unmappedLines: derived.unmappedLines.map((row) => ({
        lineId: row.lineId,
        name: row.name,
        reason: row.reason,
      })),
      incomplete: derived.incomplete,
      needsInventoryConfiguration: derived.needsInventoryConfiguration,
      eventDurationMinutes: derived.eventDurationMinutes,
    },
    tax: {
      state: tax.state,
      status: tax.status,
      pricingIncomplete: tax.pricingIncomplete,
      chargeable: tax.chargeable,
      reasons: tax.unresolvedReasons,
    },
  };
}

/**
 * Internal approval: freezes an immutable content pack and records who approved it.
 * Does NOT send, hold inventory, create a booking, or enable delivery (`canDeliver` is untouched).
 */
export async function approveProposalRevisionInternal(
  ctx: RequestContext,
  database: Db,
  input: {
    revisionId: string;
    expectedVersion: number;
    acknowledgeAdvisoryResources?: boolean;
  },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_QUOTES_APPROVE, database);
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);

  const { readiness, tax, context } = await evaluateReadiness(database, ctx.organizationId, input);
  const { revision, derived } = context;
  if (revision.status !== PROPOSAL_REVISION_STATUSES.DRAFT) {
    throw new ProposalError("REVISION_NOT_EDITABLE");
  }
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  if (!readiness.ready) {
    throw new ProposalError(
      "APPROVAL_NOT_READY",
      `Not ready for approval: ${readiness.blockers.map((item) => item.label.toLowerCase()).join(", ")}.`,
    );
  }

  const optionalEnhancements = await listRevisionEnhancements(database, ctx.organizationId, revision.id);
  const approvedAt = new Date();
  const snapshot = {
    schemaVersion: 1,
    approvedAt: approvedAt.toISOString(),
    approvedByUserProfileId: ctx.userId,
    // The draft version that was approved; the stored revision version is incremented by one.
    approvedDraftVersion: revision.version,
    revision: {
      id: revision.id,
      proposalOptionId: revision.proposalOptionId,
      revisionNumber: revision.revisionNumber,
      eventDate: context.eventDate,
      startTime: revision.startTime,
      endTime: revision.endTime,
      guestCount: revision.guestCount,
      currency: revision.currency,
      pricingSource: revision.pricingSource,
      locationId: context.locationId,
    },
    money: {
      subtotalCents: revision.subtotalCents,
      taxCents: revision.taxCents,
      totalCents: revision.totalCents,
      depositPercentSnapshot: revision.depositPercentSnapshot,
      depositPreviewCents: revision.depositPreviewCents,
    },
    lines: revision.lineItems.map((line) => ({
      id: line.id,
      origin: line.origin,
      productId: line.productId,
      name: line.name,
      description: line.description,
      quantity: line.quantity,
      durationMinutes: line.durationMinutes,
      unitLabel: line.unitLabel,
      unitPriceCents: line.unitPriceCents,
      extendedCents: line.extendedCents,
      pricingSource: line.pricingSource,
      sortOrder: line.sortOrder,
    })),
    tax: {
      state: tax.state,
      status: tax.status,
      taxCents: tax.taxCents,
      chargeable: tax.chargeable,
      appliedToTotalCents: taxCentsForTotals(tax),
      breakdown: tax.breakdown,
    },
    itinerary: revision.itineraryEntries.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      title: entry.title,
      description: entry.description,
      startOffsetMinutes: entry.startOffsetMinutes,
      durationMinutes: entry.durationMinutes,
      proposalLineItemId: entry.proposalLineItemId,
      locationLabel: entry.locationLabel,
      customerInstructions: entry.customerInstructions,
      internalNote: entry.internalNote,
      sortOrder: entry.sortOrder,
    })),
    resources: {
      fingerprint: derived.fingerprint,
      requirements: derived.requirements,
      unmappedLines: derived.unmappedLines,
      advisoryAcknowledged: readiness.advisoryResourcesAcknowledged,
      eventDurationMinutes: derived.eventDurationMinutes,
    },
    availability: {
      status: revision.availabilityStatus,
      checkedAt: revision.availabilityCheckedAt?.toISOString() ?? null,
      fingerprint: revision.availabilityFingerprint,
      resourceFingerprint: revision.resourceFingerprint,
      // Advisory reference only. No hold or allocation exists.
      allocatesInventory: false,
    },
    readiness: readiness.items.map((item) => ({ key: item.key, ok: item.ok })),
    // Frozen checkout price authority for customer-selectable add-ons (Phase 13G).
    optionalEnhancements,
  };

  const updated = await database.proposalRevision.updateMany({
    where: {
      organizationId: ctx.organizationId,
      id: revision.id,
      version: input.expectedVersion,
      status: PROPOSAL_REVISION_STATUSES.DRAFT,
    },
    data: {
      status: PROPOSAL_REVISION_STATUSES.APPROVED,
      approvedAt,
      approvedByUserProfileId: ctx.userId,
      approvalSnapshot: toJsonValue(snapshot),
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw new ProposalError("VERSION_CONFLICT");
  }

  await recordSecurityAudit(database, ctx, {
    action: "proposal.revision_approved",
    resourceType: "proposal_revision",
    resourceId: revision.id,
    metadata: {
      totalCents: revision.totalCents,
      lineCount: revision.lineItems.length,
      itineraryCount: revision.itineraryEntries.length,
      availabilityStatus: revision.availabilityStatus,
      advisoryResourcesAcknowledged: readiness.advisoryResourcesAcknowledged,
    },
  });

  return database.proposalRevision.findFirstOrThrow({
    where: { organizationId: ctx.organizationId, id: revision.id },
  });
}
