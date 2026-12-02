import {
  PROPOSAL_AVAILABILITY_STATUSES,
  PROPOSAL_ITINERARY_KINDS,
  PROPOSAL_LINE_ORIGINS,
  PROPOSAL_PRICING_SOURCES,
  PROPOSAL_REVISION_STATUSES,
  type ProposalAvailabilityStatus,
  type ProposalItineraryKind,
  type ProposalTaxState,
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

/** Customer-selectable add-on attached to a revision. Never part of the base totals. */
export type ProposalEnhancementView = {
  id: string;
  name: string;
  unitLabel: string | null;
  unitPriceCents: number;
  unitTaxCents: number;
  minQuantity: number;
  maxQuantity: number;
  defaultQuantity: number;
};

export type ProposalItineraryEntryView = {
  id: string;
  kind: ProposalItineraryKind;
  title: string;
  description: string | null;
  startOffsetMinutes: number;
  durationMinutes: number;
  proposalLineItemId: string | null;
  locationLabel: string | null;
  customerInstructions: string | null;
  internalNote: string | null;
  sortOrder: number;
};

export type ProposalAvailabilityView = {
  status: ProposalAvailabilityStatus;
  checkedAt: string | null;
  reasons: string[];
  note: string | null;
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
  /** Tax is enabled but unresolved: totals exclude tax and tax must not be read as $0. */
  taxPricingIncomplete: boolean;
  /** Stored tax state. Null for revisions saved before tax integration. */
  taxState: ProposalTaxState | null;
  /** True when calculated tax is added to the total (organization collects tax). */
  taxChargeable: boolean;
  approvedAt: string | null;
  availability: ProposalAvailabilityView;
  lines: ProposalLineView[];
  /** Chronological schedule. Independent of `lines` order. */
  itinerary: ProposalItineraryEntryView[];
  enhancements: ProposalEnhancementView[];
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

export type ProposalCustomerItineraryView = {
  kind: string;
  title: string;
  description: string | null;
  startsAt: string | null;
  endsAt: string | null;
  startOffsetMinutes: number;
  durationMinutes: number;
  locationLabel: string | null;
  customerInstructions: string | null;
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
  /** Customer-facing schedule fields only. Internal notes are never included. */
  itinerary: ProposalCustomerItineraryView[];
  taxPricingIncomplete: boolean;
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

type ItineraryRow = {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  startOffsetMinutes: number;
  durationMinutes: number;
  proposalLineItemId: string | null;
  locationLabel: string | null;
  customerInstructions: string | null;
  internalNote: string | null;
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
  approvedAt?: Date | null;
  pricingProvenance?: unknown;
  availabilityStatus?: string | null;
  availabilityCheckedAt?: Date | null;
  availabilityResult?: unknown;
  lineItems: LineRow[];
  itineraryEntries?: ItineraryRow[];
  optionalEnhancements?: EnhancementRow[];
};

type EnhancementRow = ProposalEnhancementView & { displayOrder: number };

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

const AVAILABILITY_STATUS_VALUES: readonly string[] = Object.values(PROPOSAL_AVAILABILITY_STATUSES);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readTaxState(provenance: unknown): ProposalTaxState | null {
  const state = asRecord(asRecord(provenance)?.tax)?.state;
  return state === "RESOLVED" || state === "UNRESOLVED" || state === "DISABLED" ? state : null;
}

export function readTaxChargeable(provenance: unknown): boolean {
  return asRecord(asRecord(provenance)?.tax)?.chargeable === true;
}

/** Reads the tax-incomplete flag stored on revision pricing provenance. */
export function readTaxPricingIncompleteFlag(provenance: unknown): boolean {
  return asRecord(asRecord(provenance)?.tax)?.pricingIncomplete === true;
}

export function mapAvailability(row: {
  availabilityStatus?: string | null;
  availabilityCheckedAt?: Date | null;
  availabilityResult?: unknown;
}): ProposalAvailabilityView {
  const status =
    row.availabilityStatus && AVAILABILITY_STATUS_VALUES.includes(row.availabilityStatus)
      ? (row.availabilityStatus as ProposalAvailabilityStatus)
      : PROPOSAL_AVAILABILITY_STATUSES.UNCHECKED;
  const result = asRecord(row.availabilityResult);
  const reasons = Array.isArray(result?.reasons)
    ? result.reasons.filter((item): item is string => typeof item === "string")
    : [];
  return {
    status,
    checkedAt: row.availabilityCheckedAt instanceof Date ? row.availabilityCheckedAt.toISOString() : null,
    reasons,
    note: typeof result?.note === "string" ? result.note : null,
  };
}

function mapItinerary(row: ItineraryRow): ProposalItineraryEntryView {
  return {
    id: row.id,
    kind:
      row.kind === PROPOSAL_ITINERARY_KINDS.NON_BILLABLE
        ? PROPOSAL_ITINERARY_KINDS.NON_BILLABLE
        : PROPOSAL_ITINERARY_KINDS.ACTIVITY,
    title: row.title,
    description: row.description,
    startOffsetMinutes: row.startOffsetMinutes,
    durationMinutes: row.durationMinutes,
    proposalLineItemId: row.proposalLineItemId,
    locationLabel: row.locationLabel,
    customerInstructions: row.customerInstructions,
    internalNote: row.internalNote,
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
    taxPricingIncomplete: readTaxPricingIncompleteFlag(row.pricingProvenance),
    taxState: readTaxState(row.pricingProvenance),
    taxChargeable: readTaxChargeable(row.pricingProvenance),
    approvedAt: row.approvedAt instanceof Date ? row.approvedAt.toISOString() : null,
    availability: mapAvailability(row),
    lines: [...row.lineItems].sort((a, b) => a.sortOrder - b.sortOrder).map(mapLine),
    itinerary: [...(row.itineraryEntries ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(mapItinerary),
    enhancements: [...(row.optionalEnhancements ?? [])]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((item) => ({
        id: item.id,
        name: item.name,
        unitLabel: item.unitLabel,
        unitPriceCents: item.unitPriceCents,
        unitTaxCents: item.unitTaxCents,
        minQuantity: item.minQuantity,
        maxQuantity: item.maxQuantity,
        defaultQuantity: item.defaultQuantity,
      })),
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
  itinerary?: ProposalCustomerPreviewView["itinerary"];
  taxPricingIncomplete?: boolean;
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
    itinerary: preview.itinerary ?? [],
    taxPricingIncomplete: preview.taxPricingIncomplete === true,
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

// ── Itinerary time helpers (pure; shared by the editor and tests) ───────────

const CLOCK_PATTERN = /^(\d{1,2}):(\d{2})$/;

export function clockToMinutes(value: string | null | undefined): number | null {
  const match = CLOCK_PATTERN.exec(value?.trim() ?? "");
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour > 23 || minute > 59 ? null : hour * 60 + minute;
}

export function minutesToClockLabel(total: number): string {
  const normalized = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

/** Wall-clock start for an entry, or null when the event has no start time. */
export function itineraryClock(startTime: string | null, offsetMinutes: number): string | null {
  const base = clockToMinutes(startTime);
  return base == null ? null : minutesToClockLabel(base + offsetMinutes);
}

/** Offset (minutes after event start) for a wall-clock time at or after the start, wrapping past midnight. */
export function clockToItineraryOffset(startTime: string | null, clock: string): number | null {
  const base = clockToMinutes(startTime);
  const target = clockToMinutes(clock);
  if (base == null || target == null) {
    return null;
  }
  return target >= base ? target - base : target + 1440 - base;
}

export function formatItineraryDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

export const AVAILABILITY_STATUS_COPY: Record<ProposalAvailabilityStatus, { label: string; description: string }> = {
  AVAILABLE: {
    label: "Available",
    description: "Checked against the schedule and hours. Nothing is held or reserved.",
  },
  UNAVAILABLE: {
    label: "Unavailable",
    description: "A conflict or closed hours were found for this proposal.",
  },
  PARTIAL: {
    label: "Partly checked",
    description: "No conflict found, but some inventory or hours are not configured, so this is advisory.",
  },
  STALE: {
    label: "Out of date",
    description: "This proposal changed after the last check. Check availability again.",
  },
  UNCHECKED: {
    label: "Not checked",
    description: "Availability has not been checked for this proposal.",
  },
  INCOMPLETE: {
    label: "Incomplete",
    description: "Some items have no resource mapping or the event time is missing, so it cannot be fully checked.",
  },
};

/** Money row copy for tax. Never renders unresolved or disabled tax as a verified $0. */
export function taxDisplay(revision: Pick<
  ProposalRevisionView,
  "taxState" | "taxPricingIncomplete" | "taxChargeable"
>): { kind: "amount" } | { kind: "text"; value: string; note: string } {
  if (revision.taxPricingIncomplete || revision.taxState === "UNRESOLVED") {
    return {
      kind: "text",
      value: "Not calculated",
      note: "Tax is enabled but could not be calculated yet. Totals exclude tax until it is resolved.",
    };
  }
  if (revision.taxState === "DISABLED") {
    return {
      kind: "text",
      value: "Not included",
      note: "Tax calculation is not enabled for this organization.",
    };
  }
  if (revision.taxState === "RESOLVED" && !revision.taxChargeable) {
    return {
      kind: "text",
      value: "Not collected",
      note: "Tax was calculated but this organization is not collecting it yet, so it is not in the total.",
    };
  }
  return { kind: "amount" };
}

/** Client-side view of the approval/resource summary returned by `getProposalOpsSummaryAction`. */
export type ProposalOpsSummaryView = {
  readiness: {
    revisionId: string;
    version: number;
    ready: boolean;
    items: Array<{ key: string; label: string; ok: boolean; detail: string }>;
    blockers: Array<{ key: string; label: string; ok: boolean; detail: string }>;
    advisoryResourcesAcknowledged: boolean;
  };
  resources: {
    lines: string[];
    unmappedLines: Array<{ lineId: string; name: string; reason: string }>;
    incomplete: boolean;
    needsInventoryConfiguration: boolean;
    eventDurationMinutes: number;
  };
  tax: {
    state: ProposalTaxState;
    status: string;
    pricingIncomplete: boolean;
    chargeable: boolean;
    reasons: string[];
  };
};
