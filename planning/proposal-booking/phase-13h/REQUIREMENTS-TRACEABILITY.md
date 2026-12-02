# Phase 13H — Requirements traceability (13A–13G)

**Date:** 2026-12-01  
**Sources:** `planning/proposal-booking/phase-13a/*` (approved architecture and requirements), 13B–13G final reports and ADRs, and direct inspection of code and tests on the 13H branch.

**Status key:** **Implemented** — real code path, exercised by tests. **Synthetic-only** — works only with synthetic provider/capture transport, non-production runtime, allow-listed orgs. **Partial** — part of the requirement is missing (gap stated). **Deferred** — not built.

**Evidence key:** **U** unit (`tests/unit/proposal/*`, `tests/unit/catalog-proposal.test.ts`), **I** integration on TEST (`tests/integration/proposal/*`), **E** Playwright (`tests/e2e/*`), **S** screenshots (`docs/design/phase-13{c..h}-screenshots/`).

Service root: `src/server/services/proposal/` (abbreviated `svc/`). Actions: `src/server/actions/` (`act/`). UI: `src/components/layout/proposal/` (`ui/`).

| # | Requirement (13A) | Phase | Implementation | Entities | Authorization | Tests | Screens | Status / gap |
|---|---|---|---|---|---|---|---|---|
| 1 | Multiple independent employee-authored alternatives | 13B/C | `svc/proposal-service.ts`, `ui/proposal-workspace.tsx` | `proposal_sets`, `proposal_options`, `proposal_revisions` | `crm.inquiries.manage` | I "creates multiple independent proposal alternatives"; E proposal-admin | 13C 02, 13D 01 | Implemented |
| 2 | Flexible number of alternatives; archive | 13B/C | same | same | manage | I "archives draft alternatives…" | 13C 09 | Implemented |
| 3 | Recommended alternative designation | 13B/E/F | set-level recommendation; manifest keeps it inside issued subset | `proposal_sets`, manifests | manage | U "binds exact revision ids and keeps the recommendation inside the subset" | 13E 03 | Implemented |
| 4 | Catalog items for ordinary financial lines | 13B/C | catalog picker; `recalc.ts` | `proposal_line_items` → products (composite FK) | manage | I "prices catalog items from server catalog amounts"; E | 13C 04 | Implemented |
| 5 | Authoritative catalog pricing | 13B/D | `recalc.ts` server-side | revisions money fields | — | I, U `recalc.test.ts` | 13D 02 | Implemented |
| 6 | Administrator-only ad-hoc items | 13B/C | custom item path | line items (custom) | `crm.proposals.custom_items.manage` | I allow/deny; U permissions; E event-sales denial | 13C 07, 13D 09 | Implemented |
| 7 | Authorized price overrides with reason | 13B/C | override path | line items | `crm.quotes.price_override` | I allow/deny | 13C 15 | Implemented |
| 8 | Editable permitted quantities/durations | 13B/C | line update | line items | manage | I "recalculates totals when quantity changes", "accepts duration updates…" | — | Implemented |
| 9 | Drag-and-drop line ordering | 13C | dnd in workspace | `sortOrder` | manage | I "persists line ordering without changing totals"; E | 13C 06/08 | Implemented |
| 10 | Accessible non-drag reorder controls | 13C | move up/down buttons | — | manage | E proposal-admin; U workspace | 13C 08 | Implemented (keyboard re-audit not repeated in 13H — P2-11) |
| 11 | Independent ordering per proposal | 13C | per-revision ordering | — | — | I | — | Implemented |
| 12 | Automatic authoritative recalculation | 13B/D | `recalc.ts`, `tax.ts` | money + `taxBreakdown` | — | I tax modes; U | 13D 02 | Implemented |
| 13 | Independent event itinerary | 13D | `svc/itinerary.ts` | `proposal_itinerary_entries` | manage | I itinerary suite (8 tests) | 13D 04/05 | Implemented |
| 14 | Resource requirement derivation | 13D | `svc/resources.ts` | `resourceRequirementsSnapshot`, fingerprint | — | I "derives mapped requirements…", "flags custom items and unmapped…" | 13D 03 | Implemented |
| 15 | Availability validation (read-only) | 13D | `svc/availability.ts` | `availability*` fields | manage | I "checks read-only: no reservations…", UNAVAILABLE, STALE | 13D 06/07/11 | Implemented |
| 16 | Internal approval | 13D | `svc/approval.ts` | `approvalSnapshot`, approver | `crm.quotes.approve` + manage | I approval suite; E | 13D 08 | Implemented |
| 17 | Immutable approved/issued snapshots | 13B/D/F | immutability guards; manifest binding | snapshots, manifests | — | I "makes approved revisions immutable…"; U delivery "serves the issued snapshot" | — | Implemented |
| 18 | Professional branded proposal email | 13F | `svc/proposal-email.ts` | manifests | manage + `communications.send` | U `proposal-email` | 13F 04/05 | Synthetic-only (capture transport; live email deferred) |
| 19 | Customer proposal comparison | 13E/F | `ui/customer/*`, `src/app/proposal/[token]` | manifests | token | E customer-proposals; U customer-contract | 13E 03/10/11 | Synthetic-only |
| 20 | Customer questions | 13F | `svc/customer-request-service.ts` | `proposal_customer_requests` | token, rate limit | U customer-request; I delivery | 13F 10/11 | Synthetic-only |
| 21 | Customer modification requests | 13F | same | same | token | same | 13F 10 | Synthetic-only |
| 22 | Employee responses | 13F | `svc/employee-response-service.ts` | requests | manage (+ send) | U, E comms | 13F 13/14 | Synthetic-only (capture) |
| 23 | Revised proposal delivery / supersession | 13F | `svc/delivery-service.ts` | manifests (`SUPERSEDED`) | manage | U, I delivery; E comms | 13F 16/17 | Synthetic-only |
| 24 | Employee-authorized optional enhancements | 13G | `svc/optional-enhancements.ts`, `ui/proposal-enhancements-panel.tsx` | `proposal_optional_enhancements` | manage, draft only | U checkout; I happy path; E checkout | 13G 01/02 | Implemented (min/default qty fixed at 0 in UI) |
| 25 | Customer checkout | 13G/H | `svc/checkout-service.ts`, `checkout-pricing.ts`, `ui/customer/customer-proposal-checkout.tsx` | `proposal_checkout_attempts` | token + synthetic gates | U, I (12 tests), E checkout | 13G 04–08 | Synthetic-only |
| 26 | Deposit payment | 13G | `src/server/payments/payment-provider.ts` | `proposal_payment_events` | signed events | U, I, E | 13G 09–13 | Synthetic-only (no live provider) |
| 27 | Booking confirmation via existing engine | 13G/H | `confirmPendingBooking` + `upsertPendingBookingFromProposalCheckout` | bookings, reservations | system after verified payment; staff retry needs `events.confirm` + manage | I (incl. 13H recovery), E (HOLD→BOOKED, one booking) | 13G 13–18 | Synthetic-only. Gap: overwrites staff pending booking (P2-3) |
| 28 | Existing Bookings and Master Schedule integration | 13G | existing workspaces | bookings | existing | E `/app/bookings`, `/app/schedule`; employee E2E | 13G 10/16–18 | Implemented |
| 29 | Multi-tenant operation | all | org-scoped services, composite FKs, config allowlists | all | server context | I two-tenant tests (domain, ops, delivery, checkout) | 13D 15 | Implemented at service/DB level; **two-tenant browser lifecycle not verified** (P2-9) |
| 30 | Production fail-closed | 13E–G | `isProductionRuntimeIdentity` and gates | — | — | U; E :3000 blocked paths | 13E 15, 13F 20, 13G 20/21 | Implemented for customer/delivery/checkout; **not for employee authoring (P1-D)** |
| 31 | Verified-payment durability and recovery | 13G/H | ledger, transactional verify, lease, recovery, retry | attempts, events | staff retry perms | I (13H P1 tests) | — | Implemented (13H); reconciliation resolution actions deferred (P2-4) |
| 32 | Temporary HOLD lifecycle | 13G/H | `releaseCheckoutHolds`, lazy expiry | reservations (`HOLD`) | — | I, E | 13G 10/11 | Implemented; background sweep deferred (P2-5) |
| 33 | WordPress baseline pricing preserved | 13B/G | provenance checks; checkout ineligible for `approved_plugin_baseline` | — | — | I baseline test; U; live PHP compare 16/16 (local plugin source) | — | Implemented; live-site parity not claimed |
| 34 | Inbound email foundation | 13F | `svc/inbound-email-foundation.ts` | `proposal_inbound_messages` | HMAC | U (7 tests) | — | Prepared contract; no route (Deferred activation) |
| 35 | Customer-facing language distinguishes states | 13E–G | `customer-checkout-status.tsx` labels | — | — | E text assertions | 13G 09–15 | Implemented ("Payment received — finishing your booking", "…the venue will confirm", "Your event is booked", "Reservation expired"). Full language audit across every state not re-run in 13H |

## Requirements implemented only partially

1. **Two-tenant browser lifecycle** (29) — integration only for the second tenant.
2. **Production dark exposure** (30) — employee authoring is not behind an exposure control.
3. **Booking conversion** (27) — can overwrite a staff-created pending booking.
4. **Reconciliation** (31) — staff can retry stuck verified payments but cannot resolve `RECONCILIATION_REQUIRED`.
5. **Live email, live payment, inbound routes** — deferred by scope; synthetic contracts exist.

No requirement was redefined to match the code.
