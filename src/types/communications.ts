export const COMMUNICATION_CHANNELS = {
  EMAIL: "EMAIL",
} as const;

export type CommunicationChannel =
  (typeof COMMUNICATION_CHANNELS)[keyof typeof COMMUNICATION_CHANNELS];

export const COMMUNICATION_KINDS = {
  PLAN_SELECTION_CONFIRMATION: "PLAN_SELECTION_CONFIRMATION",
  BOOKING_CONFIRMATION: "BOOKING_CONFIRMATION",
  /** Employee-approved WP/staff quote link. Delivery uses existing stub/skip until a provider exists. */
  EMPLOYEE_APPROVED_QUOTE: "EMPLOYEE_APPROVED_QUOTE",
  /** Automatic post-submit inquiry receipt. Separate from quote delivery. */
  INQUIRY_ACKNOWLEDGMENT: "INQUIRY_ACKNOWLEDGMENT",
  /** Issued proposal manifest email with a secure customer access link. */
  PROPOSAL_DELIVERY: "PROPOSAL_DELIVERY",
  /** Customer request recorded against an issued manifest. */
  PROPOSAL_CUSTOMER_REQUEST: "PROPOSAL_CUSTOMER_REQUEST",
  /** Optional acknowledgment of a customer request. */
  PROPOSAL_CUSTOMER_REQUEST_ACK: "PROPOSAL_CUSTOMER_REQUEST_ACK",
  /** Employee reply to a customer proposal request. */
  PROPOSAL_EMPLOYEE_RESPONSE: "PROPOSAL_EMPLOYEE_RESPONSE",
  /** Signed inbound reply correlated to an issued manifest. */
  PROPOSAL_INBOUND_REPLY: "PROPOSAL_INBOUND_REPLY",
  /** Booking confirmation after a verified proposal checkout payment (capture transport in 13G). */
  PROPOSAL_BOOKING_CONFIRMATION: "PROPOSAL_BOOKING_CONFIRMATION",
} as const;

export type CommunicationKind = (typeof COMMUNICATION_KINDS)[keyof typeof COMMUNICATION_KINDS];

export const PROPOSAL_COMMUNICATION_KINDS: readonly CommunicationKind[] = [
  COMMUNICATION_KINDS.PROPOSAL_DELIVERY,
  COMMUNICATION_KINDS.PROPOSAL_CUSTOMER_REQUEST,
  COMMUNICATION_KINDS.PROPOSAL_CUSTOMER_REQUEST_ACK,
  COMMUNICATION_KINDS.PROPOSAL_EMPLOYEE_RESPONSE,
  COMMUNICATION_KINDS.PROPOSAL_INBOUND_REPLY,
  COMMUNICATION_KINDS.PROPOSAL_BOOKING_CONFIRMATION,
];

export const COMMUNICATION_STATUSES = {
  SKIPPED: "SKIPPED",
  QUEUED: "QUEUED",
  SENT: "SENT",
  FAILED: "FAILED",
} as const;

export type CommunicationStatus =
  (typeof COMMUNICATION_STATUSES)[keyof typeof COMMUNICATION_STATUSES];

export const COMMUNICATION_SKIP_REASONS = {
  NO_EMAIL_PROVIDER: "NO_EMAIL_PROVIDER",
  NO_BOOKING_RECORD: "NO_BOOKING_RECORD",
  INVALID_EMAIL: "INVALID_EMAIL",
  DELIVERY_POLICY_BLOCKED: "DELIVERY_POLICY_BLOCKED",
  PRODUCTION_FORBIDDEN: "PRODUCTION_FORBIDDEN",
  MANIFEST_INVALID: "MANIFEST_INVALID",
  DUPLICATE_SEND: "DUPLICATE_SEND",
} as const;

export type CommunicationSkipReason =
  (typeof COMMUNICATION_SKIP_REASONS)[keyof typeof COMMUNICATION_SKIP_REASONS];
