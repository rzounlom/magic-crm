# ADR-001 — Proposal delivery, customer communication & revision management (Phase 13F)

**Status:** Accepted  
**Date:** 2026-12-01  
**Branch:** `phase-13f-proposal-delivery-comms` (stacks on Phase 13E)

## Context

Phases 13B–13E delivered multi-alternative proposals, ops foundation, and a customer-safe presentation contract. External delivery, secure customer access, customer requests, and revision supersession remain open. Existing MagicCRM already has `CommunicationEvent`, email provider modes (`none`/`console`/`resend`), inquiry acknowledgment claim-before-send, and hashed public conversation tokens for `/plan/[token]`.

## Decisions

1. **Reuse the communication engine.** Proposal outbound mail uses `CommunicationEvent` + `createEmailProvider()`. No second email engine. New kinds: `PROPOSAL_DELIVERY`, `PROPOSAL_CUSTOMER_REQUEST`, `PROPOSAL_EMPLOYEE_RESPONSE`, `PROPOSAL_INBOUND_REPLY`.
2. **Persist delivery manifests.** Additive `ProposalDeliveryManifest` binds exact approved revision ids, recipient, subject, introduction, branding/policy snapshots, and customer-safe experience snapshot at issue time. Opening a customer link never resolves “latest draft.”
3. **Reuse token cryptography; bind access to the manifest.** Use `createPublicConversationToken` / `hashPublicConversationToken`. Store `accessTokenHash` on the manifest (not a second hashing scheme). Avoid colliding with EventPlan `/plan/[token]` Conversation rows.
4. **Synthetic transport is explicit.** Mode `capture` (and existing `console`/`none`) never call Resend. Production identity + missing synthetic scope fail closed even if `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1`. Live Resend remains unavailable for proposal delivery in 13F (`canDeliver` stays gated by pricing policy + environment).
5. **Delivery eligibility ≠ internal approval.** Centralized `evaluateProposalDeliveryEligibility` mirrors WP quote delivery philosophy (`tenant_live` + ready) without routing through `approveAndSendWpStaffQuote`. Generations-equivalent `approved_plugin_baseline` keeps `canDeliver: false`.
6. **Customer requests do not mutate approved content.** Persist `ProposalCustomerRequest` rows; employees create new draft revisions, re-approve, and issue a replacement manifest. Successful replacement supersedes prior access; failed replacement leaves prior access intact.
7. **Supersession policy.** Draft edits never change issued content. Preparing a replacement does not revoke the prior manifest. Successful synthetic issue of a replacement marks the prior manifest `SUPERSEDED` and revokes its access token. Explicit revoke sets `REVOKED`. Historical employee views remain available; customer booking acceptance stays deferred (13G).
8. **Inbound Reply-To foundation only.** Extend `OutboundEmailMessage` with optional `replyTo`. Accept synthetic signed inbound payloads correlated by manifest id + provider message id. No live DNS, webhooks, or Resend inbound activation.
9. **Permissions.** Preparing/previewing requires `crm.inquiries.manage`. Synthetic issue additionally requires `communications.send`. Viewing history uses `communications.view` (or inquiry view). Front Desk remains excluded by existing defaults. No Production role assignment changes.
10. **Quote E2E isolation.** Quote-admin uses a dedicated synthetic inquiry fixture and deterministic unit-cent reset/wait; shared WP inquiry remains for other suites.

## Consequences

- Migration `20261201200000_proposal_delivery_comms` is additive and ordered after 13B/13D proposal migrations.
- Customer route `/proposal/[token]` serves issued manifests only; synthetic employee routes stay fail-closed in Production.
- Phase 13G checkout must bind to issued manifest + selected revision ids from the experience snapshot.
