# Phase 13H — Security acceptance

**Date:** 2026-12-01  
**Method:** direct reading of services, actions, and routes; database-backed integration tests on TEST (`ep-sparkling-bird-avsqbixx`); browser runs against a local production build (`next start`, :3000) and a synthetic `next dev` server (:3001) on DEV (`ep-bold-art-avjy5nt4`).  
**Not done:** no requests to Production, no Vercel Preview, no live provider calls.

**Overall:** no P0 security finding. Server-side authorization, token handling, payment signature verification and Production fail-closed behavior hold. One **P1 exposure gap** remains for Production deployment (employee authoring surface has no exposure control — `DEFECT-REGISTER.md` P1-D).

---

## 1. Employee authorization (server-side)

Every proposal service that takes a `RequestContext` calls `requirePermission`/`hasPermission` itself; UI hiding is secondary. Customer actions authorize by access token, never by session.

| Operation | Required permission(s) | Admin | Event Sales | Front Desk | Operations | Evidence |
|---|---|---|---|---|---|---|
| View proposals | `crm.inquiries.view` | ✓ | ✓ | ✗ | ✗ | I `proposal-domain`, E `proposal-front-desk` |
| Create proposal / alternative, duplicate, add catalog item, quantity/duration, remove, reorder lines/alternatives | `crm.inquiries.manage` | ✓ | ✓ | ✗ | ✗ | I `proposal-domain`, E `proposal-event-sales`, `proposal-front-desk` |
| Price override | `crm.quotes.price_override` (+ manage) | ✓ | ✗ | ✗ | ✗ | I "rejects unauthorized catalog price overrides from Event Sales", "allows administrator price overrides with reason" |
| Custom (ad-hoc) item create/edit | `crm.proposals.custom_items.manage` | ✓ | ✗ | ✗ | ✗ | I "denies Event Sales custom item creation"; U `permissions.test.ts` |
| Custom item via duplication / new revision | duplication preserves frozen custom items; never grants create | ✓ | copy only | ✗ | ✗ | I "preserves frozen custom items on duplicate without granting create rights" |
| Optional enhancement configuration | `crm.inquiries.manage`; draft revisions only; catalog products only; browser prices rejected | ✓ | ✓ | ✗ | ✗ | R `optional-enhancements.ts`, E checkout spec |
| Itinerary, availability check | `crm.inquiries.manage` | ✓ | ✓ | ✗ | ✗ | I "blocks Front Desk from itinerary edits, availability checks, and approval" |
| Approval | `crm.quotes.approve` + `crm.inquiries.manage` | ✓ | ✓ | ✗ | ✗ | I "lets Event Sales approve with the approve-quotes permission" |
| Delivery preparation / synthetic delivery / revocation / revision-from-issued | `crm.inquiries.manage` (+ `communications.send` for delivery eligibility) and synthetic environment | ✓ | ✓ (synthetic only) | ✗ | ✗ | U `delivery-eligibility`, I `proposal-delivery` |
| Communication history, request responses | `crm.inquiries.view` / `communications.view`; respond needs manage | ✓ | ✓ | ✗ | ✗ | R `employee-response-service.ts` |
| Checkout timeline / reconciliation tile | `payments.view` **or** `crm.inquiries.view` | ✓ | ✓ | ✗ | ✗ | I cross-tenant + Home counts |
| Retry booking confirmation (13H) | `events.confirm` **and** `crm.inquiries.manage`; synthetic environment | ✓ | ✓ | ✗ | ✗ | I (Front Desk and Accounting denials) |
| Booking / schedule visibility | existing booking permissions (unchanged) | ✓ | ✓ | ✓ (view) | ✓ (view) | E `employee-bookings-schedule*` |

Default role grants come from `src/server/authorization/default-security-groups.ts`; Phase 13 did not change them and Phase 13H changed no role assignment anywhere.

**Open question for the owner:** the staff retry deliberately does not require `payments.view`, which would restrict it to Administrators (Event Sales lacks `payments.view`). See `OWNER-DECISION-REGISTER.md` D22.

