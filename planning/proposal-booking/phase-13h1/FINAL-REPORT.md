# Phase 13H.1 — Release blocker remediation and dark deployment acceptance: final report

**Date:** 2026-12-01
**Branch:** `phase-13h1-release-blocker-remediation`, stacked on `phase-13h-acceptance-release-readiness` (PR [#40](https://github.com/rzounlom/magic-crm/pull/40), head `5a59856`)
**PR:** [#41](https://github.com/rzounlom/magic-crm/pull/41)
**Production:** not connected, not read, not written, not deployed. **Scenario Lab:** not connected. **No PR merged.**

Supporting documents in this folder:

- `FEATURE-EXPOSURE-ARCHITECTURE.md`
- `FEATURE-EXPOSURE-ACCEPTANCE.md`
- `MIGRATION-BLOCKER-ANALYSIS.md`
- `MIGRATION-REHEARSAL-EVIDENCE.md`
- `UPDATED-PRODUCTION-RELEASE-RUNBOOK.md`
- `UPDATED-RELEASE-READINESS-MATRIX.md`
- `evidence/`

## 1. Executive summary

Both P1 release blockers left open by Phase 13H are resolved with implementation and test evidence.

- **P1-D, employee exposure control.**
  - **Mechanism.** A single fail-closed capability resolver now gates every Phase 13 operational surface. It is backed by a new additive table, `organization_capability_settings`. Every flag defaults to false, and no rows were inserted.
  - **Enforcement.** It happens in the services that every server action and route calls. The inquiry page omits the Proposals tab; the internal preview returns 404.
  - **Production identity.** Delivery, customer access and checkout are forced off, and live payment is always off.
  - **Recovery.** Verified-payment recovery deliberately does not depend on checkout initiation.
- **P1-E, migration rehearsal and the 13B renames.**
  - **Rehearsal.** The full release sequence ran against a disposable PostgreSQL 16 database from the real `main` baseline (`14c97e7`, 30 migrations): it applied cleanly, re-ran as a no-op, and legacy row content hashes were identical.
  - **Rename risk.** The 13B migration is kept immutable, because it is applied on DEV/TEST and its checksum must not change. A tested **read-only preflight** gates the release instead.
  - **New finding.** A failure inside 13B is **not atomic**: rehearsed, it leaves a partial schema. Running the preflight against Production before `migrate deploy` is therefore mandatory.

**Verdict changes:**

- Main integration moves to **READY WITH CONDITIONS**.
- Production dark deployment moves to **READY WITH CONDITIONS**.
- Production schema migration stays **NOT VERIFIED** until the Production preflight is run (rehearsal: verified).
- Every activation verdict stays **NOT READY**.

## 2. Original P1 findings (verbatim intent from 13H)

| ID | 13H finding | Evidence in 13H |
|---|---|---|
| P1-D | The employee Proposals workspace had no dark-deployment exposure control. Merging the stack would let Administrators and Event Sales author and approve proposals in Production immediately. | `src/app/app/inquiries/[id]/page.tsx` rendered the panel on `canManage` alone, and the services checked only RBAC. 13H screenshot 20 showed delivery-panel actions on a production build. |
| P1-E | Migration rehearsal was not verified, including 18 unguarded `RENAME CONSTRAINT`s in 13B. | No local PG; no disposable DB; `MIGRATION-ACCEPTANCE.md` §4/§6 |

## 3. Root cause

- **P1-D.** Phase 13 had environment-level gates for synthetic customer paths, but no **tenant-level** activation concept. Employee surfaces depended only on RBAC, which is permanent, so "deployed" meant "on".
- **P1-E.** Prisma's drift alignment produced plain renames against names that only `main`'s history guarantees. There was also no rehearsal tooling. The workstation now has Homebrew PostgreSQL 16, which was used as an ephemeral instance.

## 4. Implemented corrections

| Area | Change | Files |
|---|---|---|
| Types | 5 capability keys; frozen disabled default; Production force-off list | `src/types/proposal-capabilities.ts` |
| Resolver | Row → non-prod org-scoped override → Production force-off → live payment off. Read errors fail closed and are logged. `require*` helpers throw `CAPABILITY_DISABLED` | `src/server/services/proposal/capability-resolver.ts`, `runtime-identity.ts` (moved out of `customer-presentation`) |
| Persistence | Additive `organization_capability_settings` (1:1, FK cascade, all `DEFAULT false`, no backfill) | `prisma/schema.prisma`, `prisma/migrations/20261202010000_organization_capability_settings/` |
| Enforcement | Workspace check added to proposal, approval, availability, itinerary, enhancements, preview, communications, revoke, draft-from-issued, employee responses and Home attention. Delivery requires workspace + delivery. Token access and inbound require access. Checkout offer, quote, initiation and payment submission require checkout. Recovery and confirmation are ungated | `src/server/services/proposal/*.ts` (12 files), `src/server/errors.ts` |
| UI | Proposals tab and panel omitted when the workspace is off | `src/app/app/inquiries/[id]/page.tsx` |
| Migration safety | Pure preflight module and a read-only CLI with host guard | `src/server/ops/migration-rename-preflight.ts`, `scripts/phase-13-migration-preflight.ts` |
| Tests | Unit: resolver (15 cases), preflight (8), fixture updates. Integration: 4 capability tests + opt-in for domain/ops/delivery/checkout suites. E2E: dark spec + `proposal-dark` project | `tests/unit/proposal/capability-resolver.test.ts`, `tests/unit/migration-rename-preflight.test.ts`, `tests/integration/proposal/*`, `tests/helpers/proposal-capabilities.ts`, `tests/helpers/cleanup-test-organizations.ts`, `tests/e2e/proposal-capability-dark.acceptance.spec.ts`, `playwright.config.ts` |
| Tooling | Org-scoped override emitter (refuses any slug other than the synthetic tenant); `postgres` dev dependency for the preflight; E2E env docs | `scripts/e2e-capability-overrides.ts`, `package.json`, `.env.e2e.example` |

No proposal builder redesign, no booking engine change, no provider, no live email. All approved Phase 13 behavior is preserved, as the regression results below show.

## 5. Capability definitions, dependencies, authorization, tenant isolation, disabled behavior

These are specified in `FEATURE-EXPOSURE-ARCHITECTURE.md` and proven in `FEATURE-EXPOSURE-ACCEPTANCE.md`:

- §1 definitions and enforcement points;
- §2 dependency matrix;
- §3 fail-closed table;
- §4 acceptance matrix (all disabled, workspace only, communication, checkout, malicious config);
- §5 multi-tenant isolation;
- §7 Generations safeguards;
- §8 who may change capabilities.

Key facts:

- RBAC runs before the capability check, so Front Desk still gets `AuthorizationError`.
- Administrators get `CAPABILITY_DISABLED`; admin status confers nothing.
- No action accepts capability input.
- Capabilities are resolved per request from the trusted `ctx.organizationId`, or from the manifest's own organization, with no cache.
- No tenant identity appears anywhere in the resolver.

## 6. Transaction recovery preservation

- The 13H fixes P1-A, P1-B and P1-C are intact: `proposal checkout recovery (postgres)` passes **6/6** on the 13H.1 tree.
- New test: with `customerCheckout` off, new checkout, quote and payment submission return `CAPABILITY_DISABLED`. An aged `PAYMENT_VERIFIED` attempt is still reported, recovered (`attempted 1, confirmed 1`) and staff-retried (`CONFIRMED / SUCCEEDED`). Exactly one booking exists, and the existing HOLD becomes the booked reservation.
- Recovery cannot start a new transaction.

See `FEATURE-EXPOSURE-ACCEPTANCE.md` §6 for which mid-flight states were not individually rehearsed.

## 7. Migration findings

| Topic | Result | Detail |
|---|---|---|
| History findings | DEV/TEST at 38 rows (36 branch + 2 Scenario Lab). 13B applied with its checksum intact. The capability migration was already applied to both; nothing was re-applied | MIGRATION-BLOCKER-ANALYSIS §3, REHEARSAL §8 |
| Exact rename analysis | 18 constraint + 12 index renames in `20261201120000…/migration.sql` lines 128–257. Tables, source names and target names are listed | MIGRATION-BLOCKER-ANALYSIS §2 |
| Strategy | 13B immutable + mandatory read-only preflight. Contingency: a reviewed pre-13B normalization migration, only if Production is BLOCKED | MIGRATION-BLOCKER-ANALYSIS §6 |
| Rehearsal environment | Local PG 16.16, `localhost:54329`, synthetic data, disposable | REHEARSAL §1 |
| Baseline | 30 migrations applied; preflight 30 pending / 0 failing | REHEARSAL §2 |
| Complete sequence | 6 migrations applied in order; 36 rows; 12 tables; capability defaults false; 0 rows | REHEARSAL §3 |
| Repeatability | Re-runs: "No pending migrations"; 36 distinct checksums | REHEARSAL §4 |
| Legacy preservation | Counts and booking total unchanged. **Content hashes of 15 legacy tables identical** | REHEARSAL §5 |
| Failure rehearsal | A drifted name makes the preflight BLOCK. Running `deploy` anyway gives P3018 with a **partial apply** (13 of 30 renames plus new tables) | REHEARSAL §6 |
| Application compatibility | No build step runs migrations. Schema must be migrated before code. The pre-13 app on the migrated schema is verified by inspection only | REHEARSAL §7 |
| Residual drift | 4 name-only differences on 13D objects (P3-11) | REHEARSAL, evidence `10-schema-drift.txt` |

## 8. Production-build dark-deployment simulation

Setup:

- local `next start` on :3000, using production build semantics (`NODE_ENV=production` gives Production identity);
- DEV database `ep-bold-art-avjy5nt4`, which has 0 capability rows;
- no overrides (they would be ignored anyway);
- DEV Clerk only.

Results:

- The `proposal-dark` E2E passed **1/1**: no Proposals tab and no workspace element; Staff quote renders; Home, Bookings and Schedule render with no server error; `/proposal-preview/[inquiryId]` returns **404**. Screenshots 01–06.
- Delivery, customer access, checkout, payment and inbound under Production identity are blocked even if a stored row is all-on (unit `it.each` × 3 identities; integration). The 13H production-block coverage of HOLDs, booking confirmation, email and staff retry is unchanged.
- No new operational proposal data is created while disabled. The integration test asserts 0 `proposal_sets` and 0 `proposal_customer_requests`.

**Limitation (P2-12).** The 13H browser specs that exercised blocked delivery and checkout on :3000 need the Proposals tab. Under 13H.1 the tab is absent on a dark production build, so those specs now stop at the tab (see §10, runs 1–2). A browser run of "workspace on, delivery blocked" on a production build would need a stored DEV capability row (workspace only) for the synthetic tenant. It was not created, and the behavior is covered by unit and integration tests.

## 9. Regression results (13H.1 working tree)

Servers:

- :3000 is `next start -H localhost` (production build, dark).
- :3001 is `next dev -H localhost` with synthetic flags (`EMAIL_PROVIDER=capture`, synthetic delivery/full-payment allowlist = DEV `magiccrm-test-center-b` only, synthetic checkout, per-run payment secret) and `MAGICCRM_CAPABILITY_OVERRIDES` for that org only, with live payment never set.

Playwright `retries` = 0. Authentication setup tests are listed separately from business tests.

| Gate | Scope | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | **Pass** |
| Lint | `pnpm lint` | **0 errors**, 4 pre-existing warnings (`tools/wp-parity/...`) |
| Unit | `pnpm test:unit` | **181 files; 1197 passed, 1 skipped** (the expected PHP-unavailable inverse placeholder, as in 13H) |
| Proposal integration (TEST): domain, ops, delivery, checkout + recovery + capability, nearby-search, token fixture | `pnpm test:integration tests/integration/proposal` | **6 files, 66/66 passed** (8.1 min) |
| Booking / holds / confirmation / schedule / cross-tenant integration (TEST) | 8 files: `booking-confirmation`, `booking-transaction-safety`, `pending-bookings`, `phase-3b-holds`, `staff-hold-operations`, `staff-confirmation-operations`, `master-schedule-board`, `tenant-isolation` | **48/48 passed** (4.3 min). With the proposal batch: 114, which is the 13H batch of 110 plus 4 new capability tests |
| Legacy, pricing, communication integration (TEST) | 39 files | **Not re-run in 13H.1.** 13H.1 touches only proposal services, the cleanup helper (one new table added child-first) and new files; 13H result 175/175 |
| Migration rehearsal | local PG 16 | **Pass**: baseline, full sequence, re-run, content hashes, failure-blocked (see §7) |
| Migration preflight on DEV / TEST | read-only | **SAFE TO DEPLOY** on both (30/30 `ALREADY_MIGRATED_OK`) |
| Production build | `pnpm build` | **Pass** |
| Feature exposure / Production fail-closed (dark) | `proposal-dark` on :3000 | **1/1 passed** |
| Customer proposal E2E | :3001 | **4/4 passed** |
| Proposal communications E2E | :3001 | **1/1 passed** |
| Proposal checkout E2E | :3001 | **1 passed** (full lifecycle: enhancements → checkout → failed then successful synthetic payment → confirmed booking); **1 skipped** (production-build-only blocked path; expected server-mode skip) |
| Employee proposal E2E (Admin / Event Sales / Front Desk) | :3001 | Admin **1/1**, Front Desk **1/1**, Event Sales **1/1** on re-run (run 1 failed: harness, see §10 #3) |
| Quote E2E + employee workspace E2E (3 role projects) | :3001, one run | **139 tests: 62 passed (4 setup, 3 quote business, 55 employee business), 77 skipped, 0 failed**. The 77 skips are the same role-project exclusions classified in 13H |
| Screenshot capture (enabled synthetic) | `test:e2e:proposal-checkout:screenshots` on :3001 with org-scoped overrides | **19 captured**, first attempt |
| Auth setup | Clerk testing token + 3 roles | passed in every run |

## 10. Failed intermediate runs (all of them)

| # | Run | Failure | Cause | Classification | Resolution |
|---|---|---|---|---|---|
| 1 | 13H `customer-proposals` on :3000 (dark), 23:2x | Internal-preview test timed out waiting for the `Proposals` tab | The tab is intentionally absent on a dark production build | **Expected behavior** under 13H.1; test assumes workspace (P2-12) | Covered by the dark spec; the same spec passes 4/4 on :3001 |
| 2 | 13H checkout/customer/comms projects on :3000 (dark), second attempt | Same as #1 on the first test; the run was stopped | Same | **Expected** | Same |
| 3 | `proposal-event-sales` on :3001, run 1 | Out-of-process probe `e2e-probe-proposal-auth.ts` (adhoc) returned "This feature is not enabled for your organization" | The probe calls services directly against DEV and inherits the **Playwright runner's** env, which lacked `MAGICCRM_CAPABILITY_OVERRIDES` | **Test harness** (procedure), not product. The service correctly failed closed | Re-run with the overrides exported to the runner: **1/1 passed**. Documented in `.env.e2e.example` (P3-12) |
| 4 | `proposal-event-sales` re-run with overrides | `browserContext.close: ENOENT … traces/resources/*.jsonl` after the test body completed | Playwright's trace writer lost an artifact file in `test-results/` | **Tooling** (Playwright tracing) | Re-run with `--trace=off`: **1/1 passed** |
| 5 | 13H checkout/customer/comms projects on :3000, attempt after a turn boundary | `net::ERR_CONNECTION_REFUSED` on all 7 tests | The background `next start` had been terminated; its log shows no crash | **Operator / infrastructure** | Server restarted. The rerun then reproduced #1, as expected for a dark build |
| 6 | Second `next dev :3001` start | `EADDRINUSE` | Server already started | **Operator** | None needed |

No product defect was found in any failed run.

## 11. Remaining skips

- **Unit (1):** the PHP-unavailable inverse placeholder, unchanged from 13H.
- **Checkout E2E on :3001 (1):** the production-build blocked path. This is the same server-mode skip as in 13H.
- **Proposal checkout integration:** 6 tests are skipped when the filtered verbose run (`-t capability|recovery`) is used. That is a filter skip only; the full proposal run executed all 66.
- **Employee E2E:** role-project exclusions follow the 13H classification (`../phase-13h/ROLE-COVERAGE-AND-SKIPS.md`); counts are in §9.

## 12. Screenshot index (`docs/design/phase-13h1-screenshots/`)

Production build :3000, DEV, all capabilities off, Administrator, `magiccrm-test-center-b`:

| File | Shows |
|---|---|
| `01-inquiry-no-proposals-tab.png` | Inquiry workspace with Overview / Staff quote / Recommendations / Activity tabs. **No Proposals tab** |
| `02-inquiry-staff-quote-still-available.png` | Legacy staff quote editor fully functional with Proposals disabled |
| `03-home.png` | Employee Home with no proposal attention tiles |
| `04-bookings.png` | Existing Bookings |
| `05-schedule.png` | Existing Master Schedule |
| `06-proposal-preview-not-found.png` | Direct `/proposal-preview/<inquiryId>` gives **404** |

`enabled-synthetic/` holds 19 files from `next dev` :3001 with capabilities enabled **only** for `magiccrm-test-center-b` through the non-production override. This is the "tenant A enabled" state:

| Files | Shows |
|---|---|
| `01`–`03` | Enabled employee workspace: enhancement picker, enhancements panel, synthetic delivery captured (not emailed) with issued manifest and timeline |
| `04`–`08` | Customer optional enhancements; checkout with deposit and pay-in-full; full page; mobile |
| `09`–`12` | Synthetic payment pending; Master Schedule HOLD; payment failed; payment canceled |
| `13`–`15` | Booking confirmed ($90 + 2 × $18.99 = $127.98; 30% deposit $38.39 paid; $89.59 remaining); customer booked state; mobile |
| `16`–`18` | Employee Bookings list, booking detail, Master Schedule booked |
| `19` | Checkout link unavailable after the booking is complete |

**Not captured** (brief §32 items without a browser image; behavior is covered by the tests named):

- Event Sales pricing restrictions: E2E `proposal-event-sales` on :3001;
- employee-only mode with delivery blocked: integration;
- tenant B disabled: integration;
- production-build blocked customer access and checkout: unit, integration, and 13H screenshots 20–21;
- confirmed booking visible after deactivation, and authorized reconciliation: integration.

## 13. Updated defect register

| ID | Severity | Status | Summary |
|---|---|---|---|
| P1-A/B/C | P1 | Fixed (13H), **re-verified** | Checkout durability and race fixes |
| **P1-D** | P1 | **RESOLVED** | Exposure control: resolver + table + server enforcement + UI omission + tests |
| **P1-E** | P1 | **RESOLVED** (code/rehearsal) | Rehearsal done; preflight gate. Production preflight is a runbook precondition |
| P2-2 … P2-11 | P2 | Open (unchanged) | See `../phase-13h/DEFECT-REGISTER.md` |
| **P2-12** | P2 | **New, open** | 13H production-build browser specs for blocked delivery/checkout assume a visible workspace. Under dark they stop at the tab. Needs a workspace-only DEV fixture row, or conditional skips |
| P3-1 … P3-10 | P3 | As in 13H | — |
| **P3-11** | P3 | **New, open** | 4 name-only schema/migration differences on 13D objects (`proposal_itinerary_entries` × 3, `proposal_revisions` × 1) |
| **P3-12** | P3 | **New, mitigated** | Out-of-process E2E probes need `MAGICCRM_CAPABILITY_OVERRIDES` in the Playwright runner env (documented) |
| Finding | — | Documented | A 13B failure under `migrate deploy` is non-atomic (partial apply). The runbook makes the preflight mandatory |

Totals: P0 0. P1 5 found, **5 fixed / resolved**, 0 open. P2 12 found (1 fixed in 13H, 11 open). P3 12 found (1 fixed, 11 open; P3-12 mitigated).

## 14. PR ancestry and merge recommendation

| PR | Head → base | State |
|---|---|---|
| [#33](https://github.com/rzounlom/magic-crm/pull/33) | 13A → `main` | OPEN |
| [#34](https://github.com/rzounlom/magic-crm/pull/34) | 13B → `main` | OPEN |
| [#35](https://github.com/rzounlom/magic-crm/pull/35)–[#39](https://github.com/rzounlom/magic-crm/pull/39) | 13C…13G, each on its predecessor | OPEN |
| [#40](https://github.com/rzounlom/magic-crm/pull/40) | 13H → 13G | OPEN |
| 13H.1 (this) | `phase-13h1-release-blocker-remediation` → `phase-13h-acceptance-release-readiness` | [#41](https://github.com/rzounlom/magic-crm/pull/41), OPEN |

- `origin/main` is still `14c97e7`, which is the merge-base.
- History is linear: 13A → … → 13H (`5a59856`) → 13H.1.
- No Scenario Lab files are present.
- **Recommendation (unchanged in shape):** do not merge stacked PRs one at a time. Create `release/phase-13` from the 13H.1 head, open one PR into `main`, re-run the gates, and merge with a merge commit **only after** the runbook's Production preflight and migration steps. Close #33–#40 and this PR as merged through the release PR.

## 15. Runbook, readiness verdicts and owner decisions

- **Runbook:** `UPDATED-PRODUCTION-RELEASE-RUNBOOK.md`. It has 14 steps, and owner-approval steps are marked `[OWNER]`.
- **Verdicts:** `UPDATED-RELEASE-READINESS-MATRIX.md`.

| # | Category | Verdict |
|---|---|---|
| 1 | Synthetic E2E demonstration | READY WITH CONDITIONS |
| 2 | Main integration | **READY WITH CONDITIONS** |
| 3 | Production schema migration | **NOT VERIFIED** (rehearsal verified; Production preflight pending) |
| 4 | Production dark deployment | **READY WITH CONDITIONS** |
| 5 | Employee workspace activation | NOT READY |
| 6 | Live proposal email delivery | NOT READY |
| 7 | Live inbound email | NOT READY |
| 8 | Customer proposal acceptance | NOT READY |
| 9 | Live checkout and payment | NOT READY |
| 10 | Full operational customer booking | NOT READY |

**Owner decisions** (13H register, `../phase-13h/OWNER-DECISION-REGISTER.md`, all preserved). Classified by what each blocks:

| Blocks | Decisions |
|---|---|
| Code integration and dark deployment | Merge strategy approval; runbook approval; authorization for the first read-only Production preflight; backup/PITR confirmation |
| Schema migration | Same as above, plus a BLOCKED-preflight contingency, if it happens |
| Employee workspace activation | D19 (which tenant and when; who writes the row), D21 (legacy quote transition) |
| Customer delivery / communication | D5–D9, D11, D16 |
| Customer checkout | D2–D4, D10, D12–D17, D22 |
| Live payment | Provider selection and adapter (D2/D3) |

Payment-provider and live-email decisions are **not** required for the dark deployment, because those features are force-off in code.

## 16. Remaining blockers

- **Dark deploy:** owner authorization; a passing Production preflight (PG ≥ 15, 30 pending renames, 0 failing); backup confirmation. There are no code blockers.
- **Activation:** see the verdicts for #5–#10.

## 17. Branch, PR and server status

- Branch `phase-13h1-release-blocker-remediation` is pushed. PR: [#41](https://github.com/rzounlom/magic-crm/pull/41) (base `phase-13h-acceptance-release-readiness`, OPEN, not merged).
- All existing Phase 13 PRs (#33–#40) remain OPEN.
- Local servers: :3000 `next start` and :3001 `next dev` were stopped after evidence collection, and the local PostgreSQL 16 rehearsal instance (`localhost:54329`) was stopped and its data directory (`/tmp/magiccrm-13h1-pg`) removed. No `next` processes remain.
- `.tmp-13h1-rehearsal/` is git-ignored; key evidence is copied to `evidence/`.

**STOP.** Phase 13H.1 is complete pending owner review. Phase 13I has not been started.
