/**
 * Customer-safe proposal presentation contract (Phase 13E).
 *
 * Allowlisted fields only. Never serialize raw domain rows or approvalSnapshot JSON.
 * Shared by the employee internal preview and the synthetic customer experience.
 */

import { formatItineraryDuration, itineraryClock } from "@/modules/proposals/workspace-model";
import {
  PROPOSAL_REVISION_STATUSES,
  type ProposalCustomerRequestKind,
  type ProposalDeliveryManifestStatus,
} from "@/types/proposal";

// ── Presentation context ────────────────────────────────────────────────────

export const PROPOSAL_PRESENTATION_CONTEXTS = {
  INTERNAL_DRAFT: "INTERNAL_DRAFT",
  INTERNAL_APPROVED: "INTERNAL_APPROVED",
  SYNTHETIC_CUSTOMER: "SYNTHETIC_CUSTOMER",
  /** Frozen snapshot served from an issued delivery manifest (Phase 13F). */
  ISSUED_CUSTOMER: "ISSUED_CUSTOMER",
} as const;

export type ProposalPresentationContext =
  (typeof PROPOSAL_PRESENTATION_CONTEXTS)[keyof typeof PROPOSAL_PRESENTATION_CONTEXTS];

// ── Allowlisted line / itinerary / money ────────────────────────────────────

export type CustomerProposalLine = {
  name: string;
  description: string | null;
  quantity: number;
  durationMinutes: number | null;
  unitPriceCents: number;
  extendedCents: number;
  /** Customer-safe grouping only: catalog vs custom. No provenance. */
  origin: "catalog" | "custom";
};

export type CustomerProposalItineraryEntry = {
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

export type CustomerProposalMoney = {
  currency: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  feeCents: number;
  totalCents: number;
  depositPercent: number | null;
  depositRequiredCents: number | null;
  remainingBalanceCents: number | null;
  pricePerGuestCents: number | null;
  taxPricingIncomplete: boolean;
  /** Fees are not yet configured in MagicCRM; always false until a fee engine exists. */
  feesSupported: boolean;
  depositReceived: false;
};

export type CustomerProposalAlternative = {
  optionId: string;
  revisionId: string;
  revisionNumber: number;
  revisionStatus: string;
  title: string;
  customerDescription: string | null;
  isRecommended: boolean;
  displayOrder: number;
  lineItems: CustomerProposalLine[];
  itinerary: CustomerProposalItineraryEntry[];
  money: CustomerProposalMoney;
  /** Highlights for comparison cards (first few line names). */
  highlightNames: string[];
};

export type CustomerProposalBranding = {
  businessName: string;
  /** Reserved for future logo URL; never inject arbitrary HTML/CSS. */
  logoUrl: null;
  websiteUrl: null;
  contactEmail: string | null;
  contactPhone: string | null;
};

export type CustomerProposalEventContext = {
  customerGreetingName: string;
  eventType: string | null;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  guestCount: number | null;
  locationName: string | null;
};

/**
 * Full customer-facing experience for one proposal set (one or more alternatives).
 * No internal notes, override reasons, fingerprints, or staff metadata.
 */
export type CustomerProposalExperience = {
  schemaVersion: 1;
  context: ProposalPresentationContext;
  branding: CustomerProposalBranding;
  event: CustomerProposalEventContext;
  introduction: string | null;
  alternatives: CustomerProposalAlternative[];
  recommendedOptionId: string | null;
  selectedOptionId: string | null;
  policies: {
    depositNote: string | null;
    availabilityNote: string;
  };
  /** Presentation-only optional enhancements (empty until domain supports approved offers). */
  optionalEnhancements: CustomerOptionalEnhancement[];
  /** Future confirm & pay — never active in 13E. */
  primaryAction: {
    label: string;
    enabled: false;
    reason: string;
  };
  deliveryEligible: false;
  canDeliver: false;
};

/** Approved optional add-on frozen with one alternative's revision (Phase 13G). */
export type CustomerOptionalEnhancement = {
  enhancementId: string;
  name: string;
  description: string | null;
  unitLabel: string | null;
  unitPriceCents: number;
  /** Tax added per unit; 0 when tax is disabled or not collected. */
  unitTaxCents: number;
  currency: string;
  minQuantity: number;
  maxQuantity: number;
  defaultQuantity: number;
  durationMinutes: number | null;
  /** Enhancements belong to exactly one revision, so this is that alternative's option id. */
  compatibleOptionIds: string[];
};

/** Structured customer request. Never mutates approved content. */
export type CustomerProposalRequestDraft = {
  kind: ProposalCustomerRequestKind;
  message: string;
  preferredOptionId: string | null;
};

export const CUSTOMER_PROPOSAL_REQUEST_MESSAGE_MAX = 4000;

export const CUSTOMER_PROPOSAL_REQUEST_KIND_LABELS: Record<ProposalCustomerRequestKind, string> = {
  QUESTION: "Ask a question",
  MODIFICATION: "Request a modification",
  DATE_TIME: "Different date or time",
  GUEST_COUNT: "Different guest count",
  ACTIVITY: "Different activity",
  OTHER_ITEM: "Something not listed",
  ADDITIONAL_SERVICE: "Add a service",
};

/** One approved alternative frozen into a persisted delivery manifest. */
export type ProposalManifestAlternativeSnapshot = {
  optionId: string;
  revisionId: string;
  revisionNumber: number;
  title: string;
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

/** Exact approved revisions bound to a customer communication. */
export type ProposalDeliveryManifest = {
  schemaVersion: 1;
  organizationId: string;
  locationId: string | null;
  inquiryId: string;
  proposalSetId: string;
  recommendedOptionId: string | null;
  alternatives: Array<{
    optionId: string;
    revisionId: string;
    revisionNumber: number;
    title: string;
  }>;
  createdAt: string;
  /** Null unless a tenant policy sets an expiration. MagicCRM never invents one. */
  expiresAt: string | null;
  supersededByManifestId: string | null;
  status: ProposalDeliveryManifestStatus;
  /** Persisted manifest fields (null on the unpersisted 13E preparation contract). */
  manifestId: string | null;
  recipientEmail: string | null;
  subject: string | null;
  introduction: string | null;
  issuedAt: string | null;
};

// ── Deny-list keys that must never appear in customer JSON ──────────────────

export const CUSTOMER_PROPOSAL_FORBIDDEN_KEYS = [
  "internalNote",
  "overrideReason",
  "adhocReason",
  "pricingSource",
  "pricingProvenance",
  "productId",
  "resourceFingerprint",
  "availabilityFingerprint",
  "approvalSnapshot",
  "approvedByUserProfileId",
  "readiness",
  "resources",
  "actor",
  "clerkUserId",
  "fingerprint",
] as const;

export function assertCustomerSafePayload(value: unknown, path = "root"): string[] {
  const violations: string[] = [];
  if (value == null || typeof value !== "object") {
    return violations;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      violations.push(...assertCustomerSafePayload(item, `${path}[${index}]`));
    });
    return violations;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if ((CUSTOMER_PROPOSAL_FORBIDDEN_KEYS as readonly string[]).includes(key)) {
      violations.push(`${path}.${key}`);
    }
    violations.push(...assertCustomerSafePayload(child, `${path}.${key}`));
  }
  return violations;
}

