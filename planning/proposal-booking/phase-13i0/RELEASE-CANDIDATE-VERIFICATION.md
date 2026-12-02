# Phase 13I-0 — Release candidate verification (non-Production evidence only)

**Date:** 2026-12-02
**Branch:** `phase-13i0-production-preflight`, stacked on `phase-13h1-release-blocker-remediation` (PR [#41](https://github.com/rzounlom/magic-crm/pull/41), head `f2368af`)
**Databases used:** DEV `ep-bold-art-avjy5nt4` (E2E servers and one read-only count) and TEST `ep-sparkling-bird-avsqbixx` (integration). **Production and Scenario Lab: not connected.**

## 1. Candidate identity

| Item | Value |
|---|---|
| Product code baseline | `f2368af` (13H.1 head). `git diff f2368af -- src prisma scripts package.json pnpm-lock.yaml playwright.config.ts next.config.ts` is **empty** |
| 13I-0 changes | E2E specs and helper only (P2-12), plus `planning/proposal-booking/phase-13i0/` |
| `origin/main` | `14c97e7` (unchanged since 13H; ancestor of this branch) |
| History above `main` | 20 commits, linear, 0 merge commits |
| New migration directories vs `main` | 6: `20261201120000`, `20261201180000`, `20261201190000`, `20261201200000`, `20261201210000`, `20261202010000` (37 directories total; `main` has 30, plus `migration_lock.toml`) |
| Scenario Lab files | None |
| `release/phase-13` branch | **Not created.** Creating it is runbook step 2 and happens after owner authorization (not part of 13I-0) |

## 2. Gate results on this tree

Playwright `retries` = 0. Authentication setup tests (`setup-clerk`, `setup-auth` × 3) are counted separately from business tests.

| Gate | Scope | Result | Evidence |
|---|---|---|---|
| Typecheck | `pnpm typecheck` | **Pass** | `evidence/typecheck.log` |
| Lint | `pnpm lint` | **0 errors**, 4 pre-existing warnings (`tools/wp-parity/…`, same as 13H.1) | `evidence/lint.log` |
| Unit | `pnpm test:unit` | **181 files; 1197 passed, 1 skipped** (expected PHP-unavailable placeholder). Includes resolver (15) and preflight (8) suites | `evidence/unit.summary.log` |
| Production build | `next build` (Turbopack) | **Pass** | `evidence/next-build.log` |
| **Legacy / pricing / communication integration (TEST)** | the 39 files 13H.1 did not re-run (all of `tests/integration/*.test.ts` except the 8-file booking batch and the 2 proposal fixture files; `tests/integration/proposal/` excluded) | **39 files, 175/175 passed** (843 s). Same count as 13H (175/175) | `evidence/integration-legacy-39-test.log` |
| Proposal integration (TEST) | `tests/integration/proposal` + nearby-search + token fixture | **Not re-run in 13I-0.** 13H.1: 6 files, 66/66 on identical product code | 13H.1 `evidence/gates/int-proposal.log` |
| Booking batch integration (TEST) | 8 files | **Not re-run in 13I-0.** 13H.1: 48/48 on identical product code | 13H.1 `evidence/gates/int-booking.log` |
| **Integration total across 13H.1 + 13I-0 on identical product code** | all 53 files | **289/289** (175 + 66 + 48) | — |
| **E2E dark (production build :3000, DEV, 0 capability rows, `E2E_EXPECT_PROPOSAL_WORKSPACE=off`)** | `proposal-dark`, `customer-proposals`, `proposal-communications`, `proposal-checkout`, `proposal-admin`, `proposal-event-sales`, `proposal-front-desk` | Run 1: **8 business passed, 1 failed, 5 skipped** (+4 setup passed). Front Desk re-run after the test fix: **1/1 passed**. Final: **9/9 business dark tests pass**; 5 skips are enabled-only tests | `evidence/e2e-dark-3000.log`, `evidence/e2e-dark-3000-front-desk-rerun.log` |
| **E2E enabled (next dev :3001, synthetic flags + org-scoped overrides for `magiccrm-test-center-b` only)** | same 7 projects | **9 business passed, 5 skipped, 0 failed** (+4 setup passed). Skips: 4 dark-only tests and the production-build-only checkout blocked path | `evidence/e2e-enabled-3001.log` |
| DEV capability rows (read-only) | `SELECT count(*) FROM organization_capability_settings` in a `READ ONLY` transaction | **0** | `evidence/capability-rows-dev.txt` |
| Quote + employee E2E regression (139 tests) | — | **Not re-run in 13I-0.** No product code changed; 13H.1: 62 passed, 77 classified skips, 0 failed | 13H.1 `evidence/gates/e2e-3001-regression.log` |
| Production preflight | — | **BLOCKED / NOT VERIFIED.** No credentials | `PRODUCTION-MIGRATION-PREFLIGHT.md` |

## 3. Failed intermediate runs (all of them)

| # | Run | Failure | Cause | Classification | Resolution |
|---|---|---|---|---|---|
| 1 | Dark E2E, first attempt (inside the agent sandbox) | 10 failed / 7 did not run before any page loaded: `bootstrap_check_in … MachPortRendezvousServer: Permission denied`, SIGTRAP | Chromium cannot register Mach ports in the agent sandbox | **Tooling / environment** | Re-ran outside the sandbox. The log was moved to `tmp/` and is not evidence |
| 2 | Dark E2E, `proposal-front-desk` | New dark assertion `Overview` tab visible: element not found (30 s) | Front Desk lacks inquiry permission, so the page shows "You don't have permission to perform this action." with no tablist. RBAC runs before the capability check, as designed | **Test defect** (my new assertion assumed a tablist for every role) | The assertion now waits for the `Inquiry` page heading, then asserts 0 Proposals tabs and 0 workspace elements. Re-run **1/1 passed** |

No product defect was found.

## 4. P2-12 resolution (E2E specs under a dark production build)

**Problem (13H.1):** the 13G/13H customer-preview, communications, checkout and role specs assumed a visible Proposals tab. Under 13H.1 the tab is absent on a dark production build, so those specs timed out at the tab.

**Change:** an explicit expectation flag, never auto-detection. A hidden tab must never turn into a silent skip.

- `tests/e2e/helpers/proposal-acceptance.ts`:
  - `isProposalWorkspaceExpectedOff()` reads `E2E_EXPECT_PROPOSAL_WORKSPACE=off`.
  - `expectProposalWorkspaceDark(page, baseURL, { inquiryPath, inquiryId })` asserts:
    - the inquiry renders (Overview tab visible);
    - **0** Proposals tabs and **0** `[data-proposal-workspace]`;
    - no server error;
    - `/proposal-preview/<inquiryId>` returns **HTTP 404** and does not render the customer experience.
  - `openProposalWorkspace` now **throws** if called while the expectation is `off`. When the tab is missing with the expectation `on`, it fails with a message that names the flag.

| Spec | Dark (`off`) on :3000 | Enabled (default) on :3001 |
|---|---|---|
| `customer-proposal` | New dark test: Admin identity check; no tab; preview 404 (desktop and 375 px); `/synthetic/proposal-experience/*` 404. Issued-link test asserts no tab, preview 404, **0 manifests, 0 requests, 0 reservations** on a fresh inquiry. Unknown-link test unchanged and passing | Unchanged; 4/4 passed |
| `proposal-communications` | No tab, preview 404, **0 manifests, 0 proposal communication events, 0 requests, 0 reservations** | Unchanged full lifecycle; 1/1 |
| `proposal-checkout` | Blocked-path test asserts no tab, preview 404, no synthetic deliver button, forged token and checkout URLs show the generic unavailable page, **0 attempts / bookings / reservations**. Happy path skips | Happy path 1/1; production-only blocked path skips (as in 13H/13H.1) |
| `proposal-admin`, `proposal-event-sales` | New dark test per role: identity check, no tab, preview 404. Builder tests skip | Builder tests 1/1 each; dark tests skip |
| `proposal-front-desk` | Explicitly asserts 0 Proposals tabs and 0 workspace after the page renders (previously the dark state was only tolerated in an `else`) | Unchanged |
| `proposal-capability-dark` (13H.1) | Unchanged, 1/1 | Skips (needs `off`) |

**Dark-build assertions were strengthened, not weakened:**

- The 13H production-build checkout assertions still run: the generic unavailable page for forged token and checkout URLs, and zero attempts, bookings and reservations. They are now preceded by stronger no-workspace and preview-404 assertions.
- Panel-level "Delivery is blocked" copy can no longer be reached on a dark build, because the panel does not exist. That state ("workspace on, delivery blocked under Production identity") remains covered by unit (`it.each` × 3 identities) and integration tests, as recorded in 13H.1 §8.

**Run commands:**

```bash
# Dark: production build, no capability rows, no overrides
E2E_EXPECT_PROPOSAL_WORKSPACE=off PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm exec playwright test \
  --project=proposal-dark --project=customer-proposals --project=proposal-communications \
  --project=proposal-checkout --project=proposal-admin --project=proposal-event-sales --project=proposal-front-desk

# Enabled: next dev :3001 with synthetic flags; export the same overrides to the runner (P3-12)
export MAGICCRM_CAPABILITY_OVERRIDES="$(pnpm exec tsx scripts/e2e-capability-overrides.ts)"
PLAYWRIGHT_BASE_URL=http://localhost:3001 pnpm exec playwright test <same projects>
```

P2-12: **RESOLVED.**

## 5. Server and environment hygiene

- `:3000` (`next start`): started with `MAGICCRM_CAPABILITY_OVERRIDES` unset. It ran under Production runtime identity, which ignores overrides anyway.
- `:3001` (`next dev`): synthetic delivery and full-payment allowlists set to the synthetic org id only; `EMAIL_PROVIDER=capture`; synthetic checkout; a per-run random payment secret. `livePayment` was never set.
- Both servers were stopped after evidence collection. No `next` process remains.
- No credentials appear in any evidence file. A scan for URLs with credentials, Neon passwords, Stripe/Resend keys, JWTs and email addresses found nothing.
