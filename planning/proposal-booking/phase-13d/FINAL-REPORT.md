# Phase 13D — Proposal pricing, itinerary, resource availability & internal approval

**Date:** 2026-12-01  
**Branch:** `phase-13d-proposal-ops-foundation` (stacks on Phase 13C)  
**Depends on:** Phase 13A [#33](https://github.com/rzounlom/magic-crm/pull/33), Phase 13B [#34](https://github.com/rzounlom/magic-crm/pull/34), Phase 13C [#35](https://github.com/rzounlom/magic-crm/pull/35)  
**PR:** [#36](https://github.com/rzounlom/magic-crm/pull/36) — OPEN, base `phase-13c-employee-proposal-builder`  
**Nature:** Operational foundation for the employee proposal builder. **No** merge, Production deploy, customer delivery, payment, HOLD allocation, or Scenario Lab.

---

## Executive summary

Phase 13D connects the Phase 13C proposal workspace to MagicCRM’s existing pricing, tax, resource-requirement, operating-hours, and read-only availability engines, and adds independent itineraries plus internal approval snapshots. Mutually exclusive alternatives are evaluated independently. Availability checks never create HOLDs or bookings. Internal approval does not enable `canDeliver` or customer send.

---

## Phase 13C acceptance checkpoint

Verified on `phase-13c-employee-proposal-builder` / PR #35 before 13D work:

| Area | Result |
|---|---|
| Proposals tab, multi-alternatives, catalog picker | Present |
| Qty/duration, DnD + Up/Down, custom items, overrides | Present |
| Event Sales locked pricing; Front Desk blocked | Present |
| Financial summary + internal preview | Present |
| Shared Unit price a11y fix | Scoped to Staff quote panel (`[data-wp-staff-quote-draft]`); re-verified |
| Employee E2E (13C baseline) | 56 pass / 77 skip on full suite |

No broad employee redesign performed for 13D.

---

## Existing service reuse

See [`ADR-001-ops-foundation.md`](./ADR-001-ops-foundation.md).

| Concern | Reused |
|---|---|
| Line pricing | `priceProduct` |
| Deposit | `Organization.depositPercent` → `recalculateProposalMoney` |
| Tax | `loadTaxConfigForProposal` + `calculateTax` (fail closed when unresolved) |
| Resources | `deriveCatalogResourceRequirements` |
| Availability | `loadLocationAvailabilitySnapshot` + `evaluateAvailabilitySnapshot` |
| Hours | `evaluateWritableOccupancy({ consumeException: false })` |
| Approval permission | `crm.quotes.approve` |

**Not used as primary paths:** `checkResourceAvailability` (releases HOLDs), `placeProposalHold`, WP send path.

---

## Schema / migration

Additive migrations (DEV + TEST only):

- `20261201180000_proposal_ops_foundation` — revision tax/availability/approval columns + `proposal_itinerary_entries`
- `20261201190000_proposal_itinerary_line_fk_setnull` — composite FK SET NULL only on line link (PostgreSQL 15+)

Rollback: drop new table/columns; app continues without reading them.

Production / Scenario Lab: **not** migrated.

---

## Implemented behavior

### Pricing & financial summary
- Tax wired into `persistTotals` when calculation/collection allow; unresolved tax does not invent payable totals and can block approval readiness
- Fees: **not implemented** (no fee engine) — omitted from UI
- Deposit remains tenant-configured (snapshot on revision; Test Center B uses 30% in fixtures; Generations policy remains 25% via org config)
- WP baseline mix still blocked; `canDeliver: false` preserved
- Integer cents server-side; dollar display conversion preserved

### Pricing provenance
- Catalog identity, catalog pricing, WP baseline, admin overrides, ad-hoc items, and historical snapshots remain distinct
- No silent fallback across conflicting sources; no promotion to `tenant_live`
- Baseline: `approved_plugin_baseline` / `2026-11-02` / `finalLivePriceRevalidation: pending` / `canDeliver: false`

### Resources
- Derived from catalog `ProductResourceRequirement` for catalog lines
- Fingerprint stored; ad-hoc without mapping flagged incomplete
- Resource summary panel (plain language)
- Resource-affecting edits invalidate availability; presentation-only reorder/rename does not

### Itinerary
- Relational `ProposalItineraryEntry` independent of line `sortOrder`
- Non-billable entries supported (no financial line created)
- Copied on duplicate / new draft
- Editor mounted under lines; keyboard Up/Down; mobile usable

### Availability (read-only)
- Check Availability action; status AVAILABLE / UNAVAILABLE / PARTIAL / STALE / UNCHECKED / INCOMPLETE
- Alternatives evaluated independently; no HOLD/booking writes
- UI copy: advisory only — nothing held or reserved

### Internal approval
- Readiness checklist + `markRevisionApprovedInternal` with `approvalSnapshot`
- Actor + timestamp; immutable approved content; new draft for edits
- Does **not** deliver, hold, book, or pay
- Approval E2E mutate path remains opt-in via `E2E_PROPOSAL_APPROVE=1`

### Customer preview
- Includes customer-facing itinerary + financials when present
- Still internal only (no token/email/public route)

---

## Authorization matrix

| Capability | Admin | Event Sales | Front Desk |
|---|---|---|---|
| Build proposals / itinerary / check availability | Yes | Yes | No |
| Custom items / price override | Yes | No | No |
| Internal approve | Yes (`crm.quotes.approve`) | Yes if permitted | No |
| Delivery / HOLD / payment | No | No | No |

---

## Quality gates (actual)

| Gate | Result |
|---|---|
| Typecheck | **Pass** |
| Lint | **Pass** (0 errors; 4 pre-existing warnings outside 13D) |
| Unit | **1087 passed / 1 skipped** (1088) |
| Integration `tests/integration/proposal/` | **46 passed** (2 files; ~214s) |
| Production build | **Pass** |
| Proposal E2E `pnpm test:e2e:proposals` | **7 passed** (admin + event sales + front desk + 4 auth/setup) |
| Quote E2E `pnpm test:e2e:quote` | **7 passed** (re-run after fixture contention cleared) |
| Employee E2E `pnpm test:e2e:employee` | **57 passed / 77 skipped / 2 failed** on first full run; both failures were intermittent (schedule toolbar visibility; `/app` navigation timeout). Targeted re-run after auth refresh: **6 passed** (setup + both previously failing specs). |

---

## Playwright / employee skip classification

### Proposal suite
- Auth projects (`setup-clerk`, `setup-auth` ×3 roles) counted in the 7-pass total.
- Workflow acceptance: administrator itinerary/availability/preview, Event Sales restricted powers, Front Desk blocked editing — all passed.
- Intentionally excluded role projects are not treated as missing functionality.

### Employee suite skips (77)
- Role-project exclusions (specs tagged for other roles under a given project).
- Auth/fixture gates (`test.skip` when storage/identity/inquiry missing).
- Non-applicable viewport or environment skips already present in Phase 12 suites.
- Do **not** treat skipped Front Desk / Event Sales duplicates under Admin project as missing 13D features.

### First-run employee flakes (classified)
1. `schedule filters are keyboard-reachable` — toolbar not found within 10s (timing/load).
2. `attention tiles deep-link…` — `page.goto /app` `ERR_TIMED_OUT` under load.
Both passed on immediate targeted retry after auth refresh.

---

## Screenshot index

Saved under `docs/design/phase-13d-screenshots/` (implemented local UI, synthetic Test Center B):

| File | Subject |
|---|---|
| `01-multiple-proposal-alternatives.png` | Alternative selector |
| `02-updated-financial-summary.png` | Sticky financial summary |
| `03-derived-resource-requirements.png` | Resources panel |
| `04-editable-itinerary.png` / `05-chronological-itinerary.png` | Itinerary editor |
| `06-availability-available.png` / `07-availability-results.png` | Successful check |
| `08-internal-approval-readiness.png` | Approval panel |
| `09-admin-custom-item-resource-handling.png` | Admin custom item form |
| `10-enhanced-customer-preview.png` | Internal preview with itinerary |
| `11-stale-availability-indicator.png` | Out-of-date after qty change |
| `12-mobile-itinerary-editor.png` / `13-mobile-availability-results.png` | Mobile |
| `14-event-sales-restricted-controls.png` | Event Sales restrictions |
| `15-second-synthetic-tenant-workspace.png` | Test Center B workspace |

Not separately staged as distinct PNGs (covered in UI/integration instead): insufficient inventory conflict, operating-hours conflict, missing mapping callout (visible in resources “Not fully mapped” states during admin flows). Capture script: `scripts/e2e-capture-proposal-13d-screenshots.ts`.

---

## Known limitations

- No fee engine
- Tax often disabled/not collected for synthetic tenants — totals remain pre-tax until collection enabled
- WP staff-quote adapter still not activated
- Live Agent path still omits Proposals tab
- Multi-option customer comparison preview deferred
- Approval E2E mutate path opt-in via `E2E_PROPOSAL_APPROVE=1`
- Ops summary can briefly show loading during rapid version bumps (client refetch)
- Second-tenant deposit/catalog differences proven via fixtures + integration; screenshot set uses Test Center B

## Remaining blockers

- Owner review of stacked PRs #33–#36 before merge
- Production security groups still lack new proposal permissions until intentional provisioning
- Proposal → HOLD/booking conversion deferred to later phases
- PR #34 currently bases on `main` (verified); 13C bases on 13B; 13D bases on 13C — merge ordering must respect migration and stack dependencies

## Phase 13E recommendations

1. Customer-safe presentation contracts / public rendering of approved alternatives
2. Explicit WP baseline → proposal import adapter (provenance-preserving)
3. Fee configuration source if tenants need service fees
4. Optional HOLD from approved proposal at checkout (not during Check Availability)
5. Documented association of approved catalog add-ons to revisions without free-text customer lines

---

## Acceptance matrix

| Requirement | Result |
|---|---|
| Reuse pricing/tax/resources/availability engines | **Pass** |
| Authoritative server-side cents pricing | **Pass** |
| Independent itinerary ≠ line display order | **Pass** |
| Read-only availability (no HOLD/booking) | **Pass** |
| Stale invalidation for resource-affecting edits | **Pass** |
| Internal approval + immutable snapshot | **Pass** |
| Delivery still gated (`canDeliver: false`) | **Pass** |
| Admin custom / override boundaries | **Pass** (preserved) |
| Multi-tenant (integration two tenants) | **Pass** |
| Fees | **Not implemented** (documented) |
| Customer portal / public routes | **Out of scope** |
| Live WordPress pricing parity | **Not claimed** |

---

## PR status

Implementation PR [#36](https://github.com/rzounlom/magic-crm/pull/36) left **OPEN** — do not merge or deploy automatically. Stack base: `phase-13c-employee-proposal-builder` (PR #35).
