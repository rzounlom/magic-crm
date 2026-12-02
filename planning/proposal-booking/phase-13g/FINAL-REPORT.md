# Phase 13G — Proposal checkout, optional enhancements, booking & deposit

**Date:** 2026-12-01  
**Branch:** `phase-13g-proposal-checkout-booking` (stacks on Phase 13F)  
**PR:** [#39](https://github.com/rzounlom/magic-crm/pull/39) (open) — base `phase-13f-proposal-delivery-comms` (PR [#38](https://github.com/rzounlom/magic-crm/pull/38))  
**Nature:** Synthetic checkout and booking. **No** merge, Production deploy, Production data writes, live payment provider, live email, Production HOLDs, or Production bookings.

---

## Executive summary

Employees can now attach **optional enhancements** (existing catalog products, with a customer max quantity) to a draft alternative. Enhancements are frozen into the approval snapshot and the issued customer experience. On an issued proposal link, a customer picks an alternative, chooses enhancement quantities, sees **server-computed** totals (base + enhancements, tax, deposit, remaining balance), accepts synthetic test terms, and reserves. Reserving revalidates hours and availability, places a **time-limited HOLD**, and opens a **synthetic payment page**. A verified signed payment event creates a pending booking from the issued revision + selections and confirms it through the **existing booking engine** (`confirmPendingBooking`): the HOLD becomes `BOOKED`, the booking appears in Bookings and on the Master Schedule, a capture-only confirmation email is recorded, and the manifest's OPEN customer requests are resolved.

Everything is fail-closed: production builds (`NODE_ENV=production`), disabled flags, out-of-scope organizations, non-synthetic email transports, and missing payment secrets all block checkout. Live payment (Stripe/Square/Clover), live email, and Production activation are **not operational**.

### Implementation status at a glance

| Category | Items |
|---|---|
| **Fully implemented** | Optional enhancement model + employee UI (add/remove, customer max qty, frozen at approval); checkout attempt state machine; server-side pricing (`checkout-pricing.ts`); availability + hours revalidation; HOLD placement/release/expiry; idempotent initiation; one-active-checkout-per-inquiry partial unique index; signed payment event verification with idempotent event ledger; out-of-order event handling; reconciliation state for verified payments that cannot book; booking via `confirmPendingBooking`; Bookings/Master Schedule visibility; employee checkout timeline; Home "Checkout reconciliation" tile; OPEN customer request auto-resolve on confirm; audit events |
| **Synthetic-only** | Payment provider (`SyntheticPaymentProvider`, HMAC-signed events); customer checkout + payment page (non-production runtime + scoped org ids); confirmation email (capture transport); placeholder checkout terms (`synthetic-checkout-policy-2026-12-01`) |
| **Prepared integration contracts** | `PaymentProvider` interface (`createSession`, `verifyEvent`, `buildSignedEvent`); `processSyntheticPaymentEvent(rawBody, signature)` is the entry point a webhook route would call; `MAGICCRM_PAYMENT_PROVIDER` selector (only `synthetic` accepted); config-driven pay-in-full allowlist |
| **Deferred** | Live payment provider + webhook HTTP route; refunds; balance collection; tenant-owned cancellation/refund terms; Production HOLD duration; employee reconciliation actions (view-only today) |
| **Unresolved blockers** | Owner decisions listed below; synthetic checkout cannot run on any production build by design |

---

## Gaps closed in packaging

1. **Auto-resolve OPEN customer requests on confirmed booking** — narrow, no new ticket system. After `CONFIRMED`, OPEN `ProposalCustomerRequest`s on the same manifest move to `RESOLVED` (`resolvedAt` set) with a `proposal.checkout_requests_resolved` audit event carrying the booking id and count. `RESPONDED` requests are left for staff. Best effort: a failure never unconfirms the booking. Covered in integration (happy path) and checkout E2E (DB read shows `QUESTION:RESOLVED`).
2. **Enhancement max-quantity labelling** — the catalog picker in enhancement mode is titled "Add optional enhancement", explains that the number is the most a customer may add, shows a "Max qty" label, and the input is labelled "Customer max quantity for …". The enhancements panel reads "customer max qty N" (was "up to N").

---

## Architecture

See [`ADR-001-proposal-checkout-booking.md`](./ADR-001-proposal-checkout-booking.md).

| Layer | Location |
|---|---|
| Payment provider (synthetic, signed events) | `src/server/payments/payment-provider.ts` |
| Checkout pricing (pure) | `src/server/services/proposal/checkout-pricing.ts` |
| Checkout orchestration, holds, payment events, confirmation, reconciliation summary | `src/server/services/proposal/checkout-service.ts` |
| Optional enhancements | `src/server/services/proposal/optional-enhancements.ts` |
| Employee checkout view | `src/server/services/proposal/checkout-view.ts` |
| Pending booking from checkout | `upsertPendingBookingFromProposalCheckout` in `src/server/services/pending-booking-service.ts` (confirmation still only via `confirmPendingBooking`) |
| Server actions | `src/server/actions/proposal-checkout.ts`, enhancement actions in `src/server/actions/proposals.ts` |
| Customer UI | `customer-proposal-checkout.tsx`, `customer-checkout-status.tsx`; route `src/app/proposal/[token]/checkout/[attemptId]/page.tsx` |
| Employee UI | `proposal-enhancements-panel.tsx`, picker enhancement mode, checkout rows in the delivery panel timeline, Home tile |
| Policy fixture | `src/modules/proposals/checkout-policy.ts` (explicitly not a venue policy) |

**Checkout states:** `INITIATED → VALIDATED → RESERVED → PAYMENT_PENDING → PAYMENT_VERIFIED → CONFIRMED`, with `FAILED | CANCELED | EXPIRED | RECONCILIATION_REQUIRED`. Transitions use guarded `updateMany` on the expected source states so concurrent writers cannot double-apply.

**Price integrity:** totals = frozen issued base (must reconcile across revision, manifest, and issued experience) + enhancement unit prices from the approval snapshot. The browser sends only enhancement ids, quantities, and the payment option. Inactive enhancement products block checkout; `approved_plugin_baseline` and incomplete pricing are ineligible.

**Supersession/revocation:** new checkouts and payment sessions require an `ISSUED` manifest. A payment verified after supersession/revocation is preserved and lands in `RECONCILIATION_REQUIRED` — never auto-booked, never auto-refunded.

---

## Migration history reconciliation

`20261201210000_proposal_checkout_booking` — additive: `proposal_optional_enhancements`, `proposal_checkout_attempts`, `proposal_payment_events`, composite-tenant FKs (`ON DELETE RESTRICT`, cascade only from revision → enhancement), and the partial unique index `proposal_checkout_attempts_active_inquiry_unique` (one active attempt per inquiry). Idempotent `IF NOT EXISTS` guards.

`_prisma_migrations` rows read (read-only) at report time:

| Migration | DEV `ep-bold-art-avjy5nt4` | TEST `ep-sparkling-bird-avsqbixx` |
|---|---|---|
| `20261017180000_scenario_lab_foundation` | present (2026-10-17), **not on this branch** | present (2026-10-17), **not on this branch** |
| `20261017200000_scenario_lab_run_lifecycle` | present (2026-10-17), **not on this branch** | present (2026-10-17), **not on this branch** |
| `20261201120000_proposal_domain_foundation` (13B) | applied 12:23Z | applied 12:23Z |
| `20261201180000_proposal_ops_foundation` (13D) | applied 17:26Z | applied 17:26Z |
| `20261201190000_proposal_itinerary_line_fk_setnull` (13D) | applied 17:33Z | applied 17:33Z |
| `20261201200000_proposal_delivery_comms` (13F) | applied 20:17Z (earlier, during 13F) | applied 20:19Z |
| `20261201210000_proposal_checkout_booking` (13G) | first attempt **rolled back** 00:43:41Z, re-applied 00:43:44Z (2026-12-02) | applied 00:44Z (single clean apply) |
| Production | **untouched** | — |

- **DEV incident:** the first `migrate deploy` failed while Postgres parsed the script because the generated SQL file contained a stray dotenv log line. No statement executed. The row was marked with `prisma migrate resolve --rolled-back` and the corrected file deployed cleanly. TEST only ever received the corrected file.
- **Scenario Lab:** both DEV and TEST contain the two Scenario Lab rows (and tables) from unrelated work that is not on this branch. `prisma migrate status` reports them as unknown. They were left untouched. Never run `migrate reset` or `migrate dev` against these databases; use `migrate deploy` only.
- `tests/helpers/cleanup-test-organizations.ts` deletes the three new tables first (FK-safe) so integration test-org cleanup keeps working.

---

## Actual PR ancestry

| PR | Phase | Head | Base |
|---|---|---|---|
| [#33](https://github.com/rzounlom/magic-crm/pull/33) | 13A architecture docs | `phase-13a-proposal-booking-architecture` | `main` |
| [#34](https://github.com/rzounlom/magic-crm/pull/34) | 13B domain | `phase-13b-proposal-domain-foundation` | `main` |
| [#35](https://github.com/rzounlom/magic-crm/pull/35) | 13C builder | `phase-13c-employee-proposal-builder` | `phase-13b-…` (#34) |
| [#36](https://github.com/rzounlom/magic-crm/pull/36) | 13D ops | `phase-13d-proposal-ops-foundation` | `phase-13c-…` (#35) |
| [#37](https://github.com/rzounlom/magic-crm/pull/37) | 13E customer presentation | `phase-13e-customer-proposal-experience` | `phase-13d-…` (#36) |
| [#38](https://github.com/rzounlom/magic-crm/pull/38) | 13F delivery & comms | `phase-13f-proposal-delivery-comms` | `phase-13e-…` (#37) |
| [#39](https://github.com/rzounlom/magic-crm/pull/39) | 13G checkout & booking | `phase-13g-proposal-checkout-booking` | `phase-13f-…` (#38) |

#33 and #34 both target `main` (13A is docs-only and independent); from #35 onward each PR stacks on the previous one. All are open; none merged or deployed. Merge order: #33 and #34 (either order), then #35 → #38 → 13G, retargeting each to `main` only after its base merges. **13G must not merge before 13F.**

---

## Neon connection notes

- The app uses the Neon serverless driver (WebSocket) through `@prisma/adapter-neon`. During long E2E sessions the local `next start` server intermittently logged `Error: [object ErrorEvent]` from the driver (a dropped WebSocket), surfacing as `proposal_set_load_failed` and an unrendered workspace. This caused **one** intermittent failure this phase (customer-proposals issued-link on :3000, `locator.waitFor` 30s timeout); the immediate re-run behaved correctly. Same signature as the 13F proposals run. **Classification: infrastructure (pooled Neon WebSocket drop), not a product defect.**
- `Error: The destination stream closed early` lines in the server log come from streamed RSC responses cut off when Playwright closes a browser context. Benign.
- Integration suites against TEST are slow (proposal integration ≈5.8 min for 54 tests) because each test provisions and deletes a tenant over the pooled connection. No timeouts occurred.
- Recommendation (13H): add a bounded retry around read-only RSC data loads on Neon `ErrorEvent`, or move long-lived server processes to the TCP `pg` driver locally, and surface a typed "temporarily unavailable" state instead of a generic server error.

---

## Fixture isolation

- `scripts/e2e-ensure-proposal-checkout-inquiry.ts` (`pnpm test:e2e:proposal-checkout:fixture`) creates a **fresh WP inquiry per run** on `magiccrm-test-center-b`, on a randomized date 60–180 days out (avoids lane collisions with earlier runs' HOLD/BOOKED rows). Refuses `MAGICCRM_DATABASE_ROLE=test`, any non-DEV host, and the Generations org id.
- It also ensures one synthetic product, `E2E Checkout Lane` (needs one `bowling-lane`, 60 min), with `sortOrder: 10` so it sorts after the 13C seeds — other suites' "first catalog item" is unchanged (verified: proposals 7/7, customer 4/4, comms 1/1).
- `scripts/e2e-read-proposal-checkout.ts` reads attempts, payment events, bookings, reservations, requests, and confirmation events for assertions (DEV only; never prints token hashes, session ids, or contact data).

---

## Role skip classification (employee E2E)

All three Clerk role storage states (`playwright/.clerk/{administrator,event-sales,front-desk}.json`) exist and `setup-auth` re-authenticates them on every role-project run (quote/proposals/employee all passed setup). **No DEV Clerk provisioning was needed and no permissions were changed.**

Employee run (`pnpm test:e2e:employee` against :3000, 136 tests across `employee-admin`, `employee-event-sales`, `employee-front-desk`): **59 passed, 77 skipped, 0 failed** (9.6 min).

| Skip class | Count | Explanation |
|---|---|---|
| Role-project routing | 76 | Each role-specific test is matched by every employee project and self-skips outside its own role (`"… runs under employee-event-sales"`, `"Project employee-admin is for administrator"`, etc.). Every such test **ran and passed in its own role project** — e.g. Event Sales and Front Desk nav, `/app/bookings/new` denial for Front Desk, Front Desk deep-link escalation checks. |
| By design | 1 | `employee nav — administrator › denied direct URLs` skips because the Administrator has no denied routes. |
| Missing credentials / Clerk storage | 0 | — |
| Data / fixture dependent (`No synthetic bookings…`, WP fixture) | 0 | DEV now has synthetic bookings (13G checkout runs), so those checks executed. |

**Residual gaps for 13H:** the skips are noise rather than lost coverage, but they make the summary look worse than it is. Narrow `employee-admin`'s `testMatch` (or tag role tests and use `grep`) so each role test is discovered only by its project. No role coverage is currently missing.

---

## Full regression results

Servers: production build `next start -H localhost -p 3000` with `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1`, `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=huqlb9wiygqegwo8fy53f8dw`, `EMAIL_PROVIDER=capture`, `MAGICCRM_SYNTHETIC_CHECKOUT=1`, and a random `MAGICCRM_SYNTHETIC_PAYMENT_SECRET` (synthetic still fails closed there by design); synthetic flow on `next dev -H localhost -p 3001` with the same flags plus `MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS` and `APP_URL=http://localhost:3001`. Both ports were verified free before start. Env passed on the command line — nothing committed. Playwright `retries` was not enabled (0 locally). Every run is listed, including failures.

| Gate | Target | Result |
|---|---|---|
| `pnpm typecheck` | — | **Pass** |
| `pnpm lint` | — | **Pass** — 0 errors, 4 pre-existing warnings (not in 13G files) |
| `pnpm test:unit` | — | **179 files, 1173 passed, 1 skipped** (incl. 15 checkout unit tests) |
| Proposal integration (4 files incl. `proposal-checkout.test.ts`) | TEST | **54/54 passed** (checkout file: 6/6, incl. request auto-resolve assertion) |
| Booking integration (7 files) | TEST | Run 1: **38 passed, 1 failed** — `master-schedule-board.test.ts` used a hard-coded HOLD `expiresAt` of 2026-11-19, now in the past (pre-existing date time-bomb, file untouched since Phase 12). Fixed to 2099-01-01; re-run of that file **2/2 passed**. Not a 13G regression. |
| Quote E2E | :3000 | **7/7 passed** |
| Proposals E2E | :3000 | **7/7 passed** |
| Customer proposal E2E | :3000 | Run 1: **3 passed, 1 failed** — issued-link test timed out waiting for the workspace; server log showed Neon `ErrorEvent` → `proposal_set_load_failed` (infrastructure). Re-run of that test: 1 skipped (fail-closed, correct). Final full run: **3 passed, 1 skipped** (synthetic issuance blocked on production build — expected). |
| Customer proposal E2E | :3001 | Run 1: **3 passed, 1 failed** — the spec asserted 13E's disabled "Confirm experience and pay deposit" button, which 13G intentionally replaces with the checkout panel (ineligible: `NO_SCHEDULED_RESOURCES` for that fixture). Spec updated to accept either generation. Final: **4/4 passed**. |
| Proposal communications E2E | :3000 | **1 skipped** (fail-closed by design) |
| Proposal communications E2E | :3001 | **1/1 passed** |
| **Proposal checkout E2E (new)** | :3001 | **1 passed, 1 skipped** (happy path passes; blocked-path test self-skips on a synthetic server). Run twice (second after a `waitForURL` race fix on "Back to proposal"); both green. |
| **Proposal checkout E2E (new)** | :3000 | **1 passed, 1 skipped** (blocked path passes: no Deliver button, no checkout on fake token, `[data-customer-checkout-unavailable]`, zero attempts/bookings/reservations in DB) |
| Employee E2E (3 role projects) | :3000 | **59 passed, 77 skipped, 0 failed** (skip classification above) |
| Screenshots | :3001 + :3000 | **21 captured**. Capture run 1 failed on the same back-link race (fixed); two further runs were cosmetic (hide Next dev overlay, disable Playwright caret hiding that caused a dev-only hydration-mismatch badge, scroll schedule block into view). |

**Stall investigation:** the only non-deterministic failure (customer issued-link on :3000) coincided with a Neon WebSocket `ErrorEvent` in the server log; the request never reached product code paths that could fail differently. Classified **infrastructure**. All other failures were deterministic and are explained above (one pre-existing date fixture, one intended 13G behavior change, one test race in new code — all fixed).

---

## Screenshot index

`docs/design/phase-13g-screenshots/` — **21 files**, real UI, synthetic org only. Capture script: `scripts/e2e-capture-proposal-13g-screenshots.ts` (`pnpm test:e2e:proposal-checkout:screenshots`; `PLAYWRIGHT_BASE_URL` = synthetic dev server, optional `PRODUCTION_BUILD_BASE_URL` for the blocked states). Screenshots use `caret: "initial"` and hide the `next dev` issues badge — Playwright's default caret hiding injects inline styles that React reports as a hydration mismatch (harness artifact, not a product defect).

| File | Subject |
|---|---|
| `01-employee-enhancement-picker-max-qty.png` | Picker in enhancement mode: "Add optional enhancement", Max qty input |
| `02-employee-enhancements-panel.png` | Enhancements panel: price + "customer max qty 3" |
| `03-employee-delivered-checkout-ready.png` | Delivery panel after synthetic delivery |
| `04-customer-optional-enhancements.png` | Customer page: enhancements offered with the selected alternative |
| `05-customer-checkout-deposit.png` | Checkout form: quantity, deposit, server totals, synthetic terms |
| `06-customer-checkout-pay-in-full.png` | Pay-in-full option (config-allowlisted org) |
| `07-customer-proposal-checkout-full-page.png` | Full customer page with checkout |
| `08-mobile-customer-checkout.png` | Checkout at 390px |
| `09-synthetic-payment-pending.png` | Synthetic payment page (no card fields) |
| `10-master-schedule-checkout-hold.png` | Master Schedule: temporary HOLD during payment |
| `11-payment-failed.png` | Failed payment, HOLD released, retry link |
| `12-payment-canceled.png` | Canceled payment |
| `13-booking-confirmed.png` | Confirmed: booking number, paid, remaining balance |
| `14-customer-proposal-booked.png` | Proposal page after booking (no second checkout) |
| `15-mobile-booking-confirmed.png` | Confirmation at 390px |
| `16-employee-bookings-list.png` | Bookings list: confirmed proposal booking |
| `17-employee-booking-detail.png` | Booking detail |
| `18-master-schedule-booked.png` | Master Schedule: same lane now Booked |
| `19-checkout-link-unavailable.png` | Unknown checkout attempt → generic unavailable page |
| `20-production-build-delivery-blocked.png` | Production build: delivery blocked; timeline shows failed → canceled → confirmed checkout history |
| `21-production-build-customer-link-invalid.png` | Production build: issued link resolves invalid |

Not captured: the Home "Checkout reconciliation" tile (requires forcing a verified-payment-without-booking state in the shared DEV org; covered by integration tests instead).

---

## Security notes

| Check | Evidence | Result |
|---|---|---|
| Browser never supplies money; server recomputes from frozen snapshot | unit (`checkout.test.ts`), integration | Pass |
| Signed events only; tampered, unsigned, cross-tenant, out-of-scope events rejected | unit + integration | Pass |
| Production runtime: synthetic payment rejected (`NOT_CONFIGURED`), checkout initiation `ACCESS_DENIED`, links invalid | integration + checkout E2E on :3000 + screenshot 21 | Pass |
| Idempotent initiation and payment events; duplicate success never double-books | integration | Pass |
| Concurrency: two checkouts for the last lane → exactly one HOLD | integration | Pass |
| Customer financial view strips product ids / provenance | unit + integration | Pass |
| Confirmation email escaped, capture only, labelled synthetic | unit + integration + E2E (`capture` prefix) | Pass |
| No Production role or permission assignments changed | — | Pass |

---

## Known limitations

- Synthetic checkout only runs under `next dev`/test runtimes (production builds always fail closed), same as 13F delivery.
- No HTTP payment webhook route; the synthetic payment page calls the same signed-event verifier server-side.
- Reconciliation is view-only for employees (Home tile + timeline); there is no "retry booking" or "mark refunded" action.
- HOLD TTL defaults to 15 min (`MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES`, max 120); expiry is lazy (on read/initiate), not a background job.
- Enhancement minimum/default quantity are fixed at 0 in the employee UI (service supports other values).
- Checkout terms are a synthetic placeholder, not a venue policy.
- Test-only alternative titles carry a timestamp suffix (visible in screenshots).

## Remaining blockers

- Owner decisions below must be made before any live activation.
- No live payment provider, refunds, or Production checkout — by scope.

## Phase 13H recommendations

1. **Live payment provider adapter** behind `PaymentProvider` (Stripe first), with an authenticated webhook route that calls `processSyntheticPaymentEvent`'s verification path renamed provider-neutral; keep the event ledger and idempotency as-is.
2. **Employee reconciliation actions**: retry confirmation, attach to an existing booking, or record an external refund — all audited, gated by a payments permission.
3. **Background expiry** of HOLDs/attempts (cron) instead of lazy expiry only.
4. **Tenant-owned checkout terms** (versioned per organization) replacing the synthetic fixture.
5. **Balance collection** for the remaining amount and booking-side payment ledger.
6. **Neon resilience** for RSC reads (see Neon notes).
7. **Preview-environment identity** so synthetic flows can run on a production build (owner decision 1).
8. **Employee E2E project routing**: give each role project a precise `testMatch` (or role tags + `grep`) so the 76 role-routed tests stop appearing as skips in the other role projects.
9. Fix other date-anchored integration fixtures proactively (one time-bomb found this phase; see gate table).

## Outstanding owner decisions

1. **Synthetic in production builds / previews** — keep `NODE_ENV=production` as Production identity, or allow an explicit preview identity.
2. **Payment provider** choice and account ownership (platform vs tenant-connected accounts).
3. **Production HOLD duration** during payment, and whether holds can be extended.
4. **Deposit vs pay-in-full policy** per tenant (today: config allowlist).
5. **Cancellation/refund terms** source and display before payment.
6. **Reconciliation ownership** — which role resolves verified payments without bookings, and SLA.
7. **Auto-resolve scope** — whether RESPONDED (not only OPEN) requests should also close on booking.
8. Carried from 13F: live email criteria, Reply-To domain/inbound provider, link expiry, Event Sales send permission, request limits.

---

## Acceptance matrix

Status key: **Implemented** = real code path exercised end to end. **Synthetic-only** = works only with the synthetic provider/capture transport, in non-production runtimes, for allow-listed orgs. **Deferred** = not built.

| Requirement | Status | Evidence |
|---|---|---|
| Optional enhancements on draft alternatives (existing products, customer max qty) | Implemented | Unit + checkout E2E; screenshots 01–02 |
| Max-qty clearly labeled in employee UI | Implemented | "Add optional enhancement" picker with "Max qty" input; panel shows "customer max qty N"; E2E asserts both |
| Enhancements frozen at approval; editing removed after approval | Implemented | Checkout E2E asserts "Add enhancement" gone after approve |
| Customer selects enhancement quantities within max | Implemented | E2E: quantity select has 0–3 options for max 3; selection reflected in summary |
| Server-side pricing (base + enhancements, tax, deposit, balance) | Implemented | `checkout-pricing.ts` unit tests; integration totals; client totals never trusted |
| Hours + availability revalidation before reserve | Implemented | Integration ("only one of two concurrent checkouts hold the last lane"; "slot is lost before confirmation" → reconciliation) |
| Time-limited HOLD on reserve; released on fail/cancel/expire | Implemented | E2E DB read: 1 active checkout HOLD after reserve, 0 after failed payment |
| One active checkout per inquiry; idempotent initiation | Implemented | Partial unique index; integration idempotency replay |
| Payment provider | Synthetic-only | `SyntheticPaymentProvider`, HMAC-signed events; live provider deferred |
| Payment failure / cancel / expire / delay outcomes | Synthetic-only | E2E failure → retry; integration failure + expiry; cancel captured in screenshot 12; screenshots 09–13 |
| Signed event verification, idempotent ledger, out-of-order handling | Implemented | Unit (tamper/malformed); integration (unsigned, tampered, cross-tenant, duplicate, late failure after confirm, out-of-order success after expiry) |
| Confirm via existing booking engine (`confirmPendingBooking`) | Implemented | E2E: 1 booking, deposit = verified amount, HOLD → BOOKED |
| Booking visible in Bookings and Master Schedule | Implemented | E2E `/app/bookings?search=` CONFIRMED row, `/app/schedule` booked block; screenshots 16–18 |
| Confirmation email | Synthetic-only | Capture transport; E2E asserts `SENT` with capture message-id prefix |
| OPEN customer requests resolved on confirm | Implemented | Integration + E2E (`QUESTION:RESOLVED`); audit `proposal.checkout_requests_resolved` |
| Verified payment that cannot book → `RECONCILIATION_REQUIRED` | Implemented (view-only for staff) | Integration; Home tile + timeline; employee actions deferred |
| Customer view never exposes internal ids/costs | Implemented | Unit + integration (financial view strips product ids) |
| Production runtime fails closed | Implemented | Checkout E2E :3000 blocked path; unit ("fails closed in production…"); screenshots 20–21 |
| Tenant isolation (org-scoped queries, scoped allowlists) | Implemented | Integration cross-tenant payment event rejected; org-scoped synthetic allowlists; no tenant special-casing |
| Migration applied to DEV + TEST only | Implemented | `_prisma_migrations` rows (see reconciliation); Production untouched |
| Regressions (quote, proposals, customer, comms, employee) | Implemented | Gate table — all green after explained fixes |
| Live payment, refunds, balance collection, Production activation | Deferred | 13H recommendations; owner decisions |

---

## PR status

[#39](https://github.com/rzounlom/magic-crm/pull/39) — `phase-13g-proposal-checkout-booking` → `phase-13f-proposal-delivery-comms`, **open**. Not merged, not deployed. Retarget to `main` only after #38 merges.
