/**
 * Proposal delivery manifests (Phase 13F).
 *
 * A manifest binds exact approved revision ids, recipient, subject, introduction, and a
 * customer-safe experience snapshot. Customer access resolves only the issued snapshot,
 * never "latest draft". Synthetic issue uses the capture transport only — it never
 * contacts a real mail provider, creates HOLDs, bookings, or payment sessions.
 *
 * Supersession: preparing a replacement leaves prior access intact. Only a successful
 * issue of a replacement supersedes (and closes) prior issued manifests for the set.
 */

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import {
  createPublicConversationToken,
  hashPublicConversationToken,
  isPlausiblePublicConversationToken,
} from "@/lib/ai/public-conversation-token";
import { parseApplicationOrigin, resolveRuntimeAppUrl } from "@/lib/env/application-url";
import {
  PROPOSAL_PRESENTATION_CONTEXTS,
  type CustomerProposalExperience,
  type ProposalManifestAlternativeSnapshot,
} from "@/modules/proposals/customer-contract";
import {
  CaptureEmailProvider,
  type EmailProvider,
} from "@/server/communications/email-provider";
import { ProposalError } from "@/server/errors";
import {
  hasPermission,
  requirePermission,
  requirePermissions,
} from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import {
  isProposalCapabilityEnabled,
  requireProposalCapability,
  requireProposalWorkspace,
} from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import {
  assertSyntheticDeliveryEnvironment,
  getCustomerProposalExperience,
  isProductionRuntimeIdentity,
} from "@/server/services/proposal/customer-presentation";
import {
  loadProposalDeliveryEligibility,
  type DeliveryEligibilityReason,
} from "@/server/services/proposal/delivery-eligibility";
import {
  buildProposalDeliveryEmail,
  sanitizeEmailSubject,
  type ProposalDeliveryEmail,
} from "@/server/services/proposal/proposal-email";
import { createDraftRevisionFrom } from "@/server/services/proposal/proposal-service";
import {
  COMMUNICATION_CHANNELS,
  COMMUNICATION_KINDS,
  COMMUNICATION_SKIP_REASONS,
  COMMUNICATION_STATUSES,
  PROPOSAL_COMMUNICATION_KINDS,
} from "@/types/communications";
import { PERMISSIONS } from "@/types/permissions";
import { PROPOSAL_CAPABILITIES } from "@/types/proposal-capabilities";
import { toEmployeeCheckoutView, type EmployeeCheckoutAttemptView } from "@/server/services/proposal/checkout-view";
import {
  PROPOSAL_DELIVERY_MANIFEST_STATUSES,
  PROPOSAL_REVISION_STATUSES,
  type ProposalDeliveryManifestStatus,
} from "@/types/proposal";

type Db = PrismaClient;

export const PROPOSAL_DELIVERY_SUBJECT_MAX = 200;
export const PROPOSAL_DELIVERY_INTRODUCTION_MAX = 4000;

// ── Views ───────────────────────────────────────────────────────────────────

export type ProposalDeliveryManifestView = {
  id: string;
  proposalSetId: string;
  status: ProposalDeliveryManifestStatus;
  recipientEmail: string;
  subject: string;
  introduction: string | null;
  recommendedOptionId: string | null;
  alternatives: ProposalManifestAlternativeSnapshot[];
  createdAt: string;
  issuedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  supersededByManifestId: string | null;
  supersedesManifestId: string | null;
  communicationEventId: string | null;
};

type ManifestRow = Prisma.ProposalDeliveryManifestGetPayload<Record<string, never>>;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function isManifestStatus(value: string): value is ProposalDeliveryManifestStatus {
  return (Object.values(PROPOSAL_DELIVERY_MANIFEST_STATUSES) as string[]).includes(value);
}

export function parseManifestAlternatives(value: unknown): ProposalManifestAlternativeSnapshot[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item): ProposalManifestAlternativeSnapshot[] => {
    if (!item || typeof item !== "object") {
      return [];
    }
    const row = item as Record<string, unknown>;
    if (
      typeof row.optionId !== "string" ||
      typeof row.revisionId !== "string" ||
      typeof row.revisionNumber !== "number" ||
      typeof row.title !== "string" ||
      typeof row.currency !== "string" ||
      typeof row.subtotalCents !== "number" ||
      typeof row.taxCents !== "number" ||
      typeof row.totalCents !== "number"
    ) {
      return [];
    }
    return [
      {
        optionId: row.optionId,
        revisionId: row.revisionId,
        revisionNumber: row.revisionNumber,
        title: row.title,
        currency: row.currency,
        subtotalCents: row.subtotalCents,
        taxCents: row.taxCents,
        totalCents: row.totalCents,
      },
    ];
  });
}

