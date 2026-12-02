/**
 * Centralized proposal delivery eligibility (Phase 13F).
 *
 * Internal approval is not delivery permission. External delivery needs verified live
 * pricing (`tenant_live` + ready provenance) and, in 13F, also stays disabled at the
 * transport level. Synthetic issue is a separate, environment-scoped path that never
 * contacts a real mail provider.
 */

import type { PrismaClient } from "@/generated/prisma/client";

import { isApprovedRevisionStatus } from "@/modules/proposals/customer-contract";
import {
  resolveEmailProviderMode,
  type EmailProviderMode,
} from "@/server/communications/email-provider";
import { ProposalError } from "@/server/errors";
import { hasPermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import {
  isProposalCapabilityEnabled,
  requireProposalWorkspace,
} from "@/server/services/proposal/capability-resolver";
import { checkSyntheticDeliveryEnvironment } from "@/server/services/proposal/customer-presentation";
import { readTaxPricingIncomplete } from "@/server/services/proposal/proposal-service";
import { isValidInvitationEmail } from "@/server/team/invitation-email";
import { PERMISSIONS } from "@/types/permissions";
import { PROPOSAL_PRICING_SOURCES } from "@/types/proposal";
import { PROPOSAL_CAPABILITIES } from "@/types/proposal-capabilities";

type Db = PrismaClient;

export const TENANT_LIVE_PRICING_SOURCE = "tenant_live";

export const DELIVERY_ELIGIBILITY_CODES = {
  MISSING_MANAGE_PERMISSION: "MISSING_MANAGE_PERMISSION",
  MISSING_SEND_PERMISSION: "MISSING_SEND_PERMISSION",
  RECIPIENT_INVALID: "RECIPIENT_INVALID",
  NO_ALTERNATIVES_SELECTED: "NO_ALTERNATIVES_SELECTED",
  REVISION_NOT_APPROVED: "REVISION_NOT_APPROVED",
  REVISION_NOT_CURRENT: "REVISION_NOT_CURRENT",
  FINANCIALS_INCOMPLETE: "FINANCIALS_INCOMPLETE",
  APPROVED_BASELINE_EXTERNAL_BLOCKED: "APPROVED_BASELINE_EXTERNAL_BLOCKED",
  PRICING_NOT_LIVE_VERIFIED: "PRICING_NOT_LIVE_VERIFIED",
  EXTERNAL_DELIVERY_DISABLED: "EXTERNAL_DELIVERY_DISABLED",
  PRODUCTION_FORBIDDEN: "PRODUCTION_FORBIDDEN",
  SYNTHETIC_DISABLED: "SYNTHETIC_DISABLED",
  ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE: "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE",
  TRANSPORT_NOT_SYNTHETIC: "TRANSPORT_NOT_SYNTHETIC",
  CAPABILITY_DISABLED: "CAPABILITY_DISABLED",
} as const;

export type DeliveryEligibilityCode =
  (typeof DELIVERY_ELIGIBILITY_CODES)[keyof typeof DELIVERY_ELIGIBILITY_CODES];

export type DeliveryPath = "prepare" | "synthetic" | "external";

export type DeliveryEligibilityReason = {
  code: DeliveryEligibilityCode;
  message: string;
  blocks: DeliveryPath[];
  optionId?: string;
};

export type DeliveryEligibilityAlternativeInput = {
  optionId: string;
  title: string;
  revisionId: string;
  revisionStatus: string;
  /** False when the option has moved on to a newer revision since selection. */
  isCurrentRevision: boolean;
  pricingSource: string | null;
  pricingProvenance: unknown;
  lineItemCount: number;
  totalCents: number;
};

export type DeliveryEligibilityInput = {
  organizationId: string;
  permissions: { canManage: boolean; canSend: boolean };
  recipientEmail: string | null;
  alternatives: DeliveryEligibilityAlternativeInput[];
  /** Resolved CUSTOMER_PROPOSAL_DELIVERY capability. Anything but `true` blocks every path. */
  deliveryCapabilityEnabled?: boolean;
  env?: NodeJS.Dict<string>;
};

export type ProposalDeliveryEligibility = {
  canPrepare: boolean;
  canIssueSynthetic: boolean;
  /** External (customer-mailbox) delivery. Always false in 13F. */
  canDeliver: false;
  livePricingVerified: boolean;
  transport: EmailProviderMode;
  reasons: DeliveryEligibilityReason[];
};

function readProvenanceStatus(provenance: unknown): string | null {
  if (!provenance || typeof provenance !== "object" || Array.isArray(provenance)) {
    return null;
  }
  const status = (provenance as Record<string, unknown>).status;
  return typeof status === "string" ? status : null;
}

/** Provenance does not report an incomplete or failed calculation. */
export function isReadyLikeProvenance(provenance: unknown): boolean {
  const status = readProvenanceStatus(provenance);
  if (status != null && status !== "ready") {
    return false;
  }
  return !readTaxPricingIncomplete(provenance);
}

export function isFinanciallyComplete(alternative: DeliveryEligibilityAlternativeInput): boolean {
  return (
    alternative.lineItemCount > 0 &&
    alternative.totalCents >= 0 &&
    alternative.pricingSource != null &&
    alternative.pricingSource !== PROPOSAL_PRICING_SOURCES.INCOMPLETE &&
    isReadyLikeProvenance(alternative.pricingProvenance)
  );
}

export function isLivePricingVerified(alternative: DeliveryEligibilityAlternativeInput): boolean {
  return (
    alternative.pricingSource === TENANT_LIVE_PRICING_SOURCE &&
    isReadyLikeProvenance(alternative.pricingProvenance)
  );
}

export function isSyntheticTransport(mode: EmailProviderMode): boolean {
  return mode === "capture" || mode === "console" || mode === "none";
}

/** Pure evaluation. Never sends, never mutates. */
export function evaluateProposalDeliveryEligibility(
  input: DeliveryEligibilityInput,
): ProposalDeliveryEligibility {
  const env = input.env ?? process.env;
  const reasons: DeliveryEligibilityReason[] = [];
  const all: DeliveryPath[] = ["prepare", "synthetic", "external"];
  const deliveries: DeliveryPath[] = ["synthetic", "external"];

  if (input.deliveryCapabilityEnabled !== true) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.CAPABILITY_DISABLED,
      message: "Customer proposal delivery is not enabled for this organization.",
      blocks: all,
    });
  }
  if (!input.permissions.canManage) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.MISSING_MANAGE_PERMISSION,
      message: "You need permission to manage inquiries to prepare proposals.",
      blocks: all,
    });
  }
  if (!input.permissions.canSend) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.MISSING_SEND_PERMISSION,
      message: "You need permission to send communications to deliver proposals.",
      blocks: deliveries,
    });
  }
  const recipient = input.recipientEmail?.trim() ?? "";
  if (!recipient || !isValidInvitationEmail(recipient)) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.RECIPIENT_INVALID,
      message: "The inquiry needs a valid customer email address.",
      blocks: all,
    });
  }
  if (input.alternatives.length === 0) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.NO_ALTERNATIVES_SELECTED,
      message: "Select at least one internally approved alternative.",
      blocks: all,
    });
  }

  let livePricingVerified = input.alternatives.length > 0;
  for (const alternative of input.alternatives) {
    if (!isApprovedRevisionStatus(alternative.revisionStatus)) {
      reasons.push({
        code: DELIVERY_ELIGIBILITY_CODES.REVISION_NOT_APPROVED,
        message: `"${alternative.title}" is not internally approved.`,
        blocks: all,
        optionId: alternative.optionId,
      });
    }
    if (!alternative.isCurrentRevision) {
      reasons.push({
        code: DELIVERY_ELIGIBILITY_CODES.REVISION_NOT_CURRENT,
        message: `"${alternative.title}" has a newer revision. Prepare the proposal again.`,
        blocks: all,
        optionId: alternative.optionId,
      });
    }
    if (!isFinanciallyComplete(alternative)) {
      reasons.push({
        code: DELIVERY_ELIGIBILITY_CODES.FINANCIALS_INCOMPLETE,
        message: `"${alternative.title}" has incomplete pricing or tax.`,
        blocks: all,
        optionId: alternative.optionId,
      });
    }
    if (alternative.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
      reasons.push({
        code: DELIVERY_ELIGIBILITY_CODES.APPROVED_BASELINE_EXTERNAL_BLOCKED,
        message: `"${alternative.title}" uses the approved pricing baseline. Customer delivery stays unavailable until live venue prices are verified.`,
        blocks: ["external"],
        optionId: alternative.optionId,
      });
    }
    if (!isLivePricingVerified(alternative)) {
      livePricingVerified = false;
    }
  }
  if (!livePricingVerified) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.PRICING_NOT_LIVE_VERIFIED,
      message: "Customer delivery requires verified live venue pricing.",
      blocks: ["external"],
    });
  }
  reasons.push({
    code: DELIVERY_ELIGIBILITY_CODES.EXTERNAL_DELIVERY_DISABLED,
    message: "Live customer email delivery is not available yet.",
    blocks: ["external"],
  });

  const environment = checkSyntheticDeliveryEnvironment(input.organizationId, env);
  if (!environment.ok) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES[environment.code],
      message: environment.message,
      blocks: ["synthetic"],
    });
  }
  const transport = resolveEmailProviderMode(env);
  if (!isSyntheticTransport(transport)) {
    reasons.push({
      code: DELIVERY_ELIGIBILITY_CODES.TRANSPORT_NOT_SYNTHETIC,
      message: "Synthetic delivery requires a capture, console, or disabled email transport.",
      blocks: ["synthetic"],
    });
  }

  const blocked = (path: DeliveryPath) => reasons.some((reason) => reason.blocks.includes(path));
  return {
    canPrepare: !blocked("prepare"),
    canIssueSynthetic: !blocked("synthetic"),
    canDeliver: false,
    livePricingVerified,
    transport,
    reasons,
  };
}

