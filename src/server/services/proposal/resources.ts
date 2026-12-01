import { createHash } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";

import {
  deriveCatalogResourceRequirements,
  type CatalogResourceRequirementRow,
} from "@/server/catalog/requirements";
import { resolveSchedulingBehavior } from "@/server/catalog/scheduling-behavior";
import { resourcesInLocationWhere } from "@/server/resources/location-scope";
import { minutesToClock, parseClockToMinutes } from "@/server/resources/time-window";
import { PRODUCT_QUANTITY_RULES, PRODUCT_SCHEDULING_BEHAVIORS } from "@/types/catalog";
import type { PlanResourceRequirement } from "@/types/resource-schedule";

type Db = PrismaClient;

const DEFAULT_EVENT_DURATION_MINUTES = 60;

export type ProposalResourceLineInput = {
  id: string;
  origin: string;
  productId: string | null;
  name: string;
  quantity: number;
  durationMinutes: number | null;
};

export type ProposalResourceItineraryInput = {
  proposalLineItemId: string | null;
  startOffsetMinutes: number;
  durationMinutes: number;
};

export type ProposalResourceRevisionInput = {
  organizationId: string;
  locationId: string | null;
  guestCount: number | null;
  startTime: string | null;
  endTime?: string | null;
  lineItems: readonly ProposalResourceLineInput[];
  itineraryEntries?: readonly ProposalResourceItineraryInput[];
  /** Used only when no line, itinerary, or end time supplies a duration. Never a guest count. */
  fallbackDurationMinutes?: number | null;
};

export type UnmappedProposalLine = {
  lineId: string;
  name: string;
  reason: "ADHOC_NO_MAPPING" | "CATALOG_NO_MAPPING";
};

export type ProposalResourceRequirements = {
  requirements: PlanResourceRequirement[];
  /** Lines that may need inventory but have no resource mapping. Never silently treated as available. */
  unmappedLines: UnmappedProposalLine[];
  /** True when any line is unmapped. Requirements are advisory until mapped or acknowledged. */
  incomplete: boolean;
  /** True when a mapped resource type has no configured inventory. */
  needsInventoryConfiguration: boolean;
  eventDurationMinutes: number;
  fingerprint: string;
};

/** Deterministic JSON: object keys sorted, arrays preserved, undefined dropped. */
export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value === undefined ? null : value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
}

