# Phase 13I-0.2 — Database topology verification

**Date:** 2026-12-02  
**Writes:** none. **Scenario Lab:** not connected for queries beyond Neon metadata listing.

## 1. Verdict

**Local `.env` and the Neon branch linked to Vercel Production are the same physical database.**

| Identity | Neon project | Branch | Endpoint | Database | Role (local URLs) |
|---|---|---|---|---|---|
| **Production-linked / local “DEV”** | `magic-crm-qa` (`cool-lab-28657038`) | `main` (`br-long-cake-avccqj4e`, restricted as Vercel Production) | `ep-bold-art-avjy5nt4` | `neondb` | `neondb_owner` |
| **TEST** | same project | `test` | `ep-sparkling-bird-avsqbixx` | `neondb` | `neondb_owner` + `MAGICCRM_DATABASE_ROLE=test` |
| **Scenario Lab** | same project | `scenario_lab` | `ep-lucky-hall-av5j542n` | `neondb` | (local `.env.scenario-lab.local` only; not used this phase) |

Pooled and direct URL pairs for each environment refer to the **same** database (`databaseTargetFromUrl` strips `-pooler`). There are **not** separate database names on the shared endpoint for DEV vs Production.

## 2. Local configuration (sanitized)

| File | `DATABASE_URL` endpoint | `DIRECT_URL` endpoint | DB name |
|---|---|---|---|
| `.env` | `ep-bold-art-avjy5nt4-pooler` | `ep-bold-art-avjy5nt4` | `neondb` |
| `.env.test` | `ep-sparkling-bird-avsqbixx-pooler` | `ep-sparkling-bird-avsqbixx` | `neondb` |
| `.env.scenario-lab.local` | `ep-lucky-hall-av5j542n-pooler` | `ep-lucky-hall-av5j542n` | `neondb` |
| `.env.local` | absent | — | — |

Owner confirmation matches: both pooled and direct URLs already exist in `.env`; owner has not intentionally re-pointed them.

## 3. Vercel Production connection selection

| Variable | Targets | Role in MagicCRM |
|---|---|---|
| `DATABASE_URL` | **Production only** | **Runtime** datasource (`src/lib/db/client.ts` → `env.DATABASE_URL`) |
| `DIRECT_URL` | **absent** | Not used at Vercel runtime; Prisma CLI-only locally |
| `MCRM_*` Neon integration set | Production **and** Preview | **Not referenced** by application TypeScript (`rg MCRM_` in `src`/`package.json`/`prisma` = empty) |

Application Production therefore depends on the dedicated `DATABASE_URL` Secret, not on `MCRM_*`.

### Remaining verification gap (P1)

Vercel API decrypt for the `DATABASE_URL` Secret returned an empty value in this session (sensitive-var decrypt limitation). Independently confirmed:

- Neon `main` is the Vercel Production branch with endpoint `ep-bold-art-avjy5nt4`.
- All readable Neon integration hosts point at that endpoint / `neondb`.
- Historical Phase 10 scripts treat `ep-bold-art` as Production.
- Local `.env` uses the same endpoint.

**Minimal owner action (do not paste the URL into chat):** Vercel → `magic-crm` → Settings → Environment Variables → Production → open `DATABASE_URL` → confirm the host contains `ep-bold-art-avjy5nt4` (and database `neondb`). Record yes/no only.

## 4. What matching hostnames prove

Same Neon endpoint + same database name + same Vercel Production branch binding ⇒ **one physical Postgres database** shared by:

- Live Production app (via `DATABASE_URL`), and  
- Local development / E2E fixture scripts (via `.env`).

It is **not** “related infrastructure only.” It is **not** two databases on one compute with different names.

## 5. TEST isolation (relative)

TEST is a **separate Neon branch** with a distinct endpoint. Integration tests require `MAGICCRM_DATABASE_ROLE=test` and `assertTestDatabaseIsIsolated` so TEST ≠ the `.env` development URLs. That guard correctly separates TEST from the current “DEV” URL — but that “DEV” URL is Production. TEST itself remains synthetic-oriented and was the intended mutation target for integration suites.