/** Minimal structural check before serving a stored snapshot to a customer. */
export function parseExperienceSnapshot(value: unknown): CustomerProposalExperience | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (row.schemaVersion !== 1 || !Array.isArray(row.alternatives) || row.alternatives.length === 0) {
    return null;
  }
  return value as CustomerProposalExperience;
}

export function toManifestView(row: ManifestRow): ProposalDeliveryManifestView {
  return {
    id: row.id,
    proposalSetId: row.proposalSetId,
    status: isManifestStatus(row.status) ? row.status : PROPOSAL_DELIVERY_MANIFEST_STATUSES.REVOKED,
    recipientEmail: row.recipientEmail,
    subject: row.subject,
    introduction: row.introduction,
    recommendedOptionId: row.recommendedOptionId,
    alternatives: parseManifestAlternatives(row.alternativesSnapshot),
    createdAt: row.createdAt.toISOString(),
    issuedAt: iso(row.issuedAt),
    revokedAt: iso(row.revokedAt),
    expiresAt: iso(row.expiresAt),
    supersededByManifestId: row.supersededByManifestId,
    supersedesManifestId: row.supersedesManifestId,
    communicationEventId: row.communicationEventId,
  };
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function firstBlockingMessage(reasons: DeliveryEligibilityReason[], path: "prepare" | "synthetic"): string {
  return (
    reasons.find((reason) => reason.blocks.includes(path))?.message ??
    "This proposal is not eligible for delivery yet."
  );
}

/**
 * Narrow an approved experience to the selected alternatives, keeping the recommended
 * option inside the subset.
 */
export function narrowExperienceToAlternatives(
  experience: CustomerProposalExperience,
  bound: ReadonlyArray<{ optionId: string; revisionId: string }>,
  input: {
    introduction: string | null;
    preferredRecommendedOptionId: string | null;
    context: CustomerProposalExperience["context"];
  },
): CustomerProposalExperience {
  const byOption = new Map(experience.alternatives.map((row) => [row.optionId, row]));
  const alternatives = bound.map((entry) => {
    const alternative = byOption.get(entry.optionId);
    if (!alternative || alternative.revisionId !== entry.revisionId) {
      throw new ProposalError(
        "DELIVERY_NOT_ELIGIBLE",
        "Approved content changed since this proposal was prepared. Prepare it again.",
      );
    }
    return alternative;
  });
  const recommendedOptionId =
    input.preferredRecommendedOptionId &&
    alternatives.some((row) => row.optionId === input.preferredRecommendedOptionId)
      ? input.preferredRecommendedOptionId
      : (alternatives[0]?.optionId ?? null);
  return {
    ...experience,
    context: input.context,
    introduction: input.introduction,
    alternatives: alternatives.map((row) => ({
      ...row,
      isRecommended: row.optionId === recommendedOptionId,
    })),
    recommendedOptionId,
    selectedOptionId: recommendedOptionId,
    optionalEnhancements: (experience.optionalEnhancements ?? []).filter((item) =>
      bound.some((entry) => item.compatibleOptionIds.includes(entry.optionId)),
    ),
  };
}

export function proposalReplyToAddress(
  manifestId: string,
  env: NodeJS.Dict<string> = process.env,
): string | null {
  const domain = env.MAGICCRM_PROPOSAL_REPLY_TO_DOMAIN?.trim().toLowerCase();
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
    return null;
  }
  return `proposal+${manifestId}@${domain}`;
}

export function proposalAccessUrl(token: string, env: NodeJS.Dict<string> = process.env): string {
  let origin: string;
  try {
    origin = parseApplicationOrigin(resolveRuntimeAppUrl(env));
  } catch {
    throw new ProposalError(
      "DELIVERY_NOT_ELIGIBLE",
      "APP_URL is not configured, so a customer proposal link cannot be created.",
    );
  }
  return `${origin.replace(/\/$/, "")}/proposal/${encodeURIComponent(token)}`;
}

