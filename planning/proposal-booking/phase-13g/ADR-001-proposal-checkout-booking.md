# ADR-001 — Proposal checkout, optional enhancements, booking & deposit (Phase 13G)

**Status:** Accepted  
**Date:** 2026-12-01  
**Branch:** `phase-13g-proposal-checkout-booking` (stacks on Phase 13F)

## Context

Phases 13B–13F delivered multi-alternative proposals, immutable issued manifests, synthetic customer access, and communication history. MagicCRM already has a single booking confirmation engine (`confirmPendingBooking`), resource HOLDs/`BOOKED` reservations, operating-hours guards, and deposit math (`depositRequiredCents`). There is no payment ledger yet — only `depositPaidCents` and external attestation fields. Optional enhancements exist only as empty customer-contract stubs.

## Decisions

1. **Single booking engine.** Proposal checkout creates/updates a pending `Booking` from the **issued revision + customer enhancement selections**, then confirms exclusively via `confirmPendingBooking`. No second allocator.

2. **Checkout attempt model (additive).** Persist `ProposalCheckoutAttempt` for lifecycle states (INITIATED → VALIDATED → RESERVED → PAYMENT_PENDING → PAYMENT_VERIFIED → CONFIRMED | FAILED | CANCELED | EXPIRED | RECONCILIATION_REQUIRED). Bind manifest, revision, financial snapshot, reservation ids, payment session id, booking id, and idempotency key.

3. **Temporary HOLD during payment.** Unlike public EventPlan “Book Now” (no HOLD), proposal checkout places a time-limited `ResourceReservation` HOLD for the selected alternative + enhancements **after** availability revalidation and **before** creating a payment session. Synthetic HOLD TTL is explicitly configurable for tests; Production duration is an owner decision (fail-closed — no Production activation). Confirmed bookings convert HOLD→BOOKED via existing confirm path.

4. **Provider-neutral payments.** Introduce `PaymentProvider` with a `SyntheticPaymentProvider` only. Sessions and signed synthetic webhook events verify amount/currency/tenant/session. Browser redirects are never proof of payment. No Stripe/Square/Clover activation.

5. **Optional enhancements.** Additive `ProposalOptionalEnhancement` (or revision-scoped rows) reference existing catalog products only. Included in approval snapshot and issued `experienceSnapshot`. Customer selections live on the checkout attempt — never mutate issued revisions.

6. **Issued price integrity.** Checkout totals = frozen issued base + authorized enhancement unit prices from the issued snapshot. Current catalog may invalidate eligibility but must not silently reprice. Blocked pricing policies (`approved_plugin_baseline`) cannot complete checkout.

7. **Synthetic environment.** Same fail-closed gates as 13F: non-production runtime identity, synthetic feature flags, allowlisted org ids, capture email, synthetic payment. `NODE_ENV=production` continues to block synthetic checkout. Customer token resolution remains production-invalid in 13G (synthetic-only).

8. **Partial failure.** Payment verified + booking fail → `RECONCILIATION_REQUIRED` with preserved payment; no automatic refund; employee attention tile. Communication failure after confirm does not reverse the booking.

9. **Permissions.** Enhancement config: `crm.inquiries.manage` (+ price override permission for overrides). Customer checkout: token-scoped only. Booking confirm for synthetic path: system/service path after verified payment (not employee attestation). Employee reconciliation: existing booking/payment view permissions — no new Production role assignments.

## Consequences

- Migration after `20261201200000_proposal_delivery_comms`.
- Bookings/Master Schedule show proposal-sourced bookings without a parallel UI.
- Live payment, live email, Production HOLDs/bookings remain prohibited.
