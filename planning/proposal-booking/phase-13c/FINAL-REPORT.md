# Phase 13C — Employee proposal builder & interactive proposal workspace

**Date:** 2026-12-01  
**Branch:** `phase-13c-employee-proposal-builder` (stacks on Phase 13B)  
**Depends on:** Phase 13A PR [#33](https://github.com/rzounlom/magic-crm/pull/33), Phase 13B PR [#34](https://github.com/rzounlom/magic-crm/pull/34)  
**Nature:** Employee workspace UI + server actions + focused foundation extensions. **No** merge, Production deploy, customer delivery, payment, HOLD/booking, or Scenario Lab.

---

## Executive summary

Authorized Event Sales and Administrator employees can open a synthetic inquiry, use the new **Proposals** tab, create and duplicate alternatives, add catalog lines, edit permitted quantities/durations, reorder lines (drag-and-drop + Up/Down), review authoritative financial totals, and open an **internal** customer preview. Administrators can additionally add custom items and perform dollar price overrides with reasons. Existing Staff quote, booking, and schedule workflows remain mounted and gated as before (`canDeliver: false` unchanged).

---

## Phase 13B acceptance findings

| Area | Result |
|---|---|
| ProposalSet / Option / Revision / LineItem | Present and used by the builder |
| Catalog add / qty / duration / remove / reorder | Supported |
| Ad-hoc create + Event Sales denial | Supported |
| Duplicate preserves frozen custom economics | Supported |
| Revision immutability + VERSION_CONFLICT | Supported |
| WP baseline mix guard | Supported |
| Prior integration file | **One mega-test** (insufficient as independently reported cases) |

**Foundation fixes in 13C (clearly additive):**

- Expanded integration suite into **19 independently named cases**
- Thin services: `archiveProposalOption`, `overrideCatalogLineUnitPrice`, `getProposalCustomerPreview`, `listProposalCatalogCategories`, catalog `categoryId`/`kind` filters
- Fail-soft proposal set load on the inquiry page
- Catalog picker closes after a successful add
- DEV-only grant of `crm.proposals.custom_items.manage` onto Test Center B Administrators for E2E (does **not** mutate Production)

---

## Implemented workspace architecture

| Layer | Location |
|---|---|
| Domain services | `src/server/services/proposal/` |
| Server actions | `src/server/actions/proposals.ts` |
| View models | `src/modules/proposals/workspace-model.ts` |
| UI | `src/components/layout/proposal/*` |
| Tab shell | `EmployeeInquiryTabs` — optional `proposals` panel after Overview |
| Inquiry page | Loads set only when present; never auto-creates on open |

**Save model:** structural line mutations persist immediately with `expectedVersion` (Saved / Saving / Conflict). Option title/description use explicit **Save details**. Not dual autosave.

**Feature exposure:** Proposals tab rendered when `CRM_INQUIRIES_MANAGE` is present on the WP inquiry tabs path. Live Agent surface does not mount it. Front Desk without manage sees no editor.

---

## Interaction design highlights

- Compact alternative selector; sticky financial summary on large screens
- Catalog drawer with search + category filter; server-priced adds only
- Dollar override inputs; locked prices for Event Sales with explanation
- Custom items clearly labeled; no catalog auto-create
- Internal preview dialog: not sent, no token, no email, no acceptance
- Banner: approval/delivery remain on Staff quote; delivery stays gated

---

## Drag-and-drop

See [`DEPENDENCIES.md`](./DEPENDENCIES.md). `@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities` (React 19 compatible). Pointer + keyboard sensors; Up/Down buttons as alternatives. Reorder calls `reorderProposalLineItems` atomically.

---

## Authorization matrix (employee UI + server)

| Capability | Admin | Event Sales | Front Desk |
|---|---|---|---|
| Open Proposals workspace | Yes | Yes | No (tab hidden / no manage) |
| Catalog add / qty / reorder / duplicate | Yes | Yes | No |
| Custom items | Yes (`crm.proposals.custom_items.manage`) | Denied | Denied |
| Price override | Yes (`crm.quotes.price_override`) | Denied | Denied |
| Customer delivery / payment / HOLD | No (not offered) | No | No |

---

## Quality gates (actual)

| Gate | Result |
|---|---|
| Typecheck | Pass |
| Lint | Pass (0 errors; 5 warnings — 4 pre-existing + transient unused import, cleaned) |
| Unit | **1035 passed / 1 skipped** |
| Integration (proposal domain) | **19 passed** |
| Production build | Pass |
| Proposal E2E (`pnpm test:e2e:proposals`) | **7 passed** (4 auth setup + 3 role suites) |
| Quote E2E | **7 passed** (sequential re-run after parallel flake) |
| Employee E2E | First sequential: 56 pass / 77 skip / 3 fail (a11y label scope + transient nav). Targeted re-run of a11y + nav under `employee-admin`: **17 passed / 9 skipped / 0 failed** after scoping Unit price labels to Staff quote |

### Parallel-run note

Running quote + employee E2E concurrently against one local server produced transient failures (stale quote cents; schedule/nav timeouts). Sequential re-runs are the authoritative gate.

---

## Playwright acceptance

Script: `pnpm test:e2e:proposals`

- Administrator: create, catalog, qty, custom item ($→¢), override, reorder, duplicate, preview, no HOLD
- Event Sales: catalog edits, locked pricing, no custom/override UI, direct mutation probes rejected
- Front Desk: no proposal editing surface; schedule still reachable

---

## E2E skip classification (employee suite)

| Class | Meaning |
|---|---|
| Role/project exclusions | Specs not matched by `employee-event-sales` / `employee-front-desk` project `testMatch` (expected) |
| Cross-role skips inside files | `test.skip` when project role ≠ intended role |
| Fixture-dependent | Missing WP inquiry / empty schedule rows |
| Auth setup | Counted separately under `setup-clerk` / `setup-auth` |
| Unexpected | Must be investigated — not used to inflate passes |

Previous Phase 13B baseline: **59 passed / 77 skipped**. Skip volume is dominated by role-project exclusions, not missing 13C implementation.

---

## Screenshot index

Saved under `docs/design/phase-13c-screenshots/` (implemented UI, synthetic Test Center B):

| File | Subject |
|---|---|
| `02-multiple-proposal-alternatives.png` | Alternative selector |
| `03-active-proposal-editor.png` | Active editor |
| `04-catalog-picker.png` | Catalog drawer |
| `06-line-items-before-reorder.png` | Lines before reorder |
| `07-admin-custom-item-form.png` | Custom item form |
| `08-line-items-after-reorder.png` | After reorder |
| `09-proposal-duplication.png` | Duplicate |
| `10-financial-summary.png` | Financial summary |
| `11-internal-customer-preview.png` | Internal preview |
| `12-mobile-375-proposal-editor.png` | Mobile 375 |
| `13-mobile-430-proposal-editor.png` | Mobile 430 |
| `14-tablet-768-proposal-editor.png` | Tablet |
| `15-event-sales-locked-pricing.png` | Event Sales locked prices |

Not captured in this run: dedicated empty-first-open frame, category-filter-only frame, forced revision-conflict UI, multi-option comparison preview (comparison not implemented).

---

## Acceptance criteria table

| Criterion | Result |
|---|---|
| 13B checkpoint + independent integration cases | **Pass** (19) |
| Proposals tab in inquiry workspace | **Pass** |
| Multiple alternatives create/duplicate/recommend/archive | **Pass** |
| Catalog search/add with server pricing | **Pass** |
| Qty/duration edits | **Pass** |
| DnD + keyboard/Up-Down reorder persisted | **Pass** |
| Admin custom items | **Pass** |
| Event Sales custom/override denial | **Pass** |
| Financial summary from server | **Pass** (tax still 0 / 13D) |
| Explicit save + conflict handling | **Pass** |
| Internal preview only | **Pass** |
| No delivery / HOLD / payment | **Pass** |
| WP baseline / canDeliver preserved | **Pass** |
| Responsive mobile/tablet screenshots | **Pass** |
| Multi-tenant foundation tests | **Pass** |
| Quote E2E regression | **Pass** (sequential) |
| Employee E2E regression | A11y regression from Proposals Unit price label **fixed**; nav re-check passed under admin project |
| Docs FINAL-REPORT + stacked PR left open | **Pass** |

---

## Known limitations

- Tax/fees engine not wired into proposal totals (`taxCents` remains 0)
- WP staff-quote adapter not activated; Staff quote remains parallel
- Live Agent inquiry path does not mount Proposals tab
- Multi-option customer comparison preview not built
- Option reorder uses Earlier/Later controls (lines use dnd-kit)
- Historical revision browser is minimal (current draft primary)

## Remaining blockers

- Owner review of stacked PRs #33 / #34 / 13C before any merge
- Production security groups still lack `crm.proposals.custom_items.manage` until intentional provisioning (by design)

## Phase 13D recommendations

1. Tax/fee integration into proposal money
2. Availability check without HOLD from proposal drafts
3. Optional WP quote → proposal import adapter (explicit, provenance-preserving)
4. Richer revision history UI
5. Multi-alternative customer comparison preview (still internal until delivery phases)

---

## PR status

Implementation PR: [#35](https://github.com/rzounlom/magic-crm/pull/35) — **OPEN** (base: `phase-13b-proposal-domain-foundation` / Phase 13B [#34](https://github.com/rzounlom/magic-crm/pull/34); stacks with Phase 13A [#33](https://github.com/rzounlom/magic-crm/pull/33)). Do not merge/deploy automatically.
