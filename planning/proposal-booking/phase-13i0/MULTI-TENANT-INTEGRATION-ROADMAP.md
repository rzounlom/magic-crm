# Phase 13I-0 — Multi-tenant integration roadmap (Stripe, Resend, onboarding)

**Date:** 2026-12-02
**Status:** **PROPOSED, NOT APPROVED.** Nothing in this document is implemented, configured or authorized. It is input to owner decisions D2–D18 (`../phase-13h/OWNER-DECISION-REGISTER.md`).

**Sources.** The Phase 13I-0 brief §23–24 calls for Stripe, Resend and onboarding requirements. The brief text itself is not stored in this repository. These requirements are derived from that instruction and from:

- `planning/architecture/MAGICCRM_SAAS_ARCHITECTURE.md` §8 (tenant-owned connections), §9 (Stripe SaaS direction), §16 (onboarding steps) and §19 (SaaS acceptance tests);
- `planning/architecture/communications.md`;
- the 13H owner decision register.

The owner should check the section mapping against the brief.

## 0. Principles (binding, from the architecture rules)

- Every integration resolves **per organization**. There is no global Stripe account, no global sender identity, and no tenant-specific branch in code. Generations is tenant #1, not a default.
- MagicCRM owns the engines (payment provider contract, email provider contract, capability resolver). Organizations own their configuration: connected accounts, sending identities, terms and capability rows.
- Secrets are referenced, not stored in plaintext. Raw secrets are never shown after creation.
- Activation is per tenant, default off, server-enforced through `organization_capability_settings`. Production force-offs are lifted only by a reviewed code change per capability.

## 1. Stripe (live checkout and payment) — proposed requirements

### 1.1 What exists today

- `src/server/payments/payment-provider.ts` defines a provider-neutral `PaymentProvider` contract. Only a **synthetic** HMAC-signed provider exists, and it refuses Production runtime.
- The checkout service trusts only signature-verified events, and is durable against races (P1-A/B/C, 13H).
- `livePayment` is hard-off in the capability resolver. There is no Stripe SDK dependency, no webhook route, and no `IntegrationConnection` / `PaymentAccount` model.

### 1.2 Requirements

| ID | Requirement | Ties to |
|---|---|---|
| S1 | **Stripe Connect** with tenant-connected accounts (Standard or Express). Funds, disputes and refunds belong to the venue. The platform holds no merchant liability | D2, D3 |
| S2 | New tenant-scoped model (for example `PaymentAccount` / `IntegrationConnection`) with `organizationId`, `provider`, `externalAccountId` (`acct_…`), `status` (`PENDING` / `RESTRICTED` / `ENABLED` / `DISABLED`), `chargesEnabled`, `payoutsEnabled`, `lastVerifiedAt`. **No secret per tenant.** The platform key stays in platform secrets; the connected account id is the tenant reference | Arch §8–9 |
| S3 | `StripePaymentProvider` implementing the existing `PaymentProvider` contract. Every call passes the tenant's `stripeAccount` resolved from S2 for the checkout attempt's `organizationId`, never from request input | Arch §9 |
| S4 | Checkout Sessions or PaymentIntents with an idempotency key = checkout attempt id. Amount and currency are computed server-side from the approved revision snapshot. Metadata: `organizationId`, `checkoutAttemptId` | 13G design |
| S5 | **Webhook route** (`/api/webhooks/stripe`): verify the signature with the platform Connect webhook secret, resolve the tenant from `event.account` → S2 → `organizationId`, and cross-check it against the attempt's organization. Persist the event id for dedupe. Return 2xx only after commit | D10; SaaS test #11 |
| S6 | Background expiry of HOLDs and abandoned attempts (cron or queue), with tenant context preserved | P2-5; SaaS test #12 |
| S7 | Reconciliation UI and actions for `RECONCILIATION_REQUIRED` and late payments; "record external refund" (audited). No automatic refunds | P2-4, D15, D16, D22 |
| S8 | Tenant-authored, versioned cancellation, deposit and forfeiture terms, acknowledged before payment. MagicCRM provides no default legal text | D14, D17 |
| S9 | Per-tenant settings: deposit %, full-payment allowed, HOLD minutes (default 15). These replace today's synthetic env allowlists | D12, D13 |
| S10 | Lift the Production force-off for `customerCheckout` / `livePayment` only for tenants whose S2 status is `ENABLED` **and** whose capability row is on. This is a code change with its own review | D4 |
| S11 | Tests: tenant A's webhook can never confirm tenant B's attempt; forged `account` header; replayed event; amount tampering; connected account disabled mid-checkout | SaaS tests #10, #11 |

## 2. Resend (live outbound proposal email) — proposed requirements

### 2.1 What exists today

