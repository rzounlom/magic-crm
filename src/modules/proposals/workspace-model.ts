import {
  PROPOSAL_LINE_ORIGINS,
  PROPOSAL_PRICING_SOURCES,
  PROPOSAL_REVISION_STATUSES,
} from "@/types/proposal";

/**
 * Plain, serializable view models for the employee proposal workspace.
 * Mapping lives here (not in components) so Prisma rows/Dates never cross the RSC boundary.
 */

export type ProposalLineView = {
  id: string;
  origin: "CATALOG" | "ADHOC";
  name: string;
  description: string | null;
  quantity: number;
  durationMinutes: number | null;
  unitLabel: string | null;
  unitPriceCents: number;
  extendedCents: number;
  pricingSource: string;
  overrideReason: string | null;
  adhocReason: string | null;
  sortOrder: number;
};

export type ProposalRevisionView = {
  id: string;
  revisionNumber: number;
  status: string;
  version: number;
  currency: string;
  guestCount: number | null;
  eventDate: string | null;
  startTime: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPercentSnapshot: number | null;
  depositPreviewCents: number | null;
  pricingSource: string | null;
  lines: ProposalLineView[];
};

export type ProposalOptionView = {
  id: string;
  title: string;
  customerDescription: string | null;
  internalNote: string | null;
  displayOrder: number;
  isRecommended: boolean;
  revision: ProposalRevisionView | null;
};

export type ProposalSetView = {
  id: string;
  inquiryId: string;
  recommendedOptionId: string | null;
  options: ProposalOptionView[];
};

export type ProposalInquiryContext = {
  inquiryId: string;
  guestCount: number | null;
  eventDateLabel: string;
  currency: string;
};

export type ProposalCatalogCategoryView = {
  id: string;
  slug: string;
  name: string;
};

export type ProposalCatalogProductView = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  shortDescription: string | null;
  durationMinutes: number | null;
  categoryId: string;
  categoryName: string;
  /** Catalog reference rate in cents (first active price row). Final line price is resolved on add. */
  referenceCents: number | null;
  referenceUnit: string | null;
};

export type ProposalCustomerPreviewView = {
  businessName: string;
  proposalTitle: string;
  customerDescription: string | null;
  event: {
    customerName: string;
    eventType: string | null;
    eventDate: string | null;
    startTime: string | null;
    guestCount: number | null;
  };
  lineItems: Array<{
    name: string;
    description: string | null;
    quantity: number;
    durationMinutes: number | null;
    unitPriceCents: number;
    extendedCents: number;
    origin: "custom" | "catalog";
  }>;
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPercent: number | null;
  depositPreviewCents: number | null;
  revisionStatus: string;
  revisionNumber: number;
};

type LineRow = {
  id: string;
  origin: string;
  name: string;
  description: string | null;
  quantity: number;
  durationMinutes: number | null;
  unitLabel: string | null;
  unitPriceCents: number;
  extendedCents: number;
  pricingSource: string;
  overrideReason: string | null;
  adhocReason: string | null;
  sortOrder: number;
};

type RevisionRow = {
  id: string;
  revisionNumber: number;
  status: string;
  version: number;
  currency: string;
  guestCount: number | null;
  eventDate: Date | null;
  startTime: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPercentSnapshot: number | null;
  depositPreviewCents: number | null;
  pricingSource: string | null;
  lineItems: LineRow[];
};

type OptionRow = {
  id: string;
  title: string;
  customerDescription: string | null;
  internalNote: string | null;
  displayOrder: number;
  currentRevisionId: string | null;
  revisions: RevisionRow[];
};

type SetRow = {
  id: string;
  inquiryId: string;
  recommendedOptionId: string | null;
  options: OptionRow[];
};

export function dateToIsoDay(value: Date | null | undefined): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    return null;
  }
  return value.toISOString().slice(0, 10);
}

function mapLine(row: LineRow): ProposalLineView {
  return {
    id: row.id,
    origin: row.origin === PROPOSAL_LINE_ORIGINS.ADHOC ? "ADHOC" : "CATALOG",
    name: row.name,
    description: row.description,
    quantity: row.quantity,
    durationMinutes: row.durationMinutes,
    unitLabel: row.unitLabel,
    unitPriceCents: row.unitPriceCents,
    extendedCents: row.extendedCents,
    pricingSource: row.pricingSource,
    overrideReason: row.overrideReason,
    adhocReason: row.adhocReason,
    sortOrder: row.sortOrder,
  };
}

