# ADR-001 — Proposal domain model (Phase 13B)

**Status:** Accepted for Phase 13B implementation  
**Date:** 2026-12-01  
**Context:** Phase 13A architecture; MagicCRM has no Prisma `EventPlan` table—plans live as `EventPlanRecommendation` + JSON `payload`.

## Decision

Add **additive** first-class tables for employee-authored multi-option proposals:

- `ProposalSet` — at most one active set per inquiry (org + location scoped)
- `ProposalOption` — N alternatives with `displayOrder` and optional recommended flag
- `ProposalRevision` — draft / approved / sent; optimistic `version`; immutable when approved/sent
- `ProposalLineItem` — `sortOrder`, `origin` CATALOG|ADHOC, nullable `productId`, price snapshots, ad-hoc audit fields

## Consequences

**Do:**

- Keep WP staff quotes, catalog recommendations, live-agent working plans, HOLD, and booking paths unchanged.
- Reuse `src/server/catalog/pricing.ts` for catalog line pricing.
- Gate ad-hoc with `crm.proposals.custom_items.manage` (not price override).
- Fail closed when WP baseline vs catalog pricing cannot be resolved without silent substitution.

**Do not:**

- Duplicate pricing / availability / booking / public token engines.
- Auto-migrate historical quotes into proposal tables.
- Activate customer delivery or payment.
- Broaden Generations-only catalog-sync admin gate.

## Alternatives considered

1. **Only extend JSON `EventPlanRecommendation.payload`** — Rejected: weak immutability, ordering, concurrency, and ad-hoc audit.  
2. **Replace EventPlanRecommendation now** — Rejected: breaks existing quote/HOLD/booking flows.  
3. **New tables (chosen)** — Clear revision semantics; compatible additive migration.
