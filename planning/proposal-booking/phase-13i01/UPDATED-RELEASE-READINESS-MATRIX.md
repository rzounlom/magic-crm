# Phase 13I-0.1 — Updated release readiness matrix

**Date:** 2026-12-02  
**Supersedes:** `../phase-13i0/UPDATED-RELEASE-READINESS-MATRIX.md`  
**Release candidate (frozen product + 13I-0 tests):** `5252445` on `phase-13i0-production-preflight` (PR #42). Documentation-only follow-up commits may land on the same PR after this file.  
**Verdict scale:** READY · READY WITH CONDITIONS · NOT READY · NOT VERIFIED  
Technical readiness ≠ owner authorization.

| # | Category | 13I-0 | **13I-0.1** | Evidence | Remaining conditions | Owner auth |
|---|---|---|---|---|---|---|
| 1 | Synthetic demonstration | READY WITH CONDITIONS | **READY WITH CONDITIONS** | Unchanged; RC product/tests frozen vs 13I-0 | Single-tenant browser (P2-9); non-prod runtime | Not for Production |
| 2 | Main integration | READY WITH CONDITIONS | **READY WITH CONDITIONS** | Stack #33–#42 OPEN; merge to `main` = Production deploy @ current `14c97e7` | Topology decision; backup decision; single `release/phase-13` strategy; re-run gates on release commit | **Required** |
| 3 | Production schema migration | NOT VERIFIED (blocked) | **READY WITH CONDITIONS** on Vercel-linked `magic-crm-qa/main` only | Preflight **SAFE**, 18/18 + 12/12 `ALREADY_MIGRATED_OK`; Phase 13 migrations already applied; PG 18.7; 0 capability rows | Confirm Production `DATABASE_URL` Secret host; add `DIRECT_URL`; accept shared DEV topology **or** move Production; PITR 6h inadequate if a migrate is still required elsewhere | **Required** |
| 4 | Production dark deployment | NOT READY | **NOT READY** | Vercel config verified; synthetic flags absent by name; build does not migrate | Blocked on topology acceptance, PITR/retention decision (B1), `DIRECT_URL`, owner authorization packet | **Required** |
| 5 | Employee proposal workspace activation | NOT READY | **NOT READY** | Unchanged | Separate per-tenant auth; customer delivery still off | Required |
| 6 | Live proposal email | NOT READY | **NOT READY** | Unchanged | Provider + identity (roadmap) | Required |
| 7 | Live inbound email | NOT READY | **NOT READY** | Unchanged | Provider + routing | Required |
| 8 | Customer acceptance | NOT READY | **NOT READY** | Unchanged | Depends on #6 | Required |
| 9 | Live checkout / payment | NOT READY | **NOT READY** | Unchanged | Stripe Connect research (roadmap) | Required |
| 10 | Full operational booking | NOT READY | **NOT READY** | — | All prior | Required |

## Defect / finding delta

| ID | Severity | Status | Summary |
|---|---|---|---|
| **P0-13I01-1** | P0 (release process) | **Open** | Vercel Production Neon integration = `magic-crm-qa/main` = local DEV endpoint `ep-bold-art-avjy5nt4`. Shared topology must be accepted or replaced. |
| **P0-13I01-2** | P0 (recovery) | **Open** | Neon `free_v3` history retention **6 hours** — insufficient PITR cover for a contested migration window. |
| **P1-13I01-3** | P1 | **Open** | Production env missing `DIRECT_URL` while app/Prisma deploy path requires it for migrate. |
| **P1-13I01-4** | P1 | **Open** | Production `DATABASE_URL` Secret not verifiable via CLI pull; dashboard confirmation required. |
| **P2-13I01-5** | P2 | **Open** | Neon integration `MCRM_*` credentials scoped to Preview as well as Production. |
| P2-13 | P2 | Open | Prefer `prisma migrate deploy` over `pnpm db:deploy` for Production (unchanged). |
| P2-12 | P2 | Resolved (13I-0) | Dark E2E assertions |

## What flips #4 to READY WITH CONDITIONS

1. Owner accepts or replaces the shared DEV/Production Neon topology.  
2. Dashboard confirmation of Production `DATABASE_URL` host.  
3. Production `DIRECT_URL` present if migrate will be run.  
4. PITR retention upgraded **or** explicit owner acceptance that schema is already applied and migrate is verification-only, with named restore operator + pre-deploy branch/LSN if any DDL remains.  
5. Written authorization distinguishing schema verify/migrate vs main merge vs dark deploy vs later activations.
