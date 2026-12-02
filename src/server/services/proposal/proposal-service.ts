import type { PrismaClient } from "@/generated/prisma/client";

import {
  catalogPriceFromRow,
  priceProduct,
} from "@/server/catalog/pricing";
import { AuthorizationError, ProposalError } from "@/server/errors";
import { hasPermission, requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { requireProposalWorkspace } from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import {
  approveProposalRevisionInternal,
} from "@/server/services/proposal/approval";
import {
  staleAvailabilityData,
  toJsonValue,
} from "@/server/services/proposal/availability";
import { copyItineraryEntries } from "@/server/services/proposal/itinerary";
import { copyOptionalEnhancements } from "@/server/services/proposal/optional-enhancements";
import { recalculateProposalMoney } from "@/server/services/proposal/recalc";
import {
  computeProposalTax,
  taxCentsForTotals,
  taxLinesFromRows,
  type ProposalTaxOutcome,
} from "@/server/services/proposal/tax";
import { minutesToClock, parseClockToMinutes } from "@/server/resources/time-window";
import { PERMISSIONS } from "@/types/permissions";
import {
  PROPOSAL_LINE_ORIGINS,
  PROPOSAL_PRICING_SOURCES,
  PROPOSAL_REVISION_STATUSES,
} from "@/types/proposal";

type Db = PrismaClient;

function assertSameOrg(ctx: RequestContext, organizationId: string) {
  if (ctx.organizationId !== organizationId) {
    throw new ProposalError("CROSS_TENANT");
  }
}

async function requireInquiryManage(ctx: RequestContext, database: Db) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
}

async function loadDraftRevision(database: Db, organizationId: string, revisionId: string) {
  const revision = await database.proposalRevision.findFirst({
    where: { organizationId, id: revisionId },
    include: {
      lineItems: { orderBy: { sortOrder: "asc" } },
      option: { include: { proposalSet: true } },
    },
  });
  if (!revision) {
    throw new ProposalError("NOT_FOUND");
  }
  if (revision.status !== PROPOSAL_REVISION_STATUSES.DRAFT) {
    throw new ProposalError("REVISION_NOT_EDITABLE");
  }
  return revision;
}

function withTaxProvenance(existing: unknown, outcome: ProposalTaxOutcome): Record<string, unknown> {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  return {
    ...base,
    tax: {
      state: outcome.state,
      status: outcome.status,
      engineVersion: outcome.breakdown.engineVersion,
      // Surfaced so the UI never renders unresolved tax as a verified $0.
      pricingIncomplete: outcome.pricingIncomplete,
      chargeable: outcome.chargeable,
      unresolvedReasons: outcome.unresolvedReasons,
    },
  };
}

/**
 * Recompute subtotal/tax/total/deposit from stored lines and bump the version.
 * Tax comes from the tenant tax engine. Unresolved, disabled, or non-collected tax adds 0 to the
 * total, but the breakdown and an incomplete flag are stored so it is never shown as a verified $0.
 */
async function persistTotals(
  database: Db,
  organizationId: string,
  revisionId: string,
  depositPercent: number | null | undefined,
  expectedVersion: number,
  options: { invalidateAvailability?: boolean } = {},
) {
  const [revision, lines] = await Promise.all([
    database.proposalRevision.findFirstOrThrow({
      where: { organizationId, id: revisionId },
      select: {
        eventDate: true,
        availabilityStatus: true,
        pricingProvenance: true,
        option: { select: { proposalSet: { select: { locationId: true } } } },
      },
    }),
    database.proposalLineItem.findMany({
      where: { organizationId, proposalRevisionId: revisionId },
      orderBy: { sortOrder: "asc" },
    }),
  ]);
  const tax = await computeProposalTax(database, {
    organizationId,
    locationId: revision.option.proposalSet.locationId,
    eventDate: revision.eventDate ? revision.eventDate.toISOString().slice(0, 10) : null,
    lines: taxLinesFromRows(lines),
  });
  const money = recalculateProposalMoney({
    lines: lines.map((line) => ({ extendedCents: line.extendedCents })),
    depositPercent,
    taxCents: taxCentsForTotals(tax),
  });
  const updated = await database.proposalRevision.updateMany({
    where: { organizationId, id: revisionId, version: expectedVersion },
    data: {
      subtotalCents: money.subtotalCents,
      taxCents: money.taxCents,
      totalCents: money.totalCents,
      depositPercentSnapshot: money.depositPercentSnapshot,
      depositPreviewCents: money.depositPreviewCents,
      taxBreakdown: toJsonValue(tax.breakdown),
      pricingProvenance: toJsonValue(withTaxProvenance(revision.pricingProvenance, tax)),
      ...(options.invalidateAvailability ? staleAvailabilityData(revision.availabilityStatus) : {}),
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  return { ...money, taxState: tax.state, taxPricingIncomplete: tax.pricingIncomplete };
}

/** Recalculate tax/totals on a draft without changing lines (e.g. after tax settings change). */
export async function recalculateRevisionTotals(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string; expectedVersion: number },
) {
  await requireInquiryManage(ctx, database);
  const revision = await loadDraftRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { depositPercent: true },
  });
  const money = await persistTotals(
    database,
    ctx.organizationId,
    revision.id,
    org.depositPercent,
    input.expectedVersion,
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.totals_recalculated",
    resourceType: "proposal_revision",
    resourceId: revision.id,
  });
  return money;
}

