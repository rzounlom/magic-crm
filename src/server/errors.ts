export const TENANT_CONTEXT_ERROR_CODES = [
  "UNAUTHENTICATED",
  "NO_ACTIVE_ORGANIZATION",
  "ORGANIZATION_NOT_PROVISIONED",
  "USER_PROFILE_NOT_PROVISIONED",
  "INVALID_TENANT_MAPPING",
] as const;

export type TenantContextErrorCode = (typeof TENANT_CONTEXT_ERROR_CODES)[number];

const TENANT_USER_MESSAGES: Record<TenantContextErrorCode, string> = {
  UNAUTHENTICATED: "Sign in to continue.",
  NO_ACTIVE_ORGANIZATION: "Choose an organization to continue.",
  ORGANIZATION_NOT_PROVISIONED: "This organization is not ready yet. Try again in a moment.",
  USER_PROFILE_NOT_PROVISIONED: "Your employee profile is not ready yet. Try again in a moment.",
  INVALID_TENANT_MAPPING: "We could not load this organization. Sign in again or choose another organization.",
};

export class TenantContextError extends Error {
  readonly code: TenantContextErrorCode;

  constructor(code: TenantContextErrorCode) {
    super(TENANT_USER_MESSAGES[code]);
    this.name = "TenantContextError";
    this.code = code;
  }

  get userMessage(): string {
    return TENANT_USER_MESSAGES[this.code];
  }
}

export function isTenantContextError(error: unknown): error is TenantContextError {
  return error instanceof TenantContextError;
}

export const AUTHORIZATION_ERROR_CODES = [
  "FORBIDDEN",
  "LAST_ADMIN_REQUIRED",
  "SYSTEM_GROUP_PROTECTED",
  "CROSS_TENANT_ASSIGNMENT",
  "DUPLICATE_GROUP_NAME",
] as const;

export type AuthorizationErrorCode = (typeof AUTHORIZATION_ERROR_CODES)[number];

const AUTHORIZATION_USER_MESSAGES: Record<AuthorizationErrorCode, string> = {
  FORBIDDEN: "You don't have permission to perform this action.",
  LAST_ADMIN_REQUIRED: "At least one administrator must remain.",
  SYSTEM_GROUP_PROTECTED: "This security group is protected and cannot be changed that way.",
  CROSS_TENANT_ASSIGNMENT: "That employee does not belong to this organization.",
  DUPLICATE_GROUP_NAME: "A security group with that name already exists.",
};

export class AuthorizationError extends Error {
  readonly code: AuthorizationErrorCode;

  constructor(code: AuthorizationErrorCode) {
    super(AUTHORIZATION_USER_MESSAGES[code]);
    this.name = "AuthorizationError";
    this.code = code;
  }

  get userMessage(): string {
    return AUTHORIZATION_USER_MESSAGES[this.code];
  }
}

export function isAuthorizationError(error: unknown): error is AuthorizationError {
  return error instanceof AuthorizationError;
}

export const TEAM_MANAGEMENT_ERROR_CODES = [
  "INVITATION_ALREADY_PENDING",
  "ALREADY_ORGANIZATION_MEMBER",
  "INVITATION_NOT_PENDING",
  "INVITATION_NOT_FOUND",
  "INVITATION_ALREADY_ACCEPTED",
  "INVITATION_ALREADY_REVOKED",
  "INVALID_INVITATION_EMAIL",
  "ADMINISTRATORS_ASSIGNMENT_FORBIDDEN",
  "QUEUED_GROUP_NOT_IN_TENANT",
  "ORGANIZATION_NOT_FOUND_OR_UNAUTHORIZED",
  "CLERK_UNAVAILABLE",
  "CLERK_INVITATION_FAILED",
  "CLERK_REVOKE_FAILED",
  "CLIENT_TENANT_VALIDATION",
] as const;

export type TeamManagementErrorCode = (typeof TEAM_MANAGEMENT_ERROR_CODES)[number];

const TEAM_USER_MESSAGES: Record<TeamManagementErrorCode, string> = {
  INVITATION_ALREADY_PENDING: "There is already an active invitation for this email.",
  ALREADY_ORGANIZATION_MEMBER: "This person is already a member of this organization.",
  INVITATION_NOT_PENDING: "That invitation is no longer pending.",
  INVITATION_NOT_FOUND: "That invitation is no longer pending.",
  INVITATION_ALREADY_ACCEPTED: "That invitation is no longer pending.",
  INVITATION_ALREADY_REVOKED: "That invitation is no longer pending.",
  INVALID_INVITATION_EMAIL: "Enter a valid email address.",
  ADMINISTRATORS_ASSIGNMENT_FORBIDDEN: "Only an administrator can assign the Administrators group.",
  QUEUED_GROUP_NOT_IN_TENANT: "That security group is not in this organization.",
  ORGANIZATION_NOT_FOUND_OR_UNAUTHORIZED: "We could not update that invitation. Try again.",
  CLERK_UNAVAILABLE: "The invitation service is temporarily unavailable. Try again.",
  CLERK_INVITATION_FAILED: "A new invitation could not be sent. Please try again.",
  CLERK_REVOKE_FAILED: "The invitation could not be revoked. Please try again.",
  CLIENT_TENANT_VALIDATION: "Check the organization name, admin email, timezone, and currency.",
};

