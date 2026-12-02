# Phase 13I-0.3 — Migration and fixture initialization

**Date:** 2026-12-02  
**Target:** local DEV `127.0.0.1:54330/magiccrm_dev` only

## Migrations

| Check | Result |
|---|---|
| Command | `pnpm db:deploy` / `apply-migrations.mjs deploy` after DEV retarget |
| Applied count | **36** (matches `prisma/migrations` folders) |
| Ordering / checksums | Prisma deploy reported no pending; history complete |
| Phase 13 proposal/delivery/checkout/capability | Present through `20261202010000_organization_capability_settings` |
| Capability defaults | **0 rows** → fail-closed disabled |
| Migration files edited | **No** |
| Production migrate | **Not executed** |

Evidence: `evidence/dev-migrate-deploy.log`

## Fixtures (synthetic only)

| Step | Result |
|---|---|
| `scripts/seed-dev-synthetic-org.ts` | `magiccrm-test-center-b`; 5 system security groups; Clerk org linked |
| Location slug | `main` (active) |
| `r5-prepare-test-venue.ts` | Operating hours + 3 attractions |
| `e2e-ensure-proposal-catalog.ts` | 2 active products |
| `e2e-provision-test-users.ts` | Admin / Event Sales / Front Desk Clerk TEST users |
| WP / comms / checkout inquiry scripts | Fresh synthetic inquiries as needed |
| Production historical `magiccrm-test-center-b` | **Untouched** (no cleanup) |

## Historical Production fixture risk (unchanged)

Synthetic proposal/checkout activity remains on Production-linked DB under `magiccrm-test-center-b` from prior misclassification. **Cleanup not authorized.** Future cleanup requires explicit tenant-scoped authorization.
