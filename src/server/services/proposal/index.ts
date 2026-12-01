export {
  addAdhocLineItem,
  addCatalogLineItem,
  createDraftRevisionFrom,
  createProposalOption,
  duplicateProposalOption,
  ensureProposalSetForInquiry,
  getProposalSet,
  listEligibleCatalogProducts,
  markRevisionApprovedInternal,
  removeLineItem,
  reorderProposalLineItems,
  reorderProposalOptions,
  setRecommendedProposalOption,
  updateCatalogLineItemQuantity,
  updateProposalOption,
} from "@/server/services/proposal/proposal-service";

export { recalculateProposalMoney, totalsEqual } from "@/server/services/proposal/recalc";
