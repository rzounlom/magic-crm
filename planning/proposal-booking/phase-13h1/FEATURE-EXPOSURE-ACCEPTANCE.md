# Phase 13H.1 — Feature exposure acceptance (P1-D)

**Date:** 2026-12-01
**Design:** `FEATURE-EXPOSURE-ARCHITECTURE.md`
**Environments:**
- Unit tests run in-process.
- Integration tests run on TEST (`ep-sparkling-bird-avsqbixx`).
- Browser tests run on DEV (`ep-bold-art-avjy5nt4`) against two local servers:
  - :3000 is `next start`, a production build. It has Production runtime identity, no capability rows and no overrides, so everything is dark.
  - :3001 is `next dev` with synthetic flags. `MAGICCRM_CAPABILITY_OVERRIDES` is scoped to `magiccrm-test-center-b` (`huqlb9wiygqegwo8fy53f8dw`) only.

Legend for evidence: **U** = unit, **I** = integration (TEST, real Postgres), **E** = browser E2E, **S** = screenshot, **R** = code inspection.

## 1. Capability definitions and enforcement points

| Capability (column) | Gates | Enforced in |
|---|---|---|
| `employeeProposalWorkspace` | Proposals tab and panel; set creation; alternative create/duplicate; line items (catalog, custom, override); reorder; itinerary; optional enhancements; availability check; approval readiness and approval; internal preview (`/proposal-preview/[inquiryId]`); communications list; delivery panel; revoke; draft-from-issued; employee responses to customer requests; Home "open proposal requests" attention | `requireProposalWorkspace` in `proposal-service`, `approval`, `availability`, `itinerary`, `optional-enhancements`, `customer-presentation`, `delivery-service`, `delivery-eligibility`, `employee-response-service`. `summarizeOpenProposalRequests` returns `null`. The inquiry page omits the tab (`canManage && proposalWorkspaceEnabled`) |
| `customerProposalDelivery` | Prepare manifest, email preview, synthetic issue | `requireDeliveryCapabilities` (workspace **and** delivery) in `delivery-service`; `prepareProposalDeliveryManifest`; delivery eligibility reason `CAPABILITY_DISABLED` blocks every path |
| `customerProposalAccess` | Token page, customer questions and modification requests, synthetic inbound email | `getIssuedExperienceByAccessToken` returns `invalid`, which looks the same as an unknown link. `acceptSyntheticInboundEmail` rejects with `CAPABILITY_DISABLED` |
| `customerCheckout` | Checkout offer, quote, initiation, synthetic payment submission | `evaluateCheckoutOffer` / `requireCheckoutOffer` in `checkout-service`. Recovery and confirmation of already-verified payments are deliberately **not** gated (§6) |
| `livePayment` | Real provider | Forced `false` unconditionally in `applyCapabilityPolicy`, because no provider exists |

Inbound email does not get its own capability. The foundation has no live route, so it is gated by `customerProposalAccess` plus the existing synthetic and Production checks. A separate capability should be added in the phase that introduces a live inbound route (owner decision D8).

## 2. Dependency matrix

| To use… | Requires | Not implied by |
|---|---|---|
| Workspace | `employeeProposalWorkspace` + RBAC (`inquiries.manage`; custom items and override keep their own permissions) | Administrator status; existing proposal records; tenant name |
| Delivery | Workspace + `customerProposalDelivery` + 13F eligibility (pricing `canDeliver`, synthetic env + allowlist, capture transport) + non-Production identity | Approval rights |
| Customer access / requests / inbound | `customerProposalAccess` + a valid, unrevoked manifest + non-Production identity | Delivery capability alone |
| New checkout / payment session | `customerCheckout` + checkout environment (synthetic flag, provider secret, synthetic transport, allowlist, non-Production) + approved, deliverable revision | Delivery or access; the presence of provider credentials |
| Live payment | Never (13H.1) | Any configuration |
| Recovery of verified payment / view confirmed booking | Existing attempt, signed event, existing RBAC for staff retry | `customerCheckout` |

## 3. Resolution order and fail-closed behavior

