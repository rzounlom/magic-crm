# Phase 13H — Defect register

**Date:** 2026-12-01  
**Severity scale:** brief §38 (P0 critical, P1 release-blocking, P2 important, P3 minor).  
**Sources:** direct code inspection of the 13G head (`7cad9f6`) and the 13H working tree, the 13H audit pass, and the 13H gate runs.

## Summary

| Severity | Found | Fixed in 13H | Open |
|---|---|---|---|
| P0 | 0 | 0 | 0 |
| P1 | 5 | 3 | 2 (both block Production paths only; neither affects the synthetic workflow) |
| P2 | 11 | 1 | 10 |
| P3 | 10 | 1 | 9 |

No P0 was found. Specifically, the audit found **no** cross-tenant data exposure, unauthorized financial manipulation, Production synthetic activation, overbooking, or duplicate confirmed booking path. The three checkout P1s were fixed with database-backed tests. The two open P1s block **code integration / Production deployment** and are documented with the owner decision each one needs.

---

## P0 — Critical

None.

## P1 — Release blocking

### P1-A (FIXED) — Verified payment could be stranded when event processing failed partway

- **Where:** `processSyntheticPaymentEvent` in `src/server/services/proposal/checkout-service.ts` (13G).
- **Defect:** the payment-event row was inserted first, the attempt updated afterwards, and `processedAt` set last. If the apply step threw (DB error, failure inside confirmation), a redelivery hit the unique `providerEventId`, returned `duplicate`, and never applied the event. The attempt stayed `PAYMENT_PENDING`, then lazy expiry moved it to `EXPIRED` and released the HOLD. The verified payment was not lost (the event row persisted), but it became invisible to staff and unrecoverable.
- **Fix:** a matching SUCCESS event is inserted **in the same transaction** as the move to `PAYMENT_VERIFIED` (with the verified amount, currency and provider event id on the attempt). On a duplicate provider event id, the stored row is reloaded; if `processedAt` is null and it matches the attempt, the event is re-applied (all transitions are status-guarded). If the unique collision came from the one-active-checkout index instead, the event is recorded alone and routed to reconciliation.
- **Tests (TEST DB):** `recovers a recorded payment event whose apply crashed when the event is redelivered`; `applies a redelivered event that was recorded before the attempt was verified`.

### P1-B (FIXED) — Cancel / late failure / expiry released HOLDs after losing the race to a verified payment

- **Where:** `failAttempt` (13G lines ~544–550).
- **Defect:** HOLDs were released whether or not the guarded status transition succeeded. A customer cancel, a late FAILURE/CANCEL/EXPIRE event, or stale-attempt expiry arriving after `PAYMENT_VERIFIED` released the inventory that confirmation was about to convert, opening an overbooking window and pushing the paying customer into reconciliation.
- **Fix:** transition + HOLD release in one transaction; release only if this writer won the transition. Same rule applied to the reconciliation path.
- **Test:** `keeps HOLDs when cancel or a late failure loses the race to a verified payment, then staff recovery confirms once`.

### P1-C (FIXED) — Attempts stuck in `PAYMENT_VERIFIED` had no recovery path

- **Defect:** a crash/timeout between verification and booking confirmation left the attempt in `PAYMENT_VERIFIED` forever. That status is inside the one-active-checkout partial unique index, so every later checkout for the inquiry failed with `CHECKOUT_IN_PROGRESS`, and the Home tile only counted `RECONCILIATION_REQUIRED`, so staff were never told.
- **Fix:**
  - A 2-minute confirmation lease stored as `paymentStatus = CONFIRMING` (no schema change) so only one confirmer runs at a time; an expired lease can be retried.
  - `confirmProposalCheckoutBooking` reuses a booking that an earlier run already confirmed for this attempt (`findConfirmedBookingForAttempt`) instead of creating another; only the writer that moves the attempt to `CONFIRMED` audits, resolves requests and sends the capture email (`finalizeConfirmedCheckout`).
  - `recoverStuckVerifiedCheckouts` (idempotent, synthetic-environment gated) runs when the customer reopens the proposal.
  - Staff action `retryConfirmProposalCheckout` + "Retry booking confirmation" button in the proposal timeline. Requires `events.confirm` **and** `crm.inquiries.manage` (Administrator, Event Sales); Front Desk and Accounting are denied. Audited (`proposal.checkout_confirm_retried`). Blocked outside the synthetic environment.
  - Home reconciliation tile counts `PAYMENT_VERIFIED` attempts older than 10 minutes (`stuckVerifiedCount`).
  - Never refunds, never re-charges.