**Gap:** Operations and Accounting have no browser session; their denials are covered by unit/integration tests only (P2-10).

## 2. Financial integrity

- Integer cents throughout; server computes all totals (`recalc.ts`, `checkout-pricing.ts`). Browser submits ids, quantities, durations and the payment option only.
- Issued prices come from the frozen manifest + approval snapshot, reconciled three ways at checkout; catalog changes never rewrite issued snapshots (U `delivery-service` "serves the issued snapshot", I approval immutability).
- Reordering lines or itinerary does not change totals or resource requirements (I "persists line ordering without changing totals", "reorders the itinerary without touching line order or money").
- Material edits mark availability `STALE` and block approval until re-checked; reorder/rename do not (I).
- WordPress baseline: `approved_plugin_baseline` revisions are ineligible for checkout (U "blocks the approved plugin baseline"); baseline provenance preserved (I). Generations stays `approved_plugin_baseline`, baseline `2026-11-02`, `finalLivePriceRevalidation: pending`, `canDeliver: false`, 25% deposit — **no Phase 13H change**. The live PHP ↔ TypeScript engine comparison ran locally against the checked-in plugin 3.5 source: **16/16 cases matched** (the single "skipped" unit test is the inverse placeholder that only runs when PHP is absent). This is not live-site parity evidence.
- Edge cases covered: non-positive amounts, quantity limits, malformed enhancement rows, mixed currency, unreconciled totals (U). **Not separately re-tested in 13H:** excessive/fractional quantity fuzzing across every pricing mode.

## 3. Customer access tokens

