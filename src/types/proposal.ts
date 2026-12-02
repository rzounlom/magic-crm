export const PROPOSAL_REVISION_STATUSES = {
  DRAFT: "DRAFT",
  APPROVED: "APPROVED",
  SENT: "SENT",
  SUPERSEDED: "SUPERSEDED",
} as const;

export type ProposalRevisionStatus =
  (typeof PROPOSAL_REVISION_STATUSES)[keyof typeof PROPOSAL_REVISION_STATUSES];

export const PROPOSAL_LINE_ORIGINS = {
  CATALOG: "CATALOG",
  ADHOC: "ADHOC",
} as const;

export type ProposalLineOrigin =
  (typeof PROPOSAL_LINE_ORIGINS)[keyof typeof PROPOSAL_LINE_ORIGINS];

export const PROPOSAL_PRICING_SOURCES = {
  CATALOG: "catalog",
  APPROVED_PLUGIN_BASELINE: "approved_plugin_baseline",
  ADHOC: "adhoc",
  OVERRIDE: "override",
  MIXED: "mixed",
  INCOMPLETE: "incomplete",
} as const;

export type ProposalPricingSource =
  (typeof PROPOSAL_PRICING_SOURCES)[keyof typeof PROPOSAL_PRICING_SOURCES];

export const PROPOSAL_ITINERARY_KINDS = {
  /** May link to a priced proposal line; schedules a billable activity. */
  ACTIVITY: "ACTIVITY",
  /** Schedule-only row (welcome, cake, cleanup). Never creates a financial line. */
  NON_BILLABLE: "NON_BILLABLE",
} as const;

export type ProposalItineraryKind =
  (typeof PROPOSAL_ITINERARY_KINDS)[keyof typeof PROPOSAL_ITINERARY_KINDS];

/** Read-only availability advisory for one proposal alternative. Never an allocation. */
export const PROPOSAL_AVAILABILITY_STATUSES = {
  /** Checked against inventory/hours and nothing conflicts. */
  AVAILABLE: "AVAILABLE",
  /** A conflict or closed-hours result was found. */
  UNAVAILABLE: "UNAVAILABLE",
  /** No conflict found, but some inventory is not configured so it is not fully validated. */
  PARTIAL: "PARTIAL",
  /** A previous check no longer matches the draft. */
  STALE: "STALE",
  /** Never checked. */
  UNCHECKED: "UNCHECKED",
  /** Cannot be checked yet (missing date/time or unmapped resource needs). */
  INCOMPLETE: "INCOMPLETE",
} as const;

export type ProposalAvailabilityStatus =
  (typeof PROPOSAL_AVAILABILITY_STATUSES)[keyof typeof PROPOSAL_AVAILABILITY_STATUSES];

export const PROPOSAL_TAX_STATES = {
  /** Calculated (including exempt/zero-rate) with a defensible amount. */
  RESOLVED: "RESOLVED",
  /** Tax calculation is enabled but could not be resolved. Never shown as $0. */
  UNRESOLVED: "UNRESOLVED",
  /** Tax calculation is not enabled for this organization. */
  DISABLED: "DISABLED",
} as const;

export type ProposalTaxState = (typeof PROPOSAL_TAX_STATES)[keyof typeof PROPOSAL_TAX_STATES];

/** Mutations that change what resources/time a revision needs. */
export const PROPOSAL_RESOURCE_MUTATIONS = {
  LINE_ADDED: "LINE_ADDED",
  LINE_UPDATED: "LINE_UPDATED",
  LINE_REMOVED: "LINE_REMOVED",
  LINE_OVERRIDDEN: "LINE_OVERRIDDEN",
  ADHOC_ADDED: "ADHOC_ADDED",
  ITINERARY_TIME_CHANGED: "ITINERARY_TIME_CHANGED",
  ITINERARY_ENTRY_ADDED: "ITINERARY_ENTRY_ADDED",
  ITINERARY_ENTRY_REMOVED: "ITINERARY_ENTRY_REMOVED",
} as const;

/** Mutations that must NOT invalidate a saved availability check. */
export const PROPOSAL_NON_RESOURCE_MUTATIONS = {
  LINES_REORDERED: "LINES_REORDERED",
  ITINERARY_REORDERED: "ITINERARY_REORDERED",
  OPTION_RENAMED: "OPTION_RENAMED",
  DESCRIPTION_EDITED: "DESCRIPTION_EDITED",
  ITINERARY_TEXT_EDITED: "ITINERARY_TEXT_EDITED",
} as const;

