# Phase 13H — Transaction failure matrix

**Date:** 2026-12-01  
**Code:** `src/server/services/proposal/checkout-service.ts` (13G + 13H remediation), `src/server/payments/payment-provider.ts`, `src/server/services/pending-booking-service.ts`.  
**Environment:** synthetic only — `SyntheticPaymentProvider` (HMAC-signed events), capture email transport, allow-listed DEV/TEST organizations, non-production runtime. No live provider, no refunds, no re-charges.

## State model

Checkout attempt: `INITIATED → VALIDATED → RESERVED → PAYMENT_PENDING → PAYMENT_VERIFIED → CONFIRMED`, terminal alternatives `FAILED | CANCELED | EXPIRED | RECONCILIATION_REQUIRED`. Every transition is a guarded `updateMany` on the expected source states, so concurrent writers cannot double-apply. `paymentStatus = CONFIRMING` is a 2-minute confirmation lease (13H).

Durable evidence:

- **Payment event ledger** `proposal_payment_events` — unique `(organizationId, providerEventId)`; `processedAt` marks full application.
- **Attempt verified fields** — `verifiedPaymentAmountCents`, `verifiedPaymentCurrency`, `verifiedPaymentAt`, `providerEventId`, written in the **same transaction** as the event row for a matching SUCCESS (13H P1-A).
- **Booking** — created/confirmed only through `upsertPendingBookingFromProposalCheckout` + existing `confirmPendingBooking`.

Evidence keys: **U** unit (`tests/unit/proposal/checkout.test.ts`), **I** integration on TEST (`tests/integration/proposal/proposal-checkout.test.ts`), **E** browser E2E (`tests/e2e/proposal-checkout.acceptance.spec.ts`), **S** screenshot, **R** code reading only.

## Matrix