- `src/server/communications/email-provider.ts` supports the modes `none` (default), `console`, `capture` and `resend`.
- The Resend sender is a **single global** `EMAIL_FROM` with `RESEND_API_KEY`. That is not tenant-scoped.
- Proposal delivery is capture-only and force-off under Production identity. Inquiry acknowledgment already uses `CommunicationEvent` with atomic idempotency.

### 2.2 Requirements

| ID | Requirement | Ties to |
|---|---|---|
| E1 | **Per-tenant sending identity**: a tenant-scoped record (`organizationId`, `fromName`, `fromAddress`, `domain`, `resendDomainId`, `verificationStatus`, `replyToMode`). Senders are resolved by `organizationId`, never from a global `EMAIL_FROM` | Arch §8, onboarding step 6 |
| E2 | Default: a platform subdomain per tenant (for example `<tenant>.mail.<platform-domain>`), verified by the platform. Optional: a tenant-owned domain verified through Resend Domains (SPF/DKIM records shown to the tenant admin) | D7, D9 |
| E3 | Reply-To: platform subdomain with per-manifest plus-addressing for inbound routing. The tenant's real inbox is the forward target | D7, D8 |
| E4 | Outbox with retry and backoff. A `CommunicationEvent` row is claimed before send (existing pattern), and the provider message id is stored. No send in the request path for bulk | 13F/13H |
| E5 | Bounce and complaint webhooks (Resend → signed route), resolved to the tenant through the message id → `CommunicationEvent.organizationId`. Suppress future sends to hard-bounced addresses per tenant | SaaS test #5 |
| E6 | Template content comes from tenant configuration (business name, branding, signature). No Generations copy in code | Arch §17 |
| E7 | Lift the Production force-off for `customerProposalDelivery` only for tenants with a verified E1 identity **and** a capability row on | D5 |
| E8 | Generations-specific gate: no live proposal email until pricing is promoted to `tenant_live` with revalidation evidence | D25 |
| E9 | Tests: tenant A cannot send as tenant B's identity; webhook events cannot mutate another tenant's events; sending is blocked when the identity is unverified | SaaS tests #5, #10 |

## 3. Tenant onboarding for proposals and checkout — proposed requirements

These extend the architecture §16 onboarding steps. Each item is a tenant-admin-visible checklist entry. Activation is blocked until the required entries are complete.

| Step | Requirement | Gates capability |
|---|---|---|
| O1 Catalog and inventory | At least one bookable product with resource requirements, and operating hours configured | `employeeProposalWorkspace` (soft) |
| O2 Pricing verified | Pricing source `tenant_live` with verification evidence (never `approved_plugin_baseline`) | `customerProposalDelivery` |
| O3 Team and roles | Security groups assigned; a named reconciliation owner (D22) | `customerCheckout` |
| O4 Email identity | E1 verified (platform subdomain or own domain) | `customerProposalDelivery` |
| O5 Payments | Stripe Connect onboarding complete: S2 `chargesEnabled` and `payoutsEnabled` | `livePayment` |
| O6 Terms | Versioned cancellation, deposit and refund terms published (S8) | `customerCheckout` |
| O7 Settings | Deposit %, full-payment option, HOLD minutes, link expiry (D11) | `customerCheckout` |
| O8 Test run | A test inquiry → proposal → synthetic checkout in the tenant's own sandbox mode, recorded | All |
| O9 Activation | Platform-admin-only, audited write of the capability row, one capability at a time, in order: workspace → delivery/access → checkout → live payment | All |

Who may write capability rows: platform administrators only, through an audited script or admin action (13H.1 FEATURE-EXPOSURE-ARCHITECTURE §8). Tenant admins can see their checklist but cannot self-activate.

## 4. Proposed phase sequencing (not approved)

| Phase (proposed) | Scope | Prerequisite |
|---|---|---|
| 13I-1 | Execute the dark deployment per runbook | Owner authorization; Production preflight SAFE; backup verified |
| 14A | `IntegrationConnection` / `PaymentAccount` / `SendingIdentity` models; onboarding checklist read model; audited capability activation script | 13I-1 |
| 14B | Per-tenant Resend identity, outbox, bounce webhooks (E1–E6, E9) | 14A; D5–D9 |
| 14C | Stripe Connect onboarding, provider adapter, webhook, expiry job, reconciliation (S1–S9, S11) | 14A; D2–D4, D10, D12–D17, D22 |
| 14D | Per-capability Production force-off lifts (E7, S10), first tenant pilot | 14B/14C; SaaS acceptance tests #1–#13 green |

## 5. Explicitly out of scope until approved

Choosing Stripe over other providers (D2 is a recommendation only); any Stripe or Resend account creation; DNS changes; any Production env var; any capability row; any change to the Production force-off list.
