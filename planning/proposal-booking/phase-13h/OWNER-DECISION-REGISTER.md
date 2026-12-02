# Phase 13H — Owner decision register

**Date:** 2026-12-01  
Recommendations below are **not approved policy**. Nothing here has been configured or activated.

Blocking columns: **Code** = merge/dark deploy to Production; **Emp** = employee proposal workspace exposure in Production; **Deliv** = live customer proposal delivery; **Chk** = live customer checkout.

| ID | Decision | Current behavior | Options | Recommended default | Reasoning / risks | Code | Emp | Deliv | Chk |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Synthetic flows on production builds / previews | Any of `NODE_ENV=production`, `VERCEL_ENV=production`, `MAGICCRM_RUNTIME_IDENTITY=production` blocks every synthetic flow | (a) keep; (b) explicit `MAGICCRM_RUNTIME_IDENTITY=preview` that still refuses `VERCEL_ENV=production`; (c) allow previews by flag | (a) until a dedicated staging DB exists, then (b) | (c) risks Preview hitting shared data; (a) means no production-build synthetic acceptance | No | No | No | No |
| D2 | Payment provider | Synthetic only; `PaymentProvider` contract | Stripe, Square, Clover, other | Stripe (Connect) — best webhook/idempotency tooling | Provider choice drives merchant model and webhook design | No | No | No | **Yes** |
| D3 | Merchant-account architecture | None | Platform account; tenant-connected accounts | Tenant-connected (Connect Standard/Express) | Multi-tenant SaaS: funds and disputes belong to the venue; platform account creates liability | No | No | No | **Yes** |
| D4 | Live payment eligibility criteria | Synthetic allowlist only | Per-tenant flag after onboarding checklist | Per-tenant flag, off by default, enabled after provider onboarding + policy terms + reconciliation owner named | Avoid global switch | No | No | No | **Yes** |
| D5 | Live proposal delivery eligibility | Synthetic capture only; Generations `canDeliver: false` | Per-tenant flag gated on pricing policy | Per-tenant, requires `tenant_live` pricing **or** explicit owner override; never automatic | Generations pricing revalidation still `pending` | No | No | **Yes** | Yes |
| D6 | Event Sales live send authorization | Event Sales holds `communications.send` and can synthetic-send | Allow; Admin-only; Admin approval then Event Sales send | Allow after internal approval (current model) | Matches existing quote flow | No | No | **Yes** | No |
| D7 | Reply-To domain | `MAGICCRM_PROPOSAL_REPLY_TO_DOMAIN` unset in prod | Platform subdomain; tenant domain | Platform subdomain with plus-addressing per manifest | Tenant DNS adds onboarding friction | No | No | **Yes** | No |
| D8 | Inbound email provider | Signed foundation, no route | Postmark, SendGrid, SES | Same vendor as outbound | Fewer secrets, one webhook model | No | No | No (inbound is optional for delivery) | No |
| D9 | DNS (SPF/DKIM/DMARC, inbound MX) | None | — | Configure on platform subdomain only after D7/D8 | — | No | No | **Yes** | No |
| D10 | Webhook configuration | No HTTP webhook route exists | — | Authenticated route calling the existing verifier; 2xx only after commit | Required for live payment durability | No | No | No | **Yes** |
| D11 | Proposal link expiry | Manifest expiry supported; default per 13F | 14 / 30 / 60 days; until event date | 30 days or event date, whichever first | Long-lived links increase exposure | No | No | **Yes** | Yes |
| D12 | Temporary reservation (HOLD) duration | 15 min default, max 120 (`MAGICCRM_SYNTHETIC_CHECKOUT_HOLD_MINUTES`) | 10–30 min | 15 min, no extension | Long HOLDs block staff bookings | No | No | No | **Yes** |
| D13 | Full-payment availability | Config allowlist per org | Per-tenant setting | Tenant setting, default off | — | No | No | No | **Yes** |
| D14 | Cancellation policy | Synthetic placeholder terms only | Tenant-authored, versioned | Tenant-authored versioned terms shown and acknowledged before payment | Must not be invented by MagicCRM | No | No | No | **Yes** |
| D15 | Refund policy | No refunds executed; reconciliation only | Manual via provider dashboard; in-app audited action | Manual in provider + in-app "record external refund" (audited) | No automatic refunds | No | No | No | **Yes** |
| D16 | In-progress checkout after revocation/supersession; late-payment reconciliation | Active attempt continues to expiry; any payment after revoke → `RECONCILIATION_REQUIRED` (P2-2) | Cancel attempts + release HOLDs on revoke; let them finish | Cancel on revoke/supersede; late payments stay in reconciliation; staff contact within SLA | Prevents paying for a withdrawn offer | No | No | Yes | **Yes** |
| D17 | Deposit forfeiture | Not modeled | Tenant terms | Tenant terms only | Legal exposure | No | No | No | **Yes** |
| D18 | Remaining-balance due dates / collection | Remaining balance displayed; no collection | Due N days before event; at event | Tenant setting; collection deferred to a later phase | — | No | No | No | Yes (for full operation) |
| D19 | Production employee proposal workspace exposure | **Visible to every user with inquiry permissions as soon as code deploys** (P1-D) | Global env flag; per-organization setting; dedicated permission | Per-organization setting checked server-side (page + every mutation), default off in Production | Needed for a true dark deploy; also keeps Generations staff on legacy quotes until trained | **Yes** | **Yes** | Yes | Yes |
| D20 | Customer request limits | Rate limit per manifest (13F defaults) | Keep; tighten | Keep; review after live data | — | No | No | Yes | No |
| D21 | Legacy quote vs new proposal transition | Both exist on the inquiry page; no migration of historical quotes | Run in parallel per tenant; hard switch | Per-tenant switch (ties to D19); legacy stays for historical inquiries; no automatic migration | Two pricing surfaces on one inquiry confuse staff | No | **Yes** | Yes | Yes |
| D22 | Reconciliation ownership and retry permission | Retry needs `events.confirm` + `crm.inquiries.manage` (Admin, Event Sales); tile visible with `payments.view` or `crm.inquiries.view` | Add `payments.view` requirement (Admin only); keep | Keep, and name an owner role + SLA per tenant | Admin-only retry slows recovery | No | No | No | **Yes** |
| D23 | Migration rehearsal infrastructure | None authorized | Neon branch from Production snapshot; restored backup in isolated project | Short-lived Neon branch in an isolated project, deleted after rehearsal | Needed to clear P1-E; may incur cost | **Yes** (schema) | — | — | — |
| D24 | Auto-resolve scope on booking | OPEN requests resolved on confirmed booking; RESPONDED left for staff | Also resolve RESPONDED | Keep current | Staff may still owe follow-up | No | No | No | No |
| D25 | Generations pricing promotion to `tenant_live` | `approved_plugin_baseline`, revalidation pending | — | Do not promote until live price revalidation evidence exists | Brief prohibits silent reconciliation | No | No | **Yes** (for Generations) | **Yes** (for Generations) |

## Decisions that block **code deployment** itself

Only **D19** (exposure control) and **D23** (migration rehearsal). Everything else blocks later activation stages, not the dark deploy.
