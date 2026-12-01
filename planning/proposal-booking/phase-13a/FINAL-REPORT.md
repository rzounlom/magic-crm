# Phase 13A — Multi-tenant proposal-to-booking architecture

**Date:** 2026-12-01  
**Branch:** `phase-13a-proposal-booking-architecture`  
**Baseline:** `main` @ `14c97e7` (Phase 12O released)  
**Nature:** Architecture, design, and planning only. **No** schema migrations, live delivery, payment, or Production activation in this PR.

---

## Executive verdict

MagicCRM can support a multi-tenant proposal-to-booking lifecycle by **extending** existing inquiry, catalog pricing, HOLD/booking, RBAC, email, and public-token capabilities—not by inventing parallel engines.

The FEC OPS ZIP is a validated UX reference (email → compare → checkout framing → confirmation / request changes). MagicCRM must implement the same clarity with catalog-driven line items, administrator-only ad-hoc items, persistent ordering, and tenant configuration.

**Phase 13B** should add first-class `ProposalSet` / `ProposalOption` / `ProposalRevision` / `ProposalLineItem` tables while leaving WP staff quotes, recommendations, and bookings operational.

---

## Verified vs proposed

| Topic | Verified in repo | Proposed |
|---|---|---|
| Proposal storage | `EventPlanRecommendation` + JSON payload | Additive proposal tables (13B) |
| Line order | `BookingLineItem.sortOrder` only; plan lines lack order | `ProposalLineItem.sortOrder` + reorder API |
| Ad-hoc | Price override on catalog lines; no true custom SKU | `crm.proposals.custom_items.manage` |
| DnD | No library | `@dnd-kit` in 13C |
| Delivery | `canDeliver: false` on baseline | Keep until 13I |
| Deposit | `Organization.depositPercent` (default 30) | Snapshot; never hardcode |
| Email | Resend adapter optional | Preview → gated send |
| Payment | Keys only | Hosted provider later |

---

## Deliverables in this package

| Doc / artifact | Path |
|---|---|
| Reference ZIP analysis | `01-reference-zip-analysis.md` |
| Reuse audit | `02-architecture-reuse-audit.md` |
| Employee workflow | `03-employee-workflow.md` |
| Catalog + ad-hoc | `04-catalog-builder-and-adhoc.md` |
| Data model / DnD / pricing / lifecycle | `05-data-model-dnd-pricing-lifecycle.md` |
| Customer / comms / booking / security | `06-customer-comms-booking-security.md` |
| Roadmap + open decisions | `07-roadmap-and-open-decisions.md` |
| FEC screenshots | `docs/design/phase-13a/reference-screenshots/` |
| Visual concepts 1–12 | `docs/design/phase-13a/concepts/` |
| Reference extract | `reference/fec-ops-event-booking/` |

---

## Outstanding owner decisions

See `07-roadmap-and-open-decisions.md`. 13B proceeds with documented defaults: new ad-hoc permission; frozen custom lines on non-admin duplicate; no Production catalog-sync gate broadening; no WP path retirement; payment TBD.

## Risks

1. Parallel quote paths (WP / live-agent / recommendations) until adapter cutover.  
2. Generations-gated catalog sync admin UI vs multi-tenant generality.  
3. WP baseline vs catalog price conflicts — must fail closed, not silent-replace.  
4. Deposit messaging (tenant 25% datasets vs schema default 30).

## PR status

Docs/design PR: **leave OPEN** for owner review. Does not merge automatically.
