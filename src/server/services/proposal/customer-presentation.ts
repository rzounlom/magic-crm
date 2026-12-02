import type { PrismaClient } from "@/generated/prisma/client";

import { customerFacingOrganizationName } from "@/lib/inquiries/organization-display-name";
import {
  PROPOSAL_PRESENTATION_CONTEXTS,
  buildMoney,
  comparisonHighlights,
  isApprovedRevisionStatus,
  mapItineraryForCustomer,
  type CustomerOptionalEnhancement,
  type CustomerProposalAlternative,
  type CustomerProposalExperience,
  type CustomerProposalLine,
  type ProposalDeliveryManifest,
  type ProposalPresentationContext,
} from "@/modules/proposals/customer-contract";
import { ProposalError } from "@/server/errors";
import { requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import {
  requireProposalCapability,
  requireProposalWorkspace,
} from "@/server/services/proposal/capability-resolver";
import { isProductionRuntimeIdentity } from "@/server/services/proposal/runtime-identity";
import {
  readSnapshotEnhancements,
  toCustomerEnhancements,
} from "@/server/services/proposal/optional-enhancements";
import { readTaxPricingIncomplete } from "@/server/services/proposal/proposal-service";
import { PERMISSIONS } from "@/types/permissions";
import { PROPOSAL_LINE_ORIGINS } from "@/types/proposal";
import { PROPOSAL_CAPABILITIES } from "@/types/proposal-capabilities";

type Db = PrismaClient;

function dateToIsoDay(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function mapLine(line: {
  name: string;
  description: string | null;
  quantity: number;
  durationMinutes: number | null;
  unitPriceCents: number;
  extendedCents: number;
  origin: string;
}): CustomerProposalLine {
  return {
    name: line.name,
    description: line.description,
    quantity: line.quantity,
    durationMinutes: line.durationMinutes,
    unitPriceCents: line.unitPriceCents,
    extendedCents: line.extendedCents,
    origin: line.origin === PROPOSAL_LINE_ORIGINS.ADHOC ? "custom" : "catalog",
  };
}

function resolveContext(
  alternatives: CustomerProposalAlternative[],
  requested: ProposalPresentationContext,
): ProposalPresentationContext {
  if (requested === PROPOSAL_PRESENTATION_CONTEXTS.SYNTHETIC_CUSTOMER) {
    return requested;
  }
  const allApproved =
    alternatives.length > 0 &&
    alternatives.every((row) => isApprovedRevisionStatus(row.revisionStatus));
  if (requested === PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED && allApproved) {
    return PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED;
  }
  return PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_DRAFT;
}

/**
 * Build a customer-safe multi-alternative experience for authorized employees.
 * Never creates tokens, emails, HOLDs, bookings, or payment sessions.
 */
export async function getCustomerProposalExperience(
  ctx: RequestContext,
  database: Db,
  input: {
    proposalSetId: string;
    context: ProposalPresentationContext;
    /** When true, only include APPROVED/SENT current revisions. */
    approvedOnly?: boolean;
    selectedOptionId?: string | null;
  },
): Promise<CustomerProposalExperience> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database);
  await requireProposalWorkspace(database, ctx.organizationId);

  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    include: {
      organization: {
        select: {
          name: true,
          customerFacingName: true,
          currency: true,
          depositPercent: true,
        },
      },
      location: { select: { name: true } },
      inquiry: {
        select: {
          id: true,
          customerFirstName: true,
          customerLastName: true,
          customerEmail: true,
          customerPhone: true,
          eventType: true,
          guestCount: true,
          desiredDate: true,
          desiredStartTime: true,
        },
      },
      options: {
        where: { archivedAt: null },
        orderBy: { displayOrder: "asc" },
      },
    },
  });

  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }

  // Synthetic local preview may include drafts (banner discloses). Approved preview does not.
  const approvedOnly =
    input.approvedOnly === true ||
    input.context === PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED;

  const revisionIds = set.options
    .map((option) => option.currentRevisionId)
    .filter((id): id is string => Boolean(id));

  const revisions = revisionIds.length
    ? await database.proposalRevision.findMany({
        where: { organizationId: ctx.organizationId, id: { in: revisionIds } },
        include: {
          lineItems: { orderBy: { sortOrder: "asc" } },
          itineraryEntries: { orderBy: { sortOrder: "asc" } },
          optionalEnhancements: { orderBy: { displayOrder: "asc" } },
        },
      })
    : [];
  const revisionById = new Map(revisions.map((row) => [row.id, row]));

  const alternatives: CustomerProposalAlternative[] = [];
  const optionalEnhancements: CustomerOptionalEnhancement[] = [];
  for (const option of set.options) {
    if (!option.currentRevisionId) {
      continue;
    }
    const revision = revisionById.get(option.currentRevisionId);
    if (!revision) {
      continue;
    }
    if (approvedOnly && !isApprovedRevisionStatus(revision.status)) {
      continue;
    }
    const lineItems = revision.lineItems.map(mapLine);
    const guestCount = revision.guestCount ?? set.inquiry.guestCount;
    const money = buildMoney({
      currency: revision.currency || set.organization.currency,
      subtotalCents: revision.subtotalCents,
      taxCents: revision.taxCents,
      totalCents: revision.totalCents,
      depositPercent: revision.depositPercentSnapshot ?? set.organization.depositPercent,
      depositPreviewCents: revision.depositPreviewCents,
      guestCount,
      taxPricingIncomplete: readTaxPricingIncomplete(revision.pricingProvenance),
    });
    alternatives.push({
      optionId: option.id,
      revisionId: revision.id,
      revisionNumber: revision.revisionNumber,
      revisionStatus: revision.status,
      title: option.title,
      customerDescription: option.customerDescription,
      isRecommended: set.recommendedOptionId === option.id,
      displayOrder: option.displayOrder,
      lineItems,
      itinerary: mapItineraryForCustomer({
        startTime: revision.startTime,
        entries: revision.itineraryEntries.map((entry) => ({
          kind: entry.kind,
          title: entry.title,
          description: entry.description,
          startOffsetMinutes: entry.startOffsetMinutes,
          durationMinutes: entry.durationMinutes,
          locationLabel: entry.locationLabel,
          customerInstructions: entry.customerInstructions,
        })),
      }),
      money,
      highlightNames: comparisonHighlights(lineItems),
    });
    // Approved revisions offer exactly the frozen approval list; drafts show live rows for preview.
    const enhancementRows = isApprovedRevisionStatus(revision.status)
      ? readSnapshotEnhancements(revision.approvalSnapshot)
      : revision.optionalEnhancements.map((row) => ({ ...row, taxTreatment: row.taxTreatment }));
    optionalEnhancements.push(...toCustomerEnhancements(enhancementRows, option.id));
  }

  if (input.context === PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED && alternatives.length === 0) {
    throw new ProposalError("NOT_FOUND");
  }
  if (alternatives.length === 0) {
    throw new ProposalError("NOT_FOUND");
  }

  const recommendedOptionId =
    alternatives.find((row) => row.isRecommended)?.optionId ?? alternatives[0]?.optionId ?? null;
  const selectedOptionId =
    (input.selectedOptionId &&
    alternatives.some((row) => row.optionId === input.selectedOptionId)
      ? input.selectedOptionId
      : null) ?? recommendedOptionId;

  const selected =
    alternatives.find((row) => row.optionId === selectedOptionId) ?? alternatives[0] ?? null;
  const selectedRevision = selected ? revisionById.get(selected.revisionId) : null;

  const greeting = `${set.inquiry.customerFirstName ?? ""} ${set.inquiry.customerLastName ?? ""}`.trim();
  const context = resolveContext(alternatives, input.context);
  const depositPercent = selected?.money.depositPercent ?? null;

  return {
    schemaVersion: 1,
    context,
    branding: {
      businessName: customerFacingOrganizationName(
        set.organization.customerFacingName?.trim() || set.organization.name,
      ),
      logoUrl: null,
      websiteUrl: null,
      contactEmail: set.inquiry.customerEmail,
      contactPhone: set.inquiry.customerPhone,
    },
    event: {
      customerGreetingName: greeting || "there",
      eventType: set.inquiry.eventType,
      eventDate:
        dateToIsoDay(selectedRevision?.eventDate) ?? dateToIsoDay(set.inquiry.desiredDate),
      startTime: selectedRevision?.startTime ?? set.inquiry.desiredStartTime,
      endTime: selectedRevision?.endTime ?? null,
      guestCount: selectedRevision?.guestCount ?? set.inquiry.guestCount,
      locationName: set.location?.name ?? null,
    },
    introduction: null,
    alternatives,
    recommendedOptionId,
    selectedOptionId,
    policies: {
      depositNote:
        depositPercent != null
          ? `A ${depositPercent}% deposit is required to reserve your date. Availability is confirmed when your deposit payment succeeds.`
          : "A deposit may be required to reserve your date. Availability is confirmed when payment succeeds.",
      availabilityNote:
        "Reviewing this proposal does not reserve inventory or confirm a booking. Final availability is checked at checkout.",
    },
    optionalEnhancements,
    primaryAction: {
      label: "Confirm experience and pay deposit",
      enabled: false,
      reason: "Booking and payment open in a later release. This control is preview-only.",
    },
    deliveryEligible: false,
    canDeliver: false,
  };
}

