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
  removeLineItem,
  reorderProposalLineItems,
  reorderProposalOptions,
  setRecommendedProposalOption,
  updateCatalogLineItemQuantity,
  updateProposalOption,
} from "@/server/services/proposal/proposal-service";

export { recalculateProposalMoney, totalsEqual } from "@/server/services/proposal/recalc";
