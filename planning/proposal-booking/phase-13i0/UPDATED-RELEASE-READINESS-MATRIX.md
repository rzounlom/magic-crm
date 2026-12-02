# Phase 13I-0 — Updated release readiness matrix

**Date:** 2026-12-02
**Supersedes:** `../phase-13h1/UPDATED-RELEASE-READINESS-MATRIX.md`
**Verdict scale:** READY, READY WITH CONDITIONS, NOT READY, NOT VERIFIED. There is no overall green. Technical readiness is **not** owner authorization.

**Ground rule for 13I-0:** no Production evidence exists. A verdict is READY WITH CONDITIONS only where non-Production evidence fully supports it **and** every remaining condition is a Production check named in the runbook. Anything that depends on reading Production is NOT VERIFIED.

| # | Category | 13H.1 | **13I-0** | Evidence (13I-0 unless noted) | Remaining conditions / blockers | Owner authorization |
|---|---|---|---|---|---|---|
| 1 | Synthetic end-to-end demonstration | READY WITH CONDITIONS | **READY WITH CONDITIONS** | :3001 enabled E2E 9/9 business (customer 4, comms 1, checkout lifecycle 1, admin 1, event sales 1, front desk 1) | One tenant in the browser (P2-9); non-production runtime only | Not needed (DEV) |
| 2 | Main integration (code) | READY WITH CONDITIONS | **READY WITH CONDITIONS** | Product code identical to 13H.1. Typecheck, lint 0 errors, unit 1197/1198, build pass. **Legacy integration 175/175 on TEST (newly re-run)**; total integration across 13H.1 + 13I-0 289/289. P2-12 resolved: dark 9/9, enabled 9/9 | Merging **is** the Production deploy, so it is gated by #3 and #4. Single `release/phase-13` PR; re-run gates on the release commit | **Required** |
| 3 | Production schema migration | NOT VERIFIED | **NOT VERIFIED (BLOCKED)** | Preflight read-only by inspection (`sql.begin("read only", …)`); rehearsal (13H.1). **Production preflight not run: no authorized credentials in the agent environment** | Production identity (C8), preflight SAFE with 30 applied / 30 pending (C4, C5), constraint definitions reviewed, backup/PITR (C9). New P2-13: do not use `pnpm db:deploy` for Production | **Required** for the first Production read and for migrate |
| 4 | Production dark deployment | READY WITH CONDITIONS | **NOT READY** (code-side evidence complete; blocked on #3 and on unverified Vercel env) | Local production build, DEV, 0 capability rows: no tab, preview 404, forged links unavailable, 0 proposal/checkout rows written (dark E2E 9/9). Production force-off covered by unit + integration (13H.1) | Cannot deploy before #3 is READY, because the schema must precede code. Vercel Production env vars (B7) and build settings (B8) unverified. Identity and backup unverified | **Required** |
| 5 | Employee proposal workspace activation | NOT READY | **NOT READY** | Unchanged | D19, D21, P2-7, P2-11, P2-9; activation script and audit | Required per tenant |
| 6 | Live proposal email delivery | NOT READY | **NOT READY** | Unchanged; capture only, force-off in Production | Per-tenant sending identity (roadmap §2), outbox/retry, DNS; D5–D7, D9, D11 | Required |
| 7 | Live inbound email | NOT READY | **NOT READY** | Unchanged | Route, provider, DNS; D8, D9 | Required |
| 8 | Customer proposal acceptance | NOT READY | **NOT READY** | Unchanged | #6; D11, D16 | Required |
| 9 | Live checkout and payment | NOT READY | **NOT READY** | Unchanged; synthetic provider only, `livePayment` hard-off | Stripe Connect adapter, webhook route, background expiry (P2-5), reconciliation (P2-4); D2–D4, D10, D12–D17, D22 (roadmap §1) | Required |
| 10 | Full operational customer booking | NOT READY | **NOT READY** | — | All of #4–#9; D18; monitoring and alerting | Required |

## Why #4 moved from READY WITH CONDITIONS to NOT READY

13H.1 rated the dark deployment READY WITH CONDITIONS because its code-side evidence was complete. 13I-0 tried to discharge the Production conditions and could not: identity, preflight, backup and the Vercel env audit are all blocked. The application cannot be deployed dark before the schema migration (#3), and #3 is NOT VERIFIED, so honestly the dark deploy is **NOT READY** to execute. The code itself has no known blocker. This verdict changes as soon as #3 becomes READY and B7/B8 are confirmed.

## Defect register delta

| ID | Sev | Status | Summary |
|---|---|---|---|
| P2-12 | P2 | **RESOLVED (13I-0)** | Dark-build E2E specs now assert no tab, preview 404 and no proposal data, via the explicit `E2E_EXPECT_PROPOSAL_WORKSPACE=off`; the enabled path is unchanged on :3001 |
| **P2-13** | P2 | **New, open (procedure)** | The runbook used `pnpm db:deploy`, which also migrates TEST and runs under `prisma.config.ts`, where `.env.local` overrides exported env. The 13I-0 runbook step 8 replaces it with `prisma migrate deploy` from a clean checkout. A code guard (refuse `deploy` when `.env.local` sets `DIRECT_URL`, or a dedicated `db:deploy:production` script) is recommended for a later phase |
| All others | — | Unchanged from 13H.1 | P0 0; P1 0 open; P2 open: P2-2…P2-11, P2-13; P3 as in 13H.1 |

## What changes each NOT VERIFIED / NOT READY

- **#3 → READY:**
  - Production identity verified (`PRODUCTION-IDENTITY-VERIFICATION.md` §4);
  - preflight `SAFE TO DEPLOY` with 30 applied and 30 pending;
  - 18 definitions reviewed;
  - backup B1–B5 recorded.
- **#4 → READY WITH CONDITIONS:** #3 READY, plus B6–B8 confirmed in Vercel. **→ READY:** owner authorization (step 1) as well.
- **#2 → READY:** #3 and #4 READY, plus gates re-run on `release/phase-13`.