function mapRevision(row: RevisionRow): ProposalRevisionView {
  return {
    id: row.id,
    revisionNumber: row.revisionNumber,
    status: row.status,
    version: row.version,
    currency: row.currency || "USD",
    guestCount: row.guestCount,
    eventDate: dateToIsoDay(row.eventDate),
    startTime: row.startTime,
    subtotalCents: row.subtotalCents,
    taxCents: row.taxCents,
    totalCents: row.totalCents,
    depositPercentSnapshot: row.depositPercentSnapshot,
    depositPreviewCents: row.depositPreviewCents,
    pricingSource: row.pricingSource,
    lines: [...row.lineItems].sort((a, b) => a.sortOrder - b.sortOrder).map(mapLine),
  };
}

export function toProposalSetView(set: SetRow): ProposalSetView {
  const options = [...set.options]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map<ProposalOptionView>((option) => {
      const current =
        option.revisions.find((revision) => revision.id === option.currentRevisionId) ??
        option.revisions[0] ??
        null;
      return {
        id: option.id,
        title: option.title,
        customerDescription: option.customerDescription,
        internalNote: option.internalNote,
        displayOrder: option.displayOrder,
        isRecommended: set.recommendedOptionId === option.id,
        revision: current ? mapRevision(current) : null,
      };
    });
  return {
    id: set.id,
    inquiryId: set.inquiryId,
    recommendedOptionId: set.recommendedOptionId,
    options,
  };
}

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  shortDescription: string | null;
  durationMinutes: number | null;
  category: { id: string; name: string };
  prices: Array<{
    strategy: string;
    amountCents: number;
    unitLabel: string | null;
    active: boolean;
  }>;
};

const STRATEGY_UNIT_HINT: Record<string, string> = {
  PER_PERSON: "per person",
  FOOD_PER_PERSON: "per person",
  FOOD_PER_PLATTER: "per platter",
  FOOD_PER_COMBO: "per combo",
  PACKAGE_BASE_PLUS_ADDITIONAL: "base package",
  PER_LANE_WEEKDAY_WEEKEND: "per lane",
  DURATION_BASE_PLUS_ADDITIONAL_HOUR: "base rate",
};

export function toCatalogProductView(row: ProductRow): ProposalCatalogProductView {
  const price = row.prices.find((entry) => entry.active) ?? row.prices[0] ?? null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    shortDescription: row.shortDescription,
    durationMinutes: row.durationMinutes,
    categoryId: row.category.id,
    categoryName: row.category.name,
    referenceCents: price ? price.amountCents : null,
    referenceUnit: price ? (price.unitLabel ?? STRATEGY_UNIT_HINT[price.strategy] ?? null) : null,
  };
}

export function toCustomerPreviewView(preview: {
  businessName: string;
  proposalTitle: string;
  customerDescription: string | null;
  event: {
    customerName: string;
    eventType: string | null;
    eventDate: Date | null;
    startTime: string | null;
    guestCount: number | null;
  };
  lineItems: ProposalCustomerPreviewView["lineItems"];
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPercent: number | null;
  depositPreviewCents: number | null;
  revisionStatus: string;
  revisionNumber: number;
}): ProposalCustomerPreviewView {
  return {
    ...preview,
    event: {
      ...preview.event,
      eventDate: dateToIsoDay(preview.event.eventDate),
    },
  };
}

export function isRevisionEditable(revision: ProposalRevisionView | null): boolean {
  return revision?.status === PROPOSAL_REVISION_STATUSES.DRAFT;
}

export function isWpBaselineRevision(revision: ProposalRevisionView | null): boolean {
  return revision?.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE;
}

export function revisionBalanceCents(revision: ProposalRevisionView): number | null {
  if (revision.depositPreviewCents == null) {
    return null;
  }
  return Math.max(0, revision.totalCents - revision.depositPreviewCents);
}

/** Pure reorder helper shared by dnd handlers and tests. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) {
    return [...items];
  }
  next.splice(to, 0, moved);
  return next;
}