export class TeamManagementError extends Error {
  readonly code: TeamManagementErrorCode;

  constructor(code: TeamManagementErrorCode, message?: string) {
    super(message ?? TEAM_USER_MESSAGES[code]);
    this.name = "TeamManagementError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isTeamManagementError(error: unknown): error is TeamManagementError {
  return error instanceof TeamManagementError;
}

export const INQUIRY_ERROR_CODES = [
  "INVALID_INTAKE",
  "TENANT_NOT_AVAILABLE",
  "CONVERSATION_NOT_FOUND",
  "RATE_LIMITED",
  "DUPLICATE_SUBMISSION",
  "AI_DISABLED",
  "INVALID_KNOWLEDGE",
  "PLAN_NOT_FOUND",
  "INQUIRY_NOT_FOUND",
  "WORKING_PLAN_INVALID",
  "SCHEDULE_INFEASIBLE",
  "STALE_INQUIRY",
  "INQUIRY_ALREADY_BOOKED",
  "AVAILABILITY_CHANGED",
  "PLAN_ALREADY_CONSUMED",
] as const;

export type InquiryErrorCode = (typeof INQUIRY_ERROR_CODES)[number];

const INQUIRY_USER_MESSAGES: Record<InquiryErrorCode, string> = {
  INVALID_INTAKE: "Check the form and try again.",
  TENANT_NOT_AVAILABLE: "This inquiry page is not available.",
  CONVERSATION_NOT_FOUND: "We could not find that conversation.",
  RATE_LIMITED: "Please wait a moment before sending another message.",
  DUPLICATE_SUBMISSION: "That message was already received.",
  AI_DISABLED: "A team member will continue this conversation.",
  INVALID_KNOWLEDGE: "Check the knowledge item and try again.",
  PLAN_NOT_FOUND: "We could not find that event plan.",
  INQUIRY_NOT_FOUND: "That inquiry could not be found.",
  WORKING_PLAN_INVALID: "Check the working event plan and try again.",
  SCHEDULE_INFEASIBLE:
    "These requested activities need more time than the event window. Submit an inquiry so our team can help adjust the plan.",
  STALE_INQUIRY: "This inquiry was updated by someone else. Refresh and try again.",
  INQUIRY_ALREADY_BOOKED: "This event plan has already been finalized.",
  AVAILABILITY_CHANGED:
    "Availability changed while you were reviewing your options. We've refreshed the schedule with the closest available choices.",
  PLAN_ALREADY_CONSUMED: "This event plan already has a booking request or is waiting for an agent to follow up.",
};

export class InquiryError extends Error {
  readonly code: InquiryErrorCode;

  constructor(code: InquiryErrorCode, message?: string) {
    super(message ?? INQUIRY_USER_MESSAGES[code]);
    this.name = "InquiryError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isInquiryError(error: unknown): error is InquiryError {
  return error instanceof InquiryError;
}

export const RESOURCE_ERROR_CODES = [
  "INVALID_RESOURCE",
  "RESOURCE_NOT_FOUND",
  "RESOURCE_CONFLICT",
  "HOLD_NOT_FOUND",
  "BOOKED_CANNOT_RELEASE",
  "INVALID_LOCAL_TIME",
  "OUTSIDE_OPERATING_HOURS",
  "OPERATING_HOURS_UNRESOLVED",
  "HOURS_EXCEPTION_REQUIRED",
  "HOURS_EXCEPTION_INVALID",
] as const;

export type ResourceErrorCode = (typeof RESOURCE_ERROR_CODES)[number];

const RESOURCE_USER_MESSAGES: Record<ResourceErrorCode, string> = {
  INVALID_RESOURCE: "Check the resource details and try again.",
  RESOURCE_NOT_FOUND: "That resource could not be found.",
  RESOURCE_CONFLICT:
    "That resource is no longer available for the selected time. Please choose another resource or time.",
  HOLD_NOT_FOUND: "That hold is no longer active.",
  BOOKED_CANNOT_RELEASE: "Confirmed bookings cannot be released from this action.",
  INVALID_LOCAL_TIME: "That local event time is not valid for the venue time zone.",
  OUTSIDE_OPERATING_HOURS: "That time is outside the venue's verified operating hours.",
  OPERATING_HOURS_UNRESOLVED:
    "Operating hours are not verified for this location. Creating a hold requires an explicit staff exception.",
  HOURS_EXCEPTION_REQUIRED:
    "An authorized staff operating-hours exception is required before creating a resource hold.",
  HOURS_EXCEPTION_INVALID: "The operating-hours exception is missing, expired, revoked, or does not match this event.",
};

export class ResourceError extends Error {
  readonly code: ResourceErrorCode;