/** Alias kept for call sites that prefer the explicit name. */
export const getCustomerProposalExperienceForSet = getCustomerProposalExperience;

/**
 * Prepare (do not send) a delivery manifest bound to exact approved revisions.
 */
export async function prepareProposalDeliveryManifest(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string },
): Promise<ProposalDeliveryManifest> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  await requireProposalCapability(database, ctx.organizationId, PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_DELIVERY);

  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    include: {
      options: {
        where: { archivedAt: null },
        orderBy: { displayOrder: "asc" },
      },
    },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }

  const revisionIds = set.options
    .map((option) => option.currentRevisionId)
    .filter((id): id is string => Boolean(id));
  const revisions = revisionIds.length
    ? await database.proposalRevision.findMany({
        where: { organizationId: ctx.organizationId, id: { in: revisionIds } },
        select: { id: true, revisionNumber: true, status: true },
      })
    : [];
  const revisionById = new Map(revisions.map((row) => [row.id, row]));

  const alternatives = set.options.flatMap((option) => {
    if (!option.currentRevisionId) {
      return [];
    }
    const revision = revisionById.get(option.currentRevisionId);
    if (!revision || !isApprovedRevisionStatus(revision.status)) {
      return [];
    }
    return [
      {
        optionId: option.id,
        revisionId: revision.id,
        revisionNumber: revision.revisionNumber,
        title: option.title,
      },
    ];
  });

  if (alternatives.length === 0) {
    throw new ProposalError("APPROVAL_NOT_READY");
  }

  return {
    schemaVersion: 1,
    organizationId: set.organizationId,
    locationId: set.locationId,
    inquiryId: set.inquiryId,
    proposalSetId: set.id,
    recommendedOptionId: set.recommendedOptionId,
    alternatives,
    createdAt: new Date().toISOString(),
    expiresAt: null,
    supersededByManifestId: null,
    status: "PREPARED",
    manifestId: null,
    recipientEmail: null,
    subject: null,
    introduction: null,
    issuedAt: null,
  };
}

