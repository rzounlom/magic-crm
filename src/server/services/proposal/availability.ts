import type { Prisma, PrismaClient } from "@/generated/prisma/client";

import { resolveSchedulingTimeZone } from "@/lib/inquiries/tenant-datetime";
import { ProposalError } from "@/server/errors";
import { requirePermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { requireProposalWorkspace } from "@/server/services/proposal/capability-resolver";
import {
  evaluateAvailabilitySnapshot,
  loadLocationAvailabilitySnapshot,
} from "@/server/resources/availability-snapshot";
import { evaluateWritableOccupancy } from "@/server/resources/scheduling-guards";
import { parseClockToMinutes } from "@/server/resources/time-window";
import { recordSecurityAudit } from "@/server/services/audit";
import {
  deriveProposalResourceRequirements,
  stableHash,
  type ProposalResourceRequirements,
} from "@/server/services/proposal/resources";
import { PERMISSIONS } from "@/types/permissions";
import {
  PROPOSAL_AVAILABILITY_STATUSES,
  PROPOSAL_NON_RESOURCE_MUTATIONS,
  PROPOSAL_RESOURCE_MUTATIONS,
  PROPOSAL_REVISION_STATUSES,
  type ProposalAvailabilityStatus,
  type ProposalNonResourceMutation,
  type ProposalResourceMutation,
} from "@/types/proposal";
import type { ResourceTypeAvailability } from "@/types/resource-schedule";

type Db = PrismaClient;

const RESOURCE_MUTATIONS: ReadonlySet<string> = new Set(Object.values(PROPOSAL_RESOURCE_MUTATIONS));

/**
 * Whether a draft mutation can change what resources/time the proposal needs.
 * Reordering, renaming, and description/text edits never invalidate a saved check.
 */
export function mutationInvalidatesAvailability(
  mutation: ProposalResourceMutation | ProposalNonResourceMutation,
): boolean {
  if (Object.values(PROPOSAL_NON_RESOURCE_MUTATIONS).includes(mutation as ProposalNonResourceMutation)) {
    return false;
  }
  return RESOURCE_MUTATIONS.has(mutation);
}

/** Prisma `data` fragment that marks a previously checked revision STALE. Empty when never checked. */
export function staleAvailabilityData(
  currentStatus: string | null | undefined,
): { availabilityStatus: ProposalAvailabilityStatus } | Record<string, never> {
  if (!currentStatus || currentStatus === PROPOSAL_AVAILABILITY_STATUSES.UNCHECKED) {
    return {};
  }
  return { availabilityStatus: PROPOSAL_AVAILABILITY_STATUSES.STALE };
}

export function isAvailabilityCurrent(input: {
  status: string | null | undefined;
  storedFingerprint: string | null | undefined;
  currentFingerprint: string;
}): boolean {
  return (
    (input.status === PROPOSAL_AVAILABILITY_STATUSES.AVAILABLE ||
      input.status === PROPOSAL_AVAILABILITY_STATUSES.PARTIAL) &&
    input.storedFingerprint === input.currentFingerprint
  );
}

export function computeAvailabilityFingerprint(input: {
  resourceFingerprint: string;
  eventDate: string | null;
  startTime: string | null;
  eventDurationMinutes: number;
  guestCount: number | null;
  locationId: string | null;
}): string {
  return stableHash({ v: 1, ...input });
}

export function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export type RevisionOpsContext = {
  revision: Awaited<ReturnType<typeof loadRevisionRows>>;
  locationId: string | null;
  inquiryId: string;
  timeZone: string;
  eventDate: string | null;
  derived: ProposalResourceRequirements;
  availabilityFingerprint: string;
};

async function loadRevisionRows(database: Db, organizationId: string, revisionId: string) {
  const revision = await database.proposalRevision.findFirst({
    where: { organizationId, id: revisionId },
    include: {
      lineItems: { orderBy: { sortOrder: "asc" } },
      itineraryEntries: { orderBy: { sortOrder: "asc" } },
      option: {
        include: {
          proposalSet: {
            include: {
              organization: { select: { timezone: true } },
              location: { select: { timezone: true } },
              inquiry: { select: { desiredDurationMinutes: true } },
            },
          },
        },
      },
    },
  });
  if (!revision) {
    throw new ProposalError("NOT_FOUND");
  }
  return revision;
}

/** Loads one revision plus the derived resource needs and the current availability fingerprint. */
export async function loadRevisionOpsContext(
  database: Db,
  organizationId: string,
  revisionId: string,
): Promise<RevisionOpsContext> {
  const revision = await loadRevisionRows(database, organizationId, revisionId);
  const set = revision.option.proposalSet;
  const locationId = set.locationId;
  const timeZone = resolveSchedulingTimeZone({
    locationTimeZone: set.location?.timezone,
    organizationTimeZone: set.organization.timezone,
  });
  const eventDate = revision.eventDate ? revision.eventDate.toISOString().slice(0, 10) : null;
  const derived = await deriveProposalResourceRequirements(database, {
    organizationId,
    locationId,
    guestCount: revision.guestCount,
    startTime: revision.startTime,
    endTime: revision.endTime,
    fallbackDurationMinutes: set.inquiry.desiredDurationMinutes,
    lineItems: revision.lineItems.map((line) => ({
      id: line.id,
      origin: line.origin,
      productId: line.productId,
      name: line.name,
      quantity: line.quantity,
      durationMinutes: line.durationMinutes,
    })),
    itineraryEntries: revision.itineraryEntries.map((entry) => ({
      proposalLineItemId: entry.proposalLineItemId,
      startOffsetMinutes: entry.startOffsetMinutes,
      durationMinutes: entry.durationMinutes,
    })),
  });
  return {
    revision,
    locationId,
    inquiryId: set.inquiryId,
    timeZone,
    eventDate,
    derived,
    availabilityFingerprint: computeAvailabilityFingerprint({
      resourceFingerprint: derived.fingerprint,
      eventDate,
      startTime: revision.startTime,
      eventDurationMinutes: derived.eventDurationMinutes,
      guestCount: revision.guestCount,
      locationId,
    }),
  };
}

export type ProposalAvailabilityHours = {
  status: "VERIFIED_OPEN" | "CLOSED" | "UNVERIFIED" | "INVALID";
  reason: string | null;
};

export type ProposalAvailabilityResult = {
  readOnly: true;
  checkedAt: string;
  status: ProposalAvailabilityStatus;
  window: {
    date: string | null;
    startTime: string | null;
    durationMinutes: number;
  };
  hours: ProposalAvailabilityHours | null;
  resourceTypes: ResourceTypeAvailability[];
  unmappedLines: ProposalResourceRequirements["unmappedLines"];
  reasons: string[];
  note: string;
};

export type ProposalAvailabilityCheck = {
  status: ProposalAvailabilityStatus;
  result: ProposalAvailabilityResult;
  fingerprint: string;
  version: number;
};

/**
 * Advisory, READ-ONLY availability for one proposal alternative.
 * Never places HOLDs, never releases expired holds, and never allocates inventory.
 */
export async function checkProposalRevisionAvailability(
  ctx: RequestContext,
  database: Db,
  input: { revisionId: string; expectedVersion: number },
): Promise<ProposalAvailabilityCheck> {
  await requirePermission(ctx, PERMISSIONS.CRM_INQUIRIES_MANAGE, database);
  await requireProposalWorkspace(database, ctx.organizationId);
  const context = await loadRevisionOpsContext(database, ctx.organizationId, input.revisionId);
  const { revision, derived } = context;
  if (revision.status !== PROPOSAL_REVISION_STATUSES.DRAFT) {
    throw new ProposalError("REVISION_NOT_EDITABLE");
  }
  if (revision.version !== input.expectedVersion) {
    throw new ProposalError("VERSION_CONFLICT");
  }

  const reasons: string[] = [];
  const startMinute = parseClockToMinutes(revision.startTime);
  const durationMinutes = derived.eventDurationMinutes;
  let status: ProposalAvailabilityStatus;
  let resourceTypes: ResourceTypeAvailability[] = [];
  let hours: ProposalAvailabilityHours | null = null;
  let note: string;

  if (!context.eventDate || startMinute == null) {
    status = PROPOSAL_AVAILABILITY_STATUSES.INCOMPLETE;
    reasons.push("An event date and start time are required before availability can be checked.");
    note = "Availability cannot be checked yet.";
  } else {
    const snapshot = await loadLocationAvailabilitySnapshot(database, {
      organizationId: ctx.organizationId,
      locationId: context.locationId,
      slotDate: context.eventDate,
    });
    const evaluation = evaluateAvailabilitySnapshot(snapshot, {
      organizationId: ctx.organizationId,
      locationId: context.locationId,
      date: context.eventDate,
      startTime: revision.startTime,
      durationMinutes,
      resourceRequirements: derived.requirements,
      // The customer's own existing holds must not make their proposal look unavailable.
      excludeInquiryId: context.inquiryId,
      now: snapshot.now,
      timeZone: context.timeZone,
    });
    resourceTypes = evaluation.types;

    const guard = await evaluateWritableOccupancy({
      database,
      organizationId: ctx.organizationId,
      locationId: context.locationId,
      timeZone: context.timeZone,
      slotDate: context.eventDate,
      startMinute,
      endMinute: startMinute + durationMinutes,
      resourceAvailable: evaluation.available,
      flow: "proposal_availability_check",
      inquiryId: context.inquiryId,
      consumeException: false,
    });
    if (guard.ok) {
      hours = { status: "VERIFIED_OPEN", reason: null };
    } else if (guard.code === "OUTSIDE_OPERATING_HOURS") {
      hours = { status: "CLOSED", reason: guard.reason };
    } else if (guard.code === "INVALID_LOCAL_TIME") {
      hours = { status: "INVALID", reason: guard.reason };
    } else {
      hours = { status: "UNVERIFIED", reason: guard.reason };
    }

    const conflict = evaluation.types.some((row) => row.conflict);
    if (conflict) {
      reasons.push("One or more needed resources are already on hold or booked for that time.");
    }
    if (hours.status === "CLOSED" || hours.status === "INVALID") {
      reasons.push(hours.reason ?? "The requested time is outside operating hours.");
    }
    if (hours.status === "UNVERIFIED") {
      reasons.push("Operating hours are not verified for this location, so hours could not be confirmed.");
    }
    if (derived.incomplete) {
      reasons.push(
        `${derived.unmappedLines.length} line${derived.unmappedLines.length === 1 ? " has" : "s have"} no resource mapping, so its needs are not checked.`,
      );
    }
    if (derived.needsInventoryConfiguration) {
      reasons.push("Some resource types do not have configured inventory yet.");
    }

    if (conflict || hours.status === "CLOSED" || hours.status === "INVALID") {
      status = PROPOSAL_AVAILABILITY_STATUSES.UNAVAILABLE;
    } else if (derived.incomplete) {
      status = PROPOSAL_AVAILABILITY_STATUSES.INCOMPLETE;
    } else if (
      hours.status === "UNVERIFIED" ||
      derived.needsInventoryConfiguration ||
      (derived.requirements.length > 0 && !evaluation.validated)
    ) {
      status = PROPOSAL_AVAILABILITY_STATUSES.PARTIAL;
    } else {
      status = PROPOSAL_AVAILABILITY_STATUSES.AVAILABLE;
    }
    note =
      derived.requirements.length === 0 && !derived.incomplete
        ? "No finite resources are mapped to this proposal; only operating hours were checked."
        : evaluation.note;
  }

  const checkedAt = new Date();
  const result: ProposalAvailabilityResult = {
    readOnly: true,
    checkedAt: checkedAt.toISOString(),
    status,
    window: { date: context.eventDate, startTime: revision.startTime, durationMinutes },
    hours,
    resourceTypes,
    unmappedLines: derived.unmappedLines,
    reasons,
    note,
  };

  const updated = await database.proposalRevision.updateMany({
    where: {
      organizationId: ctx.organizationId,
      id: revision.id,
      version: input.expectedVersion,
      status: PROPOSAL_REVISION_STATUSES.DRAFT,
    },
    data: {
      availabilityCheckedAt: checkedAt,
      availabilityStatus: status,
      availabilityFingerprint: context.availabilityFingerprint,
      availabilityResult: toJsonValue(result),
      resourceFingerprint: derived.fingerprint,
      resourceRequirementsSnapshot: toJsonValue({
        requirements: derived.requirements,
        unmappedLines: derived.unmappedLines,
        eventDurationMinutes: derived.eventDurationMinutes,
      }),
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw new ProposalError("VERSION_CONFLICT");
  }

  await recordSecurityAudit(database, ctx, {
    action: "proposal.availability_checked",
    resourceType: "proposal_revision",
    resourceId: revision.id,
    metadata: { status, readOnly: true },
  });

  return {
    status,
    result,
    fingerprint: context.availabilityFingerprint,
    version: input.expectedVersion + 1,
  };
}