async function loadManifest(ctx: RequestContext, database: Db, manifestId: string) {
  const row = await database.proposalDeliveryManifest.findFirst({
    where: { organizationId: ctx.organizationId, id: manifestId },
  });
  if (!row) {
    throw new ProposalError("NOT_FOUND");
  }
  return row;
}

async function requireDeliveryCapabilities(
  database: Db,
  organizationId: string,
  env: NodeJS.Dict<string> | undefined,
): Promise<void> {
  await requireProposalWorkspace(database, organizationId, { env });
  await requireProposalCapability(
    database,
    organizationId,
    PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_DELIVERY,
    { env },
  );
}

// ── Prepare / preview ───────────────────────────────────────────────────────

export type PrepareDeliveryManifestInput = {
  proposalSetId: string;
  optionIds: string[];
  subject: string;
  introduction: string | null;
  idempotencyKey?: string | null;
  env?: NodeJS.Dict<string>;
};

/** Persist a PREPARED manifest. Creates no token and sends nothing. */
export async function prepareDeliveryManifest(
  ctx: RequestContext,
  database: Db,
  input: PrepareDeliveryManifestInput,
): Promise<ProposalDeliveryManifestView> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireDeliveryCapabilities(database, ctx.organizationId, input.env);

  const subject = sanitizeEmailSubject(input.subject);
  const introduction = input.introduction?.trim().slice(0, PROPOSAL_DELIVERY_INTRODUCTION_MAX) || null;
  const optionIds = [...new Set(input.optionIds)];
  if (!subject || optionIds.length === 0) {
    throw new ProposalError("INVALID_INPUT");
  }
  const idempotencyKey = input.idempotencyKey?.trim().slice(0, 120) || null;
  if (idempotencyKey) {
    const existing = await database.proposalDeliveryManifest.findFirst({
      where: { organizationId: ctx.organizationId, idempotencyKey },
    });
    if (existing) {
      return toManifestView(existing);
    }
  }

  const { eligibility, recipientEmail, approvedAlternatives } = await loadProposalDeliveryEligibility(
    ctx,
    database,
    { proposalSetId: input.proposalSetId, optionIds, env: input.env },
  );
  if (!eligibility.canPrepare || !recipientEmail) {
    throw new ProposalError("DELIVERY_NOT_ELIGIBLE", firstBlockingMessage(eligibility.reasons, "prepare"));
  }

  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    select: { id: true, inquiryId: true, locationId: true, recommendedOptionId: true },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }

  const approvedByOption = new Map(approvedAlternatives.map((row) => [row.optionId, row]));
  const bound = optionIds.map((optionId) => {
    const row = approvedByOption.get(optionId);
    if (!row) {
      throw new ProposalError("DELIVERY_NOT_ELIGIBLE", "Only internally approved alternatives can be delivered.");
    }
    return row;
  });
  const preferred =
    set.recommendedOptionId && optionIds.includes(set.recommendedOptionId)
      ? set.recommendedOptionId
      : (optionIds[0] ?? null);

  const approvedExperience = await getCustomerProposalExperience(ctx, database, {
    proposalSetId: set.id,
    context: PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED,
    approvedOnly: true,
    selectedOptionId: preferred,
  });
  const experience = narrowExperienceToAlternatives(approvedExperience, bound, {
    introduction,
    preferredRecommendedOptionId: preferred,
    context: PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED,
  });

  const alternativesSnapshot: ProposalManifestAlternativeSnapshot[] = experience.alternatives.map((row) => ({
    optionId: row.optionId,
    revisionId: row.revisionId,
    revisionNumber: row.revisionNumber,
    title: row.title,
    currency: row.money.currency,
    subtotalCents: row.money.subtotalCents,
    taxCents: row.money.taxCents,
    totalCents: row.money.totalCents,
  }));

  let row: ManifestRow;
  try {
    row = await database.proposalDeliveryManifest.create({
      data: {
        organizationId: ctx.organizationId,
        locationId: set.locationId,
        inquiryId: set.inquiryId,
        proposalSetId: set.id,
        recipientEmail: recipientEmail.trim(),
        subject,
        introduction,
        recommendedOptionId: experience.recommendedOptionId,
        alternativesSnapshot: toJson(alternativesSnapshot),
        eventContextSnapshot: toJson(experience.event),
        brandingSnapshot: toJson(experience.branding),
        policiesSnapshot: toJson(experience.policies),
        experienceSnapshot: toJson(experience),
        status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.PREPARED,
        createdByUserProfileId: ctx.userId,
        idempotencyKey,
      },
    });
  } catch (error) {
    if (
      idempotencyKey &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const winner = await database.proposalDeliveryManifest.findFirst({
        where: { organizationId: ctx.organizationId, idempotencyKey },
      });
      if (winner) {
        return toManifestView(winner);
      }
    }
    throw error;
  }

  await recordSecurityAudit(database, ctx, {
    action: "proposal.delivery_prepared",
    resourceType: "proposal_delivery_manifest",
    resourceId: row.id,
    metadata: {
      proposalSetId: set.id,
      alternativeCount: alternativesSnapshot.length,
      revisionIds: alternativesSnapshot.map((alt) => alt.revisionId).join(","),
    },
  });
  return toManifestView(row);
}

