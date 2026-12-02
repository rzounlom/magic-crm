# Phase 13I-0.2 — Database isolation plan

**Date:** 2026-12-02  
**Status:** Recommendation only. **No** database, branch, project, or compute created in this phase. **No** costs incurred.

## 1. Target architecture

| Environment | App surface | Database | Data |
|---|---|---|---|
| **Production** | Existing Vercel `magic-crm` + `magic-crm-eta.vercel.app` | Keep Neon `magic-crm-qa` / branch `main` / `ep-bold-art-avjy5nt4` | Real tenants (Generations + residual); no new fixtures |
| **DEV** | Local `next dev` only (no new website required) | **New** isolated Neon branch or project | Synthetic only; clean migrate + seeds |
| **TEST** | Integration / Playwright DB mutations | Keep Neon branch `test` / `ep-sparkling-bird-avsqbixx` | Synthetic; reset allowed |
| **Scenario Lab** | Existing isolated Vercel project | Branch `scenario_lab` | Unchanged; no access in Phase 13 release |

Prefer **preserving the existing Production database** (do not move live customer data).

## 2. DEV provisioning options

| Option | Isolation | Cost | Ops | PG compatibility | Recommendation |
|---|---|---|---|---|---|
| **A. New Neon branch `dev` on `magic-crm-qa` with independent endpoint** | Strong vs `main` if credentials never reused; still same project billing/quota | Usually low on free/launch plans | Simple; same project UI | Same PG 18 | **Recommended default** |
| **B. New Neon project `magic-crm-dev`** | Strongest credential/project isolation | May consume another free-project slot / paid later | Clear mental model | Match PG 18 | Best if owner wants hard project split |
| **C. Local PostgreSQL 18** | Strong offline isolation | Free | Extra local ops; CI mismatch risk | Align major to 18 | Acceptable for offline-only; weaker shared-team story |
| **D. Reuse TEST for DEV** | Weak (fixture collisions) | None | Contaminates automation | Same | **Not recommended** |

**Recommended:** Option **A** (branch `dev`) unless the owner prefers Option **B**.

### Initialization (after owner approval — not now)

1. Create empty `dev` branch (or project) — **do not clone Production data**.  
2. Apply repository migrations with `prisma migrate deploy`.  
3. Load synthetic seeds / E2E orgs only.  
4. Point local `.env` `DATABASE_URL` / `DIRECT_URL` at the new endpoint.  
5. Update script allowlists from `ep-bold-art-avjy5nt4` → new DEV endpoint; **denylist** Production endpoint for mutations.  
6. Leave Vercel Production `DATABASE_URL` on `main` unchanged.

## 3. Immediate operational control (no infra create)

Until DEV is isolated:

1. Treat `ep-bold-art-avjy5nt4` as **Production**.  
2. Do not run `db:migrate`, `db:deploy`, seeds, E2E provisioners, or local app writes against `.env`.  
3. Integration tests may continue on **TEST only** (`.env.test`).  
4. Do not use Scenario Lab credentials for Phase 13.

## 4. Preview / Production credential note

`MCRM_*` vars are scoped to Production **and** Preview but are unused by app code. Preview has **no** `DATABASE_URL`. Ignored Build Step skips only `scenario-lab-deploy`; other branches still build. Recent Preview **Error** deployments are consistent with missing app DB URL / unrelated build failures — not an excuse to attach Production `DATABASE_URL` to Preview.

## 5. Owner approvals required before provisioning

- Approve Option A or B.  
- Approve empty initialize (no Production clone).  
- Approve retargeting local `.env` only (not Vercel Production).  
- Approve follow-on guard PR (see `ENVIRONMENT-SAFETY-GUARD-PLAN.md`).
