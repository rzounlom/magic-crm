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
