# Phase 13I-0.4 — Local database lifecycle guide

**Engine:** PostgreSQL 18.7 (Homebrew)  
**Data directory:** `~/magiccrm-dev-pg18/data` (**outside** the git repo)  
**Bind:** `127.0.0.1:54330` only  
**Database:** `magiccrm_dev`  
**Credentials:** OS local role (not Neon Production)

## Commands (repository-supported)

```bash
pnpm db:local:start    # pg_ctl start -D ~/magiccrm-dev-pg18/data -o "-p 54330 -h 127.0.0.1"
pnpm db:local:health   # SELECT current_database / inet_server_*
pnpm db:local:status   # pg_ctl status
pnpm db:local:stop     # pg_ctl stop -m fast
```

Underlying script: `scripts/local-dev-postgres.mjs`.

## Recommended developer / agent startup sequence

1. Confirm `.env` / `.env.local` point at `127.0.0.1:54330/magiccrm_dev` (never Production `ep-bold-art-avjy5nt4`).
2. `pnpm db:local:start` (no-op if already running).
3. `pnpm db:local:health` — expect `magiccrm_dev @ 127.0.0.1:54330`.
4. Optionally verify schema: migrations already applied (36 folders); **do not** auto-migrate unknown DBs.
5. Start app: `pnpm exec next dev -H localhost -p 3000` (use `localhost`, not `127.0.0.1`, for Clerk).
6. Auth for browser tests: `pnpm test:e2e:provision` then `pnpm test:e2e:auth`.

**Does not** auto-reset DB, auto-seed, or fall back to Production credentials.

## Restart persistence (verified 2026-12-02)

| Metric | Before stop | After restart |
|---|---|---|
| Organizations | 1 | 1 |
| Event plan recommendations | 17 | 17 |
| `_prisma_migrations` | 36 | 36 |
| Identity | `magiccrm_dev` @ `127.0.0.1:54330` | same |

Evidence: controlled `pg_ctl stop` / `start` during Phase 13I-0.4. Database does **not** require an agent session to remain active.

## Fixture refresh (when needed)

```bash
pnpm tenant:seed-sales-knowledge -- --slug magiccrm-test-center-b --confirm IMPORT
pnpm tenant:import-booking-catalog -- --slug magiccrm-test-center-b --confirm IMPORT
pnpm test:e2e:staff:r5-venue
pnpm test:e2e:staff:fixture
pnpm test:e2e:staff:r5-fixture
# WP quote fixtures
pnpm exec tsx --tsconfig tsconfig.json scripts/phase-10g-create-synthetic-wp-inquiry.ts
pnpm exec tsx --tsconfig tsconfig.json scripts/e2e-ensure-quote-admin-inquiry.ts
```

After a **new** synthetic org id is created, add it to:

- `src/server/event-planner/wp-parity/data/approved-plugin-baseline-orgs.json`
- `scripts/data/wp-parity/approved-plugin-baseline-orgs.json` (mirror)

Do **not** branch runtime behavior on the org slug.
