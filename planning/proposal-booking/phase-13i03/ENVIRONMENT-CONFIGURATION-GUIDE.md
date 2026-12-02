# Phase 13I-0.3 — Environment configuration guide

**Date:** 2026-12-02

## Files

| File | Purpose | Git |
|---|---|---|
| `.env` | Local DEV database + Clerk TEST keys | ignored |
| `.env.local` | Optional local overrides (must not point at Production) | ignored |
| `.env.development.example` | Documented DEV placeholders | tracked |
| `.env.example` | General placeholders + DEV classification notes | tracked |
| `.env.test` | Isolated TEST URLs | ignored |
| `.env.test.example` | TEST placeholders + allowlist notes | tracked |
| `.env.production-admin.local` | Owner Production admin read-only / explicit ops | ignored (`.env*.local`) |
| `.env.scenario-lab.local` | Scenario Lab (untouched) | ignored |

## Required local DEV settings

```bash
MAGICCRM_DATABASE_ENVIRONMENT=development
MAGICCRM_DATABASE_ROLE=development
DATABASE_URL=postgresql://USER@127.0.0.1:54330/magiccrm_dev
DIRECT_URL=postgresql://USER@127.0.0.1:54330/magiccrm_dev
```

Clerk must remain `sk_test_` / `pk_test_`. Keep `EMAIL_PROVIDER=none` or `capture`. Never set live Stripe/Resend for routine DEV.

## TEST settings

```bash
MAGICCRM_DATABASE_ENVIRONMENT=test
MAGICCRM_DATABASE_ROLE=test
# DATABASE_URL / DIRECT_URL → ep-sparkling-bird-avsqbixx only
```

## Enabled synthetic E2E (temporary)

Use **correct** variable names (gitignored `.env.development.local` or shell exports):

- `MAGICCRM_CAPABILITY_OVERRIDES` (JSON object keyed by org id)
- `MAGICCRM_SYNTHETIC_PROPOSAL_EXPERIENCE=1`
- `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS=<orgId>`
- `MAGICCRM_SYNTHETIC_FULL_PAYMENT_ORGANIZATION_IDS=<orgId>`
- `MAGICCRM_SYNTHETIC_CHECKOUT=1`
- `MAGICCRM_SYNTHETIC_PAYMENT_SECRET=<random>`
- `EMAIL_PROVIDER=capture`
- `NODE_ENV=development` (never `production` for enabled path)

Remove `.env.development.local` after the run so capabilities stay fail-closed.

## Forbidden

- Pointing `.env` at `ep-bold-art-avjy5nt4`
- Using Production as a “fallback”
- Committing secrets
- Changing Vercel env vars in this phase