export type ProposalDeliveryEmailPreview = ProposalDeliveryEmail & {
  manifestId: string;
  recipientEmail: string;
};

/** Render only. No token, no CommunicationEvent, no provider call. */
export async function previewDeliveryEmail(
  ctx: RequestContext,
  database: Db,
  input: { manifestId: string; env?: NodeJS.Dict<string> },
): Promise<ProposalDeliveryEmailPreview> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireDeliveryCapabilities(database, ctx.organizationId, input.env);
  const row = await loadManifest(ctx, database, input.manifestId);
  const experience = parseExperienceSnapshot(row.experienceSnapshot);
  if (!experience) {
    throw new ProposalError("DELIVERY_NOT_ELIGIBLE", "This prepared proposal is incomplete. Prepare it again.");
  }
  const email = buildProposalDeliveryEmail({
    experience,
    subject: row.subject,
    introduction: row.introduction,
    accessUrl: null,
    replyTo: proposalReplyToAddress(row.id, input.env),
  });
  return { ...email, manifestId: row.id, recipientEmail: row.recipientEmail };
}

// ── Synthetic issue ─────────────────────────────────────────────────────────

export type IssueSyntheticDeliveryResult =
  | {
      status: "issued";
      manifest: ProposalDeliveryManifestView;
      /** Raw access URL, returned once to the issuing employee. Never stored or logged. */
      accessUrl: string;
      communicationEventId: string;
      provider: string;
      providerMessageId: string | null;
      supersededManifestIds: string[];
    }
  | {
      status: "duplicate";
      manifest: ProposalDeliveryManifestView;
      skipReason: typeof COMMUNICATION_SKIP_REASONS.DUPLICATE_SEND;
    }
  | {
      status: "failed";
      manifest: ProposalDeliveryManifestView;
      communicationEventId: string;
      message: string;
    };

/**
 * Issue a PREPARED manifest through the synthetic capture transport.
 * Atomic claim: PREPARED → ISSUED with a fresh token hash. Losers never reach the provider.
 * A failed send reverts the manifest to PREPARED so prior issued access stays intact.
 */
