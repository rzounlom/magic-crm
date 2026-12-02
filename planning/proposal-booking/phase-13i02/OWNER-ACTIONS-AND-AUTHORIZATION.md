# Phase 13I-0.2 — Owner actions and authorization

**Date:** 2026-12-02  
**Rule:** Do not paste connection strings, passwords, or API keys into chat, PRs, or tracked docs.

## 1. Smallest practical action set

### A. Confirm Production `DATABASE_URL` host (5 minutes)

1. Vercel → team **rzounlom's projects** → project **`magic-crm`**.  
2. Settings → Environment Variables → **Production** → `DATABASE_URL`.  
3. Confirm host contains **`ep-bold-art-avjy5nt4`** and database **`neondb`**.  
4. Reply with **yes** or **no** only (and the endpoint id if different).

### B. Freeze mutations against Production endpoint (immediate)

Until DEV is isolated, do not run against `.env` / `ep-bold-art-avjy5nt4`:

- `pnpm db:migrate` / `pnpm db:deploy`  
- seed / fixture / E2E provision scripts  
- local app writes  
- cleanup scripts  

TEST (`.env.test`) remains OK for automation.

### C. Approve DEV isolation (before more feature work; preferred before 13I-1)

Choose:

- **A:** Neon branch `dev` on `magic-crm-qa` (recommended), or  
- **B:** new Neon project `magic-crm-dev`  

Approve: empty init (no Production clone), retarget local `.env` only, follow-on safety-guard PR.

### D. Optional later — synthetic cleanup authorization

Separate written scope for deleting/archiving `magiccrm-test-center-b` proposal/checkout fixtures and residual `phase7-rel-…` org. **Not** required to dark-deploy. **Not** authorized here.

### E. Do **not** do now

- Add Production `DIRECT_URL` (not required for code-only).  
- Rotate Neon/`MCRM_*` credentials.  
- Upgrade Neon/Vercel plans (commercial roadmap later).  
- Merge PRs / deploy / activate capabilities.  
- Touch Scenario Lab.

## 2. Authorization scopes (sign only when ready)

| Scope | Ready to request after A–B? | Notes |
|---|---|---|
| Code-only dark deploy (merge release → `main`) | **Conditionally** | Prefer C completed first; capabilities stay off |
| Schema migrate | **No** | Not needed on current DB |
| DEV provisioning | **Yes — request now** | Prerequisite for safe ongoing engineering |
| Safety guard implementation PR | After DEV endpoint exists | |
| Employee workspace activation | **No** | |
| Live email / payment | **No** | Phase 14 |

## 3. Commercial infrastructure roadmap (record only)

Future review (not blocking code-only if Instant Rollback accepted):

- Vercel plan for commercial SaaS  
- Neon capacity + retention beyond 6h  
- Independent backups  
- Monitoring/alerting  
- Tenant growth  
- Payment webhook + email reliability  
- Incident response  

Keep separate from Phase 13I-1 unless a new material blocker appears.

## 4. Phase 14 reminder

Stripe / Resend / guided onboarding requirements remain as documented in `../phase-13i0/MULTI-TENANT-INTEGRATION-ROADMAP.md`. **Database isolation before live provider work.**
