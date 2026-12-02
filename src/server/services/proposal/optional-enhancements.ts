/**
 * Optional enhancements on a proposal revision (Phase 13G).
 *
 * Employees offer catalog products as optional add-ons on a DRAFT revision. Prices are resolved
 * on the server with the same catalog quote as proposal lines and frozen with the revision on
 * approval. Customers choose quantities at checkout; selections never mutate the revision.
 * One enhancement unit = one catalog quote at the revision guest count.
 */

import type { PrismaClient } from "@/generated/prisma/client";

import type { CustomerOptionalEnhancement } from "@/modules/proposals/customer-contract";
import { ProposalError } from "@/server/errors";
import { requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { requireProposalWorkspace } from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import { quoteCatalogProductForRevision } from "@/server/services/proposal/proposal-service";
import { computeProposalTax, taxCentsForTotals } from "@/server/services/proposal/tax";
import { PERMISSIONS } from "@/types/permissions";
import { PROPOSAL_PRICING_SOURCES, PROPOSAL_REVISION_STATUSES, PROPOSAL_TAX_STATES } from "@/types/proposal";

type Db = PrismaClient;
type EnhancementTx = Pick<Db, "proposalOptionalEnhancement">;

export const ENHANCEMENT_MAX_QUANTITY = 50;
export const ENHANCEMENTS_PER_REVISION_MAX = 12;

export type OptionalEnhancementLimits = {
  minQuantity: number;
  maxQuantity: number;
  defaultQuantity: number;
};

/** Frozen enhancement shape stored in approval snapshots and used as checkout price authority. */
export type OptionalEnhancementSnapshot = {
  id: string;
  productId: string;
  name: string;
  description: string | null;
  unitLabel: string | null;
  unitPriceCents: number;
  unitTaxCents: number;
  pricingMethod: string | null;
  currency: string;
  minQuantity: number;
  maxQuantity: number;
  defaultQuantity: number;
  durationMinutes: number | null;
  displayOrder: number;
  taxTreatment: string | null;
};

export function validateEnhancementLimits(limits: OptionalEnhancementLimits): string | null {
  const values = [limits.minQuantity, limits.maxQuantity, limits.defaultQuantity];
  if (values.some((value) => !Number.isInteger(value) || value < 0)) {
    return "Quantities must be whole numbers of zero or more.";
  }
  if (limits.maxQuantity < 1 || limits.maxQuantity > ENHANCEMENT_MAX_QUANTITY) {
    return `Maximum quantity must be between 1 and ${ENHANCEMENT_MAX_QUANTITY}.`;
  }
  if (limits.minQuantity > limits.maxQuantity) {
    return "Minimum quantity cannot exceed the maximum.";
  }
  if (limits.defaultQuantity < limits.minQuantity || limits.defaultQuantity > limits.maxQuantity) {
    return "Default quantity must be between the minimum and maximum.";
  }
  return null;
}

async function loadEditableRevision(database: Db, organizationId: string, revisionId: string) {
  const revision = await database.proposalRevision.findFirst({
    where: { organizationId, id: revisionId },
    include: { option: { include: { proposalSet: { select: { locationId: true } } } } },
  });
  if (!revision) {
    throw new ProposalError("NOT_FOUND");
  }
  if (revision.status !== PROPOSAL_REVISION_STATUSES.DRAFT) {
    throw new ProposalError("REVISION_NOT_EDITABLE");
  }
  return revision;
}

/** Bump the draft version so a stale approval or edit fails with VERSION_CONFLICT. */
async function bumpDraftVersion(database: Db, organizationId: string, revisionId: string, expectedVersion: number) {
  const updated = await database.proposalRevision.updateMany({
    where: {
      organizationId,
      id: revisionId,
      version: expectedVersion,
      status: PROPOSAL_REVISION_STATUSES.DRAFT,
    },
    data: { version: { increment: 1 } },
  });
  if (updated.count !== 1) {
    throw new ProposalError("VERSION_CONFLICT");
  }
}

export async function addOptionalEnhancement(
  ctx: RequestContext,
  database: Db,
  input: {
    revisionId: string;
    productId: string;
    expectedVersion: number;
    durationMinutes?: number | null;
    /** Rejected if provided — prices are server-resolved. */
    unitPriceCents?: number;
  } & OptionalEnhancementLimits,
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  if (typeof input.unitPriceCents === "number") {
    throw new ProposalError("FORBIDDEN", "Browser-supplied unit prices are not accepted.");
  }
  const limitError = validateEnhancementLimits(input);
  if (limitError) {
    throw new ProposalError("INVALID_INPUT", limitError);
  }
  const revision = await loadEditableRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  if (revision.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
    throw new ProposalError("WP_BASELINE_CATALOG_MIX");
  }
  const existing = await database.proposalOptionalEnhancement.findMany({
    where: { organizationId: ctx.organizationId, proposalRevisionId: revision.id },
    select: { productId: true, displayOrder: true },
  });
  if (existing.length >= ENHANCEMENTS_PER_REVISION_MAX) {
    throw new ProposalError("INVALID_INPUT", `A proposal can offer at most ${ENHANCEMENTS_PER_REVISION_MAX} enhancements.`);
  }
  if (existing.some((row) => row.productId === input.productId)) {
    throw new ProposalError("INVALID_INPUT", "That item is already offered as an enhancement.");
  }

  const locationId = revision.option.proposalSet.locationId;
  const product = await database.product.findFirst({
    where: { organizationId: ctx.organizationId, id: input.productId },
    include: { prices: true },
  });
  if (!product || !product.active) {
    throw new ProposalError("CATALOG_ITEM_INELIGIBLE");
  }
  if (product.locationId && locationId && product.locationId !== locationId) {
    throw new ProposalError("CATALOG_ITEM_INELIGIBLE");
  }
  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { timezone: true },
  });
  const quote = quoteCatalogProductForRevision({
    product,
    revision,
    timeZone: org.timezone,
    quantity: 1,
    durationMinutes: input.durationMinutes,
  });
  const unitPriceCents = quote.extendedCents;
  if (unitPriceCents <= 0) {
    throw new ProposalError("PRICING_INCOMPLETE");
  }
  const tax = await computeProposalTax(database, {
    organizationId: ctx.organizationId,
    locationId,
    eventDate: revision.eventDate ? revision.eventDate.toISOString().slice(0, 10) : null,
    lines: [
      { productId: product.id, name: product.name, quantity: 1, extendedCents: unitPriceCents, unitLabel: quote.unitLabel },
    ],
  });
  if (tax.state === PROPOSAL_TAX_STATES.UNRESOLVED) {
    throw new ProposalError("PRICING_INCOMPLETE", "Tax for that item could not be calculated.");
  }
  const requirementRows = await database.productResourceRequirement.findMany({
    where: { organizationId: ctx.organizationId, productId: product.id },
    select: { resourceTypeId: true, quantityRule: true, quantity: true, durationMinutes: true },
  });

  const displayOrder = existing.reduce((max, row) => Math.max(max, row.displayOrder), -1) + 1;
  await bumpDraftVersion(database, ctx.organizationId, revision.id, input.expectedVersion);
  const created = await database.proposalOptionalEnhancement.create({
    data: {
      organizationId: ctx.organizationId,
      proposalRevisionId: revision.id,
      productId: product.id,
      name: product.name,
      description: product.shortDescription,
      unitLabel: quote.unitLabel,
      unitPriceCents,
      unitTaxCents: taxCentsForTotals(tax),
      pricingMethod: quote.pricingMethod,
      currency: revision.currency,
      minQuantity: input.minQuantity,
      maxQuantity: input.maxQuantity,
      defaultQuantity: input.defaultQuantity,
      durationMinutes: input.durationMinutes ?? product.durationMinutes,
      displayOrder,
      taxTreatment: tax.state,
      resourceRequirementsSnapshot: requirementRows,
    },
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.enhancement_added",
    resourceType: "proposal_optional_enhancement",
    resourceId: created.id,
    metadata: { revisionId: revision.id, productId: product.id, unitPriceCents },
  });
  return created;
}