export async function issueSyntheticProposalDelivery(
  ctx: RequestContext,
  database: Db,
  input: {
    manifestId: string;
    env?: NodeJS.Dict<string>;
    provider?: EmailProvider;
    now?: Date;
  },
): Promise<IssueSyntheticDeliveryResult> {
  const env = input.env ?? process.env;
  await requirePermissions(
    ctx,
    [PERMISSIONS.CRM_INQUIRIES_MANAGE, PERMISSIONS.COMMUNICATIONS_SEND],
    database,
  );
  await requireDeliveryCapabilities(database, ctx.organizationId, env);
  assertSyntheticDeliveryEnvironment(ctx.organizationId, env);

  const manifest = await loadManifest(ctx, database, input.manifestId);
  if (manifest.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED) {
    return {
      status: "duplicate",
      manifest: toManifestView(manifest),
      skipReason: COMMUNICATION_SKIP_REASONS.DUPLICATE_SEND,
    };
  }
  if (manifest.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.REVOKED) {
    throw new ProposalError("MANIFEST_REVOKED");
  }
  if (manifest.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED) {
    throw new ProposalError("MANIFEST_SUPERSEDED");
  }

  const bound = parseManifestAlternatives(manifest.alternativesSnapshot);
  if (bound.length === 0) {
    throw new ProposalError("DELIVERY_NOT_ELIGIBLE", "This prepared proposal has no approved alternatives.");
  }

  const { eligibility, approvedAlternatives } = await loadProposalDeliveryEligibility(ctx, database, {
    proposalSetId: manifest.proposalSetId,
    optionIds: bound.map((row) => row.optionId),
    env,
  });
  const currentByOption = new Map(approvedAlternatives.map((row) => [row.optionId, row.revisionId]));
  if (bound.some((row) => currentByOption.get(row.optionId) !== row.revisionId)) {
    throw new ProposalError(
      "DELIVERY_NOT_ELIGIBLE",
      "Approved content changed since this proposal was prepared. Prepare it again.",
    );
  }
  if (!eligibility.canIssueSynthetic) {
    throw new ProposalError("DELIVERY_NOT_ELIGIBLE", firstBlockingMessage(eligibility.reasons, "synthetic"));
  }

  const approvedExperience = await getCustomerProposalExperience(ctx, database, {
    proposalSetId: manifest.proposalSetId,
    context: PROPOSAL_PRESENTATION_CONTEXTS.INTERNAL_APPROVED,
    approvedOnly: true,
    selectedOptionId: manifest.recommendedOptionId,
  });
  const experience = narrowExperienceToAlternatives(approvedExperience, bound, {
    introduction: manifest.introduction,
    preferredRecommendedOptionId: manifest.recommendedOptionId,
    context: PROPOSAL_PRESENTATION_CONTEXTS.ISSUED_CUSTOMER,
  });

  const { token, hash } = createPublicConversationToken();
  const accessUrl = proposalAccessUrl(token, env);
  const replyTo = proposalReplyToAddress(manifest.id, env);
  const email = buildProposalDeliveryEmail({
    experience,
    subject: manifest.subject,
    introduction: manifest.introduction,
    accessUrl,
    replyTo,
  });
  // Synthetic issue never uses console (it would log the raw link) or Resend.
  const provider = input.provider ?? new CaptureEmailProvider();
  const now = input.now ?? new Date();
  const idempotencyKey = `proposal_delivery:${manifest.id}:${hash.slice(0, 16)}`;
  const revisionIds = bound.map((row) => row.revisionId);
  const basePayload = {
    idempotencyKey,
    manifestId: manifest.id,
    proposalSetId: manifest.proposalSetId,
    revisionIds,
    emailProvider: provider.name,
    synthetic: true,
    reserved: false,
    includesPricing: true,
  };

  const claimed = await database.$transaction(async (tx) => {
    const updated = await tx.proposalDeliveryManifest.updateMany({
      where: {
        organizationId: ctx.organizationId,
        id: manifest.id,
        status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.PREPARED,
      },
      data: {
        status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED,
        accessTokenHash: hash,
        issuedAt: now,
        experienceSnapshot: toJson(experience),
      },
    });
    if (updated.count === 0) {
      return null;
    }
    const event = await tx.communicationEvent.create({
      data: {
        organizationId: ctx.organizationId,
        channel: COMMUNICATION_CHANNELS.EMAIL,
        kind: COMMUNICATION_KINDS.PROPOSAL_DELIVERY,
        status: COMMUNICATION_STATUSES.QUEUED,
        toAddress: manifest.recipientEmail,
        subject: email.subject,
        inquiryId: manifest.inquiryId,
        payload: toJson(basePayload),
      },
    });
    await tx.proposalDeliveryManifest.update({
      where: { id: manifest.id },
      data: { communicationEventId: event.id },
    });
    return event;
  });

  if (!claimed) {
    const current = await loadManifest(ctx, database, manifest.id);
    return {
      status: "duplicate",
      manifest: toManifestView(current),
      skipReason: COMMUNICATION_SKIP_REASONS.DUPLICATE_SEND,
    };
  }

  const sendResult = await provider.send({
    to: manifest.recipientEmail,
    subject: email.subject,
    textBody: email.text,
    htmlBody: email.html,
    ...(replyTo ? { replyTo } : {}),
    idempotencyKey,
    metadata: {
      organizationId: ctx.organizationId,
      inquiryId: manifest.inquiryId,
      manifestId: manifest.id,
      kind: COMMUNICATION_KINDS.PROPOSAL_DELIVERY,
    },
  });

  if (sendResult.status !== COMMUNICATION_STATUSES.SENT) {
    const errorMessage =
      sendResult.status === COMMUNICATION_STATUSES.FAILED
        ? sendResult.errorMessage
        : "Delivery was skipped by the email transport.";
    const reverted = await database.$transaction(async (tx) => {
      await tx.communicationEvent.update({
        where: { id: claimed.id },
        data: {
          status: sendResult.status,
          skipReason:
            sendResult.status === COMMUNICATION_STATUSES.SKIPPED ? sendResult.skipReason : null,
          payload: toJson({ ...basePayload, emailProvider: sendResult.provider, errorMessage }),
        },
      });
      await tx.proposalDeliveryManifest.updateMany({
        where: { id: manifest.id, status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED },
        data: {
          status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.PREPARED,
          accessTokenHash: null,
          issuedAt: null,
        },
      });
      return tx.proposalDeliveryManifest.findUniqueOrThrow({ where: { id: manifest.id } });
    });
    await recordSecurityAudit(database, ctx, {
      action: "proposal.delivery_failed",
      resourceType: "proposal_delivery_manifest",
      resourceId: manifest.id,
      metadata: { emailProvider: sendResult.provider, status: sendResult.status },
    });
    return {
      status: "failed",
      manifest: toManifestView(reverted),
      communicationEventId: claimed.id,
      message: errorMessage,
    };
  }

  const priorIssued = await database.proposalDeliveryManifest.findMany({
    where: {
      organizationId: ctx.organizationId,
      proposalSetId: manifest.proposalSetId,
      status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED,
      id: { not: manifest.id },
    },
    orderBy: { issuedAt: "desc" },
    select: { id: true },
  });
  const supersededIds = priorIssued.map((row) => row.id);

  const issued = await database.$transaction(async (tx) => {
    await tx.communicationEvent.update({
      where: { id: claimed.id },
      data: {
        status: COMMUNICATION_STATUSES.SENT,
        providerMessageId: sendResult.providerMessageId,
        sentAt: now,
        payload: toJson({ ...basePayload, emailProvider: sendResult.provider }),
      },
    });
    await tx.proposalRevision.updateMany({
      where: {
        organizationId: ctx.organizationId,
        id: { in: revisionIds },
        status: PROPOSAL_REVISION_STATUSES.APPROVED,
      },
      data: { status: PROPOSAL_REVISION_STATUSES.SENT, sentAt: now },
    });
    if (supersededIds.length > 0) {
      await tx.proposalDeliveryManifest.updateMany({
        where: {
          organizationId: ctx.organizationId,
          id: { in: supersededIds },
          status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED,
        },
        data: {
          status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED,
          revokedAt: now,
          supersededByManifestId: manifest.id,
        },
      });
    }
    return tx.proposalDeliveryManifest.update({
      where: { id: manifest.id },
      data: { supersedesManifestId: supersededIds[0] ?? null },
    });
  });

  await recordSecurityAudit(database, ctx, {
    action: "proposal.delivery_issued",
    resourceType: "proposal_delivery_manifest",
    resourceId: manifest.id,
    metadata: {
      emailProvider: sendResult.provider,
      synthetic: true,
      revisionIds: revisionIds.join(","),
      supersededManifestIds: supersededIds.join(","),
    },
  });
  for (const supersededId of supersededIds) {
    await recordSecurityAudit(database, ctx, {
      action: "proposal.delivery_superseded",
      resourceType: "proposal_delivery_manifest",
      resourceId: supersededId,
      metadata: { supersededByManifestId: manifest.id },
    });
  }

  return {
    status: "issued",
    manifest: toManifestView(issued),
    accessUrl,
    communicationEventId: claimed.id,
    provider: sendResult.provider,
    providerMessageId: sendResult.providerMessageId,
    supersededManifestIds: supersededIds,
  };
}

