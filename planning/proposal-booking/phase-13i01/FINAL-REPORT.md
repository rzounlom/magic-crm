# Phase 13I-0.1 — Production access unblocking & final read-only preflight

**Date:** 2026-12-02  
**Branch:** `phase-13i0-production-preflight` (documentation update on existing PR [#42](https://github.com/rzounlom/magic-crm/pull/42))  
**Frozen release candidate (product + 13I-0 gates):** `5252445a7dc0171abf7617abc189b3fc9f8efa9f`  
**Current Production:** commit `14c97e7` on Vercel Ready deployment `dpl_D9zhHBbVSVjzzPsVkRaYYoS5uzwf`  
**Writes:** none to Production schema/data/env; no merge; no deploy; Scenario Lab not connected.  
**Phase 13I-1:** not started.

Documents:

- `OWNER-PRODUCTION-ACCESS-SETUP.md`
- `FINAL-PRODUCTION-PREFLIGHT.md`
- `BACKUP-AND-RECOVERY-VERIFICATION.md`
- `VERCEL-PRODUCTION-CONFIGURATION-VERIFICATION.md`
- `RELEASE-AUTHORIZATION-REQUEST.md`
- `UPDATED-RELEASE-READINESS-MATRIX.md`
- `evidence/`

## 1. Executive summary

Authorized Neon + Vercel CLI access **was** available in this phase. That unblocked infrastructure inspection that Phase 13I-0 could not perform.

Findings:

1. **Vercel Production** project is `rzounloms-projects/magic-crm`, Production branch `main`, currently serving Phase 12O commit `14c97e7`.
2. **Neon integration** for that project is `magic-crm-qa` (`cool-lab-28657038`), PostgreSQL **18**, plan `free_v3`, history retention **6 hours**.
3. Neon branch `main` is marked the **Vercel Production branch** and uses endpoint **`ep-bold-art-avjy5nt4`** — the same host this workspace calls DEV.
4. Read-only constraint preflight against that endpoint: **`SAFE TO DEPLOY`**, all **18** constraints and **12** indexes `ALREADY_MIGRATED_OK`. Phase 13 migrations are **already applied**; capability settings table exists with **0** rows.
5. Production env has **no** `DIRECT_URL`; `DATABASE_URL` Secret is not readable via CLI pull; Neon `MCRM_*` vars also attach to Preview.
6. **Dark deployment remains NOT READY** until the owner accepts or replaces the shared DEV/Production topology and addresses PITR retention / `DIRECT_URL` / Secret host confirmation.

No Stripe, Resend, onboarding, migration file, or product-code changes were made. Phase 14 roadmap in `../phase-13i0/MULTI-TENANT-INTEGRATION-ROADMAP.md` is unchanged and still proposed-only.

## 2. Release candidate freeze

| Item | Value |
|---|---|
| PR #42 | OPEN → base `phase-13h1-release-blocker-remediation` |
| Head at phase start | `5252445` |
| `origin/main` / Production git SHA | `14c97e7` |
| PRs #33–#42 | All OPEN (verified via `gh pr list`) |
| Working tree before docs | Clean relative to `5252445` |
| Product code since 13H.1 `f2368af` | E2E-only (P2-12); no app runtime changes in 13I-0.1 |
| Regression re-run | **Not repeated** (documentation + access only) |

## 3. Concurrent / access findings

| Check | Result |
|---|---|
| Neon CLI auth | Present under Vercel-linked org; project reachable by id |
| Vercel CLI auth | Present (`rzounlom`) |
| Scenario Lab | Endpoint listed in same Neon project; **never connected** |
| Secrets in evidence | Host fragments / ids only; env ls rewritten to names; pulled env deleted |

## 4. Production database identity

| Field | Evidence |
|---|---|
| Neon project | `magic-crm-qa` / `cool-lab-28657038` |
| Branch | `main` / `br-long-cake-avccqj4e` |
| Endpoint | `ep-bold-art-avjy5nt4` |
| Database | `neondb` |
| Role used for preflight | `neondb_owner` (local `.env`), transaction read-only **on** |
| PG version | **18.7** |
| Equals local DEV host | **Yes** (identity collision — P0-13I01-1) |
| Equals TEST | No (`ep-sparkling-bird-avsqbixx`) |
| Equals Scenario Lab | No (`ep-lucky-hall-av5j542n`) |
| App `DATABASE_URL` Secret | **Not verified** (CLI pull redacts Secret) — P1-13I01-4 |

## 5. Preflight (18 constraints)

Full tables: `FINAL-PRODUCTION-PREFLIGHT.md`.  
Command:

```bash
pnpm exec tsx scripts/phase-13-migration-preflight.ts \
  --env-file .env \
  --expect-host ep-bold-art-avjy5nt4
```

Result: **SAFE TO DEPLOY (rename preflight)** · pending 0 · failing 0 · 13B applied true · capability rows 0.

## 6. Backup / Vercel

- PITR retention **6h** on `free_v3` → **NOT READY** for contested migrate recovery (`BACKUP-AND-RECOVERY-VERIFICATION.md`).  
- Vercel build does not migrate; merge to `main` deploys Production (`VERCEL-PRODUCTION-CONFIGURATION-VERIFICATION.md`).

## 7. Feature exposure / Generations

No Production feature flags enabled. No capability rows. No Generations pricing, hours, roles, `canDeliver`, or WordPress precedence changes. Live email/payment not authorized.

## 8. Readiness verdicts

See `UPDATED-RELEASE-READINESS-MATRIX.md`. Headline:

| # | Category | Verdict |
|---|---|---|
| 1 | Synthetic demonstration | READY WITH CONDITIONS |
| 2 | Main integration | READY WITH CONDITIONS |
| 3 | Production schema migration | READY WITH CONDITIONS (already-applied branch; topology/`DIRECT_URL`/Secret caveats) |
| 4 | Production dark deployment | **NOT READY** |
| 5–10 | Activations / live paths | **NOT READY** |

## 9. Owner actions required (pause here)

1. Accept or replace shared DEV/Production Neon topology.  
2. Confirm Production `DATABASE_URL` host in Vercel UI.  
3. Add Production `DIRECT_URL` if migrate verify will run.  
4. Upgrade PITR retention or accept already-migrated merge-only posture with named restore operator.  
5. Sign scoped authorizations in `RELEASE-AUTHORIZATION-REQUEST.md` before Phase 13I-1.

## 10. Stop

Phase 13I-0.1 complete as documentation + read-only verification on PR #42.  
**Do not begin Phase 13I-1** without explicit owner authorization.
