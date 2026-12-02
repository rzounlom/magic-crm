/**
 * Proposal checkout (Phase 13G, synthetic only).
 *
 * Flow: token → issued manifest alternative → server-priced selection → availability revalidation
 * → temporary HOLD → synthetic payment session → signed payment event → pending booking snapshot
 * → `confirmPendingBooking` (the only booking engine). HOLDs reuse the resource reservation engine.
 *
 * Supersession / revocation policy: new checkouts and new payment sessions are blocked once the
 * manifest is no longer ISSUED. A payment that is verified after supersession or revocation is
 * preserved and the attempt moves to RECONCILIATION_REQUIRED — it is never auto-booked or refunded.
 *
 * Fail-closed: a Production runtime identity, a disabled synthetic flag, an out-of-scope
 * organization, a non-synthetic email transport, or a missing payment secret blocks checkout.
 */

import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import { hashPublicConversationToken } from "@/lib/ai/public-conversation-token";
import { resolveSchedulingTimeZone } from "@/lib/inquiries/tenant-datetime";
import { formatMoneyFromCents } from "@/lib/event-planner/money";
import {
  SYNTHETIC_CHECKOUT_POLICY_VERSION,
  type CheckoutPolicyAcknowledgment,
} from "@/modules/proposals/checkout-policy";
import { isApprovedRevisionStatus } from "@/modules/proposals/customer-contract";
import { resolveEmailProviderMode, CaptureEmailProvider, type EmailProvider } from "@/server/communications/email-provider";
import { BookingError, InquiryError, ProposalError, ResourceError } from "@/server/errors";
import {
  createPaymentProvider,
  SYNTHETIC_PAYMENT_OUTCOMES,
  type PaymentEvent,
  type PaymentProvider,
  type SyntheticPaymentOutcome,
  type SyntheticPaymentProvider,
} from "@/server/payments/payment-provider";
import { applyInventoryFeasibility } from "@/server/resources/feasibility";
import { resourcesInLocationWhere } from "@/server/resources/location-scope";
import { assertWritableOccupancyOrThrow } from "@/server/resources/scheduling-guards";
import { stampPlanResourceWindows } from "@/server/resources/segment-windows";
import { localEventWindow } from "@/server/resources/time-window";
import { resolveStrictOccupancyInstants } from "@/lib/inquiries/strict-local-time";
import { PERMISSIONS } from "@/types/permissions";
import { hasPermission } from "@/server/policies/require-permission";
import type { RequestContext } from "@/server/request-context";
import { recordAuditEvent } from "@/server/services/audit";
import {
  confirmPendingBooking,
  upsertPendingBookingFromProposalCheckout,
} from "@/server/services/pending-booking-service";
import { activeHoldWhere, assignExactResourcesForRequirements } from "@/server/services/proposal-hold-service";
import {
  computeCheckoutFinancials,
  isPaymentOption,
  readFinancialSnapshot,
  type CheckoutEnhancementSelection,
  type CheckoutFinancialSnapshot,
} from "@/server/services/proposal/checkout-pricing";
import { checkSyntheticDeliveryEnvironment } from "@/server/services/proposal/customer-presentation";
import { isSyntheticTransport } from "@/server/services/proposal/delivery-eligibility";
import {
  getIssuedExperienceByAccessToken,
  parseManifestAlternatives,
} from "@/server/services/proposal/delivery-service";
import { readSnapshotEnhancements, type OptionalEnhancementSnapshot } from "@/server/services/proposal/optional-enhancements";
import { escapeEmailHtml } from "@/server/services/proposal/proposal-email";
import { deriveProposalResourceRequirements } from "@/server/services/proposal/resources";
import {
  checkResourceAvailability,
  isReservationOverlapError,
} from "@/server/services/resource-availability-service";
import { readTaxPricingIncomplete } from "@/server/services/proposal/proposal-service";
import { BOOKING_STATUSES } from "@/types/booking";
import {
  COMMUNICATION_CHANNELS,
  COMMUNICATION_KINDS,
  COMMUNICATION_STATUSES,
} from "@/types/communications";
import type { EventPlanLineItem, EventPlanPayload } from "@/types/event-planner";
import { LOCAL_TIME_RESOLUTION_STATUSES } from "@/types/operating-hours";
import {
  PROPOSAL_CHECKOUT_ACTIVE_STATUSES,
  PROPOSAL_CHECKOUT_PAYMENT_OPTIONS,
  PROPOSAL_CHECKOUT_STATUSES,
  PROPOSAL_CUSTOMER_REQUEST_STATUSES,
  PROPOSAL_DELIVERY_MANIFEST_STATUSES,
  PROPOSAL_LINE_ORIGINS,
  PROPOSAL_PRICING_SOURCES,
  type ProposalCheckoutPaymentOption,
  type ProposalCheckoutStatus,
} from "@/types/proposal";
import {
  RESOURCE_RESERVATION_SOURCES,
  RESOURCE_RESERVATION_STATUSES,
  type PlanResourceRequirement,
} from "@/types/resource-schedule";

type Db = PrismaClient;
type AttemptRow = Prisma.ProposalCheckoutAttemptGetPayload<Record<string, never>>;

const DEFAULT_HOLD_MINUTES = 15;
const MAX_HOLD_MINUTES = 120;

// ── Environment ─────────────────────────────────────────────────────────────

export const CHECKOUT_ELIGIBILITY_CODES = {
  PRODUCTION_FORBIDDEN: "PRODUCTION_FORBIDDEN",
  SYNTHETIC_DISABLED: "SYNTHETIC_DISABLED",
  ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE: "ORGANIZATION_NOT_IN_SYNTHETIC_SCOPE",
  CHECKOUT_DISABLED: "CHECKOUT_DISABLED",
  PAYMENT_NOT_CONFIGURED: "PAYMENT_NOT_CONFIGURED",
  TRANSPORT_NOT_SYNTHETIC: "TRANSPORT_NOT_SYNTHETIC",
  APPROVED_BASELINE_BLOCKED: "APPROVED_BASELINE_BLOCKED",
  PRICING_INCOMPLETE: "PRICING_INCOMPLETE",
  NO_SCHEDULED_RESOURCES: "NO_SCHEDULED_RESOURCES",
  NOT_APPROVED: "NOT_APPROVED",
} as const;

export type CheckoutEligibilityCode =
  (typeof CHECKOUT_ELIGIBILITY_CODES)[keyof typeof CHECKOUT_ELIGIBILITY_CODES];

export type CheckoutEligibility = { eligible: true } | { eligible: false; code: CheckoutEligibilityCode; message: string };

export function isSyntheticCheckoutEnabled(env: NodeJS.Dict<string> = process.env): boolean {
  return env.MAGICCRM_SYNTHETIC_CHECKOUT?.trim() === "1";
}

export function checkoutHoldMinutes(env: NodeJS.Dict<string> = process.env): number {
  const parsed = Number.parseInt(env.MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES ?? "", 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return DEFAULT_HOLD_MINUTES;
  }
  return Math.min(parsed, MAX_HOLD_MINUTES);
}

/** Config-driven allowlist of organizations that may offer pay-in-full. Never tenant identity. */
export function isFullPaymentAllowed(organizationId: string, env: NodeJS.Dict<string> = process.env): boolean {
  return (env.MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .includes(organizationId);
}

/** Environment gate shared by every checkout entry point. Pure apart from reading env. */
export function evaluateCheckoutEnvironment(
  organizationId: string,
  env: NodeJS.Dict<string> = process.env,
): CheckoutEligibility {
  const synthetic = checkSyntheticDeliveryEnvironment(organizationId, env);
  if (!synthetic.ok) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES[synthetic.code],
      message:
        synthetic.code === "PRODUCTION_FORBIDDEN"
          ? "Online booking is not available in Production yet."
          : "Online booking is not available for this proposal.",
    };
  }
  if (!isSyntheticCheckoutEnabled(env)) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.CHECKOUT_DISABLED,
      message: "Online booking is not enabled in this environment.",
    };
  }
  try {
    createPaymentProvider(env);
  } catch {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.PAYMENT_NOT_CONFIGURED,
      message: "Online payment is not configured in this environment.",
    };
  }
  if (!isSyntheticTransport(resolveEmailProviderMode(env))) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.TRANSPORT_NOT_SYNTHETIC,
      message: "Online booking requires a synthetic email transport in this environment.",
    };
  }
  return { eligible: true };
}