export async function removeOptionalEnhancement(
  ctx: RequestContext,
  database: Db,
  input: { enhancementId: string; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const row = await database.proposalOptionalEnhancement.findFirst({
    where: { organizationId: ctx.organizationId, id: input.enhancementId },
  });
  if (!row) {
    throw new ProposalError("NOT_FOUND");
  }
  const revision = await loadEditableRevision(database, ctx.organizationId, row.proposalRevisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  await bumpDraftVersion(database, ctx.organizationId, revision.id, input.expectedVersion);
  await database.proposalOptionalEnhancement.delete({ where: { id: row.id } });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.enhancement_removed",
    resourceType: "proposal_optional_enhancement",
    resourceId: row.id,
    metadata: { revisionId: revision.id },
  });
}

export async function reorderOptionalEnhancements(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string; orderedEnhancementIds: string[]; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const revision = await loadEditableRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  const rows = await database.proposalOptionalEnhancement.findMany({
    where: { organizationId: ctx.organizationId, proposalRevisionId: revision.id },
    select: { id: true },
  });
  const known = new Set(rows.map((row) => row.id));
  const ordered = input.orderedEnhancementIds;
  if (ordered.length !== known.size || new Set(ordered).size !== ordered.length || ordered.some((id) => !known.has(id))) {
    throw new ProposalError("INVALID_ORDERING");
  }
  await bumpDraftVersion(database, ctx.organizationId, revision.id, input.expectedVersion);
  await database.$transaction(
    ordered.map((id, index) =>
      database.proposalOptionalEnhancement.update({ where: { id }, data: { displayOrder: index } }),
    ),
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.enhancements_reordered",
    resourceType: "proposal_revision",
    resourceId: revision.id,
  });
}