export type ProposalResourceMutation =
  (typeof PROPOSAL_RESOURCE_MUTATIONS)[keyof typeof PROPOSAL_RESOURCE_MUTATIONS];
export type ProposalNonResourceMutation =
  (typeof PROPOSAL_NON_RESOURCE_MUTATIONS)[keyof typeof PROPOSAL_NON_RESOURCE_MUTATIONS];

export const PROPOSAL_DELIVERY_MANIFEST_STATUSES = {
  PREPARED: "PREPARED",
  ISSUED: "ISSUED",
  SUPERSEDED: "SUPERSEDED",
  REVOKED: "REVOKED",
} as const;

export type ProposalDeliveryManifestStatus =
  (typeof PROPOSAL_DELIVERY_MANIFEST_STATUSES)[keyof typeof PROPOSAL_DELIVERY_MANIFEST_STATUSES];

export const PROPOSAL_CUSTOMER_REQUEST_KINDS = {
  QUESTION: "QUESTION",
  MODIFICATION: "MODIFICATION",
  DATE_TIME: "DATE_TIME",
  GUEST_COUNT: "GUEST_COUNT",
  ACTIVITY: "ACTIVITY",
  OTHER_ITEM: "OTHER_ITEM",
  ADDITIONAL_SERVICE: "ADDITIONAL_SERVICE",
} as const;

export type ProposalCustomerRequestKind =
  (typeof PROPOSAL_CUSTOMER_REQUEST_KINDS)[keyof typeof PROPOSAL_CUSTOMER_REQUEST_KINDS];

export const PROPOSAL_CUSTOMER_REQUEST_STATUSES = {
  OPEN: "OPEN",
  RESPONDED: "RESPONDED",
  RESOLVED: "RESOLVED",
} as const;

export type ProposalCustomerRequestStatus =
  (typeof PROPOSAL_CUSTOMER_REQUEST_STATUSES)[keyof typeof PROPOSAL_CUSTOMER_REQUEST_STATUSES];

export const PROPOSAL_INBOUND_CORRELATION_STATUSES = {
  CORRELATED: "CORRELATED",
  UNMATCHED: "UNMATCHED",
  REJECTED: "REJECTED",
} as const;

export type ProposalInboundCorrelationStatus =
  (typeof PROPOSAL_INBOUND_CORRELATION_STATUSES)[keyof typeof PROPOSAL_INBOUND_CORRELATION_STATUSES];

/** Phase 13G checkout lifecycle. Synthetic-only in 13G. */
export const PROPOSAL_CHECKOUT_STATUSES = {
  INITIATED: "INITIATED",
  VALIDATED: "VALIDATED",
  RESERVED: "RESERVED",
  PAYMENT_PENDING: "PAYMENT_PENDING",
  PAYMENT_VERIFIED: "PAYMENT_VERIFIED",
  CONFIRMED: "CONFIRMED",
  FAILED: "FAILED",
  CANCELED: "CANCELED",
  EXPIRED: "EXPIRED",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
} as const;

export type ProposalCheckoutStatus =
  (typeof PROPOSAL_CHECKOUT_STATUSES)[keyof typeof PROPOSAL_CHECKOUT_STATUSES];

/** Attempts that hold inventory or a verified payment. Mirrors the partial unique index. */
export const PROPOSAL_CHECKOUT_ACTIVE_STATUSES: readonly ProposalCheckoutStatus[] = [
  PROPOSAL_CHECKOUT_STATUSES.RESERVED,
  PROPOSAL_CHECKOUT_STATUSES.PAYMENT_PENDING,
  PROPOSAL_CHECKOUT_STATUSES.PAYMENT_VERIFIED,
];

export const PROPOSAL_CHECKOUT_PAYMENT_OPTIONS = {
  DEPOSIT: "DEPOSIT",
  FULL: "FULL",
} as const;

export type ProposalCheckoutPaymentOption =
  (typeof PROPOSAL_CHECKOUT_PAYMENT_OPTIONS)[keyof typeof PROPOSAL_CHECKOUT_PAYMENT_OPTIONS];