/** Per-alternative gate from the immutable approved revision. */
export function evaluateAlternativeCheckoutEligibility(input: {
  revisionStatus: string;
  hasApprovalSnapshot: boolean;
  pricingSource: string | null;
  taxPricingIncomplete: boolean;
  requirementCount: number;
}): CheckoutEligibility {
  if (!input.hasApprovalSnapshot || !(isApprovedRevisionStatus(input.revisionStatus) || input.revisionStatus === "SUPERSEDED")) {
    return { eligible: false, code: CHECKOUT_ELIGIBILITY_CODES.NOT_APPROVED, message: "This experience is not available for online booking." };
  }
  if (input.pricingSource === PROPOSAL_PRICING_SOURCES.APPROVED_PLUGIN_BASELINE) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.APPROVED_BASELINE_BLOCKED,
      message: "Online booking opens once the venue verifies live prices. Contact the venue to book.",
    };
  }
  if (!input.pricingSource || input.pricingSource === PROPOSAL_PRICING_SOURCES.INCOMPLETE || input.taxPricingIncomplete) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.PRICING_INCOMPLETE,
      message: "Pricing for this experience is not final. Contact the venue to book.",
    };
  }
  if (input.requirementCount === 0) {
    return {
      eligible: false,
      code: CHECKOUT_ELIGIBILITY_CODES.NO_SCHEDULED_RESOURCES,
      message: "This experience needs the venue to schedule it. Contact the venue to book.",
    };
  }
  return { eligible: true };
}

// ── Views ───────────────────────────────────────────────────────────────────

export type CustomerCheckoutEnhancementLine = {
  enhancementId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  extendedCents: number;
  taxCents: number;
};

/** Customer-safe financial summary (no product ids or provenance). */
export type CustomerCheckoutFinancials = Omit<CheckoutFinancialSnapshot, "enhancements"> & {
  enhancements: CustomerCheckoutEnhancementLine[];
};

export type CustomerCheckoutAttemptView = {
  id: string;
  status: ProposalCheckoutStatus;
  optionId: string;
  paymentOption: ProposalCheckoutPaymentOption;
  financials: CustomerCheckoutFinancials | null;
  holdExpiresAt: string | null;
  bookingNumber: string | null;
  message: string | null;
  synthetic: true;
};

export function toCustomerFinancials(snapshot: CheckoutFinancialSnapshot): CustomerCheckoutFinancials {
  return {
    ...snapshot,
    enhancements: snapshot.enhancements.map((row) => ({
      enhancementId: row.enhancementId,
      name: row.name,
      quantity: row.quantity,
      unitPriceCents: row.unitPriceCents,
      extendedCents: row.extendedCents,
      taxCents: row.taxCents,
    })),
  };
}

const CUSTOMER_FAILURE_MESSAGES: Record<string, string> = {
  CHECKOUT_UNAVAILABLE: "That time is no longer available. Contact the venue to choose another time.",
  RESOURCES_CHANGED: "This experience changed since it was sent. Contact the venue for an updated proposal.",
  HOURS_UNAVAILABLE: "That time is outside the venue's bookable hours. Contact the venue.",
  CHECKOUT_IN_PROGRESS: "Another booking for this event is already in progress.",
  MANIFEST_SUPERSEDED: "This proposal was updated. Your payment is safe and the venue will contact you.",
  MANIFEST_REVOKED: "This proposal is no longer active. Your payment is safe and the venue will contact you.",
  PAYMENT_FAILED: "The payment did not go through. You can try again.",
  PAYMENT_CANCELED: "Payment was canceled. Your reservation was released.",
  PAYMENT_EXPIRED: "The payment window ended and your reservation was released.",
  HOLD_EXPIRED: "Your reservation window ended. Start again to check availability.",
  CUSTOMER_CANCELED: "You canceled this checkout.",
  REPLACED: "You started a new checkout.",
  AMOUNT_MISMATCH: "We received your payment and the venue will finish your booking.",
  DUPLICATE_PAYMENT: "We received your payment and the venue will finish your booking.",
  BOOKING_FAILED: "We received your payment and the venue will finish your booking.",
  PAYMENT_SESSION_FAILED: "Payment could not be started. Please try again.",
};

function customerMessage(row: AttemptRow): string | null {
  if (row.status === PROPOSAL_CHECKOUT_STATUSES.RECONCILIATION_REQUIRED) {
    return "We received your payment. The venue will confirm your booking and contact you.";
  }
  if (!row.failureCode) {
    return null;
  }
  return CUSTOMER_FAILURE_MESSAGES[row.failureCode] ?? "This checkout did not complete.";
}

function isStatus(value: string): value is ProposalCheckoutStatus {
  return (Object.values(PROPOSAL_CHECKOUT_STATUSES) as string[]).includes(value);
}

async function toCustomerAttemptView(database: Pick<Db, "booking">, row: AttemptRow): Promise<CustomerCheckoutAttemptView> {
  const snapshot = readFinancialSnapshot(row.financialSnapshot);
  const booking =
    row.bookingId && row.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED
      ? await database.booking.findFirst({
          where: { organizationId: row.organizationId, id: row.bookingId },
          select: { bookingNumber: true },
        })
      : null;
  return {
    id: row.id,
    status: isStatus(row.status) ? row.status : PROPOSAL_CHECKOUT_STATUSES.FAILED,
    optionId: row.proposalOptionId,
    paymentOption: isPaymentOption(row.paymentOption) ? row.paymentOption : PROPOSAL_CHECKOUT_PAYMENT_OPTIONS.DEPOSIT,
    financials: snapshot ? toCustomerFinancials(snapshot) : null,
    holdExpiresAt: row.holdExpiresAt ? row.holdExpiresAt.toISOString() : null,
    bookingNumber: booking?.bookingNumber ?? null,
    message: customerMessage(row),
    synthetic: true,
  };
}

// ── Token context + issued authority ────────────────────────────────────────

type CheckoutOptions = { env?: NodeJS.Dict<string>; now?: Date };

async function resolveCheckoutContext(database: Db, token: string, options: CheckoutOptions) {
  const access = await getIssuedExperienceByAccessToken(database, token, options);
  if (access.status === "superseded") {
    throw new ProposalError("MANIFEST_SUPERSEDED");
  }
  if (access.status === "revoked" || access.status === "expired") {
    throw new ProposalError("MANIFEST_REVOKED");
  }
  if (access.status !== "ok") {
    throw new ProposalError("ACCESS_DENIED");
  }
  return access;
}

type IssuedAlternativeAuthority = {
  optionId: string;
  revisionId: string;
  currency: string;
  base: { subtotalCents: number; taxCents: number; totalCents: number };
  depositPercent: number | null;
  enhancements: OptionalEnhancementSnapshot[];
  eligibility: CheckoutEligibility;
  revision: Awaited<ReturnType<typeof loadRevisionForCheckout>>;
};

async function loadRevisionForCheckout(database: Db, organizationId: string, revisionId: string, optionId: string) {
  return database.proposalRevision.findFirst({
    where: { organizationId, id: revisionId, proposalOptionId: optionId },
    include: {
      lineItems: { orderBy: { sortOrder: "asc" } },
      itineraryEntries: { orderBy: { sortOrder: "asc" } },
      option: {
        include: {
          proposalSet: {
            select: {
              locationId: true,
              inquiry: { select: { desiredDurationMinutes: true } },
            },
          },
        },
      },
    },
  });
}

function readSnapshotResourceFingerprint(approvalSnapshot: unknown): string | null {
  if (!approvalSnapshot || typeof approvalSnapshot !== "object" || Array.isArray(approvalSnapshot)) {
    return null;
  }
  const resources = (approvalSnapshot as Record<string, unknown>).resources;
  if (!resources || typeof resources !== "object" || Array.isArray(resources)) {
    return null;
  }
  const fingerprint = (resources as Record<string, unknown>).fingerprint;
  return typeof fingerprint === "string" ? fingerprint : null;
}

async function deriveCheckoutRequirements(
  database: Db,
  revision: NonNullable<Awaited<ReturnType<typeof loadRevisionForCheckout>>>,
  enhancements: ReadonlyArray<{ enhancementId: string; productId: string; name: string; quantity: number; durationMinutes: number | null }>,
) {
  const set = revision.option.proposalSet;
  const base = {
    organizationId: revision.organizationId,
    locationId: set.locationId,
    guestCount: revision.guestCount,
    startTime: revision.startTime,
    endTime: revision.endTime,
    fallbackDurationMinutes: set.inquiry.desiredDurationMinutes,
    itineraryEntries: revision.itineraryEntries.map((entry) => ({
      proposalLineItemId: entry.proposalLineItemId,
      startOffsetMinutes: entry.startOffsetMinutes,
      durationMinutes: entry.durationMinutes,
    })),
  };
  const baseLines = revision.lineItems.map((line) => ({
    id: line.id,
    origin: line.origin,
    productId: line.productId,
    name: line.name,
    quantity: line.quantity,
    durationMinutes: line.durationMinutes,
  }));
  const baseDerived = await deriveProposalResourceRequirements(database, { ...base, lineItems: baseLines });
  const combined =
    enhancements.length === 0
      ? baseDerived
      : await deriveProposalResourceRequirements(database, {
          ...base,
          lineItems: [
            ...baseLines,
            ...enhancements.map((row) => ({
              id: `enhancement:${row.enhancementId}`,
              origin: PROPOSAL_LINE_ORIGINS.CATALOG,
              productId: row.productId,
              name: row.name,
              quantity: row.quantity,
              durationMinutes: row.durationMinutes,
            })),
          ],
        });
  return { baseDerived, combined };
}