// ── Revoke ──────────────────────────────────────────────────────────────────

/** Close customer access for a PREPARED or ISSUED manifest. Idempotent for REVOKED. */
export async function revokeManifestAccess(
  ctx: RequestContext,
  database: Db,
  input: { manifestId: string; now?: Date },
): Promise<ProposalDeliveryManifestView> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const manifest = await loadManifest(ctx, database, input.manifestId);
  if (manifest.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.REVOKED) {
    return toManifestView(manifest);
  }
  if (manifest.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED) {
    throw new ProposalError("MANIFEST_SUPERSEDED");
  }
  const updated = await database.proposalDeliveryManifest.updateMany({
    where: {
      organizationId: ctx.organizationId,
      id: manifest.id,
      status: {
        in: [PROPOSAL_DELIVERY_MANIFEST_STATUSES.PREPARED, PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED],
      },
    },
    data: { status: PROPOSAL_DELIVERY_MANIFEST_STATUSES.REVOKED, revokedAt: input.now ?? new Date() },
  });
  const current = await loadManifest(ctx, database, manifest.id);
  if (updated.count > 0) {
    await recordSecurityAudit(database, ctx, {
      action: "proposal.delivery_revoked",
      resourceType: "proposal_delivery_manifest",
      resourceId: manifest.id,
      metadata: { previousStatus: manifest.status },
    });
  }
  return toManifestView(current);
}

