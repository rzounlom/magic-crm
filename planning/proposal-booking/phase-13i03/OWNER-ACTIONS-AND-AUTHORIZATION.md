# Phase 13I-0.3 — Owner actions and authorization

**Date:** 2026-12-02  
**Rule:** Do not paste connection strings, passwords, or API keys into chat, PRs, or tracked docs.

## Completed under prior owner decisions

- Isolated DEV provisioning approved → delivered as **local PostgreSQL 18** (Neon `dev` branch blocked by free plan limit).
- Production connection treated as protected immediately.
- No Production mutations, credential rotation, Vercel env changes, merges, or deploys.

## Remaining owner actions

### A. Optional — independent Vercel secret corroboration

Dashboard still cannot reveal `DATABASE_URL`. If desired before merge, corroborate via Neon integration metadata already on file (bold-art) and live-site health — **yes/no** that Production remains on `ep-bold-art-avjy5nt4`. Do **not** rotate credentials for verification alone.

### B. Release authorization (separate, explicit)

Code-only dark release is **technically supported with conditions** (see readiness matrix). It is **not** authorized until the owner explicitly authorizes merge/deploy.

### C. Do not authorize now

- Production migrations  
- Production fixture cleanup (`magiccrm-test-center-b`)  
- Capability / live email / live payment activation  
- Neon or Vercel paid upgrades  
- Scenario Lab access  
- Phase 13I-1

## Future commercial / product roadmap (record only)

### Payments

Stripe first; provider-independent interfaces; client-owned merchant accounts; guided onboarding; tenant-scoped credentials; optional location routing; hosted collection; signed webhooks; idempotent processing; historical continuity; separate subscription billing from event payments.

### Email

Resend first; MagicCRM-managed sending; optional branded domains; future client-managed providers; tenant sending identities; Reply-To routing; domain verification; delivery/bounce tracking; secure credentials.

### Client onboarding

Guided setup for business info, locations, branding, catalog, hours, resources, roles, email, payments, deposits, integration verification, controlled activation — without manual Vercel env editing for merchant/email connection.

## Recovery distinctions (unchanged)

Preserve Neon 6-hour PITR window. Distinguish application rollback vs database recovery vs code-only deploy vs future schema migrations vs live transaction processing. No Production snapshots/restores in this phase.
