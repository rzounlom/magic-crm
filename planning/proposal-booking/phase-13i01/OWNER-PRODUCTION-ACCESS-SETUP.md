# Phase 13I-0.1 — Owner Production access setup

**Date:** 2026-12-02  
**Audience:** Owner / release operator  
**Rule:** Do not paste connection strings, passwords, or API keys into chat, PRs, or tracked docs.

## 1. What this phase already verified

| Surface | Result |
|---|---|
| Vercel project | `rzounloms-projects/magic-crm` (`prj_6NPevGBn1Ke49ij3DRVInpV2ebO8`) |
| Production branch | `main` |
| Production deployment | `dpl_D9zhHBbVSVjzzPsVkRaYYoS5uzwf` @ commit `14c97e7` (Phase 12O) |
| Neon project linked by Vercel integration | `magic-crm-qa` / `cool-lab-28657038` |
| Neon branch marked “vercel production branch” | `main` / `br-long-cake-avccqj4e` |
| Endpoint on that branch | `ep-bold-art-avjy5nt4` |
| Local `.env` host | **same** `ep-bold-art-avjy5nt4` (previously labeled DEV) |
| Scenario Lab endpoint | `ep-lucky-hall-av5j542n` on branch `scenario_lab` — **never use for preflight** |

## 2. Critical identity decision (owner required)

The Vercel Production Neon integration points at Neon project **`magic-crm-qa`**, branch **`main`**, endpoint **`ep-bold-art-avjy5nt4`**.

That same endpoint is what this workspace uses as local development (`.env`).

Before any Production migration authorization, choose one:

1. **Accept shared topology:** Production and local DEV intentionally share `magic-crm-qa/main`. Document the operational risk (dev writes land on the Production-linked database).  
2. **Reject shared topology:** Provision a dedicated Production Neon project/branch, point Vercel Production `DATABASE_URL` / `DIRECT_URL` at it, and re-run Phase 13I-0.1 identity + preflight against that new endpoint only.

Do **not** treat Scenario Lab (`ep-lucky-hall-av5j542n`) or TEST (`ep-sparkling-bird-avsqbixx`) as Production.

## 3. Confirm the app’s Production `DATABASE_URL`

Vercel Production has:

- `DATABASE_URL` — Secret (value not readable via `vercel env pull`; placeholder only)
- **No** `DIRECT_URL`
- Neon integration `MCRM_*` vars (Production **and** Preview) pointing at `ep-bold-art-avjy5nt4` / `neondb`

Owner steps (console, names only in tickets):

1. Vercel → `rzounloms-projects` → project **`magic-crm`** → Settings → Environment Variables → **Production**.  
2. Open `DATABASE_URL` and confirm the host contains `ep-bold-art-avjy5nt4` **or** record the actual distinct Production endpoint id if different.  
3. Confirm database name (expected `neondb` if using the linked Neon project).  
4. If `DATABASE_URL` is pooled (`-pooler`), add a Production `DIRECT_URL` to the non-pooler host before any `prisma migrate deploy`.  
5. Confirm Production has **none** of: `MAGICCRM_SYNTHETIC_*`, `MAGICCRM_CAPABILITY_OVERRIDES`, `EMAIL_PROVIDER=capture`, `MAGICCRM_PAYMENT_PROVIDER` synthetic values.

## 4. Secure local preflight configuration

Preferred (already used successfully for the Vercel-linked main branch when it matches local `.env`):

```bash
pnpm exec tsx scripts/phase-13-migration-preflight.ts \
  --env-file .env \
  --expect-host ep-bold-art-avjy5nt4
```

If Production uses a **different** endpoint:

1. Create `~/magiccrm-secrets/prod-preflight.env` **outside the repo** with only:
   - `DIRECT_URL=postgresql://…@ep-<prod-id>.…/<db>?sslmode=require`
2. Ensure the file is never copied into the repository.  
3. Run:

```bash
export MAGICCRM_PREFLIGHT_DATABASE_URL="$(grep '^DIRECT_URL=' ~/magiccrm-secrets/prod-preflight.env | cut -d= -f2-)"
pnpm exec tsx scripts/phase-13-migration-preflight.ts \
  --expect-host ep-<prod-id>
```

Or:

```bash
pnpm exec tsx scripts/phase-13-migration-preflight.ts \
  --env-file ~/magiccrm-secrets/prod-preflight.env \
  --expect-host ep-<prod-id>
```

Rules:

- Do not overwrite `.env` / `.env.test` with Production credentials.  
- Do not point `next dev`, Playwright, or Vitest at Production.  
- Do not put Production URLs in `.env.e2e.example` or any tracked file.  
- `--expect-host` must be the **full** endpoint id (`ep-…`), never a generic `neon.tech` fragment.

## 5. Optional read-only database role

Creating a role is a Production write. It requires separate owner authorization and is **not** performed in this phase.

If authorized later (Neon SQL editor on the confirmed Production branch):

1. Create role `magiccrm_preflight_ro` with login.  
2. `GRANT CONNECT ON DATABASE neondb TO magiccrm_preflight_ro;`  
3. `GRANT USAGE ON SCHEMA public TO magiccrm_preflight_ro;`  
4. `GRANT SELECT ON TABLE _prisma_migrations TO magiccrm_preflight_ro;`  
5. Build a direct (non-pooler) URL for that role.  
6. Rotate or drop the role after the release window.

The preflight already opens `sql.begin("read only", …)` even with a write-capable role.

## 6. Neon console navigation (backup / PITR)

1. Neon console → organization **Vercel: rzounlom's projects** (or the org that owns `cool-lab-28657038`).  
2. Project **`magic-crm-qa`**.  
3. Settings → Storage / History: confirm retention (currently **6 hours** / `21600` seconds on `free_v3`).  
4. Branches → `main`: confirm it remains the Vercel Production branch.  
5. Do **not** open or query branch `scenario_lab` for this release.

## 7. Vercel console navigation

1. Vercel → team **rzounlom's projects**.  
2. Project **`magic-crm`** (not `magiccrm-scenario-lab`).  
3. Settings → General: Production Branch = `main`.  
4. Settings → Build & Development: Build Command empty → uses repo `pnpm`/`npm` `build` = `prisma generate && next build` (no migrate).  
5. Deployments → filter Production → current Ready deployment commit.  
6. Instant Rollback: prior Production deployment (code only; schema unchanged).

## 8. What to send back (non-secret)

Record in the release ticket only:

- Confirmed Production endpoint id  
- Confirmation it is / is not shared with local DEV  
- Whether `DIRECT_URL` was added  
- PITR retention hours and plan  
- Named restore operator  
- Acceptance or rejection of the shared `magic-crm-qa` topology