  constructor(code: ResourceErrorCode, message?: string) {
    super(message ?? RESOURCE_USER_MESSAGES[code]);
    this.name = "ResourceError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isResourceError(error: unknown): error is ResourceError {
  return error instanceof ResourceError;
}

export const BOOKING_ERROR_CODES = [
  "NOT_READY_TO_FINALIZE",
  "HOLD_MISSING",
  "HOLD_EXPIRED",
  "HOLD_MISMATCH",
  "ALREADY_BOOKED",
  "BOOKING_NOT_FOUND",
  "BOOKING_NOT_CANCELLABLE",
  "AVAILABILITY_CONFLICT",
  "INVALID_LOCAL_TIME",
  "OUTSIDE_OPERATING_HOURS",
  "OPERATING_HOURS_UNRESOLVED",
  "HOURS_EXCEPTION_REQUIRED",
  "HOURS_EXCEPTION_INVALID",
] as const;

export type BookingErrorCode = (typeof BOOKING_ERROR_CODES)[number];

const BOOKING_USER_MESSAGES: Record<BookingErrorCode, string> = {
  NOT_READY_TO_FINALIZE:
    "Finish the required booking details (plan, date, time, guests, and pricing) before confirming.",
  HOLD_MISSING: "Place a resource hold for every required finite resource before marking ready to finalize.",
  HOLD_EXPIRED: "A resource hold has expired. Recheck availability and place a new hold if needed.",
  HOLD_MISMATCH:
    "The current resource holds do not match the working event plan. Update or release the hold, then confirm.",
  ALREADY_BOOKED: "This inquiry has already been converted to a booking.",
  BOOKING_NOT_FOUND: "That booking could not be found.",
  BOOKING_NOT_CANCELLABLE: "This booking cannot be cancelled.",
  AVAILABILITY_CONFLICT: "Availability changed before this booking could be confirmed.",
  INVALID_LOCAL_TIME: "That local event time is not valid for the venue time zone.",
  OUTSIDE_OPERATING_HOURS: "That time is outside the venue's verified operating hours.",
  OPERATING_HOURS_UNRESOLVED:
    "Operating hours are not verified for this location. Confirming occupancy requires an explicit staff exception.",
  HOURS_EXCEPTION_REQUIRED:
    "An authorized staff operating-hours exception is required before creating confirmed occupancy.",
  HOURS_EXCEPTION_INVALID: "The operating-hours exception is missing, expired, revoked, or does not match this event.",
};

export class BookingError extends Error {
  readonly code: BookingErrorCode;

  constructor(code: BookingErrorCode, message?: string) {
    super(message ?? BOOKING_USER_MESSAGES[code]);
    this.name = "BookingError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isBookingError(error: unknown): error is BookingError {
  return error instanceof BookingError;
}

export const CATALOG_SYNC_ERROR_CODES = [
  "TENANT_NOT_ELIGIBLE",
  "CONFIRMATION_REQUIRED",
  "UNEXPECTED_PLAN",
] as const;

export type CatalogSyncErrorCode = (typeof CATALOG_SYNC_ERROR_CODES)[number];

const CATALOG_SYNC_USER_MESSAGES: Record<CatalogSyncErrorCode, string> = {
  TENANT_NOT_ELIGIBLE:
    "This catalog file is only for the Generations customer organization. The signed-in organization does not match.",
  CONFIRMATION_REQUIRED: "Type the exact confirmation phrase to apply catalog changes.",
  UNEXPECTED_PLAN: "The dry-run includes unexpected destructive changes. The catalog was not updated.",
};

export class CatalogSyncError extends Error {
  readonly code: CatalogSyncErrorCode;