export type ApprovedAlternativeView = {
  optionId: string;
  title: string;
  revisionId: string;
  revisionNumber: number;
  revisionStatus: string;
  currency: string;
  totalCents: number;
  isRecommended: boolean;
};

export type ProposalDeliveryEligibilityResult = {
  eligibility: ProposalDeliveryEligibility;
  recipientEmail: string | null;
  approvedAlternatives: ApprovedAlternativeView[];
};

/**
 * Load current revisions for a set and evaluate eligibility for the selected options.
 * When `optionIds` is omitted, every option with an approved current revision is evaluated.
 */
export async function loadProposalDeliveryEligibility(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string; optionIds?: string[]; env?: NodeJS.Dict<string> },
): Promise<ProposalDeliveryEligibilityResult> {
  const [canManage, canSend, canView] = await Promise.all([
    hasPermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database),
    hasPermission(ctx, PERMISSIONS.COMMUNICATIONS_SEND, database),
    hasPermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database),
  ]);
  if (!canManage && !canView) {
    throw new ProposalError("FORBIDDEN");
  }
  await requireProposalWorkspace(database, ctx.organizationId, { env: input.env });
  const deliveryCapabilityEnabled = await isProposalCapabilityEnabled(
    database,
    ctx.organizationId,
    PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_DELIVERY,
    { env: input.env },
  );

  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    include: {
      inquiry: { select: { customerEmail: true } },
      options: { where: { archivedAt: null }, orderBy: { displayOrder: "asc" } },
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
        include: { _count: { select: { lineItems: true } } },
      })
    : [];
  const revisionById = new Map(revisions.map((row) => [row.id, row]));

  const approvedAlternatives: ApprovedAlternativeView[] = [];
  const candidates: DeliveryEligibilityAlternativeInput[] = [];
  const requested = input.optionIds ? new Set(input.optionIds) : null;
  for (const option of set.options) {
    const revision = option.currentRevisionId ? revisionById.get(option.currentRevisionId) : null;
    if (!revision) {
      continue;
    }
    if (isApprovedRevisionStatus(revision.status)) {
      approvedAlternatives.push({
        optionId: option.id,
        title: option.title,
        revisionId: revision.id,
        revisionNumber: revision.revisionNumber,
        revisionStatus: revision.status,
        currency: revision.currency,
        totalCents: revision.totalCents,
        isRecommended: set.recommendedOptionId === option.id,
      });
    }
    const include = requested ? requested.has(option.id) : isApprovedRevisionStatus(revision.status);
    if (include) {
      candidates.push({
        optionId: option.id,
        title: option.title,
        revisionId: revision.id,
        revisionStatus: revision.status,
        isCurrentRevision: true,
        pricingSource: revision.pricingSource,
        pricingProvenance: revision.pricingProvenance,
        lineItemCount: revision._count.lineItems,
        totalCents: revision.totalCents,
      });
    }
  }
  if (requested && candidates.length !== requested.size) {
    throw new ProposalError("INVALID_INPUT", "One or more selected alternatives are not in this proposal.");
  }

  return {
    eligibility: evaluateProposalDeliveryEligibility({
      organizationId: ctx.organizationId,
      permissions: { canManage, canSend },
      recipientEmail: set.inquiry.customerEmail,
      alternatives: candidates,
      deliveryCapabilityEnabled,
      env: input.env,
    }),
    recipientEmail: set.inquiry.customerEmail,
    approvedAlternatives,
  };
}
