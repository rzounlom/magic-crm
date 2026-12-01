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
  getCustomerProposalExperience,
  getCustomerProposalExperienceForSet,
  isSyntheticProposalExperienceEnabled,
  prepareProposalDeliveryManifest,
} from "@/server/services/proposal/customer-presentation";