export function stableHash(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

/** Event duration: longest of explicit end time, itinerary span, and line durations. */
export function resolveProposalEventDurationMinutes(input: {
  startTime: string | null;
  endTime?: string | null;
  lineDurations: readonly (number | null)[];
  itineraryEntries?: readonly ProposalResourceItineraryInput[];
  fallbackDurationMinutes?: number | null;
}): number {
  const candidates: number[] = [];
  const start = parseClockToMinutes(input.startTime);
  const end = parseClockToMinutes(input.endTime ?? null);
  if (start != null && end != null) {
    const span = end > start ? end - start : end + 24 * 60 - start;
    if (span > 0) {
      candidates.push(span);
    }
  }
  for (const entry of input.itineraryEntries ?? []) {
    const finish = entry.startOffsetMinutes + entry.durationMinutes;
    if (finish > 0) {
      candidates.push(finish);
    }
  }
  for (const duration of input.lineDurations) {
    if (typeof duration === "number" && duration > 0) {
      candidates.push(duration);
    }
  }
  if (candidates.length > 0) {
    return Math.max(...candidates);
  }
  const fallback = input.fallbackDurationMinutes;
  return typeof fallback === "number" && fallback > 0 ? fallback : DEFAULT_EVENT_DURATION_MINUTES;
}

type NormalizedRequirement = {
  productId: string | null;
  resourceTypeId: string | null;
  resourceTypeSlug: string;
  quantityRule: string;
  quantity: number | null;
  durationMinutes: number | null;
  windowStartTime: string | null;
  windowEndTime: string | null;
  specificResourceId: string | null;
  locationExclusive: boolean;
  inventoryConfigured: boolean;
};

function normalizeRequirement(row: PlanResourceRequirement): NormalizedRequirement {
  return {
    productId: row.productId ?? null,
    resourceTypeId: row.resourceTypeId,
    resourceTypeSlug: row.resourceTypeSlug,
    quantityRule: row.quantityRule,
    quantity: row.quantity,
    durationMinutes: row.durationMinutes,
    windowStartTime: row.windowStartTime ?? null,
    windowEndTime: row.windowEndTime ?? null,
    specificResourceId: row.specificResourceId ?? null,
    locationExclusive: row.locationExclusive === true,
    inventoryConfigured: row.inventoryConfigured,
  };
}

/** Stable hash of what a revision needs. Display names and ids of unrelated rows are excluded. */
export function fingerprintProposalResources(input: {
  requirements: readonly PlanResourceRequirement[];
  unmappedLines: readonly UnmappedProposalLine[];
}): string {
  const requirements = input.requirements
    .map(normalizeRequirement)
    .sort((left, right) => stableJson(left).localeCompare(stableJson(right)));
  const unmapped = input.unmappedLines
    .map((row) => ({ lineId: row.lineId, reason: row.reason }))
    .sort((left, right) => left.lineId.localeCompare(right.lineId));
  return stableHash({ v: 1, requirements, unmapped });
}

/**
 * Derive finite resource needs for ONE proposal alternative from catalog resource mappings.
 * Read-only. Ad-hoc lines and scheduled catalog lines with no mapping are flagged, not assumed free.
 */
export async function deriveProposalResourceRequirements(
  database: Db,
  revision: ProposalResourceRevisionInput,
): Promise<ProposalResourceRequirements> {
  const guestCount = revision.guestCount && revision.guestCount > 0 ? revision.guestCount : 1;
  const itineraryEntries = revision.itineraryEntries ?? [];
  const eventDurationMinutes = resolveProposalEventDurationMinutes({
    startTime: revision.startTime,
    endTime: revision.endTime,
    lineDurations: revision.lineItems.map((line) => line.durationMinutes),
    itineraryEntries,
    fallbackDurationMinutes: revision.fallbackDurationMinutes,
  });

  const productIds = [
    ...new Set(revision.lineItems.flatMap((line) => (line.productId ? [line.productId] : []))),
  ];

  const [productRows, requirementRows] = productIds.length
    ? await Promise.all([
        database.product.findMany({
          where: { organizationId: revision.organizationId, id: { in: productIds } },
          select: { id: true, kind: true, durationMinutes: true, schedulingBehavior: true },
        }),
        database.productResourceRequirement.findMany({
          where: { organizationId: revision.organizationId, productId: { in: productIds } },
          include: {
            product: { select: { name: true, active: true } },
            resourceType: {
              select: {
                id: true,
                slug: true,
                name: true,
                inventoryConfigured: true,
                active: true,
                _count: { select: { resources: { where: resourcesInLocationWhere(revision.locationId) } } },
              },
            },
          },
        }),
      ])
    : [[], []];

  const mappedProductIds = new Set(requirementRows.map((row) => row.productId));
  const catalogRows: CatalogResourceRequirementRow[] = requirementRows.flatMap((row) => {
    if (!row.product.active || !row.resourceType.active) {
      return [];
    }
    return [
      {
        productId: row.productId,
        productName: row.product.name,
        resourceTypeId: row.resourceType.id,
        resourceTypeSlug: row.resourceType.slug,
        resourceTypeName: row.resourceType.name,
        inventoryConfigured: row.resourceType.inventoryConfigured,
        activeCount: row.resourceType._count.resources,
        quantityRule: row.quantityRule,
        quantity: row.quantity,
        guestsPerUnit: row.guestsPerUnit,
        durationMinutes: row.durationMinutes,
        exclusive: row.exclusive,
        specificResourceId: row.resourceId,
        locationExclusive: row.quantityRule === PRODUCT_QUANTITY_RULES.LOCATION_EXCLUSIVE,
      },
    ];
  });

  const productById = new Map(productRows.map((row) => [row.id, row]));
  const unmappedLines: UnmappedProposalLine[] = [];
  const lineDurationByProduct = new Map<string, number>();
  const linesByProduct = new Map<string, string[]>();

  for (const line of revision.lineItems) {
    if (!line.productId) {
      unmappedLines.push({ lineId: line.id, name: line.name, reason: "ADHOC_NO_MAPPING" });
      continue;
    }
    const product = productById.get(line.productId);
    const lineIds = linesByProduct.get(line.productId) ?? [];
    lineIds.push(line.id);
    linesByProduct.set(line.productId, lineIds);
    if (typeof line.durationMinutes === "number" && line.durationMinutes > 0) {
      lineDurationByProduct.set(
        line.productId,
        Math.max(lineDurationByProduct.get(line.productId) ?? 0, line.durationMinutes),
      );
    }
    if (!product) {
      unmappedLines.push({ lineId: line.id, name: line.name, reason: "CATALOG_NO_MAPPING" });
      continue;
    }
    if (mappedProductIds.has(line.productId)) {
      continue;
    }
    const role = resolveSchedulingBehavior({
      kind: product.kind,
      schedulingBehavior: product.schedulingBehavior,
      durationMinutes: product.durationMinutes,
      hasResourceRequirements: false,
    });
    if (
      role === PRODUCT_SCHEDULING_BEHAVIORS.SCHEDULED ||
      role === PRODUCT_SCHEDULING_BEHAVIORS.SPACE_WINDOW
    ) {
      unmappedLines.push({ lineId: line.id, name: line.name, reason: "CATALOG_NO_MAPPING" });
    }
  }

  const baseStart = parseClockToMinutes(revision.startTime);
  const requirements: PlanResourceRequirement[] = [];
  for (const [productId, lineIds] of linesByProduct) {
    const derived = deriveCatalogResourceRequirements({
      productIds: [productId],
      guestCount,
      durationMinutes: lineDurationByProduct.get(productId) ?? eventDurationMinutes,
      requirements: catalogRows,
    });
    const linked = itineraryEntries.filter(
      (entry) => entry.proposalLineItemId != null && lineIds.includes(entry.proposalLineItemId),
    );
    const windowStart = linked.length
      ? Math.min(...linked.map((entry) => entry.startOffsetMinutes))
      : null;
    const windowEnd = linked.length
      ? Math.max(...linked.map((entry) => entry.startOffsetMinutes + entry.durationMinutes))
      : null;
    for (const row of derived) {
      requirements.push(
        baseStart != null && windowStart != null && windowEnd != null && windowEnd > windowStart
          ? {
              ...row,
              windowStartTime: minutesToClock(baseStart + windowStart),
              windowEndTime: minutesToClock(baseStart + windowEnd),
            }
          : row,
      );
    }
  }

  return {
    requirements,
    unmappedLines,
    incomplete: unmappedLines.length > 0,
    needsInventoryConfiguration: requirements.some((row) => row.requiresStaffConfiguration),
    eventDurationMinutes,
    fingerprint: fingerprintProposalResources({ requirements, unmappedLines }),
  };
}

/** One plain sentence per requirement for employee UI. */
export function describeResourceRequirement(row: {
  resourceTypeName: string;
  quantity: number | null;
  locationExclusive?: boolean;
  requiresStaffConfiguration?: boolean;
}): string {
  if (row.locationExclusive) {
    return `${row.resourceTypeName}: private use of the whole facility`;
  }
  if (row.quantity == null) {
    return `${row.resourceTypeName}: quantity needs staff configuration`;
  }
  return `${row.quantity} × ${row.resourceTypeName}${row.requiresStaffConfiguration ? " (inventory not configured)" : ""}`;
}