1. Read the `organization_capability_settings` row for the trusted `ctx.organizationId` (Clerk-derived, never from the browser).
2. A missing row, a read error (logged as `capability_settings_unreadable`), or any non-`true` value means disabled.
3. A non-Production org-scoped override (`MAGICCRM_CAPABILITY_OVERRIDES`) is applied. Malformed JSON, wildcards, invalid ids and non-boolean values are ignored.
4. Under Production identity (`VERCEL_ENV`, `NODE_ENV` or `MAGICCRM_RUNTIME_IDENTITY` set to `production`), delivery, access, checkout and live payment are forced off and overrides are ignored.
5. `livePayment` is forced off.
6. RBAC is checked **before** the capability, so an unauthorized role still gets `AuthorizationError`.

| Condition (brief §7) | Result | Evidence |
|---|---|---|
| Configuration missing | all off | U, I |
| Null / malformed / unknown values | off; unknown keys ignored | U |
| Tenant configuration unavailable / DB read fails | all off, logged | U |
| Contradictory env (synthetic flags + Production identity) | Production wins | U (3 identities), I |
| Dependent capability disabled | blocked (delivery without workspace, checkout without access) | I |
| Provider missing | checkout `PAYMENT_NOT_CONFIGURED` (13G, unchanged) | U (13G) |
| Pricing blocked (`approved_plugin_baseline`) | delivery/checkout ineligible regardless of flags (13F/13G, unchanged) | U, I (13G) |
| Activation inferred from records, name or admin | not possible: the resolver reads only the row and the env | R, U |
| Single global switch | none exists; each column is independent | R |

## 4. Acceptance matrix (brief §14)

### 4.1 All capabilities disabled

| Requirement | Result | Evidence |
|---|---|---|
| Existing employee workflows available | **Pass**. Overview and Staff quote tabs, Home, Bookings and Schedule render on the production build | E `proposal-dark` 1/1 (:3000); S 01–05 |
| Proposals tab not exposed | **Pass**. No `Proposals` tab and no `[data-proposal-workspace]` | E; S 01 |
| Direct proposal mutations denied | **Pass**. `ensureProposalSetForInquiry`, `getProposalSet` and alternative creation throw `CAPABILITY_DISABLED`; 0 `proposal_sets` rows are created | I "defaults every capability off…" |
| Direct preview denied | **Pass**. `/proposal-preview/[inquiryId]` returns **404** | E; S 06 |
| Customer delivery denied | **Pass** | I |
| Customer checkout denied | **Pass** | I |
| Synthetic payment denied under Production identity | **Pass** (13G/13H tests unchanged, plus the resolver forcing it off) | U, I |
| Home attention omitted | **Pass**. `summarizeOpenProposalRequests` returns `null` | I |
| Front Desk still gets an authorization error (RBAC first) | **Pass** | I |

### 4.2 Employee workspace only (`--workspace-only` override, or row with only `employeeProposalWorkspace`)

| Requirement | Result | Evidence |
|---|---|---|
| Create/edit, catalog, custom items (Admin), Event Sales locks, reorder, availability, approval, internal preview | **Pass** with the workspace enabled on :3001 | E proposal-admin / event-sales / front-desk (see FINAL-REPORT §Regression); I (domain/ops suites now opt in to the workspace) |
| Delivery blocked | **Pass**. `prepareDeliveryManifest` returns `CAPABILITY_DISABLED` when delivery is off | I "isolates capabilities per tenant…" |
| Checkout blocked | **Pass**. Checkout state returns `CAPABILITY_DISABLED` | I |
| Browser screenshot of workspace-only mode | **Not captured**. It needs a server restart with `--workspace-only`; integration evidence only | — |

### 4.3 Synthetic communication enabled

| Requirement | Result | Evidence |
|---|---|---|
| Synthetic delivery only in the authorized dev context | **Pass**. Works on :3001; forced off under Production identity even with the stored flag | E proposal-communications (:3001); I |
| Customer access scoped and capability-respected | **Pass**. Disabling `customerProposalAccess` makes a working token `invalid`, rejects requests (`ACCESS_DENIED`) and blocks checkout; 0 request rows | I "closes customer access…" |
| Checkout blocked unless independently enabled | **Pass** | I |

### 4.4 Synthetic checkout enabled

| Requirement | Result | Evidence |
|---|---|---|
| Synthetic lifecycle functional | see FINAL-REPORT §Regression (:3001 checkout E2E) | E |
| Dependencies enforced | **Pass** | I |
| Signed payment, idempotent confirmation, safe recovery | **Pass**. All 6 13H recovery tests are green | I `proposal checkout recovery (postgres)` 6/6 |

### 4.5 Contradictory or malicious configuration