- **Tests:** the P1-B test (staff retry confirms exactly once, one booking, one email); `recovers an aged verified payment when the customer reopens the proposal`; cross-tenant test covers retry and Home counts per tenant.

### P1-D (OPEN — blocks code integration into `main` / dark deployment) — No exposure control for the employee proposal workspace

- **Where:** `src/app/app/inquiries/[id]/page.tsx` mounts `ProposalWorkspace` for any user with inquiry permissions; proposal server actions/services check permissions only.
- **Defect:** merging to `main` deploys to Production. Immediately after deploy, Production Administrators and Event Sales could create proposals, add catalog/custom items, configure enhancements, run availability checks and **approve** proposals against real inquiries. Customer delivery, customer access, checkout, payment, HOLDs and booking confirmation **do** fail closed in Production (verified), but the authoring surface does not. That is not a "dark" deployment.
- **Why not fixed in 13H:** the shape of the control is an owner decision (`OWNER-DECISION-REGISTER.md` → D19 "Production employee proposal workspace exposure": global flag vs per-organization setting vs permission). A wrong default either exposes the feature or breaks the existing E2E/production-build runs.
- **Proposed fix (Phase 13I, before merge):** a server-side gate `isProposalWorkspaceEnabled(organizationId, env)` checked in the inquiry page (hide the tab) **and** at the top of every proposal server action/service mutation (reject with a typed error). Default **off** under Production runtime identity unless the organization is explicitly enabled; default on in non-production runtimes. Add unit tests for the gate and a production-build E2E asserting the tab is absent.

### P1-E (OPEN — blocks Production schema migration) — Migration rehearsal not performed; 13B renames unguarded

- 18 `RENAME CONSTRAINT` statements without `IF EXISTS` semantics; Production constraint names and server version not verified; no clean rehearsal from `main` schema (no disposable database available without new infrastructure). Details: `MIGRATION-ACCEPTANCE.md` §4–§6.
- **Needs:** owner authorization for a disposable Neon branch from Production (or a read-only `pg_constraint` check), then rehearsal.

## P2 — Important

| ID | Status | Finding | Evidence / location | Recommendation |
|---|---|---|---|---|
| P2-1 | **FIXED** | Concurrent checkout starts with different idempotency keys returned an unhandled 500 on the losing side | `initiateProposalCheckout` now throws `CHECKOUT_IN_PROGRESS`; test `answers concurrent starts with different idempotency keys without a server error` (3 concurrent starts → 1 attempt, 1 HOLD) | — |
| P2-2 | Open | Revoking or superseding a manifest does not cancel active checkout attempts; HOLDs stay until expiry, and the old link can still reach the synthetic payment page for an already-created attempt. A payment made there lands in `RECONCILIATION_REQUIRED` (never auto-booked, never lost). | `delivery-service.ts` revoke/supersede paths do not touch `proposal_checkout_attempts`; `loadAttemptForToken` | Owner policy (D16); then cancel open attempts + release HOLDs on revoke in the same transaction |
| P2-3 | Open | Proposal checkout overwrites a staff-created `PENDING_PAYMENT` booking for the same inquiry (replaces fields and line items) | `upsertPendingBookingFromProposalCheckout` (`pending-booking-service.ts` ~490–511) | Refuse (`ALREADY_PENDING`) or route to reconciliation when the pending booking was not created by this checkout |
| P2-4 | Open | `RECONCILIATION_REQUIRED` has no staff resolution action (view-only tile + timeline). The new retry covers only `PAYMENT_VERIFIED`. | `checkout-service.ts`, delivery panel | Phase 13I: "attach to booking", "record external refund", "mark resolved" — audited, payments permission |
| P2-5 | Open | HOLD/attempt expiry and stuck-verified recovery are lazy (triggered by customer page views, initiation and staff actions); no background job | `expireStaleCheckoutAttempts`, `recoverStuckVerifiedCheckouts` callers | Operational prerequisite before live checkout: scheduled sweep (not configured in 13H by rule) |
| P2-6 | Open | Production identity includes `NODE_ENV=production`, so synthetic flows cannot run on any production build (local `next start`, Vercel Preview). Safe, but there is no staging-like acceptance environment. | `isProductionRuntimeIdentity` (`customer-presentation.ts` 352) | Owner decision D1; an explicit `MAGICCRM_RUNTIME_IDENTITY=preview` that still refuses `VERCEL_ENV=production` |
| P2-7 | Open | Neon WebSocket drops (`ErrorEvent`) surface as a generic workspace load failure during long server sessions | 13G Neon notes; server logs | Bounded retry for read-only RSC loads, typed "temporarily unavailable" state |
| P2-8 | Open | Employee E2E routing: `employee-admin` matches every employee spec, so 76 role tests report as skipped in other role projects; `!auth.ok`/missing-data skips can mask regressions; `customer-proposals`, `proposal-communications`, `proposal-checkout` projects reuse storage without depending on `setup-auth` | `playwright.config.ts`; `ROLE-COVERAGE-AND-SKIPS.md` | Precise `testMatch` per role, fail on unexpected skip reasons, add `setup-auth` dependency |
| P2-9 | Open | Full browser lifecycle demonstrated for **one** synthetic tenant (`magiccrm-test-center-b`). The second tenant is covered by database-backed integration tests and 13D workspace screenshots, not by a browser checkout run. | `MULTI-TENANT-ACCEPTANCE.md` | Add a second allowlisted DEV tenant fixture to the checkout E2E |
| P2-10 | Open | No Operations-role or Accounting-role browser session exists; their denials are covered only by unit/integration tests | `ROLE-COVERAGE-AND-SKIPS.md` | Provision DEV-only Operations user via existing Clerk ticket framework |
| P2-11 | Open | The responsive/accessibility matrix (375/430/768/1024/1440/1920, keyboard, dialog focus) was not re-executed end to end in 13H; evidence is from 13C–13G screenshots and the existing `employee-responsive-a11y` spec | `FINAL-REPORT.md` accessibility section | Dedicated pass before employee activation |

