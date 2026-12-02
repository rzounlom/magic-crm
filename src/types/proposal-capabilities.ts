export const PROPOSAL_CAPABILITIES = {
  EMPLOYEE_PROPOSAL_WORKSPACE: "employeeProposalWorkspace",
  CUSTOMER_PROPOSAL_DELIVERY: "customerProposalDelivery",
  CUSTOMER_PROPOSAL_ACCESS: "customerProposalAccess",
  CUSTOMER_CHECKOUT: "customerCheckout",
  LIVE_PAYMENT: "livePayment",
} as const;

export type ProposalCapability =
  (typeof PROPOSAL_CAPABILITIES)[keyof typeof PROPOSAL_CAPABILITIES];

export const PROPOSAL_CAPABILITY_KEYS: readonly ProposalCapability[] = Object.values(
  PROPOSAL_CAPABILITIES,
);

export type ProposalCapabilitySet = Readonly<Record<ProposalCapability, boolean>>;

export const DISABLED_PROPOSAL_CAPABILITIES: ProposalCapabilitySet = Object.freeze({
  employeeProposalWorkspace: false,
  customerProposalDelivery: false,
  customerProposalAccess: false,
  customerCheckout: false,
  livePayment: false,
});

/** Capabilities that can never be on under Production runtime identity in Phase 13H.1. */
export const PRODUCTION_FORCED_OFF_CAPABILITIES: readonly ProposalCapability[] = [
  PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_DELIVERY,
  PROPOSAL_CAPABILITIES.CUSTOMER_PROPOSAL_ACCESS,
  PROPOSAL_CAPABILITIES.CUSTOMER_CHECKOUT,
  PROPOSAL_CAPABILITIES.LIVE_PAYMENT,
];
