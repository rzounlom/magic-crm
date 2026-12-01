# Phase 13B — Proposal data model and lifecycle foundation

**Date:** 2026-12-01  
**Branch:** `phase-13b-proposal-domain-foundation` (stacks on Phase 13A docs)  
**Depends on:** Phase 13A PR [#33](https://github.com/rzounlom/magic-crm/pull/33) (docs/design — left OPEN)  
**Nature:** Additive schema + domain services + tests. **No** UI, live delivery, payment, or Production merge/deploy in this PR.

---

## Executive summary

MagicCRM now has a tested, multi-tenant proposal foundation: `ProposalSet` → `ProposalOption` → `ProposalRevision` → `ProposalLineItem`, with catalog-driven pricing, administrator-only ad-hoc items (`crm.proposals.custom_items.manage`), persistent line ordering, optimistic concurrency, and WP baseline mix protection.

Existing WP staff quotes, recommendations, HOLD, and booking flows remain operational and unchanged.

---

## Phase 13A status

| Item | Status |
|---|---|
| FINAL-REPORT + architecture docs | Present under `planning/proposal-booking/phase-13a/` |
| Design concepts + FEC screenshots | `docs/design/phase-13a/` |
| Docs PR | [#33](https://github.com/rzounlom/magic-crm/pull/33) **OPEN** |

---

## ADR

See [`ADR-001-proposal-domain-model.md`](./ADR-001-proposal-domain-model.md).

## Schema / migration

See [`schema-and-migration.md`](./schema-and-migration.md).  
Migration `20261201120000_proposal_domain_foundation` applied to DEV + TEST only (Scenario Lab drift avoided; no DB reset).

## Authorization

| Key | Default Administrators | Event Sales | Front Desk |
|---|---|---|---|
| `crm.proposals.custom_items.manage` | Yes (via `ALL_PERMISSION_KEYS`) | No | No |
| `crm.quotes.price_override` | Yes | No | No |
| `crm.inquiries.manage` | Yes | Yes | No |

Production security-group rows were **not** mutated. New orgs provisioned after this change receive the new permission on Administrators automatically.

## Domain service contracts

Module: `src/server/services/proposal/`

- `ensureProposalSetForInquiry`, `createProposalOption`, `updateProposalOption`, `reorderProposalOptions`, `setRecommendedProposalOption`, `getProposalSet`
- `listEligibleCatalogProducts`, `addCatalogLineItem`, `updateCatalogLineItemQuantity`, `removeLineItem`
- `addAdhocLineItem` (admin permission)
- `reorderProposalLineItems` (money-neutral)
- `duplicateProposalOption` (preserves frozen ad-hoc economics + auth provenance)
- `createDraftRevisionFrom`, `markRevisionApprovedInternal` (approve ≠ send)
- Rejects browser unit prices; rejects catalog adds on `approved_plugin_baseline` revisions (`WP_BASELINE_CATALOG_MIX`)

## Synthetic examples (integration)

Covered in `tests/integration/proposal/proposal-domain.test.ts`:

1. Event Sales creates two alternatives  
2. Catalog items added with authoritative fixed pricing  
3–4. Totals recalculate (qty × unit)  
5–6. Admin ad-hoc create; Event Sales cannot create/reprice  
7. Reorder leaves totals unchanged  
8. Duplicate preserves order + ad-hoc auth  
9. Approved revision immutable; new draft supersedes  
10. Other tenant cannot access set  

## Quality gates (actual)

| Gate | Result |
|---|---|
| Typecheck | Pass |
| Lint | Pass (0 errors; 4 pre-existing warnings) |
| Unit | **1021 passed / 1 skipped** |
| Integration (proposal domain) | **1 passed** |
| Production build | Pass |
| Quote E2E | **7 passed** (retry after one Clerk org-chip flake on first attempt) |
| Employee E2E | **59 passed / 77 skipped / 0 failed** (skips = role-project exclusions) |

## Known limitations

- No employee UI / DnD (13C)  
- Tax engine not integrated into proposal totals (taxCents stays 0; 13D)  
- WP staff-quote adapter not activated  
- Catalog sync admin Generations gate unchanged  
- `updateCatalogLineItemQuantity` recreates the line via pricing (sortOrder restored)

## Outstanding owner decisions

Same as 13A defaults in use; confirm ad-hoc permission key, frozen custom-line duplicate policy, payment provider later.

## Phase 13C recommendations

1. Inquiry tab workspace calling these services  
2. Catalog picker UI  
3. `@dnd-kit` reorder wired to `reorderProposalLineItems`  
4. Admin custom-item dialog  
5. Sticky financial summary  

## PR status

Implementation PR: [#34](https://github.com/rzounlom/magic-crm/pull/34) — **OPEN** (stacked on Phase 13A docs [#33](https://github.com/rzounlom/magic-crm/pull/33)). Do not merge/deploy automatically.
