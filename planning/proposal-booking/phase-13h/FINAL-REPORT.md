# Phase 13H — Consolidated acceptance, security, reliability and release readiness

**Date:** 2026-12-01  
**Branch:** `phase-13h-acceptance-release-readiness` (stacked on `phase-13g-proposal-checkout-booking`, PR [#39](https://github.com/rzounlom/magic-crm/pull/39)); this phase is PR [#40](https://github.com/rzounlom/magic-crm/pull/40), OPEN  
**Nature:** acceptance and focused remediation. **No** merge, deploy, Production migration, Production write, live payment, live email, Vercel Preview synthetic run, or Scenario Lab access.

**STOP — Phase 13H ends here.** Phase 13I has not been started. Awaiting owner review and explicit release authorization.

Supporting documents in this folder:
[`REQUIREMENTS-TRACEABILITY.md`](./REQUIREMENTS-TRACEABILITY.md) ·
[`SECURITY-ACCEPTANCE.md`](./SECURITY-ACCEPTANCE.md) ·
[`TRANSACTION-FAILURE-MATRIX.md`](./TRANSACTION-FAILURE-MATRIX.md) ·
[`MULTI-TENANT-ACCEPTANCE.md`](./MULTI-TENANT-ACCEPTANCE.md) ·
[`MIGRATION-ACCEPTANCE.md`](./MIGRATION-ACCEPTANCE.md) ·
[`ROLE-COVERAGE-AND-SKIPS.md`](./ROLE-COVERAGE-AND-SKIPS.md) ·
[`DEFECT-REGISTER.md`](./DEFECT-REGISTER.md) ·
[`PRODUCTION-RELEASE-RUNBOOK.md`](./PRODUCTION-RELEASE-RUNBOOK.md) ·
[`OWNER-DECISION-REGISTER.md`](./OWNER-DECISION-REGISTER.md) ·
[`RELEASE-READINESS-MATRIX.md`](./RELEASE-READINESS-MATRIX.md)

---

## 1. Executive summary

The Phase 13 proposal-to-booking workflow works end to end **synthetically**: employees build multiple alternatives from the catalog, approve them, deliver them through a capture transport, and a customer compares, asks questions, selects enhancements, reserves a temporary HOLD, pays through a signed synthetic provider, and gets exactly one confirmed booking through the existing `confirmPendingBooking` engine, visible in Bookings and the Master Schedule. Every customer-facing and payment path fails closed under a Production runtime identity.

Phase 13H found **no P0**. It found and **fixed three P1 defects** in checkout durability (a verified payment could be stranded when processing failed partway; cancel/late-failure/expiry released HOLDs after losing a race to a verified payment; attempts stuck in `PAYMENT_VERIFIED` had no recovery). Each fix has database-backed tests on TEST.

Two **P1s remain open**, both affecting Production only:

1. **No exposure control for the employee proposal workspace (P1-D).** Merging to `main` would make proposal authoring and approval live for Production staff immediately. This is not a dark deployment. The control's shape is owner decision D19.
2. **Migration rehearsal not performed (P1-E).** There is no disposable database to rehearse on without new infrastructure, and the 13B migration contains 18 unguarded `RENAME CONSTRAINT` statements that have not been checked against Production.

Readiness verdicts are deliberately separate: synthetic demonstration **READY WITH CONDITIONS**; schema migration **NOT VERIFIED**; code integration, dark deployment, employee activation, live email, inbound, customer acceptance, live checkout, and full operation **NOT READY**.

### Capability status

| Status | Capabilities |
|---|---|
| **Implemented** | Multi-alternative proposals; catalog pricing and recalculation; admin-only custom items; price overrides with reason; drag-and-drop plus accessible reorder; itinerary; resource derivation; read-only availability; internal approval with immutable snapshots; optional enhancements; checkout state machine; server-side pricing; HOLD placement/release; one active checkout per inquiry; signed-event ledger; durable verified-payment handling and recovery (13H); booking via `confirmPendingBooking`; Bookings/Master Schedule visibility; Home attention tiles; tenant isolation (service + composite FKs) |
| **Synthetic-only** | Proposal email (capture), customer link access, customer requests and employee replies, checkout, payment provider, confirmation email |
| **Prepared contracts** | `PaymentProvider` interface; `processSyntheticPaymentEvent(rawBody, signature)` verifier; inbound email HMAC foundation; full-payment allowlist |
| **Deferred** | Live payment provider and webhook route; live email/outbox; inbound route/DNS; refunds; balance collection; background expiry sweep; reconciliation resolution actions; tenant-owned checkout terms |
| **Blocked** | Production dark deployment (P1-D); Production schema migration (P1-E) |
| **Unverified** | Two-tenant browser lifecycle (integration only for the second tenant); full responsive/a11y matrix re-run; Production constraint names and PG version |

## 2. Verified PR ancestry

Read from GitHub (`gh pr list`) and local Git on 2026-12-01. `main` and `origin/main` are both at `14c97e7`; `main` has not moved since the stack began.

| PR | Phase | Head branch | Base branch | Head commit | Merge-base with `main` | State |
|---|---|---|---|---|---|---|
| [#33](https://github.com/rzounlom/magic-crm/pull/33) | 13A docs | `phase-13a-proposal-booking-architecture` | `main` | `ca7d19e` | `14c97e7` | OPEN |
| [#34](https://github.com/rzounlom/magic-crm/pull/34) | 13B domain | `phase-13b-proposal-domain-foundation` | `main` | `f97e860` | `14c97e7` | OPEN |
| [#35](https://github.com/rzounlom/magic-crm/pull/35) | 13C builder | `phase-13c-employee-proposal-builder` | `phase-13b-…` | `eb5a2c3` | `14c97e7` | OPEN |
| [#36](https://github.com/rzounlom/magic-crm/pull/36) | 13D ops | `phase-13d-proposal-ops-foundation` | `phase-13c-…` | `842b466` | `14c97e7` | OPEN |
| [#37](https://github.com/rzounlom/magic-crm/pull/37) | 13E customer | `phase-13e-customer-proposal-experience` | `phase-13d-…` | `d49d1e5` | `14c97e7` | OPEN |
| [#38](https://github.com/rzounlom/magic-crm/pull/38) | 13F delivery | `phase-13f-proposal-delivery-comms` | `phase-13e-…` | `e7fbe54` | `14c97e7` | OPEN |
| [#39](https://github.com/rzounlom/magic-crm/pull/39) | 13G checkout | `phase-13g-proposal-checkout-booking` | `phase-13f-…` | `7cad9f6` | `14c97e7` | OPEN |
| [#40](https://github.com/rzounlom/magic-crm/pull/40) | 13H acceptance | `phase-13h-acceptance-release-readiness` | `phase-13g-…` | see PR | `14c97e7` | OPEN |

- **Resolved inconsistency:** #33 and #34 **both** target `main`. However, `ca7d19e` (13A) is an ancestor of `f97e860` (13B): the history is strictly linear `13A → 13B → … → 13G → 13H`. So #34's diff against `main` already includes 13A's documentation (P3-7). This is harmless with the single release-PR strategy.
- Every head is an ancestor of the next (verified with `git merge-base --is-ancestor`). The 13G head contains all 13A–13G implementation and documentation: 14 commits, 258 files, +29,208 / −80 against `main`.
- **Migration dependencies:** 13B → 13D (+ follow-up) → 13F → 13G; 13A, 13C, 13E have none; 13H adds none.
- No conflicts with `main` (it has not diverged). The full stack builds from this checkout (`pnpm build` passed). A build from a fresh clone was not separately performed.
- Merge strategy: one `release/phase-13 → main` PR with a merge commit after P1-D and P1-E are closed (runbook §1). Intermediate PRs should not be merged into `main` one at a time, because each would auto-deploy an incomplete schema/application state.

## 3. Actual migration history

Read-only query of `_prisma_migrations` (2026-12-01 ~21:55 ET). Endpoints identified first: DEV `ep-bold-art-avjy5nt4`, TEST `ep-sparkling-bird-avsqbixx`. Both run PostgreSQL 18.7 and have 37 applied rows (35 branch migrations + 2 Scenario Lab rows).

| Migration | DEV | TEST |
|---|---|---|
| Scenario Lab ×2 (2026-10-17, not on this branch) | present, **untouched** | present, **untouched** |
| 13B `20261201120000_proposal_domain_foundation` | 12:23:32Z | 12:23:46Z |
| 13D `20261201180000_proposal_ops_foundation` | 17:26:44Z | 17:26:49Z |
| 13D `20261201190000_proposal_itinerary_line_fk_setnull` | 17:33:43Z | 17:33:47Z |
| 13F `20261201200000_proposal_delivery_comms` | 20:17:28Z | 20:19:55Z |
| 13G `20261201210000_proposal_checkout_booking` | rolled back 00:43:41Z, applied 00:43:44Z (12-02) | 00:44:15Z (12-02) |
| Production | **not touched** | — |

The 13F discrepancy from earlier reports is resolved: 13F **was** applied to DEV (20:17Z), two minutes before TEST. Details are in `MIGRATION-ACCEPTANCE.md`.

## 4. Database isolation verification

| Item | Verified |
|---|---|
| DEV identity | `ep-bold-art-avjy5nt4` (from `.env`/`.env.local`), checked before every read |
| TEST identity | `ep-sparkling-bird-avsqbixx`, `MAGICCRM_DATABASE_ROLE=test`; the integration runner refuses to fall back to DEV |
| Production exclusion | No Production URL loaded; the read script allowlisted only the two endpoints above |
| Synthetic allowlists | Passed on the command line only: `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=huqlb9wiygqegwo8fy53f8dw` (DEV `magiccrm-test-center-b`), and the same id for full payment on :3001. Nothing committed |
| Clerk | DEV instance; existing `playwright/.clerk/*` role storage; no Production credentials |
| Runtime identity | :3000 `next start` (`NODE_ENV=production` → Production identity → fail-closed); :3001 `next dev` (synthetic) |
| Payment transport | `SyntheticPaymentProvider`, random per-run HMAC secret (`openssl rand -hex 24`, not committed) |
| Email transport | `EMAIL_PROVIDER=capture` |
| Scenario Lab project | Not connected |

## 5. Requirements acceptance

All 35 traced requirements are mapped in `REQUIREMENTS-TRACEABILITY.md`. Implemented only partially:

- Two-tenant **browser** lifecycle: integration-only for the second tenant (P2-9).
- Production dark exposure: employee authoring is not gated (P1-D).
- Booking conversion can overwrite a staff-created pending booking (P2-3).
- Reconciliation: `PAYMENT_VERIFIED` retry exists; there is no `RECONCILIATION_REQUIRED` resolution action (P2-4).

No requirement was redefined to fit the code.

## 6. Security findings

See `SECURITY-ACCEPTANCE.md`. In summary:

- Server-side authorization holds for every proposal operation, with tests for the denials. Custom-item permission is independent of price override. Duplication preserves custom items without granting creation rights.
- Tokens: 32 random bytes, hash-only storage, exact manifest/revision binding.
- Live headers on the production build: `/proposal/:token` sends `no-store`, `no-referrer` and `noindex` headers. The nested checkout page has `no-store` plus meta tags but lacks two headers (P3-9).
- Payment events are HMAC-verified, schema-validated, replay-safe, and bound to tenant/attempt/session.
- Two-tenant adversarial tests cover checkout, payment events, recovery and Home counts (new in 13H).

## 7. Financial integrity findings

- Integer cents end to end. Totals are always computed server-side from frozen snapshots. Reorder never changes money or resources. Material edits invalidate availability.
- `approved_plugin_baseline` is ineligible for checkout. Generations' policy is unchanged (baseline `2026-11-02`, revalidation `pending`, `canDeliver: false`, 25% deposit). Generations was not promoted to `tenant_live`.
- **WordPress PHP comparison:** the "skipped" unit test is only the inverse placeholder. The real live PHP ↔ TypeScript comparison ran against the checked-in plugin 3.5 source with local PHP 8.5 and passed **16/16 cases**. This is evidence of engine parity with the plugin source, **not** of live-site pricing parity.
- Screenshot evidence (13H 05/13): $90 experience + 2 × $18.99 enhancement = $127.98, 30% deposit $38.39, remaining $89.59.
- Not re-tested in 13H: excessive/fractional quantity fuzzing across every pricing mode; per-unit tax rounding drift (P3-5).

## 8. Transactional integrity findings

See `TRANSACTION-FAILURE-MATRIX.md` (28 failure rows). In summary:

- Verified payment evidence survives rollback, restart, duplicate events, lost responses, reservation expiry, and revocation/supersession.
- Duplicate booking prevention rests on four layers: a per-inquiry partial unique index, an inquiry row lock, a location lock, and the reservation exclusion constraint.
- Concurrency (TEST DB): two checkouts for the last lane yield exactly one HOLD. Three concurrent starts yield one attempt and one HOLD, and the others get `CHECKOUT_IN_PROGRESS` (fixed from HTTP 500).
- No automatic refunds or re-charges anywhere.
- Gaps: no dedicated tests for amount/currency mismatch or a second distinct success. Revocation does not cancel active attempts (policy D16).

## 9. Multi-tenant results

See `MULTI-TENANT-ACCEPTANCE.md`. Isolation is verified at the service and database levels with real two-tenant tests (domain, ops, delivery, checkout). Deposit 25% vs 50% and three tax modes are covered per tenant. There is no tenant special-casing. The full browser lifecycle was run on one synthetic tenant only, so two-tenant browser acceptance is **NOT VERIFIED**.

## 10. Role-based acceptance

See `ROLE-COVERAGE-AND-SKIPS.md`.

- Administrator, Event Sales and Front Desk have browser sessions (DEV Clerk) and passed their proposal, quote and employee suites.
- Operations and Accounting have no browser session; their denials are covered by unit and integration tests (P2-10).
- Staff retry: Admin and Event Sales are allowed. Front Desk and Accounting are denied (integration).
- No permissions were changed.

## 11. Legacy compatibility

- **Integration on TEST:** all 53 integration files pass. The legacy suites (39 files, 175 tests) cover public inquiry intake, WordPress inquiry scenarios, staff quote draft/delivery/workflow, pricing promotions, tax engine, catalog, resources, operating hours admin and guards, overnight occupancy, timezones, Live Agent workspace, security groups and team.
- **Browser:** quote E2E covers admin dollar-to-cents, override with reason, Event Sales locked pricing, and Front Desk restriction. Employee E2E covers Home, the queue, Bookings, Master Schedule, Live Agent, the WordPress workflow, and responsive/a11y checks.
- **Duplication:** the inquiry page offers both the legacy staff quote editor and the new Proposals workspace. These are two pricing surfaces for the same inquiry. The recommended transition is a per-tenant switch (D21, tied to D19). Historical quotes stay as-is; there is no automatic migration.

## 12. Production fail-closed results

- Under Production identity, every synthetic capability is blocked. This held on the :3000 production build with **all synthetic flags set, the org allow-listed, capture transport and a payment secret present**.
  - **Blocked:** delivery, customer access, requests, checkout, payment sessions and events, HOLDs, booking confirmation, confirmation email, staff retry, inbound email.
  - **Evidence:** the checkout E2E blocked path found zero attempts, bookings and reservations in the DB. Screenshots 20–21 show the blocked states.
- Contradictory or missing identity also fails closed.
- **Not dark:** employee authoring, approval and availability checks (P1-D). Screenshot 20 also shows that the delivery panel's "Revoke link" and "New draft" actions render on a production build. They are only meaningful once a manifest exists, which cannot happen in Production today.

## 13. Performance findings

Assessed by inspection only; **no measured load testing** was performed.

- Employee queries are org-scoped and indexed. The checkout timeline is capped at `take: 50`. Recovery sweeps are limited (`limit`, default 10; customer path 1).
- The Home tile uses `groupBy` on indexed status columns.
- No N+1 loops were found in the checkout or delivery paths.
- Proposal workspace loads the full set with all alternatives, lines and itinerary in one request. That is fine at current sizes; it is unbounded for very large sets.
- Integration wall time is dominated by per-test tenant provisioning over pooled Neon (proposal/booking batch 10.8 min; legacy batch 14.7 min).
- **Limitation:** no `EXPLAIN` against representative volumes was run.

## 14. Accessibility findings

- No full width-matrix re-run in 13H (P2-11). Evidence comes from 13C–13G screenshots (375/430/768/1024/1440/1920) and the `employee-responsive-a11y` spec (10 passed).
- Verified in 13H screenshots:
  - The customer checkout labels the enhancement select and payment radios.
  - Synthetic terms need an explicit checkbox.
  - Mobile checkout and confirmation at 390px have no horizontal overflow.
- **New visual defect (P3-10):** at ~1024px the line-item "Up/Down" reorder buttons are clipped into the Total column.

## 15. Defects found

| Severity | Found | Fixed | Open |
|---|---|---|---|
| P0 | 0 | 0 | 0 |
| P1 | 5 | 3 | 2 |
| P2 | 11 | 1 | 10 |
| P3 | 10 | 1 | 9 |

## 16. Defects corrected in 13H

| ID | Correction | Files |
|---|---|---|
| P1-A | SUCCESS event + `PAYMENT_VERIFIED` committed in one transaction; unprocessed events re-applied on redelivery | `src/server/services/proposal/checkout-service.ts` |
| P1-B | HOLDs released only by the writer that wins the transition, inside the same transaction | same |
| P1-C | Confirmation lease; booking reuse; `recoverStuckVerifiedCheckouts`; `retryConfirmProposalCheckout` + "Retry booking confirmation" button; Home `stuckVerifiedCount` | same; `src/server/actions/proposal-delivery.ts`; `src/components/layout/proposal/proposal-delivery-panel.tsx`; `src/server/services/audit.ts`; `src/server/services/proposal/index.ts` |
| P2-1 | Concurrent starts → structured `CHECKOUT_IN_PROGRESS` | `checkout-service.ts` |
| P3-1 | Only the confirming writer audits/emails | `checkout-service.ts` |
| Test reliability | `readClerkIdentity` waits for `window.Clerk` (fixes a `next dev` race seen in this phase) | `tests/e2e/helpers/quote-acceptance.ts` |
| Tooling | Screenshot output directory configurable (`SCREENSHOT_OUT_DIR`) | `scripts/e2e-capture-proposal-13g-screenshots.ts` |

Tests added: 6 integration tests in `tests/integration/proposal/proposal-checkout.test.ts` (crash-then-redelivery; pre-verify recorded event; lost-race HOLD retention + single staff recovery; aged verified recovery on reopen; concurrent different-key starts; two real synthetic tenants).

## 17. Unresolved defects

See `DEFECT-REGISTER.md`.

- **P1 (open):**
  - P1-D: employee exposure control.
  - P1-E: migration rehearsal and the 13B renames.
- **P2 (open):**
  - P2-2: revoke does not cancel checkouts.
  - P2-3: pending booking overwrite.
  - P2-4: no reconciliation actions.
  - P2-5: lazy expiry only.
  - P2-6: no production-build staging.
  - P2-7: Neon read resilience.
  - P2-8: E2E routing and skips.
  - P2-9: second-tenant browser run.
  - P2-10: Operations/Accounting sessions.
  - P2-11: a11y matrix.
- **P3:** nine open items.

## 18. Exact regression counts (final, on the 13H working tree)

Servers: :3000 `next start -H localhost` (production build) and :3001 `next dev -H localhost` with synthetic flags passed on the command line. Both ports were verified free before start. Playwright `retries` = 0 locally.

| Gate | Command / scope | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | **Pass** (run before and after the final test-helper change) |
| Lint | `pnpm lint` | **0 errors**, 4 pre-existing warnings (run twice) |
| Unit | `pnpm test:unit` | **179 files; 1173 passed, 1 skipped** (expected skip, see §20) |
| Proposal + booking + checkout + payment + concurrency + cross-tenant integration (TEST) | 14 files: `proposal/{checkout,delivery,domain,ops}`, `proposal-nearby-search`, `proposal-token-fixture`, `booking-confirmation`, `booking-transaction-safety`, `pending-bookings`, `phase-3b-holds`, `staff-hold-operations`, `staff-confirmation-operations`, `master-schedule-board`, `tenant-isolation` | **110/110 passed** (10.8 min) |
| Legacy, pricing, inventory/resource and communication integration (TEST) | remaining 39 files | **175/175 passed** (14.7 min) |
| Migration rehearsal | — | **NOT PERFORMED — release blocker (P1-E)** |
| Production build | `pnpm build` | **Pass** |
| Quote E2E | :3000 | **3/3 business + 4 setup** (final run). See §19 for one failed intermediate run |
| Employee proposal E2E | :3000 | **3/3 business + 4 setup** (final run). See §19 |
| Customer proposal E2E | :3000 | **3 passed, 1 skipped** (expected: synthetic issuance blocked on production build) |
| Customer proposal E2E | :3001 | **4/4 passed** |
| Proposal communications E2E | :3000 | **1 skipped** (expected fail-closed) |
| Proposal communications E2E | :3001 | **1/1 passed** |
| Proposal checkout E2E | :3000 | **1 passed (blocked path), 1 skipped (expected)** — run twice, both green |
| Proposal checkout E2E | :3001 | **1 passed (full happy path), 1 skipped (expected)** (final run). See §19 |
| Employee workspace E2E (3 role projects) | :3000 | **136: 59 passed (55 business + 4 setup), 77 skipped, 0 failed** |
| Role-specific acceptance | quote/proposal role projects + employee role projects | Admin / Event Sales / Front Desk all green; Operations/Accounting no browser session |
| Production fail-closed acceptance | unit + checkout/comms/customer on :3000 + live headers | **Pass** |
| Screenshot capture | `test:e2e:proposal-checkout:screenshots` (:3001 + :3000) | **21 captured**, first attempt |

Authentication setup tests are listed separately and are not counted as business workflows.

## 19. Failed intermediate runs (every one)

| # | Run | Failure | Cause | Classification | Resolution |
|---|---|---|---|---|---|
| 1 | Proposals E2E :3000, run 1 | `proposal-event-sales` timed out (20 s) waiting for the new alternative button | Server log: `proposal_set_load_failed` → `Error: [object ErrorEvent]` (digest `1732351183@E394`) at that point; the workspace read failed in the Neon WebSocket driver before any proposal logic ran | **Infrastructure** (Neon WebSocket drop), same signature as 13F/13G. Surfaces product resilience gap P2-7 | Re-run: **7/7** |
| 2 | Checkout E2E :3001, run 1 | Blocked-path test failed at `readClerkIdentity` (`clerkUserId` null) after 5.5 s, **before** it could detect server mode and self-skip. The happy-path test in the same run **passed** | The helper read `window.Clerk` right after `domcontentloaded`; on `next dev` the Clerk script had not attached yet | **Test-harness race** (not product) | Helper now waits for `window.Clerk`; re-run on :3001 **1 passed / 1 skipped** and on :3000 **1 passed / 1 skipped** |
| 3 | Quote E2E :3000, run 2 (re-run after the helper change) | `quote-admin` timed out filling `lineUnitPriceDollars_0`; screenshot shows the page stuck on the "Getting your workspace ready" overlay | A burst of 14 `Error: [object ErrorEvent]` (same digest) in the production-server log in that window. The log has no timestamps, so attribution is by log order, not time | **Infrastructure (probable)**, P2-7 | Run 3: **7/7**. Quote run 1 (before the helper change) was also 7/7 |
| 4 | Legacy integration, attempt 1 | "No test files found" | My shell invocation passed the file list as one argument (zsh does not word-split parameters) | **Operator error** — no tests ran | Re-invoked correctly: **175/175** |

No failure remains unexplained. Failures 1 and 3 are not product regressions in 13H code, but they do show that a Neon WebSocket drop leaves the employee UI stuck or failing. That resilience gap is P2-7.

## 20. Skip classification

- **Employee E2E (77):** 76 are role-project exclusions; each test ran and passed in its own role's project. The other 1 is intentional (Administrator has no denied routes). No skips came from missing auth or fixtures. Full verbatim inventory: `ROLE-COVERAGE-AND-SKIPS.md`.
- **Server-mode skips (4):** these are expected and covered by the other server.
  - customer :3000 (1)
  - communications :3000 (1)
  - checkout happy path :3000 (1)
  - checkout blocked path :3001 (1)
- **Unit (1):** the inverse placeholder for "PHP unavailable". The real PHP comparison ran: 16/16.

## 21. Screenshot index

`docs/design/phase-13h-screenshots/` — **37 files**:

- **21 freshly captured** on the 13H code (synthetic DEV org `magiccrm-test-center-b`, inquiry `q2hr1tyljiirs2hf2mawvesl`), using the 13G capture script with `SCREENSHOT_OUT_DIR`.
- **16 reused** from 13C–13F, prefixed `reused-<phase>-`. They are earlier-phase implementation evidence, not mockups.

| File | Brief §40 state |
|---|---|
| `reused-13d-01-employee-workspace-multiple-alternatives.png` | Employee proposal workspace; multiple alternatives |
| `reused-13c-04-catalog-picker.png` | Catalog picker |
| `reused-13c-07-admin-custom-item.png` | Administrator custom item |
| `reused-13c-15-event-sales-locked-pricing.png` | Event Sales locked pricing |
| `reused-13c-08-accessible-line-reorder.png` | Accessible line item ordering |
| `01-employee-enhancement-picker-max-qty.png`, `02-employee-enhancements-panel.png` | Optional enhancement configuration |
| `reused-13d-05-itinerary.png` | Itinerary |
| `reused-13d-07-availability-result.png` | Availability result |
| `reused-13d-08-approval.png` | Approval (also shows visual defect P3-10) |
| `reused-13f-04-email-preview.png` | Email preview |
| `reused-13f-08-issued-customer-proposal.png`, `04-customer-optional-enhancements.png` | Issued customer proposal; customer enhancement selection |
| `reused-13f-10-customer-modification-request.png` | Customer modification request |
| `reused-13f-14-employee-response.png` | Employee response |
| `reused-13f-16-revised-proposal-replacement.png` | Revised proposal |
| `reused-13f-17-superseded-link.png` | Superseded link |
| `05-customer-checkout-deposit.png` | Deposit checkout |
| `06-customer-checkout-pay-in-full.png` | Full-payment checkout |
| `07-customer-proposal-checkout-full-page.png` | Full customer page with checkout |
| `09-synthetic-payment-pending.png` | Synthetic payment (no card fields) |
| `11-payment-failed.png`, `12-payment-canceled.png` | Payment failure / cancel |
| `10-master-schedule-checkout-hold.png` | Temporary HOLD on Master Schedule |
| `13-booking-confirmed.png`, `14-customer-proposal-booked.png` | Confirmed customer booking |
| `16-employee-bookings-list.png`, `17-employee-booking-detail.png` | Employee booking detail |
| `18-master-schedule-booked.png` | Master Schedule |
| `reused-13d-15-second-synthetic-tenant.png` | Second synthetic tenant (workspace only) |
| `08-mobile-customer-checkout.png`, `15-mobile-booking-confirmed.png`, `reused-13e-11-mobile-customer-375.png` | Mobile customer journey |
| `03-employee-delivered-checkout-ready.png` | Delivered, checkout ready |
| `19-checkout-link-unavailable.png` | Unknown checkout link |
| `20-production-build-delivery-blocked.png`, `21-production-build-customer-link-invalid.png` | Production-blocked state |

**Not captured:** the reconciliation-required state (Home tile / retry button). Producing it needs a forced verified-payment-without-booking in the shared DEV org; it is covered by integration tests instead.

**Visual review:**
- P3-10: reorder buttons clip into the Total column at ~1024px.
- P3-6: test-only timestamp suffixes appear in titles.
- No other defects observed in the inspected images.

## 22. Migration readiness

Additive, tenant-safe, and applied cleanly on DEV/TEST. **NOT VERIFIED for Production** until three things are done:

1. A read-only check of the 18 13B source constraint names and the PG version (≥ 15) on Production.
2. A rehearsal on a disposable Production-shaped database (owner decision D23).
3. If any constraint name is missing, a reviewed fix to the 13B renames.

## 23. Proposed merge strategy

After P1-D and P1-E are closed:

1. Create one `release/phase-13` branch from the final stacked head.
2. Open one PR to `main`, run the full gates on it, and merge with a merge commit.
3. Close #33–#39 and the 13H/13I PRs as merged via that release PR.

Do not merge the intermediate PRs into `main`. Full detail: runbook §1.

## 24. Proposed release strategy

1. Run the read-only pre-checks.
2. Apply the migrations (`migrate deploy`) with the old code still running.
3. Merge the release PR with the exposure control off.
4. Smoke-test legacy workflows and confirm every Phase 13 surface is dark.
5. Activate in stages, each a separate owner decision: employee workspace per tenant → live email → inbound → live checkout.

Rollback is an application revert. Keep the schema; do not drop tables that hold data. Full detail: `PRODUCTION-RELEASE-RUNBOOK.md`.

## 25. Owner decision register

25 decisions with options, recommended defaults and blocking columns: `OWNER-DECISION-REGISTER.md`. Only **D19** (exposure control) and **D23** (migration rehearsal infrastructure) block code deployment itself. Also needed now: **D22** (whether staff retry should additionally require `payments.view`).

## 26. Separate release readiness verdicts

| # | Category | Verdict |
|---|---|---|
| 1 | Synthetic end-to-end demonstration | **READY WITH CONDITIONS** (one tenant in browser; non-production runtime only) |
| 2 | Code integration into `main` | **NOT READY** (P1-D, P1-E) |
| 3 | Additive Production schema migration | **NOT VERIFIED** (no rehearsal; renames unchecked) |
| 4 | Production dark deployment | **NOT READY** (employee authoring not dark) |
| 5 | Employee proposal workspace activation | **NOT READY** |
| 6 | Live proposal email delivery | **NOT READY** |
| 7 | Live inbound email | **NOT READY** |
| 8 | Customer proposal acceptance | **NOT READY** |
| 9 | Live checkout and payment | **NOT READY** |
| 10 | Full operational customer booking | **NOT READY** |

Evidence per verdict: `RELEASE-READINESS-MATRIX.md`.

## 27. Neon / infrastructure notes

- The app uses the Neon serverless driver over WebSocket (`@prisma/adapter-neon`). During long local server sessions the driver intermittently raises `Error: [object ErrorEvent]`. This phase had 2 affected E2E runs (§19). In both, the employee UI ended up either throwing a generic error or stuck on the loading overlay.
- `Error: The destination stream closed early` lines come from streamed RSC responses aborted when Playwright closes contexts. They are benign.
- Integration suites against TEST are slow because each test provisions and tears down a tenant over the pooled connection. No timeouts occurred.
- **Recommendation:** use a bounded retry for read-only RSC loads on `ErrorEvent`, plus a typed "temporarily unavailable" state. Alternatively, use the TCP `pg` driver for long-lived local servers.

## 28. Local server status

Both servers started for this phase (:3000 `next start`, :3001 `next dev`) were **stopped** after evidence collection. Ports 3000 and 3001 were verified free, and no `next` processes remain.

## 29. Recommended Phase 13I scope

Focused on clearing deployment blockers. No live activation.

1. **Exposure control (P1-D / D19):** a per-organization server-side gate on the inquiry page and on every proposal mutation, default off in Production. Add unit tests and a production-build E2E.
2. **Migration safety (P1-E / D23):** read-only Production checks; rehearsal on a disposable branch; guard the 13B renames if needed.
3. **Checkout policy hardening:** cancel active attempts on revoke/supersede (D16, P2-2); refuse to overwrite a staff pending booking (P2-3); add dedicated tests for amount/currency mismatch and a second distinct success.
4. **Reconciliation actions (P2-4):** "attach to booking", "record external refund", "mark resolved", all audited and permission-gated.
5. **Neon read resilience (P2-7).**
6. **E2E hygiene (P2-8, P2-10):** precise role `testMatch`; a skip-reason gate; a `setup-auth` dependency for the customer, comms and checkout projects; a DEV Operations session.
7. **Second synthetic tenant in the browser checkout run (P2-9),** in a different timezone and with a different deposit.
8. **Small fixes:** `/proposal/:path*` headers (P3-9); the reorder-button layout at 1024px (P3-10).

Deferred beyond 13I: live payment provider and webhook, live email/outbox, inbound, background sweeps, refunds, and balance collection.

---

**STOP.** Phase 13H is complete pending owner review. No Phase 13 PR has been merged, nothing has been deployed, and Phase 13I has not been started.
