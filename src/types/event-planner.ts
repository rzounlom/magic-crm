import type { PlanResourceRequirement } from "@/types/resource-schedule";

export const EVENT_PLAN_TIERS = {
  BUDGET: "budget",
  BEST_FIT: "best_fit",
  PREMIUM: "premium",
} as const;

export type EventPlanTier = (typeof EVENT_PLAN_TIERS)[keyof typeof EVENT_PLAN_TIERS];

export const EVENT_PLAN_TIER_TITLES: Record<EventPlanTier, string> = {
  [EVENT_PLAN_TIERS.BUDGET]: "Good",
  [EVENT_PLAN_TIERS.BEST_FIT]: "Recommended",
  [EVENT_PLAN_TIERS.PREMIUM]: "Premium",
};

export const GUEST_MIX_VALUES = [
  "mostly_adults",
  "mostly_children",
  "teens",
  "mixed_ages",
] as const;

export type GuestMix = (typeof GUEST_MIX_VALUES)[number];

export const GUEST_MIX_LABELS: Record<GuestMix, string> = {
  mostly_adults: "Mostly Adults",
  mostly_children: "Mostly Kids / Youth",
  teens: "Teens",
  mixed_ages: "Mix of Kids & Adults",
};

export const EVENT_DURATION_MINUTES = [90, 120, 150, 180, 240, 300] as const;

export type EventDurationMinutes = (typeof EVENT_DURATION_MINUTES)[number];

export const EVENT_DURATION_LABELS: Record<EventDurationMinutes, string> = {
  90: "1.5 hours",
  120: "2 hours",
  150: "2.5 hours",
  180: "3 hours",
  240: "4 hours",
  300: "5+ hours",
};

/** Customer planner choices. Flexible stores no requested minutes. */
export const PUBLIC_EVENT_LENGTH_OPTIONS = [
  { value: "90", label: "1.5 hours" },
  { value: "120", label: "2 hours" },
  { value: "150", label: "2.5 hours" },
  { value: "180", label: "3 hours" },
  { value: "240", label: "4 hours" },
  { value: "FLEXIBLE", label: "Flexible / recommend for me" },
] as const;

export type PublicEventLengthValue = (typeof PUBLIC_EVENT_LENGTH_OPTIONS)[number]["value"];

export const EVENT_TYPE_OPTIONS = [
  "Corporate Event",
  "School / Church",
  "Birthday Party",
  "Nonprofit / Community",
  "Private Group",
  "Sports Team",
  "Other",
] as const;

export const EVENT_GOAL_OPTIONS = [
  "Team Building",
  "Employee Appreciation",
  "Celebration",
  "Youth Outing",
  "Meeting + Entertainment",
  "Family Fun",
  "Fundraiser",
  "Competition",
  "Social Event",
] as const;

export const ATTRACTION_MODE_VALUES = ["known", "recommend"] as const;

export type AttractionModeInput = (typeof ATTRACTION_MODE_VALUES)[number];

export const ATTRACTION_MODE_LABELS: Record<AttractionModeInput, string> = {
  known: "I know which attractions I want",
  recommend: "Recommend attractions for me",
};

export const SPACE_PREFERENCE_VALUES = ["private", "semi_private", "no_preference"] as const;

export type SpacePreference = (typeof SPACE_PREFERENCE_VALUES)[number];

export const SPACE_PREFERENCE_LABELS: Record<SpacePreference, string> = {
  private: "Private event space",
  semi_private: "Semi-Private Is Fine",
  no_preference: "No preference",
};

export const DINING_PREFERENCE_VALUES = [
  "pizza_light",
  "catered_slider",
  "catered_fajita",
  "catered_help",
  "not_sure",
  "none",
] as const;

export type DiningPreference = (typeof DINING_PREFERENCE_VALUES)[number];

export const DINING_PREFERENCE_LABELS: Record<DiningPreference, string> = {
  pizza_light: "Pizza & Light Fare",
  catered_slider: "Catered Slider Bar",
  catered_fajita: "Catered Fajita Bar",
  catered_help: "Catered Food Bar — Help Me Choose",
  not_sure: "Not Sure — Recommend Something",
  none: "No Food Needed",
};

/** Shown when food is wanted but no catalog/knowledge product can be confirmed. */
export const UNCONFIRMED_DINING_LABEL = "Dining to be confirmed";

export const BUDGET_BAND_VALUES = [
  "under_1500",
  "1500_3000",
  "3000_5000",
  "5000_7500",
  "7500_plus",
] as const;

export type BudgetBand = (typeof BUDGET_BAND_VALUES)[number];

export const BUDGET_BAND_LABELS: Record<BudgetBand, string> = {
  under_1500: "Under $1,500",
  "1500_3000": "$1,500–$3,000",
  "3000_5000": "$3,000–$5,000",
  "5000_7500": "$5,000–$7,500",
  "7500_plus": "$7,500+",
};