export async function ensureProposalSetForInquiry(
  ctx: RequestContext,
  database: Db,
  input: { inquiryId: string },
) {
  await requireInquiryManage(ctx, database);
  const inquiry = await database.inquiry.findFirst({
    where: { organizationId: ctx.organizationId, id: input.inquiryId },
    select: { id: true, organizationId: true, locationId: true },
  });
  if (!inquiry) {
    throw new ProposalError("NOT_FOUND");
  }
  assertSameOrg(ctx, inquiry.organizationId);

  const existing = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, inquiryId: inquiry.id },
  });
  if (existing) {
    return existing;
  }

  const created = await database.proposalSet.create({
    data: {
      organizationId: ctx.organizationId,
      inquiryId: inquiry.id,
      locationId: inquiry.locationId,
      createdByUserProfileId: ctx.userId,
    },
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.set_created",
    resourceType: "proposal_set",
    resourceId: created.id,
    metadata: { inquiryId: inquiry.id },
  });
  return created;
}

export async function createProposalOption(
  ctx: RequestContext,
  database: Db,
  input: {
    proposalSetId: string;
    title: string;
    customerDescription?: string | null;
    expectedSetVersion?: never;
  },
) {
  await requireInquiryManage(ctx, database);
  const title = input.title.trim();
  if (!title) {
    throw new ProposalError("INVALID_INPUT", "Proposal title is required.");
  }

  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    include: {
      options: { select: { displayOrder: true } },
      organization: { select: { currency: true, depositPercent: true, timezone: true } },
      inquiry: {
        select: {
          desiredDate: true,
          desiredStartTime: true,
          guestCount: true,
          desiredDurationMinutes: true,
        },
      },
    },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }

  const displayOrder =
    set.options.reduce((max, row) => Math.max(max, row.displayOrder), -1) + 1;

  const option = await database.$transaction(async (tx) => {
    const createdOption = await tx.proposalOption.create({
      data: {
        organizationId: ctx.organizationId,
        proposalSetId: set.id,
        title,
        customerDescription: input.customerDescription?.trim() || null,
        displayOrder,
        createdByUserProfileId: ctx.userId,
      },
    });
    const revision = await tx.proposalRevision.create({
      data: {
        organizationId: ctx.organizationId,
        proposalOptionId: createdOption.id,
        revisionNumber: 1,
        status: PROPOSAL_REVISION_STATUSES.DRAFT,
        version: 1,
        eventDate: set.inquiry.desiredDate,
        startTime: set.inquiry.desiredStartTime,
        guestCount: set.inquiry.guestCount,
        currency: set.organization.currency,
        pricingSource: PROPOSAL_PRICING_SOURCES.CATALOG,
        depositPercentSnapshot: set.organization.depositPercent,
        createdByUserProfileId: ctx.userId,
      },
    });
    await tx.proposalOption.update({
      where: { id: createdOption.id },
      data: { currentRevisionId: revision.id },
    });
    if (!set.recommendedOptionId && displayOrder === 0) {
      await tx.proposalSet.update({
        where: { id: set.id },
        data: { recommendedOptionId: createdOption.id },
      });
    }
    return createdOption;
  });

  await recordSecurityAudit(database, ctx, {
    action: "proposal.option_created",
    resourceType: "proposal_option",
    resourceId: option.id,
    metadata: { proposalSetId: set.id, title },
  });
  return option;
}

export async function updateProposalOption(
  ctx: RequestContext,
  database: Db,
  input: {
    proposalOptionId: string;
    title?: string;
    customerDescription?: string | null;
    internalNote?: string | null;
  },
) {
  await requireInquiryManage(ctx, database);
  const option = await database.proposalOption.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalOptionId },
  });
  if (!option) {
    throw new ProposalError("NOT_FOUND");
  }
  const data: {
    title?: string;
    customerDescription?: string | null;
    internalNote?: string | null;
  } = {};
  if (typeof input.title === "string") {
    const title = input.title.trim();
    if (!title) {
      throw new ProposalError("INVALID_INPUT", "Proposal title is required.");
    }
    data.title = title;
  }
  if (input.customerDescription !== undefined) {
    data.customerDescription = input.customerDescription?.trim() || null;
  }
  if (input.internalNote !== undefined) {
    data.internalNote = input.internalNote?.trim() || null;
  }
  const updated = await database.proposalOption.update({
    where: { id: option.id },
    data,
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.option_updated",
    resourceType: "proposal_option",
    resourceId: updated.id,
  });
  return updated;
}

export async function setRecommendedProposalOption(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string; proposalOptionId: string },
) {
  await requireInquiryManage(ctx, database);
  const option = await database.proposalOption.findFirst({
    where: {
      organizationId: ctx.organizationId,
      id: input.proposalOptionId,
      proposalSetId: input.proposalSetId,
      archivedAt: null,
    },
  });
  if (!option) {
    throw new ProposalError("NOT_FOUND");
  }
  return database.proposalSet.update({
    where: { id: input.proposalSetId },
    data: { recommendedOptionId: option.id },
  });
}

export async function reorderProposalOptions(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string; orderedOptionIds: string[] },
) {
  await requireInquiryManage(ctx, database);
  const options = await database.proposalOption.findMany({
    where: {
      organizationId: ctx.organizationId,
      proposalSetId: input.proposalSetId,
      archivedAt: null,
    },
    select: { id: true },
  });
  const existing = new Set(options.map((row) => row.id));
  if (
    input.orderedOptionIds.length !== existing.size ||
    new Set(input.orderedOptionIds).size !== input.orderedOptionIds.length ||
    input.orderedOptionIds.some((id) => !existing.has(id))
  ) {
    throw new ProposalError("INVALID_ORDERING");
  }
  await database.$transaction(
    input.orderedOptionIds.map((id, index) =>
      database.proposalOption.update({
        where: { id },
        data: { displayOrder: index },
      }),
    ),
  );
  return { ok: true as const };
}