  constructor(code: CatalogSyncErrorCode, message?: string) {
    super(message ?? CATALOG_SYNC_USER_MESSAGES[code]);
    this.name = "CatalogSyncError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isCatalogSyncError(error: unknown): error is CatalogSyncError {
  return error instanceof CatalogSyncError;
}

export const PROPOSAL_ERROR_CODES = [
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_INPUT",
  "REVISION_NOT_EDITABLE",
  "VERSION_CONFLICT",
  "CROSS_TENANT",
  "CATALOG_ITEM_INELIGIBLE",
  "PRICING_INCOMPLETE",
  "WP_BASELINE_CATALOG_MIX",
  "ADHOC_FORBIDDEN",
  "ADHOC_MATERIAL_EDIT_FORBIDDEN",
  "INVALID_ORDERING",
  "UNSUPPORTED_PRICING_METHOD",
  "ITINERARY_INVALID",
  "ITINERARY_RESOURCE_CONFLICT",
  "APPROVAL_NOT_READY",
  "DELIVERY_NOT_ELIGIBLE",
  "MANIFEST_REVOKED",
  "MANIFEST_SUPERSEDED",
  "ACCESS_DENIED",
  "RATE_LIMITED",
  "DUPLICATE_REQUEST",
  "CHECKOUT_NOT_ELIGIBLE",
  "CHECKOUT_INVALID_SELECTION",
  "CHECKOUT_PRICE_CHANGED",
  "CHECKOUT_UNAVAILABLE",
  "CHECKOUT_IN_PROGRESS",
  "CHECKOUT_NOT_FOUND",
  "CHECKOUT_STATE_INVALID",
  "PAYMENT_EVENT_INVALID",
  "CAPABILITY_DISABLED",
] as const;

export type ProposalErrorCode = (typeof PROPOSAL_ERROR_CODES)[number];

const PROPOSAL_USER_MESSAGES: Record<ProposalErrorCode, string> = {
  FORBIDDEN: "You don't have permission to perform this proposal action.",
  NOT_FOUND: "That proposal could not be found.",
  INVALID_INPUT: "Check the proposal details and try again.",
  REVISION_NOT_EDITABLE: "This proposal revision can no longer be edited. Create a new draft revision.",
  VERSION_CONFLICT: "This proposal was updated by someone else. Reload the latest draft and try again.",
  CROSS_TENANT: "That proposal does not belong to this organization.",
  CATALOG_ITEM_INELIGIBLE: "That catalog item is not available for this proposal.",
  PRICING_INCOMPLETE: "An authoritative price could not be resolved for that item.",
  WP_BASELINE_CATALOG_MIX:
    "This proposal uses the approved WordPress pricing baseline. Catalog prices cannot be mixed in silently.",
  ADHOC_FORBIDDEN: "Only authorized administrators can create custom proposal line items.",
  ADHOC_MATERIAL_EDIT_FORBIDDEN:
    "Changing that custom item requires administrator authorization.",
  INVALID_ORDERING: "The line item order is incomplete or includes unknown items.",
  UNSUPPORTED_PRICING_METHOD: "That pricing method is not supported for automatic calculation yet.",
  ITINERARY_INVALID: "Check the itinerary entry. Duration must be positive and times must be whole minutes.",
  ITINERARY_RESOURCE_CONFLICT:
    "Two itinerary entries use the same exclusive resource at overlapping times.",
  APPROVAL_NOT_READY: "This proposal is not ready for internal approval yet.",
  DELIVERY_NOT_ELIGIBLE: "This proposal is not eligible for delivery yet.",
  MANIFEST_REVOKED: "This proposal link is no longer active.",
  MANIFEST_SUPERSEDED: "This proposal has been replaced by an updated version.",
  ACCESS_DENIED: "This proposal link is not available.",
  RATE_LIMITED: "Too many requests. Please wait a few minutes and try again.",
  DUPLICATE_REQUEST: "This request was already submitted.",
  CHECKOUT_NOT_ELIGIBLE: "Online booking is not available for this proposal.",
  CHECKOUT_INVALID_SELECTION: "Check your selections and try again.",
  CHECKOUT_PRICE_CHANGED: "This proposal changed since it was sent. Contact the venue for an updated proposal.",
  CHECKOUT_UNAVAILABLE: "That time is no longer available. Contact the venue to choose another time.",
  CHECKOUT_IN_PROGRESS: "A booking for this event is already in progress.",
  CHECKOUT_NOT_FOUND: "That checkout could not be found.",
  CHECKOUT_STATE_INVALID: "This checkout can no longer be changed.",
  PAYMENT_EVENT_INVALID: "The payment event could not be verified.",
  CAPABILITY_DISABLED: "This feature is not enabled for your organization.",
};

export class ProposalError extends Error {
  readonly code: ProposalErrorCode;

  constructor(code: ProposalErrorCode, message?: string) {
    super(message ?? PROPOSAL_USER_MESSAGES[code]);
    this.name = "ProposalError";
    this.code = code;
  }

  get userMessage(): string {
    return this.message;
  }
}

export function isProposalError(error: unknown): error is ProposalError {
  return error instanceof ProposalError;
}