/** Integer minor units (cents). */
export const BUDGET_BAND_CENTS: Record<BudgetBand, { min: number; max: number | null }> = {
  under_1500: { min: 0, max: 150_000 },
  "1500_3000": { min: 150_000, max: 300_000 },
  "3000_5000": { min: 300_000, max: 500_000 },
  "5000_7500": { min: 500_000, max: 750_000 },
  "7500_plus": { min: 750_000, max: null },
};

export const AVAILABILITY_UNVALIDATED_NOTE =
  "Known published limits were applied. Live inventory still needs confirmation before booking.";

export const CUSTOMER_AVAILABILITY_NOTE =
  "Final availability will be confirmed by our event team.";

export const BOOK_NOW_EXPLANATION =
  "Booking is finalized after the required payment and a final availability check.";

/** Occupancy can look open while operating hours are still unvalidated. */
export const CUSTOMER_OCCUPANCY_NOTE =
  "Inventory occupancy looks open for this sample itinerary. Operating hours and a final check still need confirmation.";

export const CONTINUE_PACKAGE_EXPLANATION =
  "This saves a booking request. It does not confirm the date, reserve inventory, or collect payment.";

export const FOLLOW_UP_PACKAGE_EXPLANATION =
  "This saves this package as your preference so our team can follow up. No booking is created and inventory is not reserved.";

export const CUSTOMER_PACKAGE_ESTIMATE_NOTE =
  "Packages are estimates. Dates and availability are subject to confirmation. No payment is collected on this page, and your event is not reserved until booking is finalized.";

export const SCHEDULE_INFEASIBLE_CUSTOMER_NOTE =
  "These requested activities need more time than the event window. This package is not ready to book. Request a follow-up and our team will help adjust the plan.";

export const PACKAGE_PRESENTATION = {
  budget: { label: "Good", subtitle: "Great Value" },
  best_fit: { label: "Recommended", subtitle: "Best Balance" },
  premium: { label: "Premium", subtitle: "Elevated Experience" },
} as const;

export const CUSTOMER_SELECTED_HANDOFF_REASON = "Customer selected plan — ready to book";

export const NO_FEASIBLE_PLAN_REASON =
  "No feasible event plan could be generated from current sales knowledge. A team member should follow up.";

export type EventPlanActivity = {
  knowledgeItemId: string;
  productId?: string;
  name: string;
  quantity: number;
  unitLabel?: string;
  priceCents: number;
  priceText?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  rotationNote?: string | null;
};

export type EventPlanLineItem = {
  productId: string;
  slug: string;
  name: string;
  kind: string;
  quantity: number;
  unitLabel?: string | null;
  unitPriceCents: number;
  totalCents: number;
  discountCents?: number;
  originalUnitPriceCents?: number;
  originalTotalCents?: number;
};

export type EventPlanItinerarySegment = {
  id?: string;
  startTime: string;
  endTime: string;
  label: string;
  productId?: string;
  startOffsetMinutes?: number;
  durationMinutes?: number;
  consumesInventory?: boolean;
  role?: "DINING" | "ACTIVITY" | "SPACE";
};

export type EventPlanDining = {
  knowledgeItemId?: string;
  label: string;
  quantity?: number;
  priceCents: number;
  priceText?: string | null;
};

export type EventPlanRotationAssignment = {
  groupLabel: string;
  activityName: string;
  knowledgeItemId?: string;
  guestCount?: number;
};

export type EventPlanRotation = {
  startTime: string;
  endTime: string;
  assignments: EventPlanRotationAssignment[];
};

export type EventPlanIncludedItem = {
  knowledgeItemId: string;
  name: string;
  quantity?: number;
  unitLabel?: string;
};

export type EventPlanSpace = {
  knowledgeItemId: string;
  name: string;
  priceCents: number;
  priceText?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
};

export type EventPlanRanking = {
  score: number;
  reasons: string[];
};