export async function getProposalSet(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string } | { inquiryId: string },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const set = await database.proposalSet.findFirst({
    where:
      "proposalSetId" in input
        ? { organizationId: ctx.organizationId, id: input.proposalSetId }
        : { organizationId: ctx.organizationId, inquiryId: input.inquiryId },
    include: {
      options: {
        where: { archivedAt: null },
        orderBy: { displayOrder: "asc" },
        include: {
          revisions: {
            orderBy: { revisionNumber: "desc" },
            take: 5,
            include: {
              lineItems: { orderBy: { sortOrder: "asc" } },
              itineraryEntries: { orderBy: { sortOrder: "asc" } },
              optionalEnhancements: { orderBy: { displayOrder: "asc" } },
            },
          },
        },
      },
    },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }
  return set;
}

export async function listEligibleCatalogProducts(
  ctx: RequestContext,
  database: Db,
  input: {
    proposalSetId: string;
    search?: string;
    categoryId?: string;
    kind?: string;
  },
) {
  await requireInquiryManage(ctx, database);
  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    select: { locationId: true },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }
  const search = input.search?.trim();
  const categoryId = input.categoryId?.trim();
  const kind = input.kind?.trim();
  return database.product.findMany({
    where: {
      organizationId: ctx.organizationId,
      active: true,
      ...(categoryId ? { categoryId } : {}),
      ...(kind ? { kind } : {}),
      AND: [
        set.locationId
          ? { OR: [{ locationId: null }, { locationId: set.locationId }] }
          : {},
        search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { slug: { contains: search, mode: "insensitive" } },
                { shortDescription: { contains: search, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    },
    include: {
      category: { select: { id: true, slug: true, name: true } },
      prices: true,
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    take: 100,
  });
}

export async function listProposalCatalogCategories(
  ctx: RequestContext,
  database: Db,
  input: { proposalSetId: string },
) {
  await requireInquiryManage(ctx, database);
  const set = await database.proposalSet.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalSetId },
    select: { id: true },
  });
  if (!set) {
    throw new ProposalError("NOT_FOUND");
  }
  return database.productCategory.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, slug: true, name: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

type CatalogProductForQuote = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  audience: string;
  durationMinutes: number | null;
  minGuests: number | null;
  maxGuests: number | null;
  weekendOnly: boolean;
  fulfillmentGroup: string | null;
  prices: Parameters<typeof catalogPriceFromRow>[0][];
};

/**
 * Authoritative catalog price for `quantity` of a product on one revision (server-resolved only).
 * Fixed/platter/combo strategies scale by explicit quantity; per-guest strategies price the group.
 */
export function quoteCatalogProductForRevision(input: {
  product: CatalogProductForQuote;
  revision: { eventDate: Date | null; startTime: string | null; guestCount: number | null };
  timeZone: string;
  quantity: number;
  durationMinutes?: number | null;
}): { unitPriceCents: number; extendedCents: number; unitLabel: string | null; pricingMethod: string | null } {
  const { product, revision } = input;
  const eventDate =
    revision.eventDate instanceof Date
      ? revision.eventDate.toISOString().slice(0, 10)
      : null;
  // Guest count is not a duration. Fall back to the catalog duration, then one hour.
  const durationMinutes = input.durationMinutes ?? product.durationMinutes ?? 60;
  const quote = priceProduct(
    {
      id: product.id,
      slug: product.slug,
      name: product.name,
      kind: product.kind,
      audience: product.audience,
      durationMinutes: product.durationMinutes,
      minGuests: product.minGuests,
      maxGuests: product.maxGuests,
      weekendOnly: product.weekendOnly,
      fulfillmentGroup: product.fulfillmentGroup,
      serving: null,
      prices: product.prices.map(catalogPriceFromRow),
    },
    {
      guestCount: revision.guestCount && revision.guestCount > 0 ? revision.guestCount : input.quantity,
      eventDate,
      startTime: revision.startTime,
      timeZone: input.timeZone,
      durationMinutes: typeof durationMinutes === "number" && durationMinutes > 0 ? durationMinutes : 60,
    },
  );
  if (!quote.pricingComplete || quote.lineItems.length === 0) {
    throw new ProposalError("PRICING_INCOMPLETE");
  }
  const primary = quote.lineItems[0]!;
  const strategy = product.prices[0]?.strategy ?? "";
  const scalesByExplicitQuantity =
    strategy.includes("FIXED") ||
    strategy === "FOOD_PER_PLATTER" ||
    strategy === "FOOD_PER_COMBO";
  const unitPriceCents = primary.unitPriceCents;
  const extendedCents = scalesByExplicitQuantity
    ? unitPriceCents * input.quantity
    : quote.totalCents;
  // Never invent a zero for incomplete quotes; pricingComplete already gated above.
  if (extendedCents < 0) {
    throw new ProposalError("PRICING_INCOMPLETE");
  }
  return {
    unitPriceCents,
    extendedCents,
    unitLabel: primary.unitLabel ?? null,
    pricingMethod: product.prices[0]?.strategy ?? null,
  };
}