async function loadIssuedAlternative(
  database: Db,
  input: { organizationId: string; manifestId: string; optionId: string; experienceAlternative: { money: { subtotalCents: number; taxCents: number; totalCents: number; currency: string } } | null },
): Promise<IssuedAlternativeAuthority> {
  const manifest = await database.proposalDeliveryManifest.findFirst({
    where: { organizationId: input.organizationId, id: input.manifestId },
    select: { alternativesSnapshot: true },
  });
  const bound = manifest
    ? parseManifestAlternatives(manifest.alternativesSnapshot).find((row) => row.optionId === input.optionId)
    : null;
  if (!bound || !input.experienceAlternative) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION", "Choose one of the experiences in this proposal.");
  }
  const revision = await loadRevisionForCheckout(database, input.organizationId, bound.revisionId, bound.optionId);
  if (!revision) {
    throw new ProposalError("CHECKOUT_PRICE_CHANGED");
  }
  const issuedMoney = input.experienceAlternative.money;
  const reconciles =
    revision.subtotalCents === bound.subtotalCents &&
    revision.taxCents === bound.taxCents &&
    revision.totalCents === bound.totalCents &&
    issuedMoney.subtotalCents === bound.subtotalCents &&
    issuedMoney.taxCents === bound.taxCents &&
    issuedMoney.totalCents === bound.totalCents &&
    revision.currency === bound.currency;
  if (!reconciles) {
    throw new ProposalError("CHECKOUT_PRICE_CHANGED");
  }
  const { baseDerived } = await deriveCheckoutRequirements(database, revision, []);
  return {
    optionId: bound.optionId,
    revisionId: revision.id,
    currency: bound.currency,
    base: { subtotalCents: bound.subtotalCents, taxCents: bound.taxCents, totalCents: bound.totalCents },
    depositPercent: revision.depositPercentSnapshot,
    enhancements: readSnapshotEnhancements(revision.approvalSnapshot),
    eligibility: evaluateAlternativeCheckoutEligibility({
      revisionStatus: revision.status,
      hasApprovalSnapshot: revision.approvalSnapshot != null,
      pricingSource: revision.pricingSource,
      taxPricingIncomplete: readTaxPricingIncomplete(revision.pricingProvenance),
      requirementCount: baseDerived.requirements.length,
    }),
    revision,
  };
}

// ── Holds ───────────────────────────────────────────────────────────────────

export function checkoutHoldReason(attemptId: string): string {
  return `Proposal checkout hold ${attemptId}`;
}

async function releaseCheckoutHolds(
  database: Pick<Db, "resourceReservation">,
  attempt: Pick<AttemptRow, "organizationId" | "inquiryId" | "id">,
  now: Date,
): Promise<number> {
  const released = await database.resourceReservation.updateMany({
    where: {
      organizationId: attempt.organizationId,
      inquiryId: attempt.inquiryId,
      status: RESOURCE_RESERVATION_STATUSES.HOLD,
      releasedAt: null,
      reason: checkoutHoldReason(attempt.id),
    },
    data: { releasedAt: now },
  });
  return released.count;
}

/** Move an attempt between states only from an expected set. Returns false when another writer won. */
async function transition(
  database: Pick<Db, "proposalCheckoutAttempt">,
  attempt: Pick<AttemptRow, "organizationId" | "id">,
  from: readonly ProposalCheckoutStatus[],
  data: Prisma.ProposalCheckoutAttemptUncheckedUpdateManyInput & { status: ProposalCheckoutStatus },
): Promise<boolean> {
  const updated = await database.proposalCheckoutAttempt.updateMany({
    where: { organizationId: attempt.organizationId, id: attempt.id, status: { in: [...from] } },
    data,
  });
  return updated.count === 1;
}

async function audit(
  database: Pick<Db, "auditLog">,
  attempt: Pick<AttemptRow, "organizationId" | "id">,
  action: Parameters<typeof recordAuditEvent>[1]["action"],
  metadata: Record<string, string | number | boolean | null> = {},
) {
  await recordAuditEvent(database, {
    organizationId: attempt.organizationId,
    actorUserProfileId: null,
    action,
    resourceType: "proposal_checkout_attempt",
    resourceId: attempt.id,
    metadata: { synthetic: true, ...metadata },
  });
}

async function failAttempt(
  database: Db,
  attempt: AttemptRow,
  status: typeof PROPOSAL_CHECKOUT_STATUSES.FAILED | typeof PROPOSAL_CHECKOUT_STATUSES.CANCELED | typeof PROPOSAL_CHECKOUT_STATUSES.EXPIRED,
  failureCode: string,
  failureMessage: string,
  now: Date,
  from: readonly ProposalCheckoutStatus[] = [
    PROPOSAL_CHECKOUT_STATUSES.INITIATED,
    PROPOSAL_CHECKOUT_STATUSES.VALIDATED,
    PROPOSAL_CHECKOUT_STATUSES.RESERVED,
    PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
  ],
) {
  const moved = await transition(database, attempt, from, {
    status,
    failureCode,
    failureMessage: failureMessage.slice(0, 500),
    ...(status === PROPOSAL_CHECKOUT_STATUSES.FAILED ? {} : { paymentStatus: status }),
  });
  await releaseCheckoutHolds(database, attempt, now);
  if (moved) {
    await audit(
      database,
      attempt,
      status === PROPOSAL_CHECKOUT_STATUSES.CANCELED
        ? "proposal.checkout_canceled"
        : status === PROPOSAL_CHECKOUT_STATUSES.EXPIRED
          ? "proposal.checkout_expired"
          : "proposal.checkout_failed",
      { failureCode },
    );
  }
}

/** Expire attempts whose HOLD window has passed. Idempotent; verified payments are untouched. */
export async function expireStaleCheckoutAttempts(
  database: Db,
  input: { organizationId: string; inquiryId?: string; now?: Date },
): Promise<number> {
  const now = input.now ?? new Date();
  const stale = await database.proposalCheckoutAttempt.findMany({
    where: {
      organizationId: input.organizationId,
      ...(input.inquiryId ? { inquiryId: input.inquiryId } : {}),
      status: { in: [PROPOSAL_CHECKOUT_STATUSES.RESERVED, PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING] },
      holdExpiresAt: { lte: now },
    },
  });
  for (const attempt of stale) {
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.EXPIRED, "HOLD_EXPIRED", "The reservation window ended.", now, [
      PROPOSAL_CHECKOUT_STATUSES.RESERVED,
      PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
    ]);
  }
  return stale.length;
}

// ── Booking payload ─────────────────────────────────────────────────────────

function buildCheckoutBookingPayload(input: {
  attempt: Pick<AttemptRow, "id" | "manifestId" | "proposalRevisionId" | "proposalOptionId" | "organizationId">;
  revision: NonNullable<Awaited<ReturnType<typeof loadRevisionForCheckout>>>;
  financials: CheckoutFinancialSnapshot;
  requirements: PlanResourceRequirement[];
  durationMinutes: number;
}): EventPlanPayload {
  const { revision } = input;
  const lineItems: EventPlanLineItem[] = [
    ...revision.lineItems.map((line) => ({
      productId: line.productId ?? `adhoc:${line.id}`,
      slug: line.productSlugSnapshot ?? `adhoc-${line.id}`,
      name: line.name,
      kind: "ACTIVITY",
      quantity: line.quantity,
      unitLabel: line.unitLabel,
      unitPriceCents: line.unitPriceCents,
      totalCents: line.extendedCents,
    })),
    ...input.financials.enhancements.map((row) => ({
      productId: row.productId,
      slug: `enhancement-${row.enhancementId}`,
      name: row.name,
      kind: "ADD_ON",
      quantity: row.quantity,
      unitPriceCents: row.unitPriceCents,
      totalCents: row.extendedCents,
    })),
  ];
  return {
    organizationId: input.attempt.organizationId,
    locationId: revision.option.proposalSet.locationId,
    guestCount: revision.guestCount ?? 0,
    eventDate: revision.eventDate ? revision.eventDate.toISOString().slice(0, 10) : null,
    startTime: revision.startTime,
    durationMinutes: input.durationMinutes,
    activities: [],
    dining: { label: "", priceCents: 0 },
    spaces: [],
    schedule: [],
    rotations: [],
    itinerary: [],
    pricingComplete: true,
    catalogBacked: true,
    resourceRequirements: input.requirements,
    lineItems,
    proposalCheckout: {
      checkoutAttemptId: input.attempt.id,
      manifestId: input.attempt.manifestId,
      proposalRevisionId: input.attempt.proposalRevisionId,
      proposalOptionId: input.attempt.proposalOptionId,
      synthetic: true,
    },
  };
}

