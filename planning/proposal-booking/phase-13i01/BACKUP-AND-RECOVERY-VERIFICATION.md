# Phase 13I-0.1 — Backup and recovery verification

**Date:** 2026-12-02  
**Status:** **Partially verified / release-blocked on retention.**  
**Actions taken:** Neon project metadata read via authorized `neonctl` API. **No** backup created, **no** branch created, **no** restore executed, **no** retention changed, **no** paid plan purchased.

## 1. Verified Neon project

| Field | Value |
|---|---|
| Project id | `cool-lab-28657038` |
| Name | `magic-crm-qa` |
| Owner | Vercel: rzounlom's projects (`org-falling-frog-19330043`) |
| Region | `aws-us-east-1` |
| PostgreSQL | **18** |
| Plan | `free_v3` |
| History retention | **21600 seconds = 6 hours** |
| Primary branch | `main` (`br-long-cake-avccqj4e`) |
| Vercel binding | `main` restricted as “vercel production branch” / “vercel production branch read-write endpoint” |

Evidence: `evidence/neon-project-summary.json`, `evidence/neon-branches-sanitized.json`, `evidence/neon-endpoints-sanitized.json`.

## 2. Audit checklist

| # | Item | Status | Notes |
|---|---|---|---|
| B1 | History retention / PITR window | **VERIFIED — inadequate for a multi-hour release** | 6 hours on `free_v3` |
| B2 | Production branch identified | **VERIFIED** | Neon `main`; endpoint `ep-bold-art-avjy5nt4` |
| B3 | Pre-migration restore point | **NOT YET DUE** | Record LSN/timestamp or create named branch only under 13I-1 authorization |
| B4 | Restore procedure known | **DOCUMENTED** | Neon console → Branch → Restore to point in time / restore from child branch. Not rehearsed in this phase |
| B5 | Loss window understood | **DOCUMENTED** | Restore rolls back all writes after the restore point, including live intake on the shared DEV/Production topology |
| B6 | Vercel instant rollback | **VERIFIED available in product** | Code-only; does not undo schema. Current Production deploy `dpl_D9zhHBb…` @ `14c97e7` |
| B7 | Dangerous synthetic env vars absent from Production names | **VERIFIED (names)** | No `MAGICCRM_SYNTHETIC_*`, `MAGICCRM_CAPABILITY_OVERRIDES`, or capture payment/email provider names in Production env list |
| B8 | Build does not migrate | **VERIFIED** | Vercel `buildCommand` null → repo `build` = `prisma generate && next build` |
| B9 | Named restore operator | **NOT VERIFIED** | Owner must name the operator |

## 3. Why B1 blocks dark-deployment authorization

Phase 13B can leave a partially applied schema if run against a database that still needs the unguarded renames. Recovery may require PITR.

On this project, history retention is only **six hours**. That is too short to cover a delayed investigation after a migration incident spanning a normal release window. Combined with `free_v3` limits, backup readiness is **not** acceptable for authorizing a risky Production migrate.

Mitigations the owner may choose **before** 13I-1 (each requires separate authorization; none executed here):

- Upgrade Neon plan / increase history retention to cover the release + investigation window.  
- Immediately before migrate, create a named Neon branch `pre-phase13-<date>` from `main` as a restore handle (branch create is a write; not done in 13I-0.1).  
- If schema is already fully applied (current `main` state), treat migrate as a no-op verification and rely on application rollback — still require owner acceptance of shared-topology risk.

## 4. Scenario Lab

Branch `scenario_lab` / endpoint `ep-lucky-hall-av5j542n` exists in the same Neon project. It was **not** connected, queried, branched, or modified.

## 5. Verdict

Backup and recovery readiness for a Production schema migration that might need PITR: **NOT READY** (retention 6h / free plan).

Backup readiness for a **code-only** dark deploy onto an already-migrated shared branch: still requires owner acceptance of B5/B9 and the DEV/Production identity collision; classify overall dark deploy as **NOT READY** until those decisions are recorded.