export async function addCatalogLineItem(
  ctx: RequestContext,
  database: Db,
  input: {
    revisionId: string;
    productId: string;
    quantity: number;
    durationMinutes?: number | null;
    expectedVersion: number;
    /** Rejected if provided — prices are server-resolved. */
    unitPriceCents?: number;
  },
) {
  await requireInquiryManage(ctx, database);
  if (typeof input.unitPriceCents === "number") {
    throw new ProposalError("FORBIDDEN", "Browser-supplied unit prices are not accepted.");
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new ProposalError("INVALID_INPUT", "Quantity must be a positive integer.");
  }

  const revision = await loadDraftRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  if (revision.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
    throw new ProposalError("WP_BASELINE_CATALOG_MIX");
  }

  const set = revision.option.proposalSet;
  const product = await database.product.findFirst({
    where: { organizationId: ctx.organizationId, id: input.productId },
    include: { prices: true },
  });
  if (!product || !product.active) {
    throw new ProposalError("CATALOG_ITEM_INELIGIBLE");
  }
  if (product.locationId && set.locationId && product.locationId !== set.locationId) {
    throw new ProposalError("CATALOG_ITEM_INELIGIBLE");
  }

  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { depositPercent: true, timezone: true },
  });

  const { unitPriceCents, extendedCents, unitLabel } = quoteCatalogProductForRevision({
    product,
    revision,
    timeZone: org.timezone,
    quantity: input.quantity,
    durationMinutes: input.durationMinutes,
  });

  const sortOrder =
    revision.lineItems.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

  await database.proposalLineItem.create({
    data: {
      organizationId: ctx.organizationId,
      proposalRevisionId: revision.id,
      origin: PROPOSAL_LINE_ORIGINS.CATALOG,
      productId: product.id,
      productSlugSnapshot: product.slug,
      name: product.name,
      description: product.shortDescription,
      quantity: input.quantity,
      durationMinutes: input.durationMinutes ?? product.durationMinutes,
      unitLabel,
      pricingMethod: product.prices[0]?.strategy ?? null,
      unitPriceCents,
      extendedCents,
      pricingSource: PROPOSAL_PRICING_SOURCES.CATALOG,
      sortOrder,
    },
  });

  const money = await persistTotals(
    database,
    ctx.organizationId,
    revision.id,
    org.depositPercent,
    input.expectedVersion,
    { invalidateAvailability: true },
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.line_added",
    resourceType: "proposal_line_item",
    resourceId: revision.id,
    metadata: { productId: product.id, origin: "CATALOG" },
  });
  return money;
}

export async function updateCatalogLineItemQuantity(
  ctx: RequestContext,
  database: Db,
  input: {
    lineItemId: string;
    quantity: number;
    durationMinutes?: number | null;
    expectedVersion: number;
  },
) {
  await requireInquiryManage(ctx, database);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new ProposalError("INVALID_INPUT", "Quantity must be a positive integer.");
  }
  const line = await database.proposalLineItem.findFirst({
    where: { organizationId: ctx.organizationId, id: input.lineItemId },
  });
  if (!line) {
    throw new ProposalError("NOT_FOUND");
  }
  if (line.origin === PROPOSAL_LINE_ORIGINS.ADHOC) {
    throw new ProposalError("ADHOC_MATERIAL_EDIT_FORBIDDEN");
  }
  if (!line.productId) {
    throw new ProposalError("INVALID_INPUT");
  }

  const revision = await loadDraftRevision(database, ctx.organizationId, line.proposalRevisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  if (revision.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
    throw new ProposalError("WP_BASELINE_CATALOG_MIX");
  }

  // Replacing the line would null the itinerary link; remember it so the schedule stays attached.
  const linkedEntries = await database.proposalItineraryEntry.findMany({
    where: { organizationId: ctx.organizationId, proposalLineItemId: line.id },
    select: { id: true },
  });
  await database.proposalLineItem.delete({ where: { id: line.id } });
  const money = await addCatalogLineItem(ctx, database, {
    revisionId: revision.id,
    productId: line.productId,
    quantity: input.quantity,
    durationMinutes:
      input.durationMinutes === undefined ? line.durationMinutes : input.durationMinutes,
    expectedVersion: input.expectedVersion,
  });
  const newest = await database.proposalLineItem.findFirst({
    where: { organizationId: ctx.organizationId, proposalRevisionId: revision.id },
    orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
  });
  if (newest && newest.sortOrder !== line.sortOrder) {
    await database.proposalLineItem.update({
      where: { id: newest.id },
      data: { sortOrder: line.sortOrder },
    });
  }
  if (newest && linkedEntries.length > 0) {
    await database.proposalItineraryEntry.updateMany({
      where: {
        organizationId: ctx.organizationId,
        id: { in: linkedEntries.map((entry) => entry.id) },
      },
      data: { proposalLineItemId: newest.id },
    });
  }
  await recordSecurityAudit(database, ctx, {
    action: "proposal.line_updated",
    resourceType: "proposal_line_item",
    resourceId: line.id,
    metadata: { quantity: input.quantity },
  });
  return money;
}

export async function removeLineItem(
  ctx: RequestContext,
  database: Db,
  input: { lineItemId: string; expectedVersion: number },
) {
  await requireInquiryManage(ctx, database);
  const line = await database.proposalLineItem.findFirst({
    where: { organizationId: ctx.organizationId, id: input.lineItemId },
  });
  if (!line) {
    throw new ProposalError("NOT_FOUND");
  }
  const revision = await loadDraftRevision(database, ctx.organizationId, line.proposalRevisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  await database.proposalLineItem.delete({ where: { id: line.id } });
  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { depositPercent: true },
  });
  const money = await persistTotals(
    database,
    ctx.organizationId,
    revision.id,
    org.depositPercent,
    input.expectedVersion,
    { invalidateAvailability: true },
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.line_removed",
    resourceType: "proposal_line_item",
    resourceId: line.id,
    metadata: { origin: line.origin },
  });
  return money;
}