## P3 — Minor

| ID | Status | Finding | Location |
|---|---|---|---|
| P3-1 | **FIXED** | Move to `CONFIRMED` was not checked; audit and email were sent even if another writer had already confirmed | `finalizeConfirmedCheckout` now returns early when it does not win |
| P3-2 | Open | Two confirmation communications per booking: domain `BOOKING_CONFIRMED` event plus the capture-only checkout email | `confirmPendingBooking` + `sendCheckoutConfirmationEmail` |
| P3-3 | Open | Adding an enhancement bumps the revision version and creates the row in separate statements | `optional-enhancements.ts` ~181–202 |
| P3-4 | Open | A null deposit-percent snapshot falls back to the platform default instead of the organization setting | checkout pricing |
| P3-5 | Open | Per-unit tax multiplied by quantity can drift by a cent versus line-level rounding | checkout pricing/tax |
| P3-6 | Open | Test-only alternative titles carry timestamp suffixes visible in screenshots | E2E fixtures |
| P3-7 | Open | PR [#34](https://github.com/rzounlom/magic-crm/pull/34) targets `main` but its branch contains the 13A commit (`ca7d19e` is an ancestor of `f97e860`), so #34's diff includes 13A documentation | Git ancestry; handled by the merge strategy in the runbook |
| P3-8 | Open | 4 pre-existing lint warnings (not in Phase 13 files) | `pnpm lint` |
| P3-10 | Open | Visual: in the proposal line-item table at ~1024px content width, the "Up"/"Down" reorder buttons are clipped and collide with the Total column (renders as "$12 Up Dow$12") | `docs/design/phase-13h-screenshots/reused-13d-08-approval.png`; line-item row layout in `ui/proposal-workspace` |
| P3-9 | Open | Customer checkout page `/proposal/:token/checkout/:attemptId` lacks the `Referrer-Policy` and `X-Robots-Tag` HTTP headers (it does send `no-store` and noindex/no-referrer meta tags). Defense in depth only. | `next.config.ts` `source: "/proposal/:token"` → use `/proposal/:path*` |

## Not defects (checked and clean)

- Double booking: per-inquiry partial unique index, inquiry row lock, location lock inside resource assignment, and the reservation exclusion constraint.
- Repricing at checkout: money comes from the frozen manifest + approval snapshot and is reconciled three ways; browser totals are ignored.
- Token handling: 32 random bytes, SHA-256 hash only persisted, Production fails closed before any read.
- Custom items: `crm.proposals.custom_items.manage` is separate from price override; duplication preserves frozen custom items without granting create rights (integration test).
- Payment signatures: HMAC-SHA256, constant-time compare, schema-validated payloads, minimum secret length, Production refusal, only `synthetic` provider accepted.
