# Phase 13I-0.1 — Vercel Production configuration verification

**Date:** 2026-12-02  
**Status:** **Verified (read-only).**  
**Actions taken:** `vercel` CLI inspect / env ls / temporary link in a disposable temp directory. **No** env changes, **no** deployments triggered by this phase, **no** Preview created intentionally, **no** Scenario Lab project modified.

## 1. Project identity

| Field | Value |
|---|---|
| Team / scope | `rzounloms-projects` (`team_oBAYvYo4Yt8yaDfxHhqwlA9u`) |
| Project name | `magic-crm` |
| Project id | `prj_6NPevGBn1Ke49ij3DRVInpV2ebO8` |
| Framework | Next.js |
| Node | 24.x |
| Git repo | `rzounlom/magic-crm` |
| Production branch | **`main`** |
| Production aliases | `magic-crm-eta.vercel.app`, `magic-crm-rzounloms-projects.vercel.app`, `magic-crm-git-main-rzounloms-projects.vercel.app` |
| Out of scope | `magiccrm-scenario-lab` (listed only; never linked or inspected beyond name) |

Evidence: `evidence/vercel-project-inspect.txt`.

## 2. Current Production deployment

| Field | Value |
|---|---|
| Deployment id | `dpl_D9zhHBbVSVjzzPsVkRaYYoS5uzwf` |
| Ready state | Ready |
| Target | production |
| Git ref | `main` |
| Git SHA | **`14c97e76fd64ebb1126cef4c32003e94598d200d`** |
| Commit message | Document Phase 12O Production Ready release status |
| Created | 2026-11-22 (≈10 days before this audit) |

Evidence: `evidence/vercel-production-deployment-sanitized.json`.

**Implication:** merging any Phase 13 PR into `main` will deploy that commit to Production automatically via the Git integration.

## 3. Build / install / migrations

| Setting | Observed |
|---|---|
| Build Command (Vercel override) | `null` → framework/package default |
| Install Command override | `null` |
| Repo `package.json` `build` | `prisma generate && next build` |
| Migrate at build | **No** |
| Migrate at startup | **No** evidence in build settings; app boot does not run Prisma migrate |
| Deployment hooks | None observed in project inspect output |

Automatic schema migration is **not** performed by Vercel. Migration must be an explicit operator step (`prisma migrate deploy` with Production `DIRECT_URL`) before or coordinated with the `main` merge, per the dark-deployment runbook.

## 4. Environment variables (names / scopes only)

Production names present (sanitized evidence: `evidence/vercel-env-ls-production.txt`):

- App/runtime: `APP_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `OPENAI_API_KEY`, `OPENAI_SALES_MODEL`
- Database: `DATABASE_URL` (Secret)
- Neon integration `MCRM_*` set of host/user/db/url fields — scoped **Production, Preview**

Absent from Production env names (good for dark deploy):

- `DIRECT_URL`
- `MAGICCRM_SYNTHETIC_*`
- `MAGICCRM_CAPABILITY_OVERRIDES`
- `EMAIL_PROVIDER`
- `MAGICCRM_PAYMENT_PROVIDER`

`vercel env pull --environment=production` redacts the `DATABASE_URL` Secret to a non-URL placeholder (`[SENSITIVE]`, length 11). Neon integration `MCRM_*` values resolve to endpoint **`ep-bold-art-avjy5nt4`** / database **`neondb`** / project **`cool-lab-28657038`**.

Owner must still open the Production `DATABASE_URL` Secret in the dashboard and confirm the host matches (or document a different host).

## 5. Preview deployments

Recent deployment list shows many **Preview** entries in **Error** state from the last ~24h, plus older Ready Previews. This phase did **not** create Preview deployments. Auto-Preview from GitHub PR activity is a Vercel project behavior outside this phase’s writes.

Risk: `MCRM_*` vars are also attached to **Preview**. Preview apps can receive Neon connection material for the same `magic-crm-qa` project. Prefer isolating Preview credentials before broad Phase 13 merges.

## 6. Runtime / feature exposure expectations after dark deploy

With Production env as listed:

- No capability overrides → missing org settings resolve disabled.  
- No synthetic delivery/checkout/payment flags.  
- Application Production runtime identity continues to force-off delivery/access/checkout/live payment (code on RC; not yet deployed).  
- Historical payment recovery paths remain available in code when checkout initiation is disabled.

Generations pricing / hours / roles were not modified.

## 7. Verdict

Vercel Production configuration audit: **COMPLETE for read-only inspection.**

Release conditions still open:

1. Confirm `DATABASE_URL` Secret host.  
2. Add `DIRECT_URL` before migrate.  
3. Treat merge-to-`main` as Production deploy.  
4. Decide Preview credential isolation.  
5. Do not authorize dark deploy until backup/topology decisions in sibling docs are accepted.
