import type { Prisma, PrismaClient } from "@/generated/prisma/client";

import { ProposalError } from "@/server/errors";
import { requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { requireProposalWorkspace } from "@/server/services/proposal/capability-resolver";
import { recordSecurityAudit } from "@/server/services/audit";
import { staleAvailabilityData } from "@/server/services/proposal/availability";
import { PERMISSIONS } from "@/types/permissions";
import {
  PROPOSAL_ITINERARY_KINDS,
  PROPOSAL_REVISION_STATUSES,
  type ProposalItineraryKind,
} from "@/types/proposal";

type Db = PrismaClient;

export const ITINERARY_MIN_START_OFFSET_MINUTES = -24 * 60;
export const ITINERARY_MAX_START_OFFSET_MINUTES = 48 * 60;
export const ITINERARY_MAX_DURATION_MINUTES = 24 * 60;

export type ItineraryEntryInput = {
  kind: string;
  title: string;
  description?: string | null;
  startOffsetMinutes: number;
  durationMinutes: number;
  proposalLineItemId?: string | null;
  locationLabel?: string | null;
  customerInstructions?: string | null;
  internalNote?: string | null;
};

export type ItineraryOverlapEntry = {
  id: string;
  title: string;
  startOffsetMinutes: number;
  durationMinutes: number;
  /** Exclusive specific resource ids this entry needs. */
  exclusiveResourceIds: readonly string[];
  /** Exclusive resource type ids this entry needs (several units may exist). */
  exclusiveResourceTypeIds: readonly string[];
};

export type ItineraryWarning = {
  kind: "HARD_RESOURCE_CONFLICT" | "SOFT_RESOURCE_OVERLAP";
  entryIds: [string, string];
  message: string;
};

export function isItineraryKind(value: string): value is ProposalItineraryKind {
  return Object.values(PROPOSAL_ITINERARY_KINDS).includes(value as ProposalItineraryKind);
}

/** Pure validation shared by add/update and unit tests. Throws ITINERARY_INVALID. */
export function validateItineraryEntry(input: {
  kind: string;
  title: string;
  startOffsetMinutes: number;
  durationMinutes: number;
  proposalLineItemId?: string | null;
}): void {
  if (!isItineraryKind(input.kind)) {
    throw new ProposalError("ITINERARY_INVALID", "Choose a valid itinerary entry type.");
  }
  const title = input.title.trim();
  if (!title || title.length > 160) {
    throw new ProposalError("ITINERARY_INVALID", "Itinerary entries need a title of 160 characters or fewer.");
  }
  if (!Number.isInteger(input.startOffsetMinutes)) {
    throw new ProposalError("ITINERARY_INVALID", "Start time must be a whole number of minutes.");
  }
  if (
    input.startOffsetMinutes < ITINERARY_MIN_START_OFFSET_MINUTES ||
    input.startOffsetMinutes > ITINERARY_MAX_START_OFFSET_MINUTES
  ) {
    throw new ProposalError("ITINERARY_INVALID", "Start time is outside the supported range.");
  }
  if (
    !Number.isInteger(input.durationMinutes) ||
    input.durationMinutes < 1 ||
    input.durationMinutes > ITINERARY_MAX_DURATION_MINUTES
  ) {
    throw new ProposalError("ITINERARY_INVALID", "Duration must be a positive whole number of minutes.");
  }
  if (input.kind === PROPOSAL_ITINERARY_KINDS.NON_BILLABLE && input.proposalLineItemId) {
    throw new ProposalError(
      "ITINERARY_INVALID",
      "Non-billable entries cannot be linked to a priced line.",
    );
  }
}

/** Insert position that keeps the list chronological: after the last entry that starts at or before. */
export function chronologicalInsertIndex(
  ordered: readonly { startOffsetMinutes: number }[],
  startOffsetMinutes: number,
): number {
  let index = 0;
  for (let i = 0; i < ordered.length; i += 1) {
    if (ordered[i]!.startOffsetMinutes <= startOffsetMinutes) {
      index = i + 1;
    }
  }
  return index;
}

function overlaps(left: ItineraryOverlapEntry, right: ItineraryOverlapEntry): boolean {
  return (
    left.startOffsetMinutes < right.startOffsetMinutes + right.durationMinutes &&
    right.startOffsetMinutes < left.startOffsetMinutes + left.durationMinutes
  );
}

/**
 * Basic overlap detection for exclusive resource-linked entries.
 * Hard: same exclusive specific resource at overlapping times. Soft: same exclusive resource type.
 * Unlinked and non-exclusive entries may overlap freely (parallel activities are normal).
 */
export function detectItineraryOverlaps(entries: readonly ItineraryOverlapEntry[]): {
  hard: ItineraryWarning[];
  soft: ItineraryWarning[];
} {
  const hard: ItineraryWarning[] = [];
  const soft: ItineraryWarning[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const left = entries[i]!;
      const right = entries[j]!;
      if (!overlaps(left, right)) {
        continue;
      }
      const sharedResource = left.exclusiveResourceIds.some((id) => right.exclusiveResourceIds.includes(id));
      if (sharedResource) {
        hard.push({
          kind: "HARD_RESOURCE_CONFLICT",
          entryIds: [left.id, right.id],
          message: `"${left.title}" and "${right.title}" need the same exclusive resource at the same time.`,
        });
        continue;
      }
      const sharedType = left.exclusiveResourceTypeIds.some((id) =>
        right.exclusiveResourceTypeIds.includes(id),
      );
      if (sharedType) {
        soft.push({
          kind: "SOFT_RESOURCE_OVERLAP",
          entryIds: [left.id, right.id],
          message: `"${left.title}" and "${right.title}" overlap and use the same kind of exclusive resource. Check there are enough units.`,
        });
      }
    }
  }
  return { hard, soft };
}

