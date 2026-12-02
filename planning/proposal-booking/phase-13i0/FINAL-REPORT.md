# Phase 13I-0 — Production preflight and release-candidate readiness: final report

**Date:** 2026-12-02
**Branch:** `phase-13i0-production-preflight`, stacked on `phase-13h1-release-blocker-remediation` (PR [#41](https://github.com/rzounlom/magic-crm/pull/41), head `f2368af`)
**PR:** [#42](https://github.com/rzounlom/magic-crm/pull/42)
**Production:** **not connected, not read, not written, not deployed.** No authorized Production credentials exist in the agent environment. **Scenario Lab:** not connected. **No migration run, no merge, no push to `main`.** Phase 13I-1 was not started.

Documents in this folder:

- `PRODUCTION-IDENTITY-VERIFICATION.md`: BLOCKED, with owner unblock steps
- `PRODUCTION-MIGRATION-PREFLIGHT.md`: BLOCKED; read-only proof; the 18 + 12 rename inventory; the exact command
- `BACKUP-AND-RECOVERY-READINESS.md`: BLOCKED (no Neon/Vercel access)
- `RELEASE-CANDIDATE-VERIFICATION.md`: gates, P2-12 resolution, failed runs
- `UPDATED-DARK-DEPLOYMENT-RUNBOOK.md`: supersedes the 13H.1 runbook; adds the partial-13B failure procedure
- `UPDATED-RELEASE-READINESS-MATRIX.md`
- `MULTI-TENANT-INTEGRATION-ROADMAP.md`: Stripe, Resend and onboarding (proposed, not approved)
- `evidence/`

## 1. Executive summary

- **Production preflight, identity, backup and Vercel audits are BLOCKED / NOT VERIFIED.**
  - The workspace contains only DEV (`ep-bold-art-avjy5nt4`), TEST (`ep-sparkling-bird-avsqbixx`) and Scenario Lab (`ep-lucky-hall-av5j542n`, never connected) database URLs.
  - There is no Vercel link, and no Vercel or Neon CLI. The shell has no database variables.
  - No Production host was guessed. The owner steps to supply a read-only Production URL and the expect-host fragment are in `PRODUCTION-IDENTITY-VERIFICATION.md` §4.
- **The preflight is read-only.**
  - Every query runs inside `sql.begin("read only", …)` (`scripts/phase-13-migration-preflight.ts` line 76).
  - It issues five `SELECT`s and no other SQL, and requires `--expect-host`.
- **13H.1 reconciled.**
  - The PR #41 head `f2368af` equals the local branch base, and the tree was clean.
  - `.tmp-13h1-rehearsal/` is gitignored (`.gitignore:77`), and none of its files are tracked.
  - Evidence lives under `phase-13h1/evidence/`.
  - The diff against 13H contains no credentials: only host fragments, no passwords or keys.
- **Legacy integration re-run on TEST: 39 files, 175/175 passed.** That completes integration coverage on the 13H.1 product code at 289/289 across all 53 files.
- **P2-12 resolved.**
  - Proposal E2E specs now take an explicit `E2E_EXPECT_PROPOSAL_WORKSPACE=off`. Under it they assert: no Proposals tab, preview **404**, and zero manifests, requests, communications, attempts and reservations.
  - Dark build: **9/9 business tests pass**. Enabled path on :3001: **9/9**.
- **New finding P2-13 (procedure).** The 13H.1 runbook's `pnpm db:deploy` also migrates TEST and is exposed to `.env.local` override. The runbook now uses `prisma migrate deploy` from a clean checkout.

## 2. Reconciliation of 13H.1 (PR #41)

| Check | Result |
|---|---|
| PR #41 state / head | OPEN; `f2368af8019c…` = `origin/phase-13h1-release-blocker-remediation` = this branch's base |
| Working tree at start | Clean |
| `.tmp-13h1-rehearsal` | `.gitignore:77`; `git check-ignore` confirms it; 0 tracked files |
| Evidence location | `planning/proposal-booking/phase-13h1/evidence/` (gates, e2e, rehearsal, preflight DEV/TEST, constraint inspection) |
| Secrets in the 13H→13H.1 diff | None. Scanned for credentialed postgres URLs, `npg_`, Stripe/Resend keys and JWTs. Only DEV/TEST host fragments appear (13 and 11 occurrences), which are not credentials |
| Tracked env files | Only the `*.example` files; `.env.e2e.example` gained documentation comments only |
| Linear history | 20 commits above `origin/main` `14c97e7`, 0 merges |

## 3. Gate counts (details: `RELEASE-CANDIDATE-VERIFICATION.md` §2)

| Gate | Result |
|---|---|
| Typecheck | Pass |
| Lint | 0 errors, 4 pre-existing warnings |
| Unit | 181 files; 1197 passed, 1 skipped (expected) |
| Build | Pass |
| Legacy integration (TEST, 39 files) | **175/175** |
| Proposal (66) + booking (48) integration | Not re-run; 13H.1 results on identical product code |
| E2E dark :3000 | 9/9 business (after one test fix; see §5) + 4 setup; 5 expected skips |
| E2E enabled :3001 | 9/9 business + 4 setup; 5 expected skips; 0 failed |
| DEV capability rows (read-only) | 0 |
| Production preflight | **BLOCKED** |

## 4. P2-12 change summary

Files changed:

- `tests/e2e/helpers/proposal-acceptance.ts`
- `customer-proposal`, `proposal-communications`, `proposal-checkout`, `proposal-admin`, `proposal-event-sales` and `proposal-front-desk` acceptance specs

No product code changed.

- **Disabled path** (dark build, `E2E_EXPECT_PROPOSAL_WORKSPACE=off`):
  - each spec asserts the absence of the workspace and a preview 404;
  - specs that create a fresh fixture inquiry also assert in the database that no proposal delivery, request, communication, checkout or reservation exists;
  - `openProposalWorkspace` refuses to run.
- **Enabled path** (synthetic on :3001): unchanged assertions, all passing.
- **Not weakened:** the 13H forged-link and checkout-URL "unavailable" assertions and the zero-row checks still run on the dark build. Panel-level "blocked" copy is unreachable without a workspace; that case stays covered by unit and integration tests.

## 5. Failed intermediate runs

| # | Run | Cause | Classification | Resolution |
|---|---|---|---|---|
| 1 | Dark E2E inside the agent sandbox | Chromium Mach-port permission denied (SIGTRAP) before any page loaded | Tooling / environment | Re-ran outside the sandbox |
| 2 | Dark `proposal-front-desk` | My new assertion expected an Overview tab, but Front Desk is RBAC-refused the inquiry and the page has no tablist | Test defect (13I-0) | Wait for the `Inquiry` heading, then assert 0 tabs and 0 workspace. Re-run 1/1 |

No product defects.

## 6. Readiness verdicts (details: `UPDATED-RELEASE-READINESS-MATRIX.md`)

| # | Category | 13H.1 | **13I-0** |
|---|---|---|---|
| 1 | Synthetic E2E demonstration | READY WITH CONDITIONS | **READY WITH CONDITIONS** |
| 2 | Main integration (code) | READY WITH CONDITIONS | **READY WITH CONDITIONS** (merge = deploy; gated by #3, #4) |
| 3 | Production schema migration | NOT VERIFIED | **NOT VERIFIED (BLOCKED: no Production credentials)** |
| 4 | Production dark deployment | READY WITH CONDITIONS | **NOT READY.** Code evidence is complete, but it cannot execute before #3, and the Vercel env/build, identity and backup are unverified |
| 5 | Employee workspace activation | NOT READY | NOT READY |
| 6 | Live proposal email | NOT READY | NOT READY |
| 7 | Live inbound email | NOT READY | NOT READY |
| 8 | Customer proposal acceptance | NOT READY | NOT READY |
| 9 | Live checkout / payment | NOT READY | NOT READY |
| 10 | Full operational booking | NOT READY | NOT READY |

## 7. Blockers

**Owner-only. No agent action can clear them without authorized access.**

1. **Production identity:** endpoint id, database name, Vercel ↔ Neon agreement (`PRODUCTION-IDENTITY-VERIFICATION.md` §4 steps 1–2).
2. **Read-only Production credential:** `MAGICCRM_PREFLIGHT_DATABASE_URL` (direct, non-pooler; read-only role preferred) and the full endpoint id for `--expect-host` (§4 steps 3–5).
3. **Production preflight result:** must be `SAFE TO DEPLOY`, with 30 applied rows, 30 pending and 0 failing, plus the 18 FK definitions reviewed.
4. **Backup / PITR:** retention window, restore owner, pre-migration restore point, and acceptance of the loss window (`BACKUP-AND-RECOVERY-READINESS.md` B1–B5, B9).
5. **Vercel audit:** no synthetic, override or capture env vars in Production; the build runs no migrations; the instant-rollback path is known (B6–B8).
6. **Owner authorizations:** runbook approval, merge strategy (one `release/phase-13` PR, merge commit), release SHA, window, operator and observer.

**Engineering follow-ups (non-blocking for the dark deploy once the runbook is followed):**

- P2-13: code guard for production `migrate deploy`.
- P2-2…P2-11 and P3 items as in 13H/13H.1.

## 8. Servers and hygiene

- `:3000` (`next start`, DEV, no overrides) and `:3001` (`next dev`, synthetic flags and overrides for `magiccrm-test-center-b` only) were both **stopped**. No `next` process remains.
- The integration suite ran only against TEST, with the isolation guards in `scripts/load-test-env.mjs` and `tests/helpers/test-database.ts`.
- The only DEV database access outside the app servers was one read-only `count(*)`.
- Evidence logs contain no credentials (scanned).

## 9. Branch and PR

- Branch `phase-13i0-production-preflight` → base `phase-13h1-release-blocker-remediation`.
- PR: [#42](https://github.com/rzounlom/magic-crm/pull/42) (base `phase-13h1-release-blocker-remediation`, OPEN, not merged).
- PRs #33–#41 remain OPEN. Nothing was merged.

**STOP.** Phase 13I-0 is complete pending owner action on §7. Phase 13I-1 (deployment execution) has not been started.