// ── Customer access ─────────────────────────────────────────────────────────

export type IssuedManifestAccessContext = {
  manifestId: string;
  organizationId: string;
  locationId: string | null;
  inquiryId: string;
};

export type IssuedExperienceAccess =
  | { status: "ok"; experience: CustomerProposalExperience; access: IssuedManifestAccessContext }
  | { status: "superseded" }
  | { status: "revoked" }
  | { status: "expired" }
  | { status: "invalid" };

/**
 * Resolve the issued snapshot for a raw access token. Fails closed for unknown, revoked,
 * superseded, or expired manifests. The raw token is never logged.
 * In 13F every issued manifest is synthetic, so Production always resolves to invalid.
 */
export async function getIssuedExperienceByAccessToken(
  database: Pick<Db, "proposalDeliveryManifest" | "organizationCapabilitySettings">,
  token: string,
  options: { now?: Date; env?: NodeJS.Dict<string> } = {},
): Promise<IssuedExperienceAccess> {
  if (isProductionRuntimeIdentity(options.env ?? process.env)) {
    return { status: "invalid" };
  }
  if (!token || !isPlausiblePublicConversationToken(token)) {
    return { status: "invalid" };
  }
  const row = await database.proposalDeliveryManifest.findUnique({
    where: { accessTokenHash: hashPublicConversationToken(token) },
  });
  if (!row) {
    return { status: "invalid" };
  }
  if (row.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED) {
    return { status: "superseded" };
  }
  if (row.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.REVOKED || row.revokedAt) {
    return { status: "revoked" };
  }
  if (row.status !== PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED) {
    return { status: "invalid" };
  }
  if (row.expiresAt && row.expiresAt.getTime() <= (options.now ?? new Date()).getTime()) {
    return { status: "expired" };
  }
  const experience = parseExperienceSnapshot(row.experienceSnapshot);
  if (!experience || experience.context !== PROPOSAL_PRESENTATION_CONTEXTS.ISSUED_CUSTOMER) {
    return { status: "invalid" };
  }
  // Indistinguishable from an unknown link so a disabled tenant leaks nothing about the token.
  const accessEnabled = await isProposalCapabilityEnabled(
    database,
    row.organizationId,
    PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_ACCESS,
    { env: options.env },
  );
  if (!accessEnabled) {
    return { status: "invalid" };
  }
  return {
    status: "ok",
    experience,
    access: {
      manifestId: row.id,
      organizationId: row.organizationId,
      locationId: row.locationId,
      inquiryId: row.inquiryId,
    },
  };
}

// ── Employee history ────────────────────────────────────────────────────────

export type ProposalCommunicationEventView = {
  id: string;
  kind: string;
  status: string;
  skipReason: string | null;
  toAddress: string | null;
  subject: string | null;
  provider: string | null;
  sentAt: string | null;
  createdAt: string;
};