export type EventPlanPayload = {
  organizationId?: string;
  locationId?: string | null;
  guestCount: number;
  eventDate: string | null;
  startTime: string | null;
  durationMinutes: number;
  activities: EventPlanActivity[];
  includedItems?: EventPlanIncludedItem[];
  dining: EventPlanDining;
  /** Separate beverage products. Empty or absent when the tenant did not configure any. */
  beverages?: EventPlanIncludedItem[];
  spaces: EventPlanSpace[];
  /** Why this option is longer than the duration the customer requested. */
  durationNote?: string | null;
  schedule: string[];
  pricingComplete: boolean;
  historicalInfluence?: string | null;
  customerAvailabilityNote?: string;
  ranking?: EventPlanRanking;
  rotations?: EventPlanRotation[];
  resourceRequirements?: PlanResourceRequirement[];
  lineItems?: EventPlanLineItem[];
  /** Applied promotions snapshotted at quote time. Absent on older payloads. */
  pricingBreakdown?: {
    appliedPromotions: import("@/types/catalog").AppliedPromotionSnapshot[];
    eventDate: string | null;
    startTime: string | null;
    timeZone: string | null;
  };
  /**
   * Tax diagnostics snapshot. Absent on legacy payloads.
   * Unresolved/disabled statuses must not be treated as verified zero tax.
   * R2C.2 never adds taxBreakdown.taxTotalCents into amount due.
   */
  taxBreakdown?: import("@/types/tax").TaxBreakdownSnapshot;
  depositPreviewCents?: number | null;
  depositPreviewPercent?: number | null;
  depositPreviewNote?: string;
  itinerary?: EventPlanItinerarySegment[];
  /** False when timed activities cannot all fit in the requested window. */
  itineraryPrecise?: boolean;
  scheduleLimitation?: string | null;
  suggestedStartTimes?: string[];
  requestedStartTime?: string | null;
  itineraryAdjusted?: boolean;
  adjustmentNote?: string;
  conflictingActivityLabels?: string[];
  catalogBacked?: boolean;
  locationExclusive?: boolean;
  budgetFit?: import("@/types/catalog").BudgetFit;
  budgetExplanationCode?: import("@/types/catalog").BudgetExplanationCode;
  budgetDifferenceCents?: number | null;
  budgetPreservedSelections?: boolean;
  spaceUnmet?: boolean;
  /** A fitting room existed, but every configured alternative conflicted. The room is not listed. */
  spaceUnconfirmed?: boolean;
  unfulfilledInterestSlugs?: string[];
  /** Older snapshots omit this and stay bookable when resource availability allows it. */
  coverageFeasibility?: "FEASIBLE" | "REQUIRES_ROTATION_PLAN" | "INFEASIBLE" | "NEEDS_INFORMATION";
  /** Present when a product declared coverage or simultaneous capacity was short. Older snapshots omit this. */
  coverageAssessment?: {
    declared: boolean;
    eligibleForPriceComparison: boolean;
    rotationRequired: boolean;
    feasibility?: "FEASIBLE" | "REQUIRES_ROTATION_PLAN" | "INFEASIBLE" | "NEEDS_INFORMATION";
    missingKeys: string[];
    exceededKeys: string[];
    outcomes: Array<{ experienceKey: string; outcome: string; mandatory: boolean }>;
    /** Declared entitlements only. Never used as scheduled event length. */
    entitlements?: Array<{
      experienceKey: string;
      kind: string;
      durationMinutesPerParticipant: number | null;
      sessionsPerParticipant: number | null;
    }>;
  };
  compositionDelta?: {
    comparedWithTier: string | null;
    addedProductNames: string[];
    foodFrom: string | null;
    foodTo: string | null;
    spaceAdded: string | null;
    fulfillmentChanges: Array<{ fromName: string; toName: string }>;
  };
  selectionAvailability?: {
    status: string;
    checkedAt: string;
    types: import("@/types/resource-schedule").ResourceTypeAvailability[];
    note: string;
  };
  /**
   * Staff quote draft provenance from private WordPress parity calculation.
   * Present only on AGENT_WORKING drafts created from WP intake — not a customer quote.
   */
  wpQuoteDraft?: {
    source: "wordpress_parity_private_calculation";
    pricingSource: string;
    rulesVersion: string | null;
    pricingRevision: string | null;
    calculatedAt: string | null;
    planName: string;
    planDate: string;
    originalSubtotalCents?: number;
    originalTaxCents?: number;
    originalTotalCents?: number;
    subtotalCents: number;
    taxCents: number;
    totalCents: number;
    warnings: string[];
    catalogPriceDiscrepancies: Array<{
      wpKey: string;
      productSlug: string;
      wpCents: number;
      magicCatalogCents: number;
      note: string;
    }>;
    selectedAttractions: string[];
    unpriced: boolean;
    hardReview: boolean;
    staffEdit?: {
      editedAt: string;
      editedByUserProfileId: string;
      reason: string;
      wordpressParityExact: false;
    };
    employeeApproval?: {
      approvedAt: string;
      approvedByUserProfileId: string;
      note: string | null;
      deliveryAttempted: boolean;
      deliveryCompleted: boolean;
      deliveryBlockedCode: string | null;
      deliveryBlockedMessage: string | null;
    };
  };
  /**
   * Customer-safe marker for a single employee-approved WP quote (no Good/Recommended/Premium set).
   * Must not include staff warnings, catalog discrepancies, or pricing-source internals.
   */
  /** Lineage for bookings confirmed from a verified proposal checkout (Phase 13G). */
  proposalCheckout?: {
    checkoutAttemptId: string;
    manifestId: string;
    proposalRevisionId: string;
    proposalOptionId: string;
    synthetic: boolean;
  };
  employeeApprovedQuote?: {
    marker: "employee_approved_wordpress_quote";
    approvedAt: string;
    availabilityConfirmed: boolean;
    availabilityNote: string;
  };
};

export type EventPlanDraft = {
  tier: EventPlanTier;
  title: string;
  sortOrder: number;
  estimatedTotalCents: number;
  currency: string;
  guestCount: number;
  durationMinutes: number;
  customerFacingReason: string;
  availabilityValidated: boolean;
  availabilityNote: string;
  availabilityStatus?: import("@/types/resource-schedule").PlanAvailabilityStatus;
  payload: EventPlanPayload;
};