/** Same inventory feasibility + window stamping as `confirmPendingBooking`, so HOLDs convert 1:1. */
async function prepareRequirements(database: Db, organizationId: string, locationId: string | null, payload: EventPlanPayload) {
  const inventory = await database.resourceType.findMany({
    where: { organizationId },
    select: { id: true, _count: { select: { resources: { where: resourcesInLocationWhere(locationId) } } } },
  });
  return stampPlanResourceWindows(
    payload,
    applyInventoryFeasibility(
      payload.resourceRequirements ?? [],
      inventory.map((row) => ({ id: row.id, activeCount: row._count.resources })),
    ),
  );
}

async function buildPreparedPayload(database: Db, attempt: AttemptRow, financials: CheckoutFinancialSnapshot) {
  const revision = await loadRevisionForCheckout(database, attempt.organizationId, attempt.proposalRevisionId, attempt.proposalOptionId);
  if (!revision) {
    throw new ProposalError("CHECKOUT_PRICE_CHANGED");
  }
  const { baseDerived, combined } = await deriveCheckoutRequirements(database, revision, financials.enhancements);
  const payload = buildCheckoutBookingPayload({
    attempt,
    revision,
    financials,
    requirements: combined.requirements,
    durationMinutes: combined.eventDurationMinutes,
  });
  payload.resourceRequirements = await prepareRequirements(
    database,
    attempt.organizationId,
    revision.option.proposalSet.locationId,
    payload,
  );
  return { revision, payload, baseDerived };
}

// ── Customer read model ─────────────────────────────────────────────────────

export type CustomerCheckoutState = {
  environment: CheckoutEligibility;
  alternatives: Record<string, CheckoutEligibility>;
  fullPaymentAllowed: boolean;
  holdMinutes: number;
  policyVersion: string;
  latestAttempt: CustomerCheckoutAttemptView | null;
};

/** Live eligibility for the customer page. Never mutates beyond expiring stale holds. */
export async function getCustomerCheckoutState(
  database: Db,
  input: { token: string } & CheckoutOptions,
): Promise<CustomerCheckoutState> {
  const env = input.env ?? process.env;
  const access = await resolveCheckoutContext(database, input.token, input);
  const { organizationId, manifestId, inquiryId } = access.access;
  const environment = evaluateCheckoutEnvironment(organizationId, env);
  const alternatives: Record<string, CheckoutEligibility> = {};
  for (const alternative of access.experience.alternatives) {
    if (!environment.eligible) {
      alternatives[alternative.optionId] = environment;
      continue;
    }
    try {
      const authority = await loadIssuedAlternative(database, {
        organizationId,
        manifestId,
        optionId: alternative.optionId,
        experienceAlternative: alternative,
      });
      alternatives[alternative.optionId] = authority.eligibility;
    } catch (error) {
      alternatives[alternative.optionId] = {
        eligible: false,
        code: CHECKOUT_ELIGIBILITY_CODES.PRICING_INCOMPLETE,
        message: error instanceof ProposalError ? error.userMessage : "This experience is not available for online booking.",
      };
    }
  }
  if (environment.eligible) {
    await expireStaleCheckoutAttempts(database, { organizationId, inquiryId, now: input.now });
  }
  const latest = await database.proposalCheckoutAttempt.findFirst({
    where: { organizationId, manifestId },
    orderBy: { createdAt: "desc" },
  });
  return {
    environment,
    alternatives,
    fullPaymentAllowed: isFullPaymentAllowed(organizationId, env),
    holdMinutes: checkoutHoldMinutes(env),
    policyVersion: SYNTHETIC_CHECKOUT_POLICY_VERSION,
    latestAttempt: latest ? await toCustomerAttemptView(database, latest) : null,
  };
}

/** Server-side totals for the customer's current selection. Never trusts browser money. */
export async function quoteProposalCheckout(
  database: Db,
  input: {
    token: string;
    optionId: string;
    selections: CheckoutEnhancementSelection[];
    paymentOption: string;
  } & CheckoutOptions,
): Promise<CustomerCheckoutFinancials> {
  const env = input.env ?? process.env;
  const access = await resolveCheckoutContext(database, input.token, input);
  const environment = evaluateCheckoutEnvironment(access.access.organizationId, env);
  if (!environment.eligible) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", environment.message);
  }
  if (!isPaymentOption(input.paymentOption)) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION");
  }
  const authority = await loadIssuedAlternative(database, {
    organizationId: access.access.organizationId,
    manifestId: access.access.manifestId,
    optionId: input.optionId,
    experienceAlternative: access.experience.alternatives.find((row) => row.optionId === input.optionId) ?? null,
  });
  const priced = computeCheckoutFinancials({
    currency: authority.currency,
    base: authority.base,
    depositPercent: authority.depositPercent,
    authorizedEnhancements: authority.enhancements,
    selections: input.selections,
    paymentOption: input.paymentOption,
    fullPaymentAllowed: isFullPaymentAllowed(access.access.organizationId, env),
  });
  if (!priced.ok) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION", priced.reason);
  }
  return toCustomerFinancials(priced.snapshot);
}

// ── Initiate → reserve → payment session ────────────────────────────────────

export type InitiateCheckoutInput = {
  token: string;
  optionId: string;
  selections: CheckoutEnhancementSelection[];
  paymentOption: string;
  policyVersion: string;
  policyAccepted: boolean;
  idempotencyKey: string;
  provider?: PaymentProvider;
} & CheckoutOptions;