| Requirement | Result | Evidence |
|---|---|---|
| Missing settings fail closed | **Pass** | U, I |
| Disabled parent cannot be bypassed | **Pass**. Delivery requires the workspace; the token page requires access | I, R |
| Production identity overrides synthetic flags | **Pass**. Delivery, access and checkout are off even with the stored row all-on | U (`it.each` × 3), I |
| Cross-tenant substitution | **Pass**. The capability is resolved from `ctx.organizationId` or the manifest's `organizationId`; an override for org A does not affect org B | U "applies non-production overrides only to the named organization", I two-tenant test |
| Direct server actions cannot bypass | **Pass**. Enforcement sits in the services that every action calls | I (services called directly), R |
| Administrator cannot bypass | **Pass**. Admin context gets `CAPABILITY_DISABLED` | I |
| Browser payload cannot set capabilities | **Pass**. No action accepts capability input; the resolver reads only the DB and env | R |

## 5. Multi-tenant isolation (brief §15)

| Requirement | Result | Evidence |
|---|---|---|
| Tenant A enabled, tenant B disabled | **Pass**: A creates a set, B gets `CAPABILITY_DISABLED` | I "isolates capabilities per tenant…" |
| Changing A does not change B | **Pass** (1:1 row keyed by `organizationId`) | U "isolates tenants…", I |
| Correct state after switching Clerk organizations | **By design**. Resolution runs per request from `ctx.organizationId`, with no cross-request cache. **Not browser-tested**: only one synthetic tenant has DEV browser sessions (carried from 13H P2-9) | R |
| Cached capability cannot leak | No cache exists | R |
| Customer access cannot use another tenant's capability | **Pass**. Resolved from the manifest row's organization | I, R |
| No Generations special-casing | **Pass**. No tenant identity in the resolver, migration or override script; the override script refuses any slug except the synthetic test center | R |

## 6. Transaction continuity when checkout is disabled (brief §11)

From the integration test "blocks new checkouts when CUSTOMER_CHECKOUT is off but still recovers and confirms verified payments":

| Situation | Behavior |
|---|---|
| Initiating a new checkout | `CAPABILITY_DISABLED` |
| Quote / new payment session / synthetic payment submission | `CAPABILITY_DISABLED` |
| Customer checkout state | every alternative is `eligible: false, CAPABILITY_DISABLED` |
| Existing aged `PAYMENT_VERIFIED` | Reported in Home reconciliation. `recoverStuckVerifiedCheckouts` confirms it (`attempted 1, confirmed 1`). Staff retry returns `CONFIRMED / SUCCEEDED` |
| Booking | exactly **1** booking; the existing HOLD becomes the booked reservation (no new reservation) |
| Recovery as a new-booking path | Not possible. Recovery acts only on an existing verified attempt and its existing HOLD, and keeps its 13H RBAC (Admin/Event Sales; Front Desk/Accounting denied, unchanged) |
| Historical records | Not deleted or revoked. Disabling access hides the token page (`invalid`) but leaves manifests, attempts, bookings and reservations intact |

Not individually rehearsed with the capability toggled mid-flight: **active checkout**, **temporary reservation** and **payment pending**. These follow the same code path as above: verification and confirmation are ungated, while new initiation is gated. Lazy expiry (13H P2-5) still releases an abandoned HOLD.

## 7. Generations safeguards (brief §16)

- No change to pricing mode (`approved_plugin_baseline`), baseline `2026-11-02`, `finalLivePriceRevalidation: pending`, `canDeliver: false`, deposit 25%, operating hours, or roles. 13H.1 did not touch any of these files or data.
- No capability row exists for any DEV/TEST organization (0 rows). Production was not touched.
- An enabled workspace cannot override a blocked delivery policy. Delivery still needs `canDeliver`, which `approved_plugin_baseline` sets to false (U `delivery-eligibility`).

## 8. Who may change capabilities

| Stage | Authority |
|---|---|
| 13H.1 (now) | Nobody through the UI. Rows exist only in TEST fixtures (helper `enableProposalCapabilities`, guarded by `assertTestDatabaseClient`). Non-production overrides are passed on the command line |
| Future employee workspace activation | Owner-approved, reviewed SQL/ops script per tenant (D19). Not tenant administrators |
| Delivery / access / checkout in Production | Additionally requires code change: today they are force-off under Production identity |
| Live payment | Requires a provider adapter phase; force-off in code |

No self-service toggle was built (brief §12).