| # | Failure point | Checkout | Reservation (HOLD) | Payment | Booking | Customer sees | Employee sees | Recovery | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Checkout creation fails (environment ineligible, Production, out-of-scope org, missing secret) | none created | none | none | none | "Checkout unavailable" panel | delivery panel unchanged | none needed | U, E (:3000 blocked path), S |
| 2 | Financial validation fails (totals do not reconcile, mixed currency, `approved_plugin_baseline`, incomplete pricing, inactive enhancement product) | not created / `FAILED` | none | none | none | ineligible message, no pay button | timeline row with failure code | employee fixes proposal → new revision → redeliver | U |
| 3 | Availability / operating-hours validation fails at reserve | `FAILED` | none placed | none | none | slot no longer available; use request form | timeline row | customer modification request | I ("only one of two concurrent checkouts hold the last lane") |
| 4 | Reservation creation fails (lane taken concurrently) | loser `FAILED`, winner `RESERVED` | exactly one HOLD | none | none | loser: unavailable | timeline | — | I (concurrency) |
| 5 | Concurrent starts with different idempotency keys | one active; others get `CHECKOUT_IN_PROGRESS` (13H; was HTTP 500) | one HOLD | none | none | "checkout already in progress" | — | — | I (3 concurrent starts) |
| 6 | Payment session creation fails | `FAILED` | released (writer won transition) | none | none | retry link | timeline | customer retries | U (non-positive amount), R |
| 7 | Payment fails (FAILURE event) | `FAILED` | released | event recorded | none | "Checkout did not complete", back-to-proposal link | timeline | customer retries | I, E (DB: 0 active HOLDs after failure), S 11 |
| 8 | Payment canceled by customer | `CANCELED` | released | — | none | "Checkout canceled" | timeline | retry | S 12, I |
| 9 | Payment session / HOLD expires | `EXPIRED` (lazy, on next read/initiate) | released | — | none | "Reservation expired" | timeline | new checkout | I ("expires stale holds…") |
| 10 | Payment succeeds but persistence of the apply step fails (crash between event insert and attempt update) | **13G:** stuck `PAYMENT_PENDING`, later `EXPIRED`; **13H:** event + `PAYMENT_VERIFIED` committed atomically; redelivery re-applies unprocessed rows | **13H:** kept | verified, durable | confirmed on redelivery (one) | confirmed | timeline | provider redelivery or staff retry | I (P1-A, two tests) |
| 11 | Payment succeeds but booking confirmation fails (slot lost, booking engine error) | `RECONCILIATION_REQUIRED` | released or converted as applicable | verified evidence kept | none | "Payment received — the venue will confirm" (no confirmed-booking claim) | Home "Checkout reconciliation" tile + timeline | manual (no staff action yet — P2-4); never auto-refunded | I ("keeps a verified payment in reconciliation when the slot is lost") |
| 12 | Process crashes after `PAYMENT_VERIFIED`, before booking | **13G:** stuck forever, blocks new checkouts; **13H:** recovered | kept (P1-B) | verified | one booking after recovery | "Payment received — finishing your booking", then "Your event is booked" after recovery | Home tile counts `stuckVerifiedCount` after 10 min; "Retry booking confirmation" button | `recoverStuckVerifiedCheckouts` on customer reopen; `retryConfirmProposalCheckout` (Admin/Event Sales) | I (P1-C, two tests) |
| 13 | Booking succeeds but response is lost (client never sees result) | `CONFIRMED` | `BOOKED` | verified | one | on refresh: confirmed page | booking visible | none — idempotent reads | I (repeat confirm reuses booking), R |
| 14 | Booking succeeds but attempt not marked `CONFIRMED` (crash after `confirmPendingBooking`) | **13H:** next run finds the attempt's own confirmed booking and finalizes; never books twice | `BOOKED` | verified | one | confirmed after recovery | — | retry/recovery | I (P1-A crash test), R (`findConfirmedBookingForAttempt`) |
| 15 | Booking succeeds but confirmation email capture fails | `CONFIRMED` (booking not rolled back) | `BOOKED` | verified | one | confirmed | audit `proposal.checkout_confirmation_email_failed` | resend later (manual) | R |
| 16 | Payment success arrives late (after attempt `EXPIRED`) and inventory still free | `CONFIRMED` | re-allocated | verified | one | confirmed | timeline | — | I ("…still confirms an out-of-order success when inventory is free") |
| 17 | Late success after expiry when inventory is gone | `RECONCILIATION_REQUIRED` | none | verified kept | none | "Payment received — the venue will confirm" | Home tile | manual | I |
| 18 | Payment failure/cancel/expire arrives **after** success | stays `PAYMENT_VERIFIED`/`CONFIRMED` | **kept** (13H; 13G released it) | success preserved | unaffected | confirmed | — | — | I (P1-B), I ("late failure after confirm") |
| 19 | Duplicate success events (same provider event id), sequential or concurrent | applied once | — | one ledger row | one booking | confirmed | — | — | I (duplicate), unique index |
| 20 | Second distinct success for the same acceptance context (different event id, attempt already confirmed or replaced) | `RECONCILIATION_REQUIRED` (`DUPLICATE_PAYMENT`) for the extra payment | — | both kept | still one | — | Home tile | manual refund decision (never automatic) | R (`markReconciliation … DUPLICATE_PAYMENT`) — **no dedicated test (gap)** |
| 21 | Amount or currency mismatch | `RECONCILIATION_REQUIRED` (`AMOUNT_MISMATCH`) | kept until resolved | event kept | none | "Payment received — the venue will confirm" | Home tile | manual | R (line ~1399) — **no dedicated test (gap)** |
| 22 | Unsigned / tampered / malformed / cross-tenant / unknown-session event | unchanged | unchanged | rejected, not stored | none | — | — | — | U, I |
| 23 | Browser attempts to spoof success (redirect params, posting totals) | unchanged | unchanged | status set only by verified signed event processed server-side | none | — | — | — | U, R (actions accept ids/quantities/option only) |
| 24 | Manifest revoked **before** payment, new checkout attempted | blocked (`ISSUED` required) | none | none | none | link invalid | — | — | I ("blocks checkout after revocation") |
| 25 | Manifest revoked/superseded while a checkout is already `PAYMENT_PENDING` | attempt continues until expiry (P2-2) | HOLD kept until expiry | a payment made now lands in `RECONCILIATION_REQUIRED`, never auto-booked | none | "Payment received — the venue will confirm" | Home tile | policy decision D16 | I ("…while preserving late payments") — test tolerates either outcome; policy open |
| 26 | Recovery repeated (retry clicked twice, recovery + retry concurrently) | lease serializes; second run reuses booking or no-ops | — | — | one | — | one audit, one email | — | I (P1-B/P1-C tests assert one booking, one email) |
| 27 | Customer opens an older proposal tab after supersession | old link fails closed (superseded page) | — | — | — | "This proposal has been updated" | — | use newest link | U (delivery-service), 13F S 17 |
| 28 | Customer starts checkout on two alternatives (two tabs) | second start returns the active attempt or `CHECKOUT_IN_PROGRESS`; never two active | one HOLD | — | — | in-progress message | — | — | I (concurrent starts), partial unique index |

## Durability of verified payment evidence

| Threat | Survives? | Why |
|---|---|---|
| Transaction rollback | Yes | Event row + verified fields commit together; a rollback discards both and the provider redelivers (P1-A) |
| Process restart | Yes | All state is in Postgres; no in-memory queue |
| Duplicate provider events | Yes | Unique provider event id; unprocessed rows re-applied |
| Lost HTTP response | Yes | Ledger + guarded transitions are idempotent |
| Reservation expiry | Yes | Verified attempt is never expired; late success routes to booking or reconciliation |
| Revocation / supersession | Yes | Payment preserved in `RECONCILIATION_REQUIRED` |

**Residual risk (documented, not a defect in synthetic mode):** with a real provider, evidence durability also depends on webhook acknowledgment semantics (respond 2xx only after commit). The synthetic page calls the verifier server-side; no webhook route exists yet.

## Gaps to close in 13I

1. Dedicated integration tests for rows 20 (second distinct success) and 21 (amount/currency mismatch).
2. Supersession (not only revocation) during `PAYMENT_PENDING`.
3. Background expiry/recovery sweep (P2-5).
4. Staff actions for `RECONCILIATION_REQUIRED` (P2-4).