| Check | Result | Evidence |
|---|---|---|
| Generation | 32 random bytes (`randomBytes(32).toString("base64url")`) via the shared `src/lib/ai/public-conversation-token.ts` helpers | R |
| Persistence | SHA-256 hash only (`accessTokenHash`, unique) | U "stores only the token hash" |
| Logging / employee history | raw token never logged or stored; employee history shows manifest metadata only; 13G read scripts never print hashes | R, U |
| Binding | manifest binds exact revision ids; recommendation must be inside the issued subset; customer never resolves a newer draft | U "binds exact revision ids…" |
| Invalid / malformed / unknown | implausible tokens rejected before DB lookup; generic "unavailable" page | U, S (13G 19) |
| Revoked / superseded / expired / unissued | fail closed with distinct, non-leaking pages | U, I, 13F S 17–18 |
| Alternative not in manifest | ignored / rejected | U customer-request "ignores a selected option that is not in the issued snapshot" |
| Cross-tenant | token resolves only its own organization's manifest; foreign attempt ids not found | I two-tenant checkout test, I delivery isolation |
| Cache / index / referrer | **Live-verified on the :3000 production build.** `/proposal/:token`: `Cache-Control: private, no-store, max-age=0`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow, noarchive`. `/proposal/:token/checkout/:attemptId`: `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` and `<meta name="referrer" content="no-referrer">` + `<meta name="robots" content="noindex, nofollow, nocache">`, but **no** `Referrer-Policy` / `X-Robots-Tag` HTTP headers, because the `next.config.ts` rule `source: "/proposal/:token"` matches one segment only (P3-9; fix: `/proposal/:path*`) | `curl -I`, `next.config.ts`, route files |
| Third-party exposure | no analytics on customer proposal routes found by inspection; no external images with token URLs | R (not exhaustively audited for future scripts) |

## 4. Communication security (13F)

- Email preparation never sends; preview is rendered in a sandboxed iframe; customer and employee content HTML-escaped (U `proposal-email`, checkout email escaping).
- Delivery: atomic claim, no double send, failed send reverts to `PREPARED` and keeps prior access; replacement supersedes only after successful issuance (U `delivery-service`).
- Requests: idempotent by client submission id, rate limited per manifest, length/kind validated, fail closed on superseded/revoked/unknown links (U `customer-request`).
- Inbound email foundation: HMAC with constant-time compare, unsigned/unconfigured/Production rejected without persisting, correlation only by manifest id + matching sender (never subject text), provider event id dedupe, HTML stripped (U `inbound-email-foundation`). **No inbound route, DNS or provider is active.**
- Recoverability: issuance and history recording are sequential; a crash between send and history write can leave a sent capture without its timeline row. Acceptable for capture transport; **must be revisited before live email** (outbox pattern).

## 5. Payment security (synthetic)

| Check | Result | Evidence |
|---|---|---|
| Signature | HMAC-SHA256 over raw body, constant-time compare, minimum secret length | U "verifies signed events and rejects tampering" |
| Malformed payloads | schema-validated even when signed | U "rejects malformed events even when signed" |
| Replay | unique `(organizationId, providerEventId)`; processed rows return `duplicate`; unprocessed rows re-applied (13H) | I |
| Association | event must match organization scope, attempt id and payment session id | I "rejects unsigned, tampered, and cross-tenant payment events"; I two-tenant test (signed event naming the wrong organization rejected) |
| Amount / currency | mismatch routes to `RECONCILIATION_REQUIRED`, never confirms | R (no dedicated test — gap) |
| Browser spoofing | status changes only through verified events processed server-side; redirect parameters carry no authority | R, E |
| Card data | none collected; no card fields | E, S (13G 09) |
| Live provider | `MAGICCRM_PAYMENT_PROVIDER` accepts only `synthetic`; provider refuses Production identity | U "fails closed in production, without a secret, or for non-synthetic providers" |

## 6. Production fail-closed

`isProductionRuntimeIdentity` returns true if **any** of `VERCEL_ENV=production`, `NODE_ENV=production`, `MAGICCRM_RUNTIME_IDENTITY=production`. Production wins over every synthetic flag.

| Capability | Gate | Verified by |
|---|---|---|
| Synthetic delivery | `checkSyntheticDeliveryEnvironment` → `PRODUCTION_FORBIDDEN` | U; E on :3000 (no Deliver button) with **all synthetic flags set, org allow-listed, capture transport, payment secret present** |
| Synthetic customer access | `isSyntheticProposalExperienceEnabled` false; token lookup refuses before DB read | U; E :3000 (issued link invalid) |
| Customer requests | require valid manifest → unreachable in Production | U |
| Checkout / payment session / payment events / HOLD / booking confirmation / confirmation email | `evaluateCheckoutEnvironment` + provider Production refusal | U; E :3000 blocked path asserts **zero** attempts, bookings and reservations created |
| Staff retry / recovery (13H) | same environment gate | I |
| Inbound email | Production refused without persisting | U |

Contradictory/missing identity: any single Production signal blocks; absence of all signals plus missing synthetic flag also blocks (`SYNTHETIC_DISABLED`). Invalid DB identity: integration and E2E fixture scripts refuse non-DEV/TEST hosts and the Generations organization id.

**Not fail-closed in Production (P1-D):** employee proposal authoring, approval and availability checks. These write only proposal-domain rows (no HOLDs, no bookings, no customer contact), but they are operational the moment code is deployed.

## 7. Cross-tenant

See `MULTI-TENANT-ACCEPTANCE.md` §3 for the adversarial matrix. Composite `(organizationId, id)` foreign keys enforce isolation at the database layer for every Phase 13 table; services derive `organizationId` from the server-side request context or from the token's manifest, never from the payload.

## 8. Findings

| ID | Severity | Status |
|---|---|---|
| P1-A/B/C checkout durability and race defects | P1 | Fixed in 13H |
| P1-D no exposure control on employee authoring | P1 | Open — blocks code integration / dark deploy |
| P2-2 revoke/supersede does not cancel active checkouts | P2 | Open — policy |
| Amount/currency mismatch and second-success paths lack dedicated tests | P2 (test gap) | Open |
| Delivery issuance not outbox-based | P2 (live-email prerequisite) | Open |