export async function reorderProposalLineItems(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string; orderedLineItemIds: string[]; expectedVersion: number },
) {
  await requireInquiryManage(ctx, database);
  const revision = await loadDraftRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  const existingIds = revision.lineItems.map((row) => row.id);
  const existing = new Set(existingIds);
  if (
    input.orderedLineItemIds.length !== existing.size ||
    new Set(input.orderedLineItemIds).size !== input.orderedLineItemIds.length ||
    input.orderedLineItemIds.some((id) => !existing.has(id))
  ) {
    throw new ProposalError("INVALID_ORDERING");
  }

  const before = {
    subtotalCents: revision.subtotalCents,
    taxCents: revision.taxCents,
    totalCents: revision.totalCents,
  };

  await database.$transaction(async (tx) => {
    for (let index = 0; index < input.orderedLineItemIds.length; index += 1) {
      await tx.proposalLineItem.update({
        where: { id: input.orderedLineItemIds[index]! },
        data: { sortOrder: index },
      });
    }
    const bumped = await tx.proposalRevision.updateMany({
      where: {
        organizationId: ctx.organizationId,
        id: revision.id,
        version: input.expectedVersion,
      },
      data: { version: { increment: 1 } },
    });
    if (bumped.count !== 1) {
      throw new ProposalError("VERSION_CONFLICT");
    }
  });

  const after = await database.proposalRevision.findFirstOrThrow({
    where: { id: revision.id },
    select: { subtotalCents: true, taxCents: true, totalCents: true },
  });
  if (
    before.subtotalCents !== after.subtotalCents ||
    before.taxCents !== after.taxCents ||
    before.totalCents !== after.totalCents
  ) {
    throw new ProposalError("INVALID_INPUT", "Reorder unexpectedly changed totals.");
  }

  await recordSecurityAudit(database, ctx, {
    action: "proposal.lines_reordered",
    resourceType: "proposal_revision",
    resourceId: revision.id,
  });
  return after;
}

export async function addAdhocLineItem(
  ctx: RequestContext,
  database: Db,
  input: {
    revisionId: string;
    name: string;
    description?: string | null;
    quantity: number;
    unitPriceCents: number;
    taxTreatment?: string | null;
    reason: string;
    expectedVersion: number;
  },
) {
  await requireInquiryManage(ctx, database);
  const canAdhoc = await hasPermission(
    ctx,
    PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE,
    database,
  );
  if (!canAdhoc) {
    throw new ProposalError("ADHOC_FORBIDDEN");
  }
  const name = input.name.trim();
  const reason = input.reason.trim();
  if (!name || !reason) {
    throw new ProposalError("INVALID_INPUT", "Custom item name and reason are required.");
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new ProposalError("INVALID_INPUT", "Quantity must be a positive integer.");
  }
  if (!Number.isInteger(input.unitPriceCents) || input.unitPriceCents < 0) {
    throw new ProposalError("INVALID_INPUT", "Unit price must be a non-negative integer cent amount.");
  }

  const revision = await loadDraftRevision(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }

  const extendedCents = input.unitPriceCents * input.quantity;
  const sortOrder =
    revision.lineItems.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

  const line = await database.proposalLineItem.create({
    data: {
      organizationId: ctx.organizationId,
      proposalRevisionId: revision.id,
      origin: PROPOSAL_LINE_ORIGINS.ADHOC,
      name,
      description: input.description?.trim() || null,
      quantity: input.quantity,
      unitPriceCents: input.unitPriceCents,
      extendedCents,
      pricingSource: PROPOSAL_PRICING_SOURCES.ADHOC,
      taxTreatment: input.taxTreatment?.trim() || null,
      sortOrder,
      adhocReason: reason,
      adhocAuthorizedByUserProfileId: ctx.userId,
      adhocAuthorizedAt: new Date(),
    },
  });

  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { depositPercent: true },
  });
  const money = await persistTotals(
    database,
    ctx.organizationId,
    revision.id,
    org.depositPercent,
    input.expectedVersion,
    { invalidateAvailability: true },
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.adhoc_created",
    resourceType: "proposal_line_item",
    resourceId: line.id,
    metadata: { reason, unitPriceCents: input.unitPriceCents, quantity: input.quantity },
  });
  return { line, money };
}

