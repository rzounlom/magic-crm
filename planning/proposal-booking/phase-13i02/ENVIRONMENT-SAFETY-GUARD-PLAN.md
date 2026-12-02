# Phase 13I-0.2 — Environment safety guard plan

**Date:** 2026-12-02  
**Status:** Plan only. No guard code shipped in this phase (frozen RC preserved).

## 1. Current guards (and why they failed this topology)

| Guard | Behavior today | Failure mode |
|---|---|---|
| `assertTestDatabaseIsIsolated` | TEST URLs must not match `.env` DEV URLs | Passes even when `.env` is Production |
| `MAGICCRM_DATABASE_ROLE=test` | Required for integration; fixture scripts refuse test role | Does not protect Production from “DEV” scripts |
| Hard-coded `DEV_HOST = ep-bold-art-avjy5nt4` | Fixture scripts **allow** only that host | That host **is** Production — allowlist inverted |
| Phase 10 scripts | Same host treated as Production for ops | Confirms long-standing dual naming |
| `apply-migrations.mjs` | Migrates “development” then TEST | Development = whatever `.env` says |
| `prisma.config.ts` | Loads `.env` then `.env.local` with override | Stray local file can redirect CLI |
| `NODE_ENV` / filenames | Not authoritative | Must not be sole signals |

## 2. Target control model

Fail closed when metadata is missing or contradictory.

1. **Production denylist** for all mutative local commands: endpoint ids (initially `ep-bold-art-avjy5nt4`) + optional Neon branch label `main` when detectable.  
2. **DEV allowlist**: only the new isolated DEV endpoint (after provisioning).  
3. **TEST allowlist**: `ep-sparkling-bird-avsqbixx` + `MAGICCRM_DATABASE_ROLE=test` + DB name `neondb`.  
4. **Scenario Lab denylist** for Phase 13 tooling: `ep-lucky-hall-av5j542n`.  
5. Verify **database name** and **endpoint id**, not role name alone.  
6. Explicit `MAGICCRM_DATABASE_ENVIRONMENT=production|development|test|scenario_lab` in each env file; refuse mutations when unset.  
7. Separate credential files: keep Production out of `.env`; use `.env` for DEV only after retarget.  
8. Guard against shell overrides: compare resolved URL identity to expected allowlist constants committed as non-secret host fragments.  
9. Wrap `db:migrate`, `db:deploy`, seeds, fixture provisioners, cleanup, E2E DB helpers, and optionally `next dev` startup check.  
10. Production deploy path: build remains migrate-free; operator migrate (if ever needed) requires explicit `--expect-host` + Production runbook.

## 3. Focused implementation (future PR — not 13I-0.2)

Suggested minimal change set after DEV endpoint exists:

- Central helper `assertMutableDatabaseAllowed({ purpose })` in `src/lib/env/`.  
- Replace hard-coded `DEV_HOST` allowlists with env-config allowlist.  
- Add denylist unit tests using sanitized host fixtures.  
- Regression: integration still runs on TEST; fixture scripts refuse Production host.

Do **not** implement on the frozen dark-release candidate unless the owner authorizes a narrow safety PR stacked after #42.

## 4. Immediate non-code control

Until the helper exists: operator discipline + stop using `.env` for mutations. Document Production host in denylist runbooks.