export { isProductionRuntimeIdentity };

/** Fail-closed gate for synthetic customer routes. Never open in Production. */
export function isSyntheticProposalExperienceEnabled(
  env: NodeJS.Dict<string> = process.env,
): boolean {
  if (isProductionRuntimeIdentity(env)) {
    return false;
  }
  return env.MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE?.trim() === "1";
}

/** Organization ids explicitly configured for synthetic delivery. Config-driven, never tenant identity. */
export function syntheticDeliveryOrganizationIds(env: NodeJS.Dict<string> = process.env): Set<string> {
  return new Set(
    (env.MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

export type SyntheticDeliveryEnvironmentCheck =
  | { ok: true }
  | {
      ok: false;
      code: "PRODUCTION_FORBIDDEN" | "SYNTHETIC_DISABLED" | "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE";
      message: string;
    };

/** Synthetic delivery requires a non-production runtime AND an explicitly scoped organization. */
export function checkSyntheticDeliveryEnvironment(
  organizationId: string,
  env: NodeJS.Dict<string> = process.env,
): SyntheticDeliveryEnvironmentCheck {
  if (isProductionRuntimeIdentity(env)) {
    return {
      ok: false,
      code: "PRODUCTION_FORBIDDEN",
      message: "Synthetic proposal delivery is never available in Production.",
    };
  }
  if (!isSyntheticProposalExperienceEnabled(env)) {
    return {
      ok: false,
      code: "SYNTHETIC_DISABLED",
      message: "Synthetic proposal delivery is not enabled in this environment.",
    };
  }
  if (!syntheticDeliveryOrganizationIds(env).has(organizationId)) {
    return {
      ok: false,
      code: "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE",
      message: "This organization is not configured for synthetic proposal delivery.",
    };
  }
  return { ok: true };
}

export function assertSyntheticDeliveryEnvironment(
  organizationId: string,
  env: NodeJS.Dict<string> = process.env,
): void {
  const check = checkSyntheticDeliveryEnvironment(organizationId, env);
  if (!check.ok) {
    throw new ProposalError("DELIVERY_NOT_ELIGIBLE", check.message);
  }
}
