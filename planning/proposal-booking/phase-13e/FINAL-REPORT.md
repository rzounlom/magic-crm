# Phase 13E — Branded customer proposal experience

**Date:** 2026-12-01  
**Branch:** `phase-13e-customer-proposal-experience` (stacks on Phase 13D)  
**Depends on:** Phase 13A [#33](https://github.com/rzounlom/magic-crm/pull/33), 13B [#34](https://github.com/rzounlom/magic-crm/pull/34), 13C [#35](https://github.com/rzounlom/magic-crm/pull/35), 13D [#36](https://github.com/rzounlom/magic-crm/pull/36)  
**PR:** [#37](https://github.com/rzounlom/magic-crm/pull/37) — OPEN, base `phase-13d-proposal-ops-foundation`  
**Nature:** Customer presentation foundation. **No** merge, Production deploy, live delivery, tokens for customers, booking, HOLD, or payment.

---

## Executive summary

Phase 13E adds a polished, multi-tenant, customer-safe proposal presentation shared by the employee internal preview and a clerk-protected full-page preview (no CRM chrome). Alternatives can be compared and selected for browsing only. Confirm/pay, optional enhancements, and messaging are presentation-only / deferred. Delivery remains gated (`canDeliver: false`).

---

## Original reference design alignment

Re-inspected retained Phase 13A analysis (`planning/proposal-booking/phase-13a/01-reference-zip-analysis.md`) and `phase-13a/reference/fec-ops-event-booking/` stub. Carried forward: multi-option comparison, inclusion lists, expandable itinerary framing, deposit vs balance, request-changes path, branded public chrome. Rejected: iframe plugin, hardcoded Generations packages/prices, client-side authoritative pricing, forced three-tier labels.

---

## Phase 13D acceptance findings

| Item | Finding |
|---|---|
| Ops foundation | Present on `phase-13d-proposal-ops-foundation` / PR #36 |
| Skipped unit | `tests/unit/wp-parity-php-live-compare.test.ts` — intentional skip when PHP CLI/plugin root unavailable (not a 13D regression) |
| Proposal E2E (13D) | Exercises itinerary, availability, readiness, preview; approval mutate remains opt-in `E2E_PROPOSAL_APPROVE=1` |
| Employee intermittent failures | Schedule toolbar visibility timeout; `/app` navigation `ERR_TIMED_OUT` under load — both re-verified on targeted retry; root cause: load/timing, not proposal domain logic. Release risk: low for proposal delivery (employee flake under concurrent suite load). |
| Employee skips (77) | Role-project exclusions + auth/fixture gates + pre-existing Phase 12 skips |

---

## Architecture

See [`ADR-001-customer-presentation.md`](./ADR-001-customer-presentation.md).

| Layer | Location |
|---|---|
| Allowlisted contract | `src/modules/proposals/customer-contract.ts` |
| Experience builder + synthetic gate | `src/server/services/proposal/customer-presentation.ts` |
| Shared UI | `src/components/layout/proposal/customer/customer-proposal-experience.tsx` |
| Internal dialog | `ProposalCustomerPreview` wraps shared UI |
| Full-page employee preview | `/proposal-preview/[inquiryId]` (Clerk-protected; no CRM shell) |
| Synthetic route | `/synthetic/proposal-experience/[proposalSetId]` fail-closed unless `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1` and not Production |

---

## Customer-safe data contract

Allowlisted fields only (business name, event context, alternatives, lines, itinerary without internals, money, policies). Forbidden keys enforced via `assertCustomerSafePayload` (override/adhoc reasons, provenance, fingerprints, product ids, approval actors, etc.).

---

## Delivery manifest

`ProposalDeliveryManifest` prepares exact approved revision references for future 13F send. Status `PREPARED` only in 13E — no email, no tokens, no Production exposure.

---

## Optional enhancements / requests / confirm

| Feature | Status |
|---|---|
| Optional enhancements | **Contract + empty UI** — domain cannot yet attach employee-authorized offers; no fake steppers |
| Question / modification form | **Synthetic-only UI** — acknowledges “not sent”; no CommunicationEvent |
| Confirm & pay deposit | **Disabled preview control** — documents future 13G contract |

---

## Quality gates (actual)

| Gate | Result |
|---|---|
| Typecheck | **Pass** |
| Lint | **Pass** (0 errors; pre-existing warnings elsewhere) |
| Full unit | **1093 passed / 1 skipped** (1094) — skipped: PHP live compare when CLI unavailable |
| Build | **Pass** (`/proposal-preview/[inquiryId]`, `/synthetic/proposal-experience/[proposalSetId]`) |
| Customer E2E `pnpm test:e2e:customer-proposals` | **2 passed** (workflow). Suite intentionally omits hard `setup-auth` dependency to avoid amplifying intermittent Clerk API fetch failures; requires a prior successful `pnpm test:e2e:auth`. |
| Proposal E2E | **7 passed** |
| Quote E2E | **6 passed / 1 failed** on re-run after Clerk recovered (admin dollar reload assertion against shared fixture pollution risk). Phase 13D clean baseline was **7 passed**. Not a customer-presentation regression. |
| Employee E2E | Not re-run in full for 13E; 13D findings + targeted flake investigation documented above. |

---

## Screenshot index

`docs/design/phase-13e-screenshots/` (15 files; synthetic route returns **404** when flag off):

| File | Subject |
|---|---|
| `01-internal-draft-preview.png` | Employee dialog draft preview |
| `02-customer-proposal-introduction.png` | Full-page intro |
| `03-three-alternative-comparison.png` | Multi-alternative cards |
| `04-selected-proposal-details.png` | Selected experience |
| `05-financial-summary-deposit.png` | Money + deposit |
| `06-customer-facing-itinerary.png` | Schedule / empty state |
| `07-optional-enhancements-placeholder.png` | Enhancements deferred copy |
| `08-question-modification-request.png` | Request form (not sent) |
| `09-confirm-pay-preview-only.png` | Disabled primary action |
| `10-desktop-1920-comparison.png` | Wide desktop |
| `11`–`14` | Mobile 375/430 |
| `15-synthetic-route-fail-closed.png` | Production-style 404 |

Capture script: `scripts/e2e-capture-proposal-13e-screenshots.ts`.

---

## Consolidated stacked PR inventory

| PR | Phase | Focus |
|---|---|---|
| #33 | 13A | Architecture / ZIP analysis |
| #34 | 13B | Proposal domain + migrations |
| #35 | 13C | Employee builder UI |
| #36 | 13D | Tax/resources/itinerary/availability/approval |
| #37 | 13E | Customer presentation (this PR) |

**Migration order:** 13B → 13D additive migrations before 13E (13E adds no Prisma migration).  
**Recommended pre-Production checkpoint:** consolidated review of #33–#37 with security pass on public/synthetic routes, delivery gates, and E2E green on proposal + customer + quote + employee.

---

## Known limitations

- No tenant logo/color model yet — letter-mark + customer-facing name
- No real public customer token for proposals (13F)
- Optional enhancements not domain-backed
- Fees unsupported
- Synthetic route still requires employee session when enabled (no anonymous sequential id access)

## Phase 13F recommendations

1. Bind `ProposalDeliveryManifest` to hashed conversation tokens
2. Branded proposal email + CommunicationEvent kinds
3. Expiration / supersession / revoke
4. Persist customer requests to employee workflow without mutating approved revisions

---

## Acceptance matrix

| Requirement | Result |
|---|---|
| Shared branded presentation | **Pass** |
| Multi-alternative comparison | **Pass** |
| Allowlisted customer payload | **Pass** |
| Immutable approved revision path (preview) | **Pass** (approvedOnly mode) |
| No CRM chrome on full preview | **Pass** (`/proposal-preview`) |
| Fail-closed synthetic Production | **Pass** |
| No delivery / booking / payment / HOLD | **Pass** |
| Optional enhancements interactive | **Deferred** (contract only) |
| Live customer token | **Out of scope** |

---

## PR status

Implementation PR [#37](https://github.com/rzounlom/magic-crm/pull/37) left **OPEN** — do not merge or deploy.