export function pricePerGuestCents(totalCents: number, guestCount: number | null): number | null {
  if (guestCount == null || guestCount <= 0) {
    return null;
  }
  return Math.round(totalCents / guestCount);
}

export function remainingBalanceCents(
  totalCents: number,
  depositRequiredCents: number | null,
): number | null {
  if (depositRequiredCents == null) {
    return null;
  }
  return Math.max(0, totalCents - depositRequiredCents);
}

export function buildMoney(input: {
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  depositPercent: number | null;
  depositPreviewCents: number | null;
  guestCount: number | null;
  taxPricingIncomplete: boolean;
}): CustomerProposalMoney {
  return {
    currency: input.currency,
    subtotalCents: input.subtotalCents,
    discountCents: 0,
    taxCents: input.taxCents,
    feeCents: 0,
    totalCents: input.totalCents,
    depositPercent: input.depositPercent,
    depositRequiredCents: input.depositPreviewCents,
    remainingBalanceCents: remainingBalanceCents(input.totalCents, input.depositPreviewCents),
    pricePerGuestCents: pricePerGuestCents(input.totalCents, input.guestCount),
    taxPricingIncomplete: input.taxPricingIncomplete,
    feesSupported: false,
    depositReceived: false,
  };
}

export function mapItineraryForCustomer(input: {
  startTime: string | null;
  entries: Array<{
    kind: string;
    title: string;
    description: string | null;
    startOffsetMinutes: number;
    durationMinutes: number;
    locationLabel: string | null;
    customerInstructions: string | null;
    // internalNote intentionally omitted from the parameter surface for callers
  }>;
}): CustomerProposalItineraryEntry[] {
  return input.entries.map((entry) => {
    const startsAt = itineraryClock(input.startTime, entry.startOffsetMinutes);
    const endsAt =
      startsAt == null
        ? null
        : itineraryClock(input.startTime, entry.startOffsetMinutes + entry.durationMinutes);
    return {
      kind: entry.kind,
      title: entry.title,
      description: entry.description,
      startsAt,
      endsAt,
      startOffsetMinutes: entry.startOffsetMinutes,
      durationMinutes: entry.durationMinutes,
      locationLabel: entry.locationLabel,
      customerInstructions: entry.customerInstructions,
    };
  });
}

export function isApprovedRevisionStatus(status: string): boolean {
  return status === PROPOSAL_REVISION_STATUSES.APPROVED || status === PROPOSAL_REVISION_STATUSES.SENT;
}

export function comparisonHighlights(lines: CustomerProposalLine[], limit = 4): string[] {
  return lines.slice(0, limit).map((line) => line.name);
}

export { formatItineraryDuration };