export type ProposalCustomerRequestView = {
  id: string;
  manifestId: string;
  proposalRevisionId: string | null;
  kind: string;
  message: string;
  status: string;
  employeeResponseMessage: string | null;
  createdAt: string;
  respondedAt: string | null;
  resolvedAt: string | null;
};

export type ProposalInboundMessageView = {
  id: string;
  manifestId: string | null;
  fromAddress: string | null;
  subject: string | null;
  textExcerpt: string;
  correlationStatus: string;
  createdAt: string;
};

export type InquiryProposalCommunications = {
  manifests: ProposalDeliveryManifestView[];
  checkoutAttempts: EmployeeCheckoutAttemptView[];
  events: ProposalCommunicationEventView[];
  requests: ProposalCustomerRequestView[];
  inboundMessages: ProposalInboundMessageView[];
};

function readPayloadProvider(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const value = (payload as Record<string, unknown>).emailProvider;
  return typeof value === "string" ? value : null;
}

export async function listInquiryProposalCommunications(
  ctx: RequestContext,
  database: Db,
  input: { inquiryId: string },
): Promise<InquiryProposalCommunications> {
  const [canViewComms, canViewInquiries] = await Promise.all([
    hasPermission(ctx, PERMISSIONS.COMMUNICATIONS_VIEW, database),
    hasPermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database),
  ]);
  if (!canViewComms && !canViewInquiries) {
    throw new ProposalError("FORBIDDEN");
  }
  await requireProposalWorkspace(database, ctx.organizationId);
  const where = { organizationId: ctx.organizationId, inquiryId: input.inquiryId };
  const [manifests, events, requests, inbound, attempts] = await Promise.all([
    database.proposalDeliveryManifest.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
    database.communicationEvent.findMany({
      where: { ...where, kind: { in: [...PROPOSAL_COMMUNICATION_KINDS] } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    database.proposalCustomerRequest.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }),
    database.proposalInboundMessage.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
    database.proposalCheckoutAttempt.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return {
    manifests: manifests.map(toManifestView),
    checkoutAttempts: attempts.map(toEmployeeCheckoutView),
    events: events.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      skipReason: row.skipReason,
      toAddress: row.toAddress,
      subject: row.subject,
      provider: readPayloadProvider(row.payload),
      sentAt: iso(row.sentAt),
      createdAt: row.createdAt.toISOString(),
    })),
    requests: requests.map((row) => ({
      id: row.id,
      manifestId: row.manifestId,
      proposalRevisionId: row.proposalRevisionId,
      kind: row.kind,
      message: row.message,
      status: row.status,
      employeeResponseMessage: row.employeeResponseMessage,
      createdAt: row.createdAt.toISOString(),
      respondedAt: iso(row.respondedAt),
      resolvedAt: iso(row.resolvedAt),
    })),
    inboundMessages: inbound.map((row) => ({
      id: row.id,
      manifestId: row.manifestId,
      fromAddress: row.fromAddress,
      subject: row.subject,
      textExcerpt: row.textBody.slice(0, 500),
      correlationStatus: row.correlationStatus,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

// ── Revision follow-up ──────────────────────────────────────────────────────

/**
 * Start a new draft from an issued alternative. Issued content stays frozen in the
 * manifest snapshot; the customer keeps the prior link until a replacement is issued.
 */
export async function createDraftFromIssuedManifest(
  ctx: RequestContext,
  database: Db,
  input: { manifestId: string; optionId: string },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const manifest = await loadManifest(ctx, database, input.manifestId);
  const bound = parseManifestAlternatives(manifest.alternativesSnapshot).find(
    (row) => row.optionId === input.optionId,
  );
  if (!bound) {
    throw new ProposalError("NOT_FOUND");
  }
  const option = await database.proposalOption.findFirst({
    where: { organizationId: ctx.organizationId, id: input.optionId, archivedAt: null },
    select: { currentRevisionId: true },
  });
  if (!option) {
    throw new ProposalError("NOT_FOUND");
  }
  if (option.currentRevisionId !== bound.revisionId) {
    throw new ProposalError(
      "INVALID_INPUT",
      "This alternative already has a newer revision. Continue editing the current draft.",
    );
  }
  return createDraftRevisionFrom(ctx, database, {
    proposalOptionId: input.optionId,
    fromRevisionId: bound.revisionId,
  });
}
