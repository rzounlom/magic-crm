# Phase 13F — Proposal delivery, customer communication & revision management

**Date:** 2026-12-01  
**Branch:** `phase-13f-proposal-delivery-comms` (stacks on Phase 13E)  
**PR:** [#38](https://github.com/rzounlom/magic-crm/pull/38) (open) — base `phase-13e-customer-proposal-experience` (PR [#37](https://github.com/rzounlom/magic-crm/pull/37))  
**Nature:** Synthetic delivery and communication foundation. **No** merge, Production deploy, Production data writes, live outbound email, live inbound email, customer acceptance, booking, HOLD, inventory allocation, or payment.

---

## Executive summary

An employee with `crm.inquiries.manage` can prepare a branded proposal email from internally approved alternatives, preview the exact email (desktop and mobile widths) and the exact customer experience, and — only in an explicitly scoped non-production environment — deliver it through the **capture** transport. Delivery issues a hashed, manifest-bound customer link (`/proposal/[token]`) that serves the frozen issued snapshot, never "latest draft". Customers can ask questions and request modifications; requests land in the employee inquiry workspace timeline and on the Home "Needs attention" panel. Employees reply (captured, not emailed), start new drafts from issued alternatives without touching issued content, re-approve, and re-deliver; a successful replacement supersedes the prior link, and an explicit revoke closes it.

Live customer email remains **unavailable** (`canDeliver: false`). Live inbound email is **not activated** (signed synthetic payload foundation only). Customer booking and payment are **not operational** (13G).

**Important runtime finding:** the synthetic gate treats `NODE_ENV=production` as Production identity, and `next start` always sets `NODE_ENV=production`. Synthetic delivery is therefore available **only** under `next dev` (or test runtimes). Every production build — including Vercel previews — fails closed. This is intended by the ADR's fail-closed rule, but it means E2E for the synthetic flow runs against a `next dev` server (see [Regression results](#full-regression-results)). Changing this needs owner approval (see [Decisions](#decisions-requiring-owner-approval-before-live-activation)).

### Implementation status at a glance

| Category | Items |
|---|---|
| **Fully implemented** | Delivery manifest model + migration; prepare/preview workflow; branded email rendering (HTML + text, escaped); eligibility engine; manifest-bound token access with superseded/revoked/expired/invalid states; customer request persistence with idempotency + rate limits; employee communication timeline; revision-from-issued drafting; supersession and revocation; Home attention count for OPEN requests; tenant isolation; audit events |
| **Synthetic-only** | Delivery send (capture transport); employee reply send (capture transport); customer link creation (non-production runtime + scoped org ids only) |
| **Prepared integration contracts** | `replyTo` on `OutboundEmailMessage`; plus-addressed Reply-To (`proposal+<manifestId>@<MAGICCRM_PROPOSAL_REPLY_TO_DOMAIN>`); HMAC-signed inbound payload acceptance + correlation (`MAGICCRM_INBOUND_EMAIL_SECRET`); `expiresAt` on manifests (honored on read, not yet set by UI); 13G checkout binding to manifest + revision ids |
| **Deferred** | Live Resend delivery for proposals; inbound webhook route / DNS / provider inbound; link expiry policy UI; optional enhancements; customer acceptance, booking, payment (13G); dedicated proposal-request filter in the inquiry list |
| **Unresolved blockers** | Owner decisions listed below; synthetic delivery cannot run on any production build by design |

---

## Quote regression root cause

| Item | Finding |
|---|---|
| Symptom (13E) | `quote-admin` dollar save/reload intermittently asserted a stale unit price (6 passed / 1 failed on 13E re-run) |
| Root cause | Two compounding issues: (1) `quote-admin` shared the mutable WP inquiry fixture (`phase-10g-wp-inquiry.json`) with event-sales and proposal suites, so its starting cents depended on prior runs; (2) assertions followed a fixed `waitForTimeout(2500)` after "Save staff edits", then reloaded — when the server action took longer than 2.5s the reload read pre-save data |
| Second instance found in 13F | `quote-event-sales` had the same fixed-sleep pattern for its quantity save and failed once on the first 13F run (`Expected "2" / Received "1"` after reload) |
| Classification | Test-harness race + shared-fixture coupling. Not a product defect: no error toast, and the stored value converges |

## Fixture isolation implementation

- `scripts/e2e-ensure-quote-admin-inquiry.ts` creates a dedicated synthetic-org inquiry → `playwright/.fixtures/phase-13f-quote-admin-inquiry.json`; resolved by `resolveE2EQuoteAdminInquiry()`. Refuses the test-role DB, non-DEV hosts, and the Generations org id.
- `scripts/e2e-reset-quote-unit-cents.ts` + `resetStoredUnitCents()` restore a known baseline (4999¢) before assertions.
- `waitForStoredUnitCents()` / `waitForStoredQuantity()` poll the database for the saved value before reloading — replacing fixed sleeps in `quote-admin` and `quote-event-sales`.
- Proposal communications use a **fresh inquiry per run** (`scripts/e2e-ensure-proposal-comms-inquiry.ts`), so manifests and requests never leak between suites.

## Repeated regression results

Quote E2E (`pnpm test:e2e:quote`, production build on `localhost:3000`): **7 passed** on 3 consecutive runs after the event-sales fix (runs 16:21, 16:23, 16:26), plus a final run on the last build — see [Full regression results](#full-regression-results). No retries are configured locally (`retries: 0` outside CI).

## Remaining skipped test classification

| Skip | Class |
|---|---|
| `tests/unit/wp-parity-php-live-compare.test.ts` (1 unit skip) | Intentional — PHP CLI / plugin root unavailable on this machine (unchanged since 13D) |
| `proposal-communications` against a production build | Intentional fail-closed — asserts the blocked explanation, then skips (synthetic delivery never runs under `NODE_ENV=production`) |
| `customer-proposals` → "issued link" against a production build | Same fail-closed reason |
| Employee suite skips | Role-project exclusions + auth/fixture gates + pre-existing Phase 12 skips (see employee row below) |

---

## Communication architecture

See [`ADR-001-proposal-delivery-comms.md`](./ADR-001-proposal-delivery-comms.md). Proposal mail reuses `CommunicationEvent` and `createEmailProvider()` — no second engine. New kinds: `PROPOSAL_DELIVERY`, `PROPOSAL_CUSTOMER_REQUEST`, `PROPOSAL_EMPLOYEE_RESPONSE`, `PROPOSAL_INBOUND_REPLY`.

| Layer | Location |
|---|---|
| Eligibility (pure + loader) | `src/server/services/proposal/delivery-eligibility.ts` |
| Manifests, issue, revoke, access, history, revision follow-up | `src/server/services/proposal/delivery-service.ts` |
| Email rendering | `src/server/services/proposal/proposal-email.ts` |
| Customer requests | `src/server/services/proposal/customer-request-service.ts` |
| Employee replies + Home summary | `src/server/services/proposal/employee-response-service.ts` |
| Inbound foundation | `src/server/services/proposal/inbound-email-foundation.ts` (service only; no route) |
| Capture transport | `CaptureEmailProvider` in `src/server/communications/email-provider.ts` |
| Server actions | `src/server/actions/proposal-delivery.ts`, `proposal-customer-request.ts` |
| Employee UI | `src/components/layout/proposal/proposal-delivery-panel.tsx` (inside the proposal workspace) |
| Customer route | `src/app/proposal/[token]/page.tsx` (`no-store`, `noindex`, `no-referrer` headers in `next.config.ts`) |

## Delivery manifest model

`ProposalDeliveryManifest` (additive): organization/location/inquiry/proposal-set scope, `recipientEmail`, `subject`, `introduction`, `recommendedOptionId`, `alternativesSnapshot` (option id, **revision id**, revision number, title, money), `eventContextSnapshot`, `brandingSnapshot`, `policiesSnapshot`, `experienceSnapshot`, `status` (`PREPARED` → `ISSUED` → `SUPERSEDED` | `REVOKED`), unique `accessTokenHash`, `issuedAt`, `revokedAt`, `expiresAt`, supersession links, `communicationEventId`, unique `idempotencyKey`. Companion tables: `ProposalCustomerRequest`, `ProposalInboundMessage`.

## Employee preparation workflow

1. Approve alternatives internally (13D).
2. **Deliver proposal** panel lists approved current revisions; **Prepare proposal** picks alternatives, subject (≤200), and introduction (≤4000). Saving creates a `PREPARED` manifest — no token, no event, nothing sent.
3. Email preview opens automatically; **Customer experience preview** shows the approved-only experience.
4. **Deliver (synthetic)** appears only when eligibility allows; confirmation dialog explains capture + supersession. The raw customer link is shown once to the issuing employee and is never stored or logged.

## Email rendering implementation

`buildProposalDeliveryEmail` renders table-based HTML (inline styles) plus a text alternative from the customer-safe experience: business name, event line, greeting, introduction (escaped, line breaks preserved), alternative list with totals and Recommended badge, CTA link (or "link is created when delivered" in preview), availability/deposit policy copy, reply guidance. Subjects are sanitized (control chars / CRLF stripped).

## Email preview behavior

Rendered inside a `sandbox=""` iframe via `srcDoc` (no scripts, no same-origin). Desktop/Mobile (375px) width toggle. Shows To / Subject / Reply-To. Preview never creates a token, `CommunicationEvent`, or provider call (asserted in E2E via DB read).

## Secure access implementation

- Token: `createPublicConversationToken()` (≥256-bit random, URL-safe); only `hashPublicConversationToken()` is stored (`accessTokenHash`, unique).
- Resolution: `getIssuedExperienceByAccessToken` → `ok | superseded | revoked | expired | invalid`; plausibility check before hashing; production runtime always resolves `invalid` in 13F.
- Customer page serves only the stored `ISSUED_CUSTOMER` snapshot; request actions bind the token server-side — browser-supplied org/inquiry/revision ids are never trusted.
- Unknown and malformed tokens render the same generic page. Headers: `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer` (asserted in E2E).

## Synthetic transport behavior

Synthetic issue always uses `CaptureEmailProvider` (in-process ring buffer, `providerMessageId = capture:<idempotencyKey>`), never `console` (would log the link) or Resend. Requires: non-production runtime (`NODE_ENV`, `VERCEL_ENV`, `MAGICCRM_RUNTIME_IDENTITY` all non-production), `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1`, the organization id listed in `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS`, and a synthetic `EMAIL_PROVIDER` (`capture`/`console`/`none`). Atomic `PREPARED → ISSUED` claim; a failed send reverts to `PREPARED` and leaves prior access intact; duplicate issue returns `duplicate` without sending.

## Delivery eligibility enforcement

`evaluateProposalDeliveryEligibility` returns `canPrepare`, `canIssueSynthetic`, `canDeliver: false` with per-path reasons: missing manage/send permission, invalid recipient, no alternatives, revision not approved / not current, incomplete financials, approved-plugin baseline (external only), live pricing not verified (external only), external delivery disabled, environment (production / synthetic disabled / org not in scope), non-synthetic transport. Enforced again server-side at issue time (revision ids must still match the manifest).

## Customer request workflow

Kinds: question, modification, date/time, guest count, activity, other item, additional service. Server derives every id from the token; `clientSubmissionId` makes retries idempotent; rate limit 5 per 10 minutes per manifest and 25 open per manifest; superseded/revoked manifests reject with a customer-safe message. Requests never mutate revisions (unit-tested with a throwing revision table). Acknowledgment copy is shown inline.

## Employee communication history

The delivery panel's **Communication timeline** merges proposal `CommunicationEvent`s (kind, status, provider, recipient), customer requests (kind, status, message, reply), and correlated inbound messages, newest first. Delivery history lists every manifest with status, bound revisions, and prepared/delivered/closed timestamps.

**Home attention (narrow):** `summarizeOpenProposalRequests` adds a "Proposal requests" tile to the existing **Needs attention** panel (no new task system). Fails closed (returns `null`, counted as 0) unless the user holds `communications.view` or `crm.inquiries.view`. Links straight to the inquiry when only one has open requests, otherwise to `/app/inquiries`.

## Employee response workflow

Reply (≤4000) + optional "mark resolved". Sends through capture only, records `PROPOSAL_EMPLOYEE_RESPONSE`; `OPEN → RESPONDED` (or `RESOLVED`); a failed send returns the request to `OPEN`. "Mark resolved" without reply is available.

## Inbound email implementation status

**Foundation only — not operational.** `acceptSyntheticInboundEmail` verifies an HMAC-SHA256 signature (`x-magiccrm-inbound-signature`, secret `MAGICCRM_INBOUND_EMAIL_SECRET` ≥16 chars), rejects in Production, dedupes provider event ids per organization, correlates by manifest id (payload or plus-addressed Reply-To) **and** sender = manifest recipient (subject never trusted), and stores `ProposalInboundMessage` with a correlation status. No HTTP route, webhook, DNS, or provider inbound configuration exists.

## Reply-To strategy

`proposal+<manifestId>@<MAGICCRM_PROPOSAL_REPLY_TO_DOMAIN>` when the domain is configured and valid; omitted otherwise. Manifest ids are opaque cuids (not secrets); correlation additionally requires the sender to match the recipient.

## Revision management

**New draft from <alternative>** on an issued manifest creates a draft from the exact issued revision (rejected if the option already has a newer revision). Drafting never changes the issued snapshot or link (asserted in E2E and integration). The employee re-approves, prepares a replacement, and delivers it.

## Supersession and revocation policy

- Preparing a replacement does **not** revoke prior access.
- A **successful** issue of a replacement marks prior `ISSUED` manifests for the set `SUPERSEDED` (`revokedAt`, `supersededByManifestId`), and the old link shows "This proposal has been updated".
- A failed replacement leaves prior access intact.
- **Revoke link** sets `REVOKED`; **Discard** does the same for `PREPARED`. Revoking a superseded manifest is rejected. History is retained for employees.

## Multi-tenant acceptance

- No runtime branch on tenant identity; synthetic scope is config (org id list).
- Integration (`tests/integration/proposal/proposal-delivery.test.ts`, TEST DB): two provisioned tenants — the foreign tenant gets `NOT_FOUND` on issue/revoke and an empty history for the owner's inquiry even when both orgs are in synthetic scope; an owner outside scope fails closed with nothing sent.
- Branding comes from the tenant's customer-facing name; E2E asserts no CRM navigation and no other-tenant names on the customer page.

## Authorization matrix

| Action | Permission | Administrator | Event Sales | Front Desk |
|---|---|---|---|---|
| View delivery panel / history | `crm.inquiries.view` or `communications.view` | Yes | Yes | No (no proposal workspace) |
| Prepare / preview / revoke / new draft | `crm.inquiries.manage` | Yes | Yes | No |
| Synthetic issue / employee reply | `crm.inquiries.manage` + `communications.send` | Yes | Yes (default group holds `communications.send`) | No |
| Home "Proposal requests" count | `crm.inquiries.view` or `communications.view` | Yes | Yes | Hidden (fail closed) |
| Customer link | Token only (no session) | — | — | — |

No Production role or permission assignments changed.

## Migration summary

`20261201200000_proposal_delivery_comms` — additive (3 tables, indexes, composite-tenant FKs with `ON DELETE RESTRICT`), idempotent guards.

| Database | Result |
|---|---|
| DEV (`ep-bold-art-avjy5nt4`) | Applied (earlier in 13F) |
| TEST (`ep-sparkling-bird-avsqbixx`, `MAGICCRM_DATABASE_ROLE=test`) | **Applied 2026-12-01** via `prisma migrate deploy` after identity check (test ≠ dev host). Status showed only this migration pending. Pre-existing drift noted: TEST also contains `20261017180000_scenario_lab_foundation` and `20261017200000_scenario_lab_run_lifecycle`, which are not on this branch (unrelated scenario-lab work) |
| Production | **Not touched** |

`tests/helpers/cleanup-test-organizations.ts` now deletes `proposal_inbound_messages`, `proposal_customer_requests`, `proposal_delivery_manifests` first (FK-safe), otherwise test-org cleanup would fail on the new restrict FKs.

## Security test results

| Check | Evidence | Result |
|---|---|---|
| Token stored hashed only; raw link returned once | unit + integration (`accessTokenHash` null until issue; DB reads never expose hash) | Pass |
| Production runtime → customer link invalid, synthetic issue blocked | unit (`NODE_ENV`/`VERCEL_ENV`/`MAGICCRM_RUNTIME_IDENTITY`), integration, E2E on production build | Pass |
| Superseded / revoked / unknown / malformed links fail closed, no request form | E2E (customer + comms), integration | Pass |
| Requests cannot target other manifests/revisions | unit (server-derived ids) | Pass |
| Cross-tenant manifest access | integration | Pass (`NOT_FOUND`) |
| Out-of-scope org cannot issue | integration | Pass (nothing sent, manifest stays `PREPARED`) |
| Email HTML escaping / sandboxed preview iframe | unit (`proposal-email.test.ts`), E2E (`sandbox=""`) | Pass |
| Inbound signature + sender correlation | unit (`inbound-email-foundation.test.ts`) | Pass |
| Customer payload allowlist (no override/adhoc reasons, fingerprints, approvers) | unit (13E contract) + E2E text checks | Pass |
| No-store / noindex / no-referrer headers | E2E | Pass |

## Responsive and accessibility results

- Customer issued page at 390×844: no horizontal overflow (E2E), alternatives selectable (`role="option"`, `aria-selected`).
- Email preview mobile (375px) toggle with `aria-pressed`.
- Delivery confirmations use the shared `ConfirmDialog`; reply textarea labelled; status/ack regions use `role="status"` / `role="alert"`.
- Screenshots 08–12 and 17–19 cover desktop and mobile customer states.

---

## Full regression results

Servers: production build `next start -H localhost -p 3000` (rebuilt after every source change) with `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1`, `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=huqlb9wiygqegwo8fy53f8dw`, `EMAIL_PROVIDER=capture` (synthetic still fails closed there by design); synthetic flow on `next dev -H localhost -p 3001` with the same flags and `APP_URL=http://localhost:3001`. Env passed on the command line — nothing committed.

Playwright `retries` was not enabled. Every run is listed below, including the failed ones.

| Gate | Command | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | Pass |
| Lint | `pnpm lint` | 0 errors, 4 warnings (pre-existing, untouched files) |
| Unit | `pnpm test:unit` | 178 files; **1141 passed, 1 skipped** (PHP live-compare, needs live PHP source) |
| Proposal integration (TEST DB) | `vitest` `tests/integration/proposal/*` | 3 files; **48/48 passed** (includes new `proposal-delivery.test.ts`, 2 tests) |
| Adjacent integration (TEST DB) | quote/inquiry/communication integration | 5 files; **24/24 passed** |
| Quote E2E ×3 consecutive | `pnpm test:e2e:quote` (:3000) | Before the fix: **6 passed / 1 failed** (fixed-sleep race). After the fix: **7/7, 7/7, 7/7** consecutively, plus **7/7** on the final build |
| Proposals E2E | `pnpm test:e2e:proposals` (:3000) | Run 1: **5 passed / 2 failed** (duplicate preview dialog; product fix). Run 2: **6 passed / 1 failed** (`[object ErrorEvent]` Neon websocket error during org switch; infra). Run 3, final build: **7/7 passed** |
| Customer proposal E2E (production build) | `pnpm test:e2e:customer-proposals` (:3000) | Final: **3 passed / 1 skipped**. The skip is the issued-link test, which correctly reports that synthetic delivery is blocked in a production build. One intermediate run had **3 failed** with `net::ERR_TIMED_OUT` on `page.goto` because the local server stalled (server log shows "destination stream closed early" and a Neon `ErrorEvent`). The immediate re-run without code changes passed |
| Customer proposal E2E (synthetic dev) | `pnpm test:e2e:customer-proposals` (:3001) | Before spec fixes: 2 passed / 1 failed / 1 skipped (dev `Cache-Control` assertion; availability checked before approval). Final: **4/4 passed** |
| Proposal communications E2E (production build) | `pnpm test:e2e:proposal-communications` (:3000) | **1 skipped**. The skip happens after asserting the "never available in Production" blocked explanation and that no Deliver action is present |
| Proposal communications E2E (synthetic dev) | `pnpm test:e2e:proposal-communications` (:3001) | **1/1 passed** in two separate runs (1.3m, 1.4m) |
| Employee E2E | `pnpm test:e2e:employee` (:3000) | **59 passed / 77 skipped / 0 failed** (9.5m) |

**Skip classification**

- **Employee (77):** the same classification as 13D/13E. These are role-gated tests whose Clerk storage states for non-admin roles are not provisioned, plus opt-in live/PHP tests. No 13F test is in this set.
- **Customer issued-link on :3000 (1):** expected fail-closed behaviour in the production build.
- **Comms on :3000 (1):** expected fail-closed behaviour in the production build. The blocked explanation is asserted before the skip.
- **Unit (1):** the PHP live compare needs an external source.

### Defects found and fixed during acceptance

1. **Issued introduction not shown to the customer** — stored in the snapshot and email but never rendered on `/proposal/[token]`. Fixed (`data-customer-proposal-introduction`).
2. **Duplicate customer-preview dialog** — the delivery panel always mounted a closed `ProposalCustomerPreview`, making the existing proposal suites' `[data-proposal-customer-preview]` selector ambiguous (proposal E2E 2 failed). The panel now mounts its preview only while open.
3. **Integration cleanup** — added the three new tables to FK-safe test-org cleanup.
4. **`quote-event-sales` fixed-sleep race** — replaced with a stored-quantity poll.

---

## Screenshot index

`docs/design/phase-13f-screenshots/` — **20 files**, real UI, synthetic org. Capture script: `scripts/e2e-capture-proposal-13f-screenshots.ts` (`pnpm test:e2e:proposal-communications:screenshots`; `PLAYWRIGHT_BASE_URL` = synthetic dev server, optional `PRODUCTION_BUILD_BASE_URL` for the blocked panel).

| File | Subject |
|---|---|
| `01-deliver-panel-nothing-approved.png` | Panel before approval — prepare unavailable |
| `02-deliver-panel-synthetic-ready.png` | Two approved alternatives, synthetic ready |
| `03-prepare-proposal-form.png` | Prepare form (alternatives, recipient, subject, introduction) |
| `04-email-preview-desktop.png` | Email preview, desktop |
| `05-email-preview-mobile.png` | Email preview, 375px |
| `06-deliver-synthetic-confirm.png` | Deliver confirmation dialog |
| `07-delivered-history-and-timeline.png` | Issued manifest, timeline "SENT via capture" |
| `08-customer-issued-desktop.png` | Customer issued experience |
| `09-customer-issued-desktop-full.png` | Full page |
| `10-customer-request-form.png` | Request form |
| `11-customer-request-acknowledged.png` | Request acknowledgment |
| `12-customer-issued-mobile.png` | Customer page, 390px |
| `13-employee-timeline-open-requests.png` | Open requests in employee timeline |
| `14-employee-reply-form.png` | Synthetic reply form |
| `15-home-proposal-requests-attention.png` | Home "Proposal requests" tile |
| `16-history-replacement-supersedes.png` | Replacement issued, prior superseded |
| `17-customer-superseded-link.png` | Old link → "updated" notice |
| `18-customer-revoked-link.png` | Revoked link |
| `19-customer-invalid-link.png` | Unknown link |
| `20-blocked-delivery-production-build.png` | Production build: "never available in Production" |

---

## Consolidated stacked PR inventory

| PR | Phase | Head | Base |
|---|---|---|---|
| [#33](https://github.com/rzounlom/magic-crm/pull/33) | 13A architecture | `phase-13a-proposal-booking-architecture` | `main` |
| [#34](https://github.com/rzounlom/magic-crm/pull/34) | 13B domain | `phase-13b-proposal-domain-foundation` | `main` |
| [#35](https://github.com/rzounlom/magic-crm/pull/35) | 13C builder | `phase-13c-employee-proposal-builder` | `phase-13b-…` |
| [#36](https://github.com/rzounlom/magic-crm/pull/36) | 13D ops | `phase-13d-proposal-ops-foundation` | `phase-13c-…` |
| [#37](https://github.com/rzounlom/magic-crm/pull/37) | 13E customer presentation | `phase-13e-customer-proposal-experience` | `phase-13d-…` |
| [#38](https://github.com/rzounlom/magic-crm/pull/38) | 13F delivery & comms | `phase-13f-proposal-delivery-comms` | `phase-13e-…` |

All open; none merged or deployed. **Migration order:** 13B → 13D → `20261201200000_proposal_delivery_comms`.

---

## Known limitations

- Synthetic delivery only runs under `next dev`/test runtimes (production builds always fail closed).
- Capture buffer is in-process memory; E2E verifies capture via `CommunicationEvent` rows, not the buffer.
- No link expiry policy is set (column + read-path check exist).
- Inquiry list has no "open proposal requests" filter; the Home tile links to the inquiry (single) or the list.
- Delivery panel shows "Delivery is blocked" with an empty reason list when zero alternatives are approved (the separate "Approve at least one alternative" line explains it).
- Test-only alternative titles carry a timestamp suffix (visible in screenshots).

## Remaining blockers

- Owner decisions below must be made before any live activation.
- No live Resend proposal delivery, inbound webhook, or DNS — by scope.

## Phase 13G contract notes / recommendations

1. Checkout must bind to an `ISSUED` manifest **and** the selected `revisionId` from its `experienceSnapshot`; reject `SUPERSEDED`/`REVOKED`/expired manifests server-side.
2. Re-validate availability and pricing at checkout against the bound revision, not the current draft.
3. Treat the confirm/pay control (disabled since 13E) as the entry point; keep token-derived context only.
4. Close or annotate OPEN customer requests when a booking is confirmed.
5. Decide link expiry before customer acceptance goes live.

## Decisions requiring owner approval before live activation

1. **Synthetic in production builds:** keep `NODE_ENV=production` as Production identity (current: synthetic only under `next dev`), or allow an explicit non-production identity (e.g. `VERCEL_ENV=preview` + `MAGICCRM_RUNTIME_IDENTITY`) for preview deployments.
2. **Live delivery criteria:** confirm `tenant_live` verified pricing + Resend credentials as the `canDeliver` gate; Generations-style `approved_plugin_baseline` remains blocked.
3. **Reply-To domain and inbound provider** (DNS, webhook route, secret rotation).
4. **Link expiry** default and whether customers can request a new link.
5. **Event Sales `communications.send`** — whether Event Sales may deliver, or only prepare.
6. **Customer request limits** (5 / 10 min, 25 open per manifest).

---

## Acceptance matrix

Status key: **Implemented** = real code path exercised end to end. **Synthetic-only** = works only through the capture transport, in non-production runtimes and for allow-listed orgs. **Deferred** = not built.

| # | Criterion | Status | Evidence | Result |
|---|---|---|---|---|
| 1 | Quote regression root-caused and stable ×3 | Implemented | quote E2E | 7/7 ×3 + final 7/7 |
| 2 | E2E fixture isolation (fresh inquiry per comms run, synthetic org only, Generations refused) | Implemented | fixture script guards | Pass |
| 3 | Prepare disabled with no approved alternative | Implemented | comms E2E, screenshot 01 | Pass |
| 4 | Prepare creates PREPARED manifest with no token and no send event | Implemented | comms E2E DB snapshot | Pass |
| 5 | Email preview (sandboxed iframe, desktop/mobile) | Implemented | comms E2E, 04/05 | Pass |
| 6 | Synthetic deliver → ISSUED, CommunicationEvent SENT via `capture` | Synthetic-only | comms E2E, integration, 07 | Pass |
| 7 | Live outbound email delivery | Deferred | `canDeliver:false` always | Not operational (by design) |
| 8 | Customer token page shows the issued snapshot, multiple alternatives, introduction, no CRM nav, no internal keys, org branding only | Implemented (reachable only via synthetic issue) | customer + comms E2E, 08/09/12 | Pass |
| 9 | Unknown/malformed tokens → same generic page; `no-store`/`no-cache`, `noindex`, `no-referrer` | Implemented | customer E2E | Pass |
| 10 | Production runtime resolves issued links as invalid | Implemented | integration test | Pass |
| 11 | Customer question / modification / guest-count requests, idempotent submission | Implemented | comms + customer E2E, integration | Pass |
| 12 | Employee sees open requests, replies, resolves | Implemented (reply is recorded; not emailed) | comms E2E, 13/14 | Pass |
| 13 | Home attention tile for open proposal requests, fail-closed on permission | Implemented | unit (3), comms E2E, 15 | Pass |
| 14 | Revise draft from issued revision; old link remains valid until replacement | Implemented | comms E2E, integration | Pass |
| 15 | Replacement supersedes prior manifest; old link shows "updated"; requests rejected | Implemented | comms E2E, integration, 16/17 | Pass |
| 16 | Revoke → revoked page, no form | Implemented | comms + customer E2E, 18 | Pass |
| 17 | Blocked-delivery explanation in production build | Implemented | comms E2E (:3000), 20 | Pass |
| 18 | Tenant isolation (foreign org NOT_FOUND; out-of-scope org not eligible, no event) | Implemented | integration | Pass |
| 19 | No resource reservations created by delivery/requests | Implemented | comms E2E + integration (0) | Pass |
| 20 | Inbound email replies | Deferred (status model + Reply-To contract only) | — | Not operational |
| 21 | Customer booking / payment | Deferred to 13G | confirm/pay disabled (E2E) | Not operational |
| 22 | Migration applied to TEST only, Production refused | Implemented | migration summary | Pass |
| 23 | Existing proposal / customer / employee regression | — | see gate table | Pass on final runs |

---

## PR status

The 13F PR [#38](https://github.com/rzounlom/magic-crm/pull/38) is opened against `phase-13e-customer-proposal-experience`, stacked on [#37](https://github.com/rzounlom/magic-crm/pull/37), and left **open**. Nothing is merged, deployed, or written to Production. Phase 13G has not been started.
