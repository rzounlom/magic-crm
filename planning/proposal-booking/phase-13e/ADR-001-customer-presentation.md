# ADR-001 — Customer proposal presentation (Phase 13E)

**Status:** Accepted  
**Date:** 2026-12-01  
**Branch:** `phase-13e-customer-proposal-experience` (stacks on Phase 13D)

## Context

Phases 13B–13D established multi-alternative proposals, authoritative money, itineraries, and internal approval snapshots. Employees already have a single-option internal customer preview. Phase 13E needs a branded multi-alternative customer experience that:

- Renders only allowlisted customer-facing fields
- Shares presentation with the employee preview
- Does not activate delivery, tokens, booking, HOLD, or payment
- Reuses public customer chrome patterns without inventing a second pricing/booking engine

## Decision

1. **Customer-safe contract** lives in `src/modules/proposals/customer-contract.ts`. Presentation never serializes raw Prisma rows or `approvalSnapshot` wholesale; mappers project allowlisted fields only.
2. **Delivery manifesto** is an additive TypeScript contract (`ProposalDeliveryManifest`) identifying exact approved revision ids for a future send. No Production send; no public tokens issued in 13E.
3. **Shared UI** under `src/components/layout/proposal/customer/` powers:
   - Internal draft preview (employee dialog)
   - Internal approved preview (same components, different banner)
   - Synthetic / employee-gated full-page customer experience (public shell chrome, no CRM nav)
4. **Access for 13E acceptance:** employee-authenticated full-page preview plus an optional synthetic route that is **fail-closed in Production** (`NODE_ENV`/`VERCEL_ENV` production → `notFound()`). Real customer token binding remains Phase 13F (extend hashed `Conversation.publicToken` — do not invent a second token system).
5. **Optional enhancements & requests:** presentation contracts + clearly non-operational UI. No second catalog; no customer ad-hoc lines; no mutation of approved revisions; no email.
6. **Future confirm & pay:** disabled preview control + documented contract only.

## Consequences

- Visual parity between internal preview and synthetic customer page is enforced by shared components.
- Existing `/plan/[token]` EventPlan flow is unchanged; proposal delivery does not bypass `canDeliver: false`.
- 13F will bind manifests to secure tokens and `CommunicationEvent` kinds without rewriting the presentation layer.
