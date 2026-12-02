export {
  addAdhocLineItem,
  addCatalogLineItem,
  archiveProposalOption,
  createDraftRevisionFrom,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalCustomerPreview,
  getProposalSet,
  listEligibleCatalogProducts,
  listProposalCatalogCategories,
  markRevisionApprovedInternal,
  overrideCatalogLineUnitPrice,
  readTaxPricingIncomplete,
  recalculateRevisionTotals,
  removeLineItem,
  reorderProposalLineItems,
  reorderProposalOptions,
  setRecommendedProposalOption,
  updateCatalogLineItemQuantity,
  updateProposalOption,
} from "@/server/services/proposal/proposal-service";

export { recalculateProposalMoney, totalsEqual } from "@/server/services/proposal/recalc";

export {
  APPROVAL_READINESS_KEYS,
  approveProposalRevisionInternal,
  getProposalApprovalReadiness,
  getProposalOpsSummary,
  type ProposalOpsSummary,
  type ApprovalReadinessItem,
  type ProposalApprovalReadiness,
} from "@/server/services/proposal/approval";
export {
  checkProposalRevisionAvailability,
  computeAvailabilityFingerprint,
  isAvailabilityCurrent,
  mutationInvalidatesAvailability,
  staleAvailabilityData,
  type ProposalAvailabilityCheck,
  type ProposalAvailabilityResult,
} from "@/server/services/proposal/availability";
export {
  addItineraryEntry,
  chronologicalInsertIndex,
  copyItineraryEntries,
  detectItineraryOverlaps,
  removeItineraryEntry,
  reorderItineraryEntries,
  updateItineraryEntry,
  validateItineraryEntry,
  type ItineraryWarning,
} from "@/server/services/proposal/itinerary";
export {
  deriveProposalResourceRequirements,
  describeResourceRequirement,
  fingerprintProposalResources,
  stableHash,
  stableJson,
  type ProposalResourceRequirements,
} from "@/server/services/proposal/resources";
export {
  computeProposalTax,
  describeProposalTaxState,
  mapTaxResultToOutcome,
  taxCentsForTotals,
  type ProposalTaxOutcome,
} from "@/server/services/proposal/tax";
export {
  assertSyntheticDeliveryEnvironment,
  checkSyntheticDeliveryEnvironment,
  getCustomerProposalExperience,
  getCustomerProposalExperienceForSet,
  isProductionRuntimeIdentity,
  isSyntheticProposalExperienceEnabled,
  prepareProposalDeliveryManifest,
} from "@/server/services/proposal/customer-presentation";
export {
  DELIVERY_ELIGIBILITY_CODES,
  evaluateProposalDeliveryEligibility,
  loadProposalDeliveryEligibility,
  type ApprovedAlternativeView,
  type DeliveryEligibilityReason,
  type ProposalDeliveryEligibility,
  type ProposalDeliveryEligibilityResult,
} from "@/server/services/proposal/delivery-eligibility";
export {
  buildProposalDeliveryEmail,
  buildProposalEmployeeResponseEmail,
  escapeEmailHtml,
} from "@/server/services/proposal/proposal-email";
export {
  createDraftFromIssuedManifest,
  getIssuedExperienceByAccessToken,
  issueSyntheticProposalDelivery,
  listInquiryProposalCommunications,
  prepareDeliveryManifest,
  previewDeliveryEmail,
  revokeManifestAccess,
  type InquiryProposalCommunications,
  type IssueSyntheticDeliveryResult,
  type IssuedExperienceAccess,
  type ProposalCommunicationEventView,
  type ProposalCustomerRequestView,
  type ProposalDeliveryEmailPreview,
  type ProposalDeliveryManifestView,
  type ProposalInboundMessageView,
} from "@/server/services/proposal/delivery-service";
export {
  CUSTOMER_REQUEST_ACKNOWLEDGEMENT,
  submitProposalCustomerRequest,
} from "@/server/services/proposal/customer-request-service";
export {
  resolveProposalCustomerRequest,
  respondToProposalCustomerRequest,
  summarizeOpenProposalRequests,
  type OpenProposalRequestSummary,
} from "@/server/services/proposal/employee-response-service";
export {
  INBOUND_SIGNATURE_HEADER,
  acceptSyntheticInboundEmail,
  signInboundPayload,
  verifyInboundSignature,
} from "@/server/services/proposal/inbound-email-foundation";
export {
  addOptionalEnhancement,
  listRevisionEnhancements,
  removeOptionalEnhancement,
  reorderOptionalEnhancements,
} from "@/server/services/proposal/optional-enhancements";
export {
  CHECKOUT_ELIGIBILITY_CODES,
  cancelProposalCheckout,
  checkoutHoldMinutes,
  confirmProposalCheckoutBooking,
  evaluateAlternativeCheckoutEligibility,
  evaluateCheckoutEnvironment,
  expireStaleCheckoutAttempts,
  getCustomerCheckoutState,
  getProposalCheckoutAttempt,
  initiateProposalCheckout,
  isFullPaymentAllowed,
  processSyntheticPaymentEvent,
  quoteProposalCheckout,
  recoverStuckVerifiedCheckouts,
  retryConfirmProposalCheckout,
  submitSyntheticPaymentOutcome,
  summarizeCheckoutReconciliation,
  type CheckoutEligibility,
  type CustomerCheckoutAttemptView,
  type CustomerCheckoutFinancials,
  type CustomerCheckoutState,
} from "@/server/services/proposal/checkout-service";
export { toEmployeeCheckoutView, type EmployeeCheckoutAttemptView } from "@/server/services/proposal/checkout-view";