async function loadDraftRevisionForItinerary(database: Db, organizationId: string, revisionId: string) {
  const revision = await database.proposalRevision.findFirst({
    where: { organizationId, id: revisionId },
    include: {
      itineraryEntries: { orderBy: { sortOrder: "asc" } },
      lineItems: { select: { id: true, productId: true, proposalRevisionId: true } },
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

type RevisionForItinerary = Awaited<ReturnType<typeof loadDraftRevisionForItinerary>>;

async function overlapEntriesFor(
  database: Db,
  organizationId: string,
  revision: RevisionForItinerary,
  entries: readonly {
    id: string;
    title: string;
    startOffsetMinutes: number;
    durationMinutes: number;
    proposalLineItemId: string | null;
  }[],
): Promise<ItineraryOverlapEntry[]> {
  const productByLine = new Map(revision.lineItems.map((line) => [line.id, line.productId]));
  const productIds = [
    ...new Set(
      entries.flatMap((entry) => {
        const productId = entry.proposalLineItemId ? productByLine.get(entry.proposalLineItemId) : null;
        return productId ? [productId] : [];
      }),
    ),
  ];
  const requirements = productIds.length
    ? await database.productResourceRequirement.findMany({
        where: { organizationId, productId: { in: productIds }, exclusive: true },
        select: { productId: true, resourceId: true, resourceTypeId: true },
      })
    : [];
  return entries.map((entry) => {
    const productId = entry.proposalLineItemId ? productByLine.get(entry.proposalLineItemId) : null;
    const rows = productId ? requirements.filter((row) => row.productId === productId) : [];
    return {
      id: entry.id,
      title: entry.title,
      startOffsetMinutes: entry.startOffsetMinutes,
      durationMinutes: entry.durationMinutes,
      exclusiveResourceIds: rows.flatMap((row) => (row.resourceId ? [row.resourceId] : [])),
      exclusiveResourceTypeIds: rows.filter((row) => !row.resourceId).map((row) => row.resourceTypeId),
    };
  });
}

async function assertNoHardConflict(
  database: Db,
  organizationId: string,
  revision: RevisionForItinerary,
  entries: Parameters<typeof overlapEntriesFor>[3],
): Promise<ItineraryWarning[]> {
  const overlapEntries = await overlapEntriesFor(database, organizationId, revision, entries);
  const { hard, soft } = detectItineraryOverlaps(overlapEntries);
  if (hard.length > 0) {
    throw new ProposalError("ITINERARY_RESOURCE_CONFLICT", hard[0]!.message);
  }
  return soft;
}

function textOrNull(value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim() ?? "";
  if (trimmed.length > max) {
    throw new ProposalError("ITINERARY_INVALID", `Text must be ${max} characters or fewer.`);
  }
  return trimmed ? trimmed : null;
}

function assertLinkedLine(revision: RevisionForItinerary, proposalLineItemId: string | null | undefined) {
  if (!proposalLineItemId) {
    return;
  }
  if (!revision.lineItems.some((line) => line.id === proposalLineItemId)) {
    throw new ProposalError("ITINERARY_INVALID", "That priced line is not part of this proposal.");
  }
}

async function bumpVersion(
  tx: Prisma.TransactionClient,
  organizationId: string,
  revision: RevisionForItinerary,
  expectedVersion: number,
  invalidateAvailability: boolean,
) {
  const bumped = await tx.proposalRevision.updateMany({
    where: {
      organizationId,
      id: revision.id,
      version: expectedVersion,
      status: PROPOSAL_REVISION_STATUSES.DRAFT,
    },
    data: {
      version: { increment: 1 },
      ...(invalidateAvailability ? staleAvailabilityData(revision.availabilityStatus) : {}),
    },
  });
  if (bumped.count !== 1) {
    throw new ProposalError("VERSION_CONFLICT");
  }
}

async function renumber(
  tx: Prisma.TransactionClient,
  orderedIds: readonly string[],
): Promise<void> {
  for (let index = 0; index < orderedIds.length; index += 1) {
    await tx.proposalItineraryEntry.update({
      where: { id: orderedIds[index]! },
      data: { sortOrder: index },
    });
  }
}

export async function addItineraryEntry(
  ctx: RequestContext,
  database: Db,
  input: ItineraryEntryInput & { revisionId: string; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  validateItineraryEntry(input);
  const revision = await loadDraftRevisionForItinerary(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  assertLinkedLine(revision, input.proposalLineItemId);

  // Reject hard conflicts before writing anything.
  await assertNoHardConflict(database, ctx.organizationId, revision, [
    ...revision.itineraryEntries,
    {
      id: "__pending__",
      title: input.title.trim(),
      startOffsetMinutes: input.startOffsetMinutes,
      durationMinutes: input.durationMinutes,
      proposalLineItemId: input.proposalLineItemId || null,
    },
  ]);

  const insertAt = chronologicalInsertIndex(revision.itineraryEntries, input.startOffsetMinutes);
  const created = await database.$transaction(async (tx) => {
    const entry = await tx.proposalItineraryEntry.create({
      data: {
        organizationId: ctx.organizationId,
        proposalRevisionId: revision.id,
        kind: input.kind,
        title: input.title.trim(),
        description: textOrNull(input.description, 2000),
        startOffsetMinutes: input.startOffsetMinutes,
        durationMinutes: input.durationMinutes,
        proposalLineItemId: input.proposalLineItemId || null,
        locationLabel: textOrNull(input.locationLabel, 160),
        customerInstructions: textOrNull(input.customerInstructions, 2000),
        internalNote: textOrNull(input.internalNote, 2000),
        sortOrder: revision.itineraryEntries.length,
      },
    });
    const ordered = revision.itineraryEntries.map((row) => row.id);
    ordered.splice(insertAt, 0, entry.id);
    await renumber(tx, ordered);
    await bumpVersion(tx, ctx.organizationId, revision, input.expectedVersion, true);
    return entry;
  });

  const all = await database.proposalItineraryEntry.findMany({
    where: { organizationId: ctx.organizationId, proposalRevisionId: revision.id },
    orderBy: { sortOrder: "asc" },
  });
  const warnings = detectItineraryOverlaps(
    await overlapEntriesFor(database, ctx.organizationId, revision, all),
  ).soft;

  await recordSecurityAudit(database, ctx, {
    action: "proposal.itinerary_entry_added",
    resourceType: "proposal_itinerary_entry",
    resourceId: created.id,
    metadata: { revisionId: revision.id, kind: input.kind },
  });
  return { entry: created, warnings, version: input.expectedVersion + 1 };
}

export async function updateItineraryEntry(
  ctx: RequestContext,
  database: Db,
  input: Partial<ItineraryEntryInput> & { entryId: string; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const existing = await database.proposalItineraryEntry.findFirst({
    where: { organizationId: ctx.organizationId, id: input.entryId },
  });
  if (!existing) {
    throw new ProposalError("NOT_FOUND");
  }
  const revision = await loadDraftRevisionForItinerary(
    database,
    ctx.organizationId,
    existing.proposalRevisionId,
  );
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }

  const next = {
    kind: input.kind ?? existing.kind,
    title: input.title ?? existing.title,
    startOffsetMinutes: input.startOffsetMinutes ?? existing.startOffsetMinutes,
    durationMinutes: input.durationMinutes ?? existing.durationMinutes,
    proposalLineItemId:
      input.proposalLineItemId === undefined ? existing.proposalLineItemId : input.proposalLineItemId,
  };
  validateItineraryEntry(next);
  assertLinkedLine(revision, next.proposalLineItemId);

  const timeChanged =
    next.startOffsetMinutes !== existing.startOffsetMinutes ||
    next.durationMinutes !== existing.durationMinutes;
  const linkChanged = (next.proposalLineItemId ?? null) !== (existing.proposalLineItemId ?? null);
  const startChanged = next.startOffsetMinutes !== existing.startOffsetMinutes;

  const candidate = revision.itineraryEntries.map((row) =>
    row.id === existing.id
      ? { ...row, ...next, proposalLineItemId: next.proposalLineItemId ?? null, title: next.title.trim() }
      : row,
  );
  await assertNoHardConflict(database, ctx.organizationId, revision, candidate);

  const updated = await database.$transaction(async (tx) => {
    const entry = await tx.proposalItineraryEntry.update({
      where: { id: existing.id },
      data: {
        kind: next.kind,
        title: next.title.trim(),
        startOffsetMinutes: next.startOffsetMinutes,
        durationMinutes: next.durationMinutes,
        proposalLineItemId: next.proposalLineItemId || null,
        ...(input.description !== undefined ? { description: textOrNull(input.description, 2000) } : {}),
        ...(input.locationLabel !== undefined ? { locationLabel: textOrNull(input.locationLabel, 160) } : {}),
        ...(input.customerInstructions !== undefined
          ? { customerInstructions: textOrNull(input.customerInstructions, 2000) }
          : {}),
        ...(input.internalNote !== undefined ? { internalNote: textOrNull(input.internalNote, 2000) } : {}),
      },
    });
    if (startChanged) {
      const others = revision.itineraryEntries.filter((row) => row.id !== existing.id);
      const insertAt = chronologicalInsertIndex(others, next.startOffsetMinutes);
      const ordered = others.map((row) => row.id);
      ordered.splice(insertAt, 0, existing.id);
      await renumber(tx, ordered);
    }
    // Text-only edits keep a saved availability check; time and link changes invalidate it.
    await bumpVersion(tx, ctx.organizationId, revision, input.expectedVersion, timeChanged || linkChanged);
    return entry;
  });

  const all = await database.proposalItineraryEntry.findMany({
    where: { organizationId: ctx.organizationId, proposalRevisionId: revision.id },
    orderBy: { sortOrder: "asc" },
  });
  const overlapEntries = await overlapEntriesFor(database, ctx.organizationId, revision, all);
  const { soft } = detectItineraryOverlaps(overlapEntries);

  await recordSecurityAudit(database, ctx, {
    action: "proposal.itinerary_entry_updated",
    resourceType: "proposal_itinerary_entry",
    resourceId: existing.id,
    metadata: { revisionId: revision.id, timeChanged },
  });
  return { entry: updated, warnings: soft, version: input.expectedVersion + 1 };
}

export async function removeItineraryEntry(
  ctx: RequestContext,
  database: Db,
  input: { entryId: string; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const existing = await database.proposalItineraryEntry.findFirst({
    where: { organizationId: ctx.organizationId, id: input.entryId },
  });
  if (!existing) {
    throw new ProposalError("NOT_FOUND");
  }
  const revision = await loadDraftRevisionForItinerary(
    database,
    ctx.organizationId,
    existing.proposalRevisionId,
  );
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  await database.$transaction(async (tx) => {
    await tx.proposalItineraryEntry.delete({ where: { id: existing.id } });
    await renumber(
      tx,
      revision.itineraryEntries.filter((row) => row.id !== existing.id).map((row) => row.id),
    );
    await bumpVersion(tx, ctx.organizationId, revision, input.expectedVersion, true);
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.itinerary_entry_removed",
    resourceType: "proposal_itinerary_entry",
    resourceId: existing.id,
    metadata: { revisionId: revision.id },
  });
  return { ok: true as const, version: input.expectedVersion + 1 };
}

/**
 * Reorder the itinerary display. Independent of priced line order and money; does not invalidate availability.
 */
export async function reorderItineraryEntries(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string; orderedEntryIds: string[]; expectedVersion: number },
) {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const revision = await loadDraftRevisionForItinerary(database, ctx.organizationId, input.revisionId);
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }
  const existing = new Set(revision.itineraryEntries.map((row) => row.id));
  if (
    input.orderedEntryIds.length !== existing.size ||
    new Set(input.orderedEntryIds).size !== input.orderedEntryIds.length ||
    input.orderedEntryIds.some((id) => !existing.has(id))
  ) {
    throw new ProposalError("INVALID_ORDERING");
  }
  await database.$transaction(async (tx) => {
    await renumber(tx, input.orderedEntryIds);
    await bumpVersion(tx, ctx.organizationId, revision, input.expectedVersion, false);
  });
  await recordSecurityAudit(database, ctx, {
    action: "proposal.itinerary_reordered",
    resourceType: "proposal_revision",
    resourceId: revision.id,
  });
  return { ok: true as const, version: input.expectedVersion + 1 };
}

/**
 * Copy itinerary rows into a new revision inside the caller's transaction.
 * `lineIdMap` maps source line ids to the copied line ids so links stay valid.
 */
export async function copyItineraryEntries(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    fromRevisionId: string;
    toRevisionId: string;
    lineIdMap: ReadonlyMap<string, string>;
  },
): Promise<number> {
  const entries = await tx.proposalItineraryEntry.findMany({
    where: { organizationId: input.organizationId, proposalRevisionId: input.fromRevisionId },
    orderBy: { sortOrder: "asc" },
  });
  for (const entry of entries) {
    await tx.proposalItineraryEntry.create({
      data: {
        organizationId: input.organizationId,
        proposalRevisionId: input.toRevisionId,
        kind: entry.kind,
        title: entry.title,
        description: entry.description,
        startOffsetMinutes: entry.startOffsetMinutes,
        durationMinutes: entry.durationMinutes,
        proposalLineItemId: entry.proposalLineItemId
          ? (input.lineIdMap.get(entry.proposalLineItemId) ?? null)
          : null,
        locationLabel: entry.locationLabel,
        customerInstructions: entry.customerInstructions,
        internalNote: entry.internalNote,
        sortOrder: entry.sortOrder,
      },
    });
  }
  return entries.length;
}