export async function duplicateProposalOption(
  ctx: RequestContext,
  database: Db,
  input: { proposalOptionId: string; title?: string },
) {
  await requireInquiryManage(ctx, database);
  const source = await database.proposalOption.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalOptionId },
    include: {
      proposalSet: true,
      revisions: {
        where: { status: PROPOSAL_REVISION_STATUSES.DRAFT },
        orderBy: { revisionNumber: "desc" },
        take: 1,
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  if (!source || source.revisions.length === 0) {
    throw new ProposalError("NOT_FOUND");
  }
  const sourceRevision = source.revisions[0]!;
  const siblings = await database.proposalOption.count({
    where: { organizationId: ctx.organizationId, proposalSetId: source.proposalSetId },
  });

  const duplicated = await database.$transaction(async (tx) => {
    const option = await tx.proposalOption.create({
      data: {
        organizationId: ctx.organizationId,
        proposalSetId: source.proposalSetId,
        title: (input.title?.trim() || `${source.title} (copy)`).slice(0, 160),
        customerDescription: source.customerDescription,
        internalNote: source.internalNote,
        displayOrder: siblings,
        createdByUserProfileId: ctx.userId,
      },
    });
    const revision = await tx.proposalRevision.create({
      data: {
        organizationId: ctx.organizationId,
        proposalOptionId: option.id,
        revisionNumber: 1,
        status: PROPOSAL_REVISION_STATUSES.DRAFT,
        version: 1,
        eventDate: sourceRevision.eventDate,
        startTime: sourceRevision.startTime,
        endTime: sourceRevision.endTime,
        guestCount: sourceRevision.guestCount,
        currency: sourceRevision.currency,
        subtotalCents: sourceRevision.subtotalCents,
        taxCents: sourceRevision.taxCents,
        totalCents: sourceRevision.totalCents,
        depositPercentSnapshot: sourceRevision.depositPercentSnapshot,
        depositPreviewCents: sourceRevision.depositPreviewCents,
        pricingSource: sourceRevision.pricingSource,
        pricingSourceVersion: sourceRevision.pricingSourceVersion,
        pricingProvenance: sourceRevision.pricingProvenance ?? undefined,
        taxBreakdown: sourceRevision.taxBreakdown ?? undefined,
        createdByUserProfileId: ctx.userId,
      },
    });
    const lineIdMap = new Map<string, string>();
    for (const line of sourceRevision.lineItems) {
      const copied = await tx.proposalLineItem.create({
        data: {
          organizationId: ctx.organizationId,
          proposalRevisionId: revision.id,
          origin: line.origin,
          productId: line.productId,
          productSlugSnapshot: line.productSlugSnapshot,
          name: line.name,
          description: line.description,
          quantity: line.quantity,
          durationMinutes: line.durationMinutes,
          unitLabel: line.unitLabel,
          pricingMethod: line.pricingMethod,
          unitPriceCents: line.unitPriceCents,
          extendedCents: line.extendedCents,
          pricingSource: line.pricingSource,
          pricingSourceVersion: line.pricingSourceVersion,
          taxTreatment: line.taxTreatment,
          sortOrder: line.sortOrder,
          overrideReason: line.overrideReason,
          adhocReason: line.adhocReason,
          adhocAuthorizedByUserProfileId: line.adhocAuthorizedByUserProfileId,
          adhocAuthorizedAt: line.adhocAuthorizedAt,
        },
      });
      lineIdMap.set(line.id, copied.id);
    }
    await copyItineraryEntries(tx, {
      organizationId: ctx.organizationId,
      fromRevisionId: sourceRevision.id,
      toRevisionId: revision.id,
      lineIdMap,
    });
    await copyOptionalEnhancements(tx, {
      organizationId: ctx.organizationId,
      fromRevisionId: sourceRevision.id,
      toRevisionId: revision.id,
    });
    await tx.proposalOption.update({
      where: { id: option.id },
      data: { currentRevisionId: revision.id },
    });
    return option;
  });

  await recordSecurityAudit(database, ctx, {
    action: "proposal.option_duplicated",
    resourceType: "proposal_option",
    resourceId: duplicated.id,
    metadata: { sourceOptionId: source.id },
  });
  return duplicated;
}

export async function createDraftRevisionFrom(
  ctx: RequestContext,
  database: Db,
  input: { proposalOptionId: string; fromRevisionId: string },
) {
  await requireInquiryManage(ctx, database);
  const from = await database.proposalRevision.findFirst({
    where: {
      organizationId: ctx.organizationId,
      id: input.fromRevisionId,
      proposalOptionId: input.proposalOptionId,
    },
    include: { lineItems: { orderBy: { sortOrder: "asc" } } },
  });
  if (!from) {
    throw new ProposalError("NOT_FOUND");
  }
  const latest = await database.proposalRevision.findFirst({
    where: { organizationId: ctx.organizationId, proposalOptionId: input.proposalOptionId },
    orderBy: { revisionNumber: "desc" },
    select: { revisionNumber: true },
  });
  const nextNumber = (latest?.revisionNumber ?? 0) + 1;

  const created = await database.$transaction(async (tx) => {
    if (
      from.status === PROPOSAL_REVISION_STATUSES.APPROVED ||
      from.status === PROPOSAL_REVISION_STATUSES.SENT
    ) {
      await tx.proposalRevision.update({
        where: { id: from.id },
        data: { status: PROPOSAL_REVISION_STATUSES.SUPERSEDED },
      });
    }
    const revision = await tx.proposalRevision.create({
      data: {
        organizationId: ctx.organizationId,
        proposalOptionId: input.proposalOptionId,
        revisionNumber: nextNumber,
        status: PROPOSAL_REVISION_STATUSES.DRAFT,
        version: 1,
        eventDate: from.eventDate,
        startTime: from.startTime,
        endTime: from.endTime,
        guestCount: from.guestCount,
        currency: from.currency,
        subtotalCents: from.subtotalCents,
        taxCents: from.taxCents,
        totalCents: from.totalCents,
        depositPercentSnapshot: from.depositPercentSnapshot,
        depositPreviewCents: from.depositPreviewCents,
        pricingSource: from.pricingSource,
        pricingSourceVersion: from.pricingSourceVersion,
        pricingProvenance: from.pricingProvenance ?? undefined,
        taxBreakdown: from.taxBreakdown ?? undefined,
        createdByUserProfileId: ctx.userId,
      },
    });
    const lineIdMap = new Map<string, string>();
    for (const line of from.lineItems) {
      const copied = await tx.proposalLineItem.create({
        data: {
          organizationId: ctx.organizationId,
          proposalRevisionId: revision.id,
          origin: line.origin,
          productId: line.productId,
          productSlugSnapshot: line.productSlugSnapshot,
          name: line.name,
          description: line.description,
          quantity: line.quantity,
          durationMinutes: line.durationMinutes,
          unitLabel: line.unitLabel,
          pricingMethod: line.pricingMethod,
          unitPriceCents: line.unitPriceCents,
          extendedCents: line.extendedCents,
          pricingSource: line.pricingSource,
          pricingSourceVersion: line.pricingSourceVersion,
          taxTreatment: line.taxTreatment,
          sortOrder: line.sortOrder,
          overrideReason: line.overrideReason,
          adhocReason: line.adhocReason,
          adhocAuthorizedByUserProfileId: line.adhocAuthorizedByUserProfileId,
          adhocAuthorizedAt: line.adhocAuthorizedAt,
        },
      });
      lineIdMap.set(line.id, copied.id);
    }
    await copyItineraryEntries(tx, {
      organizationId: ctx.organizationId,
      fromRevisionId: from.id,
      toRevisionId: revision.id,
      lineIdMap,
    });
    await copyOptionalEnhancements(tx, {
      organizationId: ctx.organizationId,
      fromRevisionId: from.id,
      toRevisionId: revision.id,
    });
    await tx.proposalOption.update({
      where: { id: input.proposalOptionId },
      data: { currentRevisionId: revision.id },
    });
    return revision;
  });

  await recordSecurityAudit(database, ctx, {
    action: "proposal.revision_created",
    resourceType: "proposal_revision",
    resourceId: created.id,
    metadata: { fromRevisionId: from.id, revisionNumber: nextNumber },
  });
  return created;
}

/**
 * Internal approval (no send). Requires a ready checklist, then writes an immutable approval snapshot.
 * Delivery, HOLDs, and bookings stay gated elsewhere; `canDeliver` is never changed here.
 */
export async function markRevisionApprovedInternal(
  ctx: RequestContext,
  database: Db,
  input: {
    revisionId: string;
    expectedVersion: number;
    acknowledgeAdvisoryResources?: boolean;
  },
) {
  return approveProposalRevisionInternal(ctx, database, input);
}

/**
 * Administrator-authorized unit-price override on a catalog line.
 * Reuses `crm.quotes.price_override`; never accepts silent browser price writes.
 */
export async function overrideCatalogLineUnitPrice(
  ctx: RequestContext,
  database: Db,
  input: {
    lineItemId: string;
    unitPriceCents: number;
    reason: string;
    expectedVersion: number;
  },
) {
  await requireInquiryManage(ctx, database);
  await requirePermission(ctx, PERMISSIONS.CRM_QUOTES_PRICE_OVERRIDE, database);
  const reason = input.reason.trim();
  if (!reason) {
    throw new ProposalError("INVALID_INPUT", "A reason is required for price overrides.");
  }
  if (!Number.isInteger(input.unitPriceCents) || input.unitPriceCents < 0) {
    throw new ProposalError("INVALID_INPUT", "Unit price must be a non-negative integer cent amount.");
  }

  const line = await database.proposalLineItem.findFirst({
    where: { organizationId: ctx.organizationId, id: input.lineItemId },
  });
  if (!line) {
    throw new ProposalError("NOT_FOUND");
  }
  if (line.origin === PROPOSAL_LINE_ORIGINS.ADHOC) {
    throw new ProposalError(
      "ADHOC_MATERIAL_EDIT_FORBIDDEN",
      "Custom items require custom-item authorization, not price override.",
    );
  }

  const revision = await loadDraftRevision(database, ctx.organizationId, line.proposalRevisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  if (revision.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
    throw new ProposalError("WP_BASELINE_CATALOG_MIX");
  }

  const extendedCents = input.unitPriceCents * line.quantity;
  await database.proposalLineItem.update({
    where: { id: line.id },
    data: {
      unitPriceCents: input.unitPriceCents,
      extendedCents,
      pricingSource: PROPOSAL_PRICING_SOURCES.OVERRIDE,
      overrideReason: reason,
    },
  });

  const org = await database.organization.findFirstOrThrow({
    where: { id: ctx.organizationId },
    select: { depositPercent: true },
  });
  const money = await persistTotals(
    database,
    ctx.organizationId,
    revision.id,
    org.depositPercent,
    input.expectedVersion,
    { invalidateAvailability: true },
  );
  await recordSecurityAudit(database, ctx, {
    action: "proposal.line_price_overridden",
    resourceType: "proposal_line_item",
    resourceId: line.id,
    metadata: {
      reason,
      unitPriceCents: input.unitPriceCents,
      previousUnitPriceCents: line.unitPriceCents,
    },
  });
  return money;
}

/** Archive a draft proposal alternative (clears recommended pointer when needed). */
export async function archiveProposalOption(
  ctx: RequestContext,
  database: Db,
  input: { proposalOptionId: string },
) {
  await requireInquiryManage(ctx, database);
  const option = await database.proposalOption.findFirst({
    where: { organizationId: ctx.organizationId, id: input.proposalOptionId },
    include: {
      proposalSet: { select: { id: true, recommendedOptionId: true } },
      revisions: {
        where: { status: PROPOSAL_REVISION_STATUSES.DRAFT },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!option || option.archivedAt) {
    throw new ProposalError("NOT_FOUND");
  }
  // Only draft alternatives may be archived in 13C (approved/sent need explicit supersede path later).
  if (option.revisions.length === 0) {
    throw new ProposalError(
      "INVALID_INPUT",
      "Only proposals with an editable draft can be archived here.",
    );
  }

  await database.$transaction(async (tx) => {
    await tx.proposalOption.update({
      where: { id: option.id },
      data: { archivedAt: new Date() },
    });
    if (option.proposalSet.recommendedOptionId === option.id) {
      await tx.proposalSet.update({
        where: { id: option.proposalSet.id },
        data: { recommendedOptionId: null },
      });
    }
  });

  await recordSecurityAudit(database, ctx, {
    action: "proposal.option_archived",
    resourceType: "proposal_option",
    resourceId: option.id,
  });
  return { ok: true as const };
}

/**
 * Internal employee-only customer preview. Never creates tokens, emails, or delivery state.
 */
export async function getProposalCustomerPreview(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string } | { proposalOptionId: string },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database);
  await requireProposalWorkspace(database, ctx.organizationId);

  const revision =
    "revisionId" in input
      ? await database.proposalRevision.findFirst({
          where: { organizationId: ctx.organizationId, id: input.revisionId },
          include: {
            lineItems: { orderBy: { sortOrder: "asc" } },
            itineraryEntries: { orderBy: { sortOrder: "asc" } },
            option: {
              include: {
                proposalSet: {
                  include: {
                    organization: {
                      select: {
                        name: true,
                        customerFacingName: true,
                        currency: true,
                        depositPercent: true,
                      },
                    },
                    inquiry: {
                      select: {
                        customerFirstName: true,
                        customerLastName: true,
                        eventType: true,
                        guestCount: true,
                        desiredDate: true,
                        desiredStartTime: true,
                      },
                    },
                  },
                },
              },
            },
          },
        })
      : await database.proposalOption
          .findFirst({
            where: { organizationId: ctx.organizationId, id: input.proposalOptionId },
            select: { currentRevisionId: true },
          })
          .then(async (option) => {
            if (!option?.currentRevisionId) return null;
            return database.proposalRevision.findFirst({
              where: {
                organizationId: ctx.organizationId,
                id: option.currentRevisionId,
              },
              include: {
                lineItems: { orderBy: { sortOrder: "asc" } },
                itineraryEntries: { orderBy: { sortOrder: "asc" } },
                option: {
                  include: {
                    proposalSet: {
                      include: {
                        organization: {
                          select: {
                            name: true,
                            customerFacingName: true,
                            currency: true,
                            depositPercent: true,
                          },
                        },
                        inquiry: {
                          select: {
                            customerFirstName: true,
                            customerLastName: true,
                            eventType: true,
                            guestCount: true,
                            desiredDate: true,
                            desiredStartTime: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            });
          });

  if (!revision) {
    throw new ProposalError("NOT_FOUND");
  }

  const org = revision.option.proposalSet.organization;
  const inquiry = revision.option.proposalSet.inquiry;
  const businessName = org.customerFacingName?.trim() || org.name;

  return {
    internalPreview: true as const,
    notSent: true as const,
    businessName,
    proposalTitle: revision.option.title,
    customerDescription: revision.option.customerDescription,
    event: {
      customerName: `${inquiry.customerFirstName ?? ""} ${inquiry.customerLastName ?? ""}`.trim(),
      eventType: inquiry.eventType,
      eventDate: revision.eventDate,
      startTime: revision.startTime,
      guestCount: revision.guestCount ?? inquiry.guestCount,
    },
    lineItems: revision.lineItems.map((line) => ({
      name: line.name,
      description: line.description,
      quantity: line.quantity,
      durationMinutes: line.durationMinutes,
      unitLabel: line.unitLabel,
      unitPriceCents: line.unitPriceCents,
      extendedCents: line.extendedCents,
      origin: (line.origin === PROPOSAL_LINE_ORIGINS.ADHOC ? "custom" : "catalog") as
        | "custom"
        | "catalog",
    })),
    // Customer-facing fields only: internal notes and ids never leave this mapper.
    itinerary: revision.itineraryEntries.map((entry) => {
      const base = parseClockToMinutes(revision.startTime);
      return {
        kind: entry.kind,
        title: entry.title,
        description: entry.description,
        startsAt: base == null ? null : minutesToClock(base + entry.startOffsetMinutes),
        endsAt:
          base == null
            ? null
            : minutesToClock(base + entry.startOffsetMinutes + entry.durationMinutes),
        startOffsetMinutes: entry.startOffsetMinutes,
        durationMinutes: entry.durationMinutes,
        locationLabel: entry.locationLabel,
        customerInstructions: entry.customerInstructions,
      };
    }),
    taxPricingIncomplete: readTaxPricingIncomplete(revision.pricingProvenance),
    currency: revision.currency || org.currency,
    subtotalCents: revision.subtotalCents,
    taxCents: revision.taxCents,
    totalCents: revision.totalCents,
    depositPercent: revision.depositPercentSnapshot ?? org.depositPercent,
    depositPreviewCents: revision.depositPreviewCents,
    revisionStatus: revision.status,
    revisionNumber: revision.revisionNumber,
  };
}

/** Reads the tax-incomplete flag persisted on `pricingProvenance` by `persistTotals`. */
export function readTaxPricingIncomplete(provenance: unknown): boolean {
  if (!provenance || typeof provenance !== "object" || Array.isArray(provenance)) {
    return false;
  }
  const tax = (provenance as Record<string, unknown>).tax;
  if (!tax || typeof tax !== "object" || Array.isArray(tax)) {
    return false;
  }
  return (tax as Record<string, unknown>).pricingIncomplete === true;
}

export function assertAdhocCreateDeniedWithoutPermission() {
  // Documented contract helper for unit tests / Phase 13C UI.
  throw new AuthorizationError("FORBIDDEN");
}