export async function initiateProposalCheckout(
  database: Db,
  input: InitiateCheckoutInput,
): Promise<CustomerCheckoutAttemptView> {
  const env = input.env ?? process.env;
  const now = input.now ?? new Date();
  const access = await resolveCheckoutContext(database, input.token, { env, now });
  const { organizationId, manifestId, inquiryId, locationId } = access.access;
  const environment = evaluateCheckoutEnvironment(organizationId, env);
  if (!environment.eligible) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", environment.message);
  }
  const idempotencyKey = input.idempotencyKey.trim().slice(0, 120);
  if (idempotencyKey.length < 8) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION");
  }
  const replay = await database.proposalCheckoutAttempt.findFirst({ where: { organizationId, idempotencyKey } });
  if (replay) {
    if (replay.manifestId !== manifestId) {
      throw new ProposalError("CHECKOUT_INVALID_SELECTION");
    }
    return toCustomerAttemptView(database, replay);
  }
  if (!input.policyAccepted || input.policyVersion !== SYNTHETIC_CHECKOUT_POLICY_VERSION) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION", "Review and accept the booking terms to continue.");
  }
  if (!isPaymentOption(input.paymentOption)) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION");
  }

  const confirmed = await database.booking.findFirst({
    where: { organizationId, inquiryId, status: BOOKING_STATUSES.CONFIRMED },
    select: { id: true },
  });
  if (confirmed) {
    const confirmedAttempt = await database.proposalCheckoutAttempt.findFirst({
      where: { organizationId, inquiryId, bookingId: confirmed.id, status: PROPOSAL_CHECKOUT_STATUSES.CONFIRMED },
    });
    if (confirmedAttempt) {
      return toCustomerAttemptView(database, confirmedAttempt);
    }
    throw new ProposalError("CHECKOUT_IN_PROGRESS", "This event is already booked.");
  }

  const authority = await loadIssuedAlternative(database, {
    organizationId,
    manifestId,
    optionId: input.optionId,
    experienceAlternative: access.experience.alternatives.find((row) => row.optionId === input.optionId) ?? null,
  });
  if (!authority.eligibility.eligible) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", authority.eligibility.message);
  }
  const priced = computeCheckoutFinancials({
    currency: authority.currency,
    base: authority.base,
    depositPercent: authority.depositPercent,
    authorizedEnhancements: authority.enhancements,
    selections: input.selections,
    paymentOption: input.paymentOption,
    fullPaymentAllowed: isFullPaymentAllowed(organizationId, env),
  });
  if (!priced.ok) {
    throw new ProposalError("CHECKOUT_INVALID_SELECTION", priced.reason);
  }
  const financials = priced.snapshot;
  if (financials.enhancements.length > 0) {
    const activeCount = await database.product.count({
      where: { organizationId, active: true, id: { in: financials.enhancements.map((row) => row.productId) } },
    });
    if (activeCount !== financials.enhancements.length) {
      throw new ProposalError("CHECKOUT_PRICE_CHANGED", "An add-on is no longer available. Contact the venue.");
    }
  }

  await expireStaleCheckoutAttempts(database, { organizationId, inquiryId, now });
  const active = await database.proposalCheckoutAttempt.findMany({
    where: { organizationId, inquiryId, status: { in: [...PROPOSAL_CHECKOUT_ACTIVE_STATUSES] } },
  });
  if (active.some((row) => row.status === PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED)) {
    throw new ProposalError("CHECKOUT_IN_PROGRESS");
  }
  for (const previous of active) {
    // A restart replaces the previous unpaid attempt. A late success on it is reconciled, not lost.
    await failAttempt(database, previous, PROPOSAL_CHECKOUT_STATUSES.CANCELED, "REPLACED", "Replaced by a new checkout.", now, [
      PROPOSAL_CHECKOUT_STATUSES.RESERVED,
      PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
    ]);
  }

  const acknowledgment: CheckoutPolicyAcknowledgment = {
    version: SYNTHETIC_CHECKOUT_POLICY_VERSION,
    acknowledgedAt: now.toISOString(),
  };
  let attempt: AttemptRow;
  try {
    attempt = await database.proposalCheckoutAttempt.create({
      data: {
        organizationId,
        locationId,
        inquiryId,
        manifestId,
        proposalRevisionId: authority.revisionId,
        proposalOptionId: authority.optionId,
        status: PROPOSAL_CHECKOUT_STATUSES.INITIATED,
        selectedEnhancements: financials.enhancements.map((row) => ({
          enhancementId: row.enhancementId,
          productId: row.productId,
          quantity: row.quantity,
          durationMinutes: row.durationMinutes,
        })),
        financialSnapshot: financials as unknown as Prisma.InputJsonValue,
        policyAcknowledgment: acknowledgment,
        paymentOption: financials.paymentOption,
        amountDueCents: financials.amountDueTodayCents,
        currency: financials.currency,
        idempotencyKey,
        accessTokenHash: hashPublicConversationToken(input.token),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await database.proposalCheckoutAttempt.findFirst({ where: { organizationId, idempotencyKey } });
      if (winner) {
        return toCustomerAttemptView(database, winner);
      }
    }
    throw error;
  }
  await audit(database, attempt, "proposal.checkout_initiated", {
    optionId: attempt.proposalOptionId,
    revisionId: attempt.proposalRevisionId,
    amountDueCents: attempt.amountDueCents,
    paymentOption: attempt.paymentOption,
    enhancementCount: financials.enhancements.length,
  });
  await transition(database, attempt, [PROPOSAL_CHECKOUT_STATUSES.INITIATED], {
    status: PROPOSAL_CHECKOUT_STATUSES.VALIDATED,
  });
  attempt = { ...attempt, status: PROPOSAL_CHECKOUT_STATUSES.VALIDATED };

  const reserved = await reserveCheckout(database, attempt, financials, { env, now });
  if (reserved.status !== PROPOSAL_CHECKOUT_STATUSES.RESERVED) {
    return toCustomerAttemptView(database, reserved);
  }
  const started = await startCheckoutPayment(database, reserved, { env, now, provider: input.provider });
  return toCustomerAttemptView(database, started);
}

async function reloadAttempt(database: Db, attempt: Pick<AttemptRow, "organizationId" | "id">): Promise<AttemptRow> {
  return database.proposalCheckoutAttempt.findFirstOrThrow({
    where: { organizationId: attempt.organizationId, id: attempt.id },
  });
}

/** Revalidate availability and place a time-limited HOLD for the selected alternative + add-ons. */
async function reserveCheckout(
  database: Db,
  attempt: AttemptRow,
  financials: CheckoutFinancialSnapshot,
  options: { env: NodeJS.Dict<string>; now: Date },
): Promise<AttemptRow> {
  const { now, env } = options;
  let prepared: Awaited<ReturnType<typeof buildPreparedPayload>>;
  try {
    prepared = await buildPreparedPayload(database, attempt, financials);
  } catch {
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, "RESOURCES_CHANGED", "Revision could not be loaded.", now);
    return reloadAttempt(database, attempt);
  }
  const { revision, payload, baseDerived } = prepared;
  const approvedFingerprint = readSnapshotResourceFingerprint(revision.approvalSnapshot);
  if (approvedFingerprint && approvedFingerprint !== baseDerived.fingerprint) {
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, "RESOURCES_CHANGED", "Resource needs changed since approval.", now);
    return reloadAttempt(database, attempt);
  }
  const requirements = payload.resourceRequirements ?? [];
  const locationId = revision.option.proposalSet.locationId;
  const window = localEventWindow({
    date: payload.eventDate,
    startTime: payload.startTime,
    durationMinutes: payload.durationMinutes,
  });
  if (!window || !payload.eventDate || !payload.startTime || requirements.length === 0) {
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, "CHECKOUT_UNAVAILABLE", "Missing schedule or resources.", now);
    return reloadAttempt(database, attempt);
  }
  const org = await database.organization.findFirstOrThrow({
    where: { id: attempt.organizationId },
    select: { timezone: true },
  });
  const location = locationId
    ? await database.location.findFirst({ where: { organizationId: attempt.organizationId, id: locationId }, select: { timezone: true } })
    : null;
  const timeZone = resolveSchedulingTimeZone({ locationTimeZone: location?.timezone, organizationTimeZone: org.timezone });
  try {
    await assertWritableOccupancyOrThrow({
      database,
      organizationId: attempt.organizationId,
      locationId,
      timeZone,
      slotDate: window.slotDate,
      startMinute: window.startMinute,
      endMinute: window.endMinute,
      flow: "proposal_checkout_hold",
      errorKind: "resource",
      inquiryId: attempt.inquiryId,
      consumeException: false,
    });
  } catch (error) {
    await failAttempt(
      database,
      attempt,
      PROPOSAL_CHECKOUT_STATUSES.FAILED,
      "HOURS_UNAVAILABLE",
      error instanceof Error ? error.message : "Hours could not be verified.",
      now,
    );
    return reloadAttempt(database, attempt);
  }
  const availability = await checkResourceAvailability(database, {
    organizationId: attempt.organizationId,
    locationId,
    date: payload.eventDate,
    startTime: payload.startTime,
    durationMinutes: payload.durationMinutes,
    resourceRequirements: requirements,
    excludeInquiryId: attempt.inquiryId,
    now,
  });
  if (!availability.validated || !availability.available) {
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, "CHECKOUT_UNAVAILABLE", availability.note || "Unavailable.", now);
    return reloadAttempt(database, attempt);
  }

  const holdExpiresAt = new Date(now.getTime() + checkoutHoldMinutes(env) * 60_000);
  try {
    await database.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT id FROM inquiries
          WHERE id = ${attempt.inquiryId} AND "organizationId" = ${attempt.organizationId}
          FOR UPDATE
        `;
        const otherHolds = await tx.resourceReservation.count({
          where: { ...activeHoldWhere(attempt.organizationId, attempt.inquiryId, now) },
        });
        if (otherHolds > 0) {
          throw new ProposalError("CHECKOUT_IN_PROGRESS");
        }
        const assignments = await assignExactResourcesForRequirements(tx as Db, {
          organizationId: attempt.organizationId,
          locationId,
          window,
          requirements,
          excludeInquiryId: attempt.inquiryId,
          now,
        });
        if (assignments.length === 0) {
          throw new ResourceError("RESOURCE_CONFLICT");
        }
        await tx.resourceReservation.createMany({
          data: assignments.map((assignment) => {
            const instants = resolveStrictOccupancyInstants({
              slotDate: window.slotDate,
              startMinute: assignment.startMinute,
              endMinute: assignment.endMinute,
              timeZone,
            });
            if (instants.status !== LOCAL_TIME_RESOLUTION_STATUSES.VALID) {
              throw new ResourceError("INVALID_LOCAL_TIME", instants.reason);
            }
            return {
              organizationId: attempt.organizationId,
              locationId,
              resourceId: assignment.resourceId,
              status: RESOURCE_RESERVATION_STATUSES.HOLD,
              slotDate: new Date(`${window.slotDate}T00:00:00.000Z`),
              startMinute: assignment.startMinute,
              endMinute: assignment.endMinute,
              startsAt: instants.startsAt,
              endsAt: instants.endsAt,
              inquiryId: attempt.inquiryId,
              sourceType: RESOURCE_RESERVATION_SOURCES.INQUIRY,
              expiresAt: holdExpiresAt,
              reason: checkoutHoldReason(attempt.id),
              createdByUserProfileId: null,
            };
          }),
        });
        const moved = await tx.proposalCheckoutAttempt.updateMany({
          where: { organizationId: attempt.organizationId, id: attempt.id, status: PROPOSAL_CHECKOUT_STATUSES.VALIDATED },
          data: {
            status: PROPOSAL_CHECKOUT_STATUSES.RESERVED,
            holdExpiresAt,
            expiresAt: holdExpiresAt,
            reservationGroupId: attempt.id,
          },
        });
        if (moved.count !== 1) {
          throw new ProposalError("CHECKOUT_STATE_INVALID");
        }
      },
      { timeout: 20_000 },
    );
  } catch (error) {
    const code =
      error instanceof ProposalError && error.code === "CHECKOUT_IN_PROGRESS"
        ? "CHECKOUT_IN_PROGRESS"
        : error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
          ? "CHECKOUT_IN_PROGRESS"
          : "CHECKOUT_UNAVAILABLE";
    if (
      !(error instanceof ProposalError) &&
      !(error instanceof ResourceError) &&
      !isReservationOverlapError(error) &&
      !(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
    ) {
      throw error;
    }
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, code, error instanceof Error ? error.message : code, now);
    return reloadAttempt(database, attempt);
  }
  await audit(database, attempt, "proposal.checkout_reserved", {
    holdExpiresAt: holdExpiresAt.toISOString(),
    requirementCount: requirements.length,
  });
  return reloadAttempt(database, attempt);
}

async function startCheckoutPayment(
  database: Db,
  attempt: AttemptRow,
  options: { env: NodeJS.Dict<string>; now: Date; provider?: PaymentProvider },
): Promise<AttemptRow> {
  const { now, env } = options;
  const manifest = await database.proposalDeliveryManifest.findFirst({
    where: { organizationId: attempt.organizationId, id: attempt.manifestId },
    select: { status: true },
  });
  if (manifest?.status !== PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED) {
    const code = manifest?.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED ? "MANIFEST_SUPERSEDED" : "MANIFEST_REVOKED";
    await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, code, "Manifest no longer issued.", now);
    return reloadAttempt(database, attempt);
  }
  try {
    const provider = options.provider ?? createPaymentProvider(env);
    const session = await provider.createSession({
      organizationId: attempt.organizationId,
      checkoutAttemptId: attempt.id,
      amountCents: attempt.amountDueCents,
      currency: attempt.currency,
      expiresAt: attempt.holdExpiresAt,
      now,
    });
    const moved = await transition(database, attempt, [PROPOSAL_CHECKOUT_STATUSES.RESERVED], {
      status: PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
      paymentSessionId: session.sessionId,
      paymentProvider: session.provider,
      paymentStatus: "OPEN",
    });
    if (!moved) {
      return reloadAttempt(database, attempt);
    }
    await audit(database, attempt, "proposal.checkout_payment_session_created", {
      provider: session.provider,
      amountCents: session.amountCents,
      currency: session.currency,
    });
  } catch (error) {
    await failAttempt(
      database,
      attempt,
      PROPOSAL_CHECKOUT_STATUSES.FAILED,
      "PAYMENT_SESSION_FAILED",
      error instanceof Error ? error.message : "Session failed.",
      now,
    );
  }
  return reloadAttempt(database, attempt);
}

// ── Customer attempt access ─────────────────────────────────────────────────

async function loadAttemptForToken(database: Db, input: { token: string; attemptId: string } & CheckoutOptions) {
  const access = await getIssuedExperienceByAccessToken(database, input.token, input);
  // A superseded/revoked link may still view the outcome of a checkout it started.
  const manifestId =
    access.status === "ok"
      ? access.access.manifestId
      : access.status === "superseded" || access.status === "revoked"
        ? (
            await database.proposalDeliveryManifest.findUnique({
              where: { accessTokenHash: hashPublicConversationToken(input.token) },
              select: { id: true },
            })
          )?.id ?? null
        : null;
  if (!manifestId) {
    throw new ProposalError("ACCESS_DENIED");
  }
  const attempt = await database.proposalCheckoutAttempt.findFirst({
    where: { id: input.attemptId, manifestId },
  });
  if (!attempt) {
    throw new ProposalError("CHECKOUT_NOT_FOUND");
  }
  return { access, attempt };
}

export async function getProposalCheckoutAttempt(
  database: Db,
  input: { token: string; attemptId: string } & CheckoutOptions,
): Promise<CustomerCheckoutAttemptView> {
  const { attempt } = await loadAttemptForToken(database, input);
  const now = input.now ?? new Date();
  if (
    (attempt.status === PROPOSAL_CHECKOUT_STATUSES.RESERVED || attempt.status === PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING) &&
    attempt.holdExpiresAt &&
    attempt.holdExpiresAt.getTime() <= now.getTime()
  ) {
    await expireStaleCheckoutAttempts(database, { organizationId: attempt.organizationId, inquiryId: attempt.inquiryId, now });
    return toCustomerAttemptView(database, await reloadAttempt(database, attempt));
  }
  return toCustomerAttemptView(database, attempt);
}

export async function cancelProposalCheckout(
  database: Db,
  input: { token: string; attemptId: string } & CheckoutOptions,
): Promise<CustomerCheckoutAttemptView> {
  const { attempt } = await loadAttemptForToken(database, input);
  const now = input.now ?? new Date();
  await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.CANCELED, "CUSTOMER_CANCELED", "Canceled by customer.", now);
  return toCustomerAttemptView(database, await reloadAttempt(database, attempt));
}

/**
 * Synthetic payment page: the browser only picks an outcome. The server builds and signs the
 * event and processes it through the same verification path a provider webhook would use.
 */
export async function submitSyntheticPaymentOutcome(
  database: Db,
  input: { token: string; attemptId: string; outcome: SyntheticPaymentOutcome; emailProvider?: EmailProvider } & CheckoutOptions,
): Promise<CustomerCheckoutAttemptView> {
  const env = input.env ?? process.env;
  const { attempt } = await loadAttemptForToken(database, input);
  const environment = evaluateCheckoutEnvironment(attempt.organizationId, env);
  if (!environment.eligible) {
    throw new ProposalError("CHECKOUT_NOT_ELIGIBLE", environment.message);
  }
  if (!attempt.paymentSessionId) {
    throw new ProposalError("CHECKOUT_STATE_INVALID");
  }
  const provider = createPaymentProvider(env);
  const signed = provider.buildSignedEvent({
    sessionId: attempt.paymentSessionId,
    organizationId: attempt.organizationId,
    checkoutAttemptId: attempt.id,
    outcome: input.outcome,
    amountCents: attempt.amountDueCents,
    currency: attempt.currency,
    now: input.now,
  });
  await processSyntheticPaymentEvent(database, {
    rawBody: signed.rawBody,
    signature: signed.signature,
    env,
    now: input.now,
    provider,
    emailProvider: input.emailProvider,
  });
  return toCustomerAttemptView(database, await reloadAttempt(database, attempt));
}

// ── Payment events ──────────────────────────────────────────────────────────

export type ProcessPaymentEventResult =
  | { status: "processed"; attemptId: string; attemptStatus: ProposalCheckoutStatus }
  | { status: "duplicate"; attemptId: string; attemptStatus: ProposalCheckoutStatus }
  | {
      status: "rejected";
      reason: "NOT_CONFIGURED" | "INVALID_SIGNATURE" | "UNKNOWN_ATTEMPT" | "OUT_OF_SCOPE" | "SESSION_MISMATCH";
    };

/**
 * Verify and apply one signed payment event. Idempotent per provider event id. Out-of-order events
 * never undo a verified payment: failures after success are recorded and ignored, and a success
 * after cancel/expiry/failure still verifies the payment and attempts confirmation.
 */
export async function processSyntheticPaymentEvent(
  database: Db,
  input: {
    rawBody: string;
    signature: string | null | undefined;
    provider?: PaymentProvider;
    emailProvider?: EmailProvider;
  } & CheckoutOptions,
): Promise<ProcessPaymentEventResult> {
  const env = input.env ?? process.env;
  const now = input.now ?? new Date();
  let provider: PaymentProvider;
  try {
    provider = input.provider ?? createPaymentProvider(env);
  } catch {
    return { status: "rejected", reason: "NOT_CONFIGURED" };
  }
  const event = provider.verifyEvent(input.rawBody, input.signature);
  if (!event) {
    return { status: "rejected", reason: "INVALID_SIGNATURE" };
  }
  if (!checkSyntheticDeliveryEnvironment(event.organizationId, env).ok) {
    return { status: "rejected", reason: "OUT_OF_SCOPE" };
  }
  const attempt = await database.proposalCheckoutAttempt.findFirst({
    where: { organizationId: event.organizationId, id: event.checkoutAttemptId },
  });
  if (!attempt) {
    return { status: "rejected", reason: "UNKNOWN_ATTEMPT" };
  }
  if (!attempt.paymentSessionId || attempt.paymentSessionId !== event.sessionId) {
    return { status: "rejected", reason: "SESSION_MISMATCH" };
  }

  let eventRowId: string;
  try {
    const row = await database.proposalPaymentEvent.create({
      data: {
        organizationId: attempt.organizationId,
        checkoutAttemptId: attempt.id,
        providerEventId: event.providerEventId,
        sessionId: event.sessionId,
        status: event.outcome,
        amountCents: event.amountCents,
        currency: event.currency,
        payload: event as unknown as Prisma.InputJsonValue,
      },
    });
    eventRowId = row.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const current = await reloadAttempt(database, attempt);
      return { status: "duplicate", attemptId: attempt.id, attemptStatus: current.status as ProposalCheckoutStatus };
    }
    throw error;
  }
  await audit(database, attempt, "proposal.checkout_payment_event", {
    outcome: event.outcome,
    amountCents: event.amountCents,
    currency: event.currency,
    priorStatus: attempt.status,
  });

  await applyPaymentEvent(database, attempt, event, { env, now, emailProvider: input.emailProvider });
  await database.proposalPaymentEvent.update({ where: { id: eventRowId }, data: { processedAt: now } });
  const current = await reloadAttempt(database, attempt);
  return { status: "processed", attemptId: attempt.id, attemptStatus: current.status as ProposalCheckoutStatus };
}

const UNPAID_STATES: readonly ProposalCheckoutStatus[] = [
  PROPOSAL_CHECKOUT_STATUSES.RESERVED,
  PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
];
const VERIFIABLE_STATES: readonly ProposalCheckoutStatus[] = [
  ...UNPAID_STATES,
  PROPOSAL_CHECKOUT_STATUSES.FAILED,
  PROPOSAL_CHECKOUT_STATUSES.CANCELED,
  PROPOSAL_CHECKOUT_STATUSES.EXPIRED,
];

async function applyPaymentEvent(
  database: Db,
  attempt: AttemptRow,
  event: PaymentEvent,
  options: { env: NodeJS.Dict<string>; now: Date; emailProvider?: EmailProvider },
) {
  const { now } = options;
  switch (event.outcome) {
    case SYNTHETIC_PAYMENT_OUTCOMES.FAILURE:
      await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.FAILED, "PAYMENT_FAILED", "Payment failed.", now, UNPAID_STATES);
      return;
    case SYNTHETIC_PAYMENT_OUTCOMES.CANCEL:
      await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.CANCELED, "PAYMENT_CANCELED", "Payment canceled.", now, UNPAID_STATES);
      return;
    case SYNTHETIC_PAYMENT_OUTCOMES.EXPIRE:
      await failAttempt(database, attempt, PROPOSAL_CHECKOUT_STATUSES.EXPIRED, "PAYMENT_EXPIRED", "Payment expired.", now, UNPAID_STATES);
      return;
    case SYNTHETIC_PAYMENT_OUTCOMES.DELAY:
      await database.proposalCheckoutAttempt.updateMany({
        where: { organizationId: attempt.organizationId, id: attempt.id, status: PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING },
        data: { paymentStatus: "DELAYED" },
      });
      return;
    case SYNTHETIC_PAYMENT_OUTCOMES.SUCCESS:
      break;
  }

  const verified = {
    verifiedPaymentAmountCents: event.amountCents,
    verifiedPaymentCurrency: event.currency,
    verifiedPaymentAt: now,
    providerEventId: event.providerEventId,
    paymentStatus: "SUCCEEDED",
  };
  if (event.amountCents !== attempt.amountDueCents || event.currency !== attempt.currency) {
    await markReconciliation(database, attempt, "AMOUNT_MISMATCH", "Verified amount or currency differs from the amount due.", verified, now);
    return;
  }
  let moved = false;
  try {
    moved = await transition(database, attempt, VERIFIABLE_STATES, {
      status: PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED,
      failureCode: null,
      failureMessage: null,
      ...verified,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Another attempt for this inquiry is active; this payment needs staff reconciliation.
      await markReconciliation(database, attempt, "DUPLICATE_PAYMENT", "Another checkout is active for this inquiry.", verified, now);
      return;
    }
    throw error;
  }
  if (!moved) {
    // Already verified, confirmed, or in reconciliation: a repeated success never double-books.
    return;
  }
  await confirmProposalCheckoutBooking(database, {
    organizationId: attempt.organizationId,
    checkoutAttemptId: attempt.id,
    env: options.env,
    now,
    emailProvider: options.emailProvider,
  });
}

async function markReconciliation(
  database: Db,
  attempt: Pick<AttemptRow, "organizationId" | "id" | "inquiryId">,
  failureCode: string,
  failureMessage: string,
  extra: Prisma.ProposalCheckoutAttemptUncheckedUpdateManyInput,
  now: Date,
) {
  await database.proposalCheckoutAttempt.updateMany({
    where: {
      organizationId: attempt.organizationId,
      id: attempt.id,
      status: { not: PROPOSAL_CHECKOUT_STATUSES.CONFIRMED },
    },
    data: {
      ...extra,
      status: PROPOSAL_CHECKOUT_STATUSES.RECONCILIATION_REQUIRED,
      failureCode,
      failureMessage: failureMessage.slice(0, 500),
    },
  });
  await releaseCheckoutHolds(database, attempt, now);
  await audit(database, attempt, "proposal.checkout_reconciliation_required", { failureCode });
}

// ── Confirmation ────────────────────────────────────────────────────────────

/**
 * Turn a verified checkout into a confirmed booking through `confirmPendingBooking`.
 * Any failure keeps the verified payment and moves the attempt to RECONCILIATION_REQUIRED.
 */
export async function confirmProposalCheckoutBooking(
  database: Db,
  input: { organizationId: string; checkoutAttemptId: string; emailProvider?: EmailProvider } & CheckoutOptions,
): Promise<AttemptRow> {
  const now = input.now ?? new Date();
  const attempt = await database.proposalCheckoutAttempt.findFirst({
    where: { organizationId: input.organizationId, id: input.checkoutAttemptId },
  });
  if (!attempt) {
    throw new ProposalError("CHECKOUT_NOT_FOUND");
  }
  if (attempt.status === PROPOSAL_CHECKOUT_STATUSES.CONFIRMED) {
    return attempt;
  }
  if (attempt.status !== PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED) {
    throw new ProposalError("CHECKOUT_STATE_INVALID");
  }
  const financials = readFinancialSnapshot(attempt.financialSnapshot);
  if (!financials || attempt.verifiedPaymentAmountCents == null) {
    await markReconciliation(database, attempt, "BOOKING_FAILED", "Checkout snapshot is unreadable.", {}, now);
    return reloadAttempt(database, attempt);
  }

  const manifest = await database.proposalDeliveryManifest.findFirst({
    where: { organizationId: attempt.organizationId, id: attempt.manifestId },
    select: { status: true },
  });
  if (manifest?.status !== PROPOSAL_DELIVERY_MANIFEST_STATUSES.ISSUED) {
    const code = manifest?.status === PROPOSAL_DELIVERY_MANIFEST_STATUSES.SUPERSEDED ? "MANIFEST_SUPERSEDED" : "MANIFEST_REVOKED";
    await markReconciliation(database, attempt, code, "Payment verified after the proposal stopped being issued.", {}, now);
    return reloadAttempt(database, attempt);
  }

  const existing = await database.booking.findFirst({
    where: { organizationId: attempt.organizationId, inquiryId: attempt.inquiryId },
    select: { id: true, status: true },
  });
  if (existing?.status === BOOKING_STATUSES.CONFIRMED) {
    if (existing.id === attempt.bookingId) {
      await transition(database, attempt, [PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED], {
        status: PROPOSAL_CHECKOUT_STATUSES.CONFIRMED,
      });
    } else {
      await markReconciliation(database, attempt, "DUPLICATE_PAYMENT", "The inquiry already has a confirmed booking.", {}, now);
    }
    return reloadAttempt(database, attempt);
  }

  let bookingId: string | null = null;
  try {
    const { payload } = await buildPreparedPayload(database, attempt, financials);
    const pending = await upsertPendingBookingFromProposalCheckout(database, {
      organizationId: attempt.organizationId,
      inquiryId: attempt.inquiryId,
      checkoutAttemptId: attempt.id,
      payload,
      money: {
        subtotalCents: financials.subtotalCents,
        taxCents: financials.taxCents,
        totalCents: financials.totalCents,
        depositRequiredCents: financials.depositRequiredCents,
        depositPaidCents: attempt.verifiedPaymentAmountCents,
        currency: financials.currency,
      },
    });
    bookingId = pending.booking.id;
    await database.proposalCheckoutAttempt.update({ where: { id: attempt.id }, data: { bookingId } });
    const confirmed = await confirmPendingBooking(database, {
      organizationId: attempt.organizationId,
      inquiryId: attempt.inquiryId,
      actorUserProfileId: null,
      snapshotSource: "pending_booking",
    });
    bookingId = confirmed.booking.id;
  } catch (error) {
    const code =
      error instanceof BookingError || error instanceof InquiryError || error instanceof ProposalError
        ? `BOOKING_${error.code}`.slice(0, 64)
        : "BOOKING_FAILED";
    await markReconciliation(
      database,
      attempt,
      code,
      error instanceof Error ? error.message : "Booking confirmation failed.",
      bookingId ? { bookingId } : {},
      now,
    );
    return reloadAttempt(database, attempt);
  }

  await transition(database, attempt, [PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED], {
    status: PROPOSAL_CHECKOUT_STATUSES.CONFIRMED,
    bookingId,
    holdExpiresAt: null,
    expiresAt: null,
  });
  await audit(database, attempt, "proposal.checkout_confirmed", {
    bookingId,
    amountPaidCents: attempt.verifiedPaymentAmountCents,
    totalCents: financials.totalCents,
  });
  await resolveOpenRequestsOnBooking(database, attempt, bookingId, now);
  await sendCheckoutConfirmationEmail(database, attempt, financials, bookingId, input.emailProvider, now);
  return reloadAttempt(database, attempt);
}

/**
 * The customer booked from this manifest, so its OPEN requests are settled. RESPONDED requests are
 * left for staff. Best effort: a failure here never unconfirms the booking.
 */
async function resolveOpenRequestsOnBooking(database: Db, attempt: AttemptRow, bookingId: string, now: Date) {
  try {
    const resolved = await database.proposalCustomerRequest.updateMany({
      where: {
        organizationId: attempt.organizationId,
        manifestId: attempt.manifestId,
        status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.OPEN,
      },
      data: { status: PROPOSAL_CUSTOMER_REQUEST_STATUSES.RESOLVED, resolvedAt: now },
    });
    if (resolved.count > 0) {
      await audit(database, attempt, "proposal.checkout_requests_resolved", { bookingId, resolvedCount: resolved.count });
    }
  } catch (error) {
    console.warn("[proposal-checkout] could not resolve open customer requests", {
      attemptId: attempt.id,
      message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
  }
}

/** Capture-only confirmation email. A failure here is recorded and never unconfirms the booking. */
async function sendCheckoutConfirmationEmail(
  database: Db,
  attempt: AttemptRow,
  financials: CheckoutFinancialSnapshot,
  bookingId: string,
  emailProvider: EmailProvider | undefined,
  now: Date,
) {
  try {
    const booking = await database.booking.findFirstOrThrow({
      where: { organizationId: attempt.organizationId, id: bookingId },
      select: { bookingNumber: true, customerEmail: true, customerFirstName: true, eventDate: true, startTime: true },
    });
    const organization = await database.organization.findFirstOrThrow({
      where: { id: attempt.organizationId },
      select: { name: true, customerFacingName: true },
    });
    const businessName = organization.customerFacingName?.trim() || organization.name;
    const email = buildCheckoutConfirmationEmail({
      businessName,
      greetingName: booking.customerFirstName,
      bookingNumber: booking.bookingNumber,
      eventDate: booking.eventDate.toISOString().slice(0, 10),
      startTime: booking.startTime,
      financials,
    });
    const idempotencyKey = `proposal_checkout_confirmation:${attempt.id}`;
    const event = await database.communicationEvent.create({
      data: {
        organizationId: attempt.organizationId,
        channel: COMMUNICATION_CHANNELS.EMAIL,
        kind: COMMUNICATION_KINDS.PROPOSAL_BOOKING_CONFIRMATION,
        status: COMMUNICATION_STATUSES.QUEUED,
        toAddress: booking.customerEmail,
        subject: email.subject,
        inquiryId: attempt.inquiryId,
        bookingId,
        payload: { idempotencyKey, checkoutAttemptId: attempt.id, synthetic: true, emailProvider: "capture" },
      },
    });
    // Synthetic checkout never uses console (it could log customer data) or a live provider.
    const provider = emailProvider ?? new CaptureEmailProvider();
    const result = await provider.send({
      to: booking.customerEmail,
      subject: email.subject,
      textBody: email.text,
      htmlBody: email.html,
      idempotencyKey,
      metadata: {
        organizationId: attempt.organizationId,
        inquiryId: attempt.inquiryId,
        bookingId,
        kind: COMMUNICATION_KINDS.PROPOSAL_BOOKING_CONFIRMATION,
      },
    });
    await database.communicationEvent.update({
      where: { id: event.id },
      data: {
        status: result.status,
        providerMessageId: result.status === COMMUNICATION_STATUSES.SENT ? result.providerMessageId : null,
        sentAt: result.status === COMMUNICATION_STATUSES.SENT ? now : null,
        skipReason: result.status === COMMUNICATION_STATUSES.SKIPPED ? result.skipReason : null,
        payload: {
          idempotencyKey,
          checkoutAttemptId: attempt.id,
          synthetic: true,
          emailProvider: result.provider,
          ...(result.status === COMMUNICATION_STATUSES.FAILED ? { errorMessage: result.errorMessage } : {}),
        },
      },
    });
    if (result.status !== COMMUNICATION_STATUSES.SENT) {
      await audit(database, attempt, "proposal.checkout_confirmation_email_failed", { status: result.status });
    }
  } catch (error) {
    await audit(database, attempt, "proposal.checkout_confirmation_email_failed", {
      message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
  }
}

export function buildCheckoutConfirmationEmail(input: {
  businessName: string;
  greetingName: string | null;
  bookingNumber: string;
  eventDate: string;
  startTime: string;
  financials: CheckoutFinancialSnapshot;
}): { subject: string; text: string; html: string } {
  const money = (cents: number) => formatMoneyFromCents(cents, input.financials.currency);
  const subject = `Booking confirmed: ${input.bookingNumber}`.slice(0, 200);
  const lines = [
    `Hi ${input.greetingName?.trim() || "there"},`,
    "",
    `Your booking with ${input.businessName} is confirmed (synthetic test booking).`,
    `Booking number: ${input.bookingNumber}`,
    `Date: ${input.eventDate} at ${input.startTime}`,
    `Event total: ${money(input.financials.totalCents)}`,
    `Paid today: ${money(input.financials.amountDueTodayCents)}`,
    `Remaining balance: ${money(input.financials.remainingBalanceCents)}`,
  ];
  const text = lines.join("\n");
  const html = `<div>${lines.map((line) => (line ? `<p>${escapeEmailHtml(line)}</p>` : "")).join("")}</div>`;
  return { subject, text, html };
}

export type SyntheticPaymentProviderForTests = SyntheticPaymentProvider;

export type CheckoutReconciliationSummary = {
  count: number;
  singleInquiryId: string | null;
};

/** Home tile: verified payments that staff must reconcile. Null when the user cannot see them. */
export async function summarizeCheckoutReconciliation(
  ctx: RequestContext,
  database: Db,
): Promise<CheckoutReconciliationSummary | null> {
  const [canViewPayments, canViewInquiries] = await Promise.all([
    hasPermission(ctx, PERMISSIONS.PAYMENTS_VIEW, database),
    hasPermission(ctx, PERMISSIONS.CRM_INQUIRIES_VIEW, database),
  ]);
  if (!canViewPayments && !canViewInquiries) {
    return null;
  }
  const grouped = await database.proposalCheckoutAttempt.groupBy({
    by: ["inquiryId"],
    where: { organizationId: ctx.organizationId, status: PROPOSAL_CHECKOUT_STATUSES.RECONCILIATION_REQUIRED },
    _count: { _all: true },
  });
  return {
    count: grouped.reduce((sum, row) => sum + row._count._all, 0),
    singleInquiryId: grouped.length === 1 ? (grouped[0]?.inquiryId ?? null) : null,
  };
}