export async function listRevisionEnhancements(
  database: EnhancementTx,
  organizationId: string,
  revisionId: string,
): Promise<OptionalEnhancementSnapshot[]> {
  const rows = await database.proposalOptionalEnhancement.findMany({
    where: { organizationId, proposalRevisionId: revisionId },
    orderBy: { displayOrder: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    productId: row.productId,
    name: row.name,
    description: row.description,
    unitLabel: row.unitLabel,
    unitPriceCents: row.unitPriceCents,
    unitTaxCents: row.unitTaxCents,
    pricingMethod: row.pricingMethod,
    currency: row.currency,
    minQuantity: row.minQuantity,
    maxQuantity: row.maxQuantity,
    defaultQuantity: row.defaultQuantity,
    durationMinutes: row.durationMinutes,
    displayOrder: row.displayOrder,
    taxTreatment: row.taxTreatment,
  }));
}

/** Customer-safe allowlist. Never exposes product ids or pricing provenance. */
export function toCustomerEnhancements(
  rows: readonly OptionalEnhancementSnapshot[],
  optionId: string,
): CustomerOptionalEnhancement[] {
  return rows.map((row) => ({
    enhancementId: row.id,
    name: row.name,
    description: row.description,
    unitLabel: row.unitLabel,
    unitPriceCents: row.unitPriceCents,
    unitTaxCents: row.unitTaxCents,
    currency: row.currency,
    minQuantity: row.minQuantity,
    maxQuantity: row.maxQuantity,
    defaultQuantity: row.defaultQuantity,
    durationMinutes: row.durationMinutes,
    compatibleOptionIds: [optionId],
  }));
}

/** Read the frozen enhancement list from an approval snapshot. Unknown shapes yield []. */
export function readSnapshotEnhancements(approvalSnapshot: unknown): OptionalEnhancementSnapshot[] {
  if (!approvalSnapshot || typeof approvalSnapshot !== "object" || Array.isArray(approvalSnapshot)) {
    return [];
  }
  const list = (approvalSnapshot as Record<string, unknown>).optionalEnhancements;
  if (!Array.isArray(list)) {
    return [];
  }
  return list.flatMap((item): OptionalEnhancementSnapshot[] => {
    if (!item || typeof item !== "object") {
      return [];
    }
    const row = item as Record<string, unknown>;
    const int = (value: unknown) => typeof value === "number" && Number.isInteger(value);
    if (
      typeof row.id !== "string" ||
      typeof row.productId !== "string" ||
      typeof row.name !== "string" ||
      typeof row.currency !== "string" ||
      !int(row.unitPriceCents) ||
      !int(row.unitTaxCents) ||
      !int(row.minQuantity) ||
      !int(row.maxQuantity) ||
      !int(row.defaultQuantity)
    ) {
      return [];
    }
    return [
      {
        id: row.id,
        productId: row.productId,
        name: row.name,
        description: typeof row.description === "string" ? row.description : null,
        unitLabel: typeof row.unitLabel === "string" ? row.unitLabel : null,
        unitPriceCents: row.unitPriceCents as number,
        unitTaxCents: row.unitTaxCents as number,
        pricingMethod: typeof row.pricingMethod === "string" ? row.pricingMethod : null,
        currency: row.currency,
        minQuantity: row.minQuantity as number,
        maxQuantity: row.maxQuantity as number,
        defaultQuantity: row.defaultQuantity as number,
        durationMinutes: typeof row.durationMinutes === "number" ? row.durationMinutes : null,
        displayOrder: typeof row.displayOrder === "number" ? row.displayOrder : 0,
        taxTreatment: typeof row.taxTreatment === "string" ? row.taxTreatment : null,
      },
    ];
  });
}

/** Copy enhancements onto a new draft revision (revision-from-issued / duplicate). */
export async function copyOptionalEnhancements(
  tx: EnhancementTx,
  input: { organizationId: string; fromRevisionId: string; toRevisionId: string },
) {
  const rows = await tx.proposalOptionalEnhancement.findMany({
    where: { organizationId: input.organizationId, proposalRevisionId: input.fromRevisionId },
    orderBy: { displayOrder: "asc" },
  });
  if (rows.length === 0) {
    return;
  }
  await tx.proposalOptionalEnhancement.createMany({
    data: rows.map((row) => ({
      organizationId: input.organizationId,
      proposalRevisionId: input.toRevisionId,
      productId: row.productId,
      name: row.name,
      description: row.description,
      unitLabel: row.unitLabel,
      unitPriceCents: row.unitPriceCents,
      unitTaxCents: row.unitTaxCents,
      pricingMethod: row.pricingMethod,
      currency: row.currency,
      minQuantity: row.minQuantity,
      maxQuantity: row.maxQuantity,
      defaultQuantity: row.defaultQuantity,
      durationMinutes: row.durationMinutes,
      displayOrder: row.displayOrder,
      taxTreatment: row.taxTreatment,
      resourceRequirementsSnapshot: row.resourceRequirementsSnapshot ?? undefined,
    })),
  });
}
