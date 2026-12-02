# Phase 13I-0 — Production database identity verification

**Date:** 2026-12-02
**Status:** **BLOCKED / NOT VERIFIED.** The agent environment has no authorized Production credentials.
**Production:** not connected, not read, not written. **Scenario Lab:** not connected.

## 1. What was attempted

The goal was to positively identify the Production database: its endpoint id and database name, and confirmation that it is none of the known non-production endpoints. That identification is a precondition for running the read-only preflight (`PRODUCTION-MIGRATION-PREFLIGHT.md`).

## 2. What the agent environment contains

Inventory taken 2026-12-02 from the workspace root. Only host fragments were read; no connection was opened except where noted.

| Source | Database host (pooler suffix removed) | Role | Used in 13I-0 |
|---|---|---|---|
| `.env` | `ep-bold-art-avjy5nt4.c-11.us-east-1.aws.neon.tech` | DEV | Yes: dark/enabled E2E servers; one read-only count of `organization_capability_settings` (0 rows) |
| `.env.test` | `ep-sparkling-bird-avsqbixx.c-11.us-east-1.aws.neon.tech` | TEST | Yes: legacy integration suite |
| `.env.scenario-lab.local` | `ep-lucky-hall-av5j542n.c-11.us-east-1.aws.neon.tech` | Scenario Lab | **No.** Host fragment read for this inventory only; never connected |
| `.env.example`, `.env.test.example`, `.env.e2e.example` | empty placeholders | — | — |
| `.env.local`, `.env.production*`, `.env.e2e` | absent | — | — |
| Shell environment | no `DATABASE_URL`, `DIRECT_URL`, `MAGICCRM_PREFLIGHT_DATABASE_URL`, `VERCEL_*` or `NEON_*` | — | — |
| `.vercel/` project link | absent | — | — |
| `vercel`, `neonctl` CLIs | not installed | — | — |

**Conclusion:** no Production database URL, Production endpoint id, Vercel project link, or Neon API access is present. Production identity **cannot** be verified from this environment. No Production host has been inferred or invented, and none appears in this document.

## 3. Why a Production fragment is not guessed

The preflight CLI's host guard (`scripts/phase-13-migration-preflight.ts`, lines 58–64) is a substring check:

```58:64:scripts/phase-13-migration-preflight.ts
  const expectHost = argValue("--expect-host");
  if (!expectHost) {
    throw new Error("Refused: --expect-host <fragment> is required to positively identify the target.");
  }
  if (!target.host.includes(expectHost)) {
    throw new Error(`Refused: target host "${target.host}" does not contain "${expectHost}".`);
  }
```

A guessed or generic fragment (for example `neon.tech` or `us-east-1`) would match DEV and TEST too, and the identity check would become meaningless. The fragment must be the **full Production endpoint id** (`ep-<adjective>-<noun>-<id>`), and it must come from the owner, not from this repository.

## 4. Owner steps to unblock

Each step is **[OWNER]**: run it, or delegate it in writing to a named operator.

1. **Get the Production endpoint id.** Open the Neon console → Production project → the branch Vercel Production uses → **Connection details**. Record the endpoint id (`ep-…`) and the database name. Confirm that the endpoint id is **none of**:
   - `ep-bold-art-avjy5nt4` (DEV)
   - `ep-sparkling-bird-avsqbixx` (TEST)
   - `ep-lucky-hall-av5j542n` (Scenario Lab)
2. **Cross-check against Vercel.** In Vercel → Project → Settings → Environment Variables → **Production**, confirm that `DATABASE_URL` / `DIRECT_URL` point at the same endpoint id (the pooled URL has `-pooler` in the host; the id is the same). Record which Neon branch it is.
3. **Create a read-only credential (recommended).** In Neon, create a role (for example `magiccrm_preflight_ro`), then grant it `CONNECT` on the database, `USAGE` on schema `public`, and `SELECT` on `_prisma_migrations`. It needs no other grants. The preflight reads `pg_catalog` (`pg_constraint`, `pg_class`, `pg_namespace`), which is readable by default. Build the **direct** (non-pooler) URL for that role.
   - If a read-only role is not possible, the owner's Production `DIRECT_URL` is acceptable. The script still runs in a `READ ONLY` transaction (see `PRODUCTION-MIGRATION-PREFLIGHT.md` §2), but a least-privilege role adds a second, server-enforced barrier.
4. **Supply it without committing it.** Use one of:
   - **Preferred:** export it in a fresh terminal for a single command:
     `export MAGICCRM_PREFLIGHT_DATABASE_URL='postgresql://magiccrm_preflight_ro:…@ep-<prod-id>.<region>.aws.neon.tech/<db>?sslmode=require'`
   - Or an untracked file outside the repository (for example `~/magiccrm-secrets/prod-preflight.env` containing `DIRECT_URL=…`), passed with `--env-file`.
   - Never write it into `.env`, `.env.local`, `.env.test` or any tracked file. `.gitignore` ignores `.env*.local`, but a file outside the repository removes the risk entirely.
5. **Supply the expect-host fragment.** This is the full endpoint id from step 1, for example `--expect-host ep-<prod-id>`.
6. **Run the preflight.** Follow `PRODUCTION-MIGRATION-PREFLIGHT.md` §5, and save the output under `planning/proposal-booking/<phase>/evidence/preflight-production.txt`.
7. **Revoke or rotate.** Drop the read-only role, or rotate its password, once the release is complete.

## 5. Verdict

| Item | Result |
|---|---|
| Production endpoint id recorded | **NOT VERIFIED** (not available) |
| Production ≠ DEV / TEST / Scenario Lab | **NOT VERIFIED** |
| Vercel Production env ↔ Neon endpoint agreement | **NOT VERIFIED** (no Vercel access) |
| Credentials committed or logged | **None** (no Production credential was ever present) |
