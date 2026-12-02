# Phase 13I-0.3 — Database safety architecture

**Date:** 2026-12-02

## Principles

1. **Endpoint denylist wins.** `ep-bold-art-avjy5nt4` is Production for every database and role on that endpoint. Environment flags cannot unlock it for local mutate paths.
2. **Allowlists for DEV/TEST.** Loopback (`127.0.0.1` / `localhost`) + DB name `magiccrm_dev` for development; `ep-sparkling-bird-avsqbixx` for test.
3. **Fail closed.** Unknown / Scenario Lab / contradictory pooled+direct identities are rejected for mutation purposes.
4. **Credential separation remains essential.** Application guards cannot stop someone who pastes Production credentials into a raw `psql` session.

## Module

`src/lib/env/database-environment.ts`

- `classifyDatabaseUrl` / `normalizeEndpointId` (strips `-pooler`)
- `assertDatabaseOperationAllowed({ purpose, urls, expectedDatabaseName?, env? })`
- Purposes: `local_application_startup`, `development_migrate|seed|fixture`, `test_mutate`, `admin_readonly`, `production_runtime`

## Entry points guarded

| Surface | Guard |
|---|---|
| `src/lib/db/client.ts` | Local startup → DEV only; Vercel Production runtime → Production only |
| `src/lib/env/validation.ts` | TEST URL allowlist |
| `scripts/assert-dev-database.ts` / `scripts/lib/guard-dev-database.ts` | CLI migrate/fixture helper |
| `scripts/apply-migrations.mjs` | Assert DEV before Prisma; TEST via `load-test-env.mjs` |
| `scripts/load-test-env.mjs` | Production denylist + TEST allowlist + role=`test` |
| Fixture / seed / e2e ensure / r* scripts | `assertDevelopmentFixtureDatabase` |
| Unit tests | `tests/unit/database-environment.test.ts`, `env.test.ts` |

## Explicit non-claims

Guards do **not** prevent:

- Raw `psql` / GUI clients with valid Production credentials
- Future separately authorized Production migrations (out of scope)
- Scenario Lab access (refused by classification when routed through guards)

## Production runtime preservation

`production_runtime` purpose requires `VERCEL=1` and `VERCEL_ENV=production`. Local `next start` dark simulation uses `local_application_startup` against isolated DEV — not the Production endpoint.
