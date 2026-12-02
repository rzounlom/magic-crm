# Phase 13I-0 — Updated dark deployment runbook (proposed, NOT executed)

**Date:** 2026-12-02
**Supersedes:** `../phase-13h1/UPDATED-PRODUCTION-RELEASE-RUNBOOK.md`. Sections not restated here still apply.
**Status:** proposal for owner review. **No step has been executed.** No merge, deploy, Production connection, backup or Production write happened in 13I-0.

`main` auto-deploys to Production on Vercel, so **merging to `main` is a Production deployment.**

[OWNER] marks a step that needs explicit owner approval at the time it runs.

## Changes from the 13H.1 runbook

| # | Change | Why |
|---|---|---|
| R1 | Step 4 now references the concrete identity procedure in `PRODUCTION-IDENTITY-VERIFICATION.md` §4 (endpoint id, Vercel cross-check, read-only role) | The identity step was abstract; 13I-0 found no Production access in the agent environment |
| R2 | **Step 8 no longer uses `pnpm db:deploy`** | `scripts/apply-migrations.mjs deploy` runs `prisma migrate deploy` on the current environment **and then on the TEST database** (`runWithTestEnv`). Also, `prisma.config.ts` loads `.env` and then `.env.local` **with `override: true`**, so a stray `.env.local` `DIRECT_URL` in the checkout would silently replace the exported Production URL. New finding **P2-13** (procedure only; no code change in 13I-0) |
| R3 | New §7a: full partial-13B-failure procedure | Rehearsed in 13H.1 (13 of 30 renames applied, P3018/42704). The old runbook gave only a one-line rollback row |
| R4 | Step 3 E2E commands include `E2E_EXPECT_PROPOSAL_WORKSPACE=off` for the dark build | P2-12 resolved in 13I-0 |
| R5 | The preflight must report **30 applied rows**; any other count stops the release | Distinguishes "SAFE" from "SAFE but with unknown history" |

## Preconditions

| # | Precondition | State after 13I-0 |
|---|---|---|
| C1 | No open P0/P1 on the deployed surface | **Met in code** (P1-A…E resolved) |
| C2 | Exposure control default off | **Met.** DEV has 0 capability rows (re-checked read-only 2026-12-02) |
| C3 | Rehearsal from the `main` baseline | **Met locally** (13H.1) |
| C4 | Production PG ≥ 15 | **NOT VERIFIED.** Needs the step 6 preflight |
| C5 | Production 13B source names match | **NOT VERIFIED.** Needs the step 6 preflight |
| C6 | Full gates green on the release commit | Green on the 13I-0 tree (`RELEASE-CANDIDATE-VERIFICATION.md`); re-run on `release/phase-13` |
| C7 | [OWNER] Sign-off on this runbook and the merge strategy | Pending |
| C8 | Production identity verified | **NOT VERIFIED** (`PRODUCTION-IDENTITY-VERIFICATION.md`) |
| C9 | Backup / PITR verified | **NOT VERIFIED** (`BACKUP-AND-RECOVERY-READINESS.md`) |

## Procedure

### 1. [OWNER] Release authorization

Written approval of the release-candidate SHA, the deploy window, the named operator and observer, and that **all capabilities stay off** after deploy.

### 2. Release-candidate identification

Create `release/phase-13` from the final reviewed head (today the 13I-0 branch head). Record the SHA. Confirm:

- exactly 6 new migration directories after `20261110160000…`;
- no Scenario Lab code or migrations;
- `git log --merges origin/main..HEAD` is empty.

### 3. Main compatibility verification

- `git fetch`; confirm `origin/main` is still `14c97e7`. If it moved, rebase or merge and redo everything below.
- Gates on the release commit: typecheck, lint, unit, **all 53 integration files on TEST**, and `pnpm build`.
- E2E:
  - dark: `E2E_EXPECT_PROPOSAL_WORKSPACE=off` against `next start` on :3000;
  - enabled: synthetic flags on `next dev` :3001.
- Open **one** PR, `release/phase-13 → main`. Do not merge yet.

### 4. [OWNER] Production identity (read-only)

Follow `PRODUCTION-IDENTITY-VERIFICATION.md` §4. Record the endpoint id and database name, and confirm the endpoint is not DEV, TEST or Scenario Lab. Prefer a dedicated read-only role.

### 5. [OWNER] Backup / restore point

Follow `BACKUP-AND-RECOVERY-READINESS.md` §5. Record the PITR window and, immediately before step 8, the LSN/timestamp or `pre-phase13-<date>` branch.

### 6. [OWNER] Read-only schema preflight

Run the command in `PRODUCTION-MIGRATION-PREFLIGHT.md` §5, then capture the 18 constraint definitions.

**Proceed only if all of these hold:**

- `RESULT: SAFE TO DEPLOY`;
- server version ≥ 15;
- **30** applied rows, last `20261110160000_organization_customer_facing_name`;
- `13B applied false`;
- 30 pending, 0 failing;
- no unfinished rows;
- 18 composite FK definitions.

### 7. Contingency when step 6 is BLOCKED

**Stop. Do not run `migrate deploy`.** Write a reviewed normalization migration that sorts **before** `20261201120000`. It must use guarded `DO $$ … IF EXISTS … $$` renames from the actual names the preflight reported to the expected 13B source names. Then:

1. Rehearse it on a Neon branch of Production [OWNER].
2. Re-run the preflight on that branch until it is SAFE.
3. Restart from step 2.

13B itself is never edited.

### 7a. Partial 13B failure procedure (if step 8 fails inside 13B)

Symptoms: `prisma migrate deploy` exits with **P3018**, and the underlying error is typically **42704** (`constraint … does not exist`) or **42710** (already exists). The 13H.1 rehearsal showed that, at that point:

- `_prisma_migrations` has a row for `20261201120000_proposal_domain_foundation` with `finished_at IS NULL`;
- some 13B tables (for example `proposal_sets`) **already exist**;
- **some renames already executed.** In the rehearsal, 13 of 30 ran before the failing one;
- later Phase 13 migrations did **not** run (P3009 blocks them).

The procedure:

1. **Freeze.** [OWNER] Do **not** merge or deploy code. Do **not** retry `migrate deploy`. The old application keeps serving: it does not use the new tables, and renamed constraints are invisible to it.
2. **Capture state, read-only.**
   - Re-run the preflight. It will report the unfinished row and the mix of migrated, pending and failing pairs.
   - Save `SELECT migration_name, started_at, finished_at, rolled_back_at, logs FROM _prisma_migrations WHERE finished_at IS NULL;`.
   - Save the constraint and index listing for the affected tables.
3. **Choose recovery.** [OWNER]
   - **Option A: restore (preferred when the cause is not yet understood).** Restore Production to the step 5 restore point (Neon PITR or the `pre-phase13-*` branch). This discards all writes after that point; see `BACKUP-AND-RECOVERY-READINESS.md` B5. Re-run the preflight. It must return to "30 applied, 30 pending". Then fix the cause with the step 7 contingency.
   - **Option B: forward repair (only if the cause is fully understood and the remaining 13B work is small).**
     1. Write an owner-reviewed SQL script that completes the **remaining** statements of 13B from the first failed statement onward, with each rename guarded. Rehearse it on a Neon branch taken **after** the failure.
     2. Apply it on Production in a single transaction.
     3. Verify with the preflight: all 30 pairs `ALREADY_MIGRATED_OK` once 13B is marked applied, and 13B tables and indexes match `evidence/rehearsal/post-checks.sql`.
     4. Only then run `pnpm exec prisma migrate resolve --applied 20261201120000_proposal_domain_foundation`.
     5. Resume at step 8 for the remaining five migrations.
   - Never use `migrate resolve --rolled-back` followed by a re-run of 13B on a partially renamed schema. The re-run would fail again, on the first rename that already executed.
4. **Record** the incident, the chosen option, and the before/after preflight output in the release evidence.

### 8. [OWNER] Migration execution

From a **clean checkout** of the release SHA that contains **no `.env`, `.env.local` or `.env.test` files**, with the owner present:

```bash
ls -a | grep -E '^\.env' || echo "no env files"        # must print "no env files"
export DIRECT_URL='<Production DIRECT (non-pooler) URL, migration-capable role>'
export DATABASE_URL="$DIRECT_URL"
MAGICCRM_PREFLIGHT_DATABASE_URL="$DIRECT_URL" pnpm exec tsx --tsconfig tsconfig.json \
  scripts/phase-13-migration-preflight.ts --expect-host <prod endpoint id>      # must be SAFE, unchanged from step 6
pnpm exec prisma migrate status      # must list exactly the 6 Phase 13 migrations as pending
pnpm exec prisma migrate deploy      # NOT `pnpm db:deploy` (R2)
unset DIRECT_URL DATABASE_URL
```

Expected: 6 migrations applied in timestamp order, then "All migrations have been successfully applied". On any error, go to §7a.

### 9. Schema verification (read-only)

- Re-run the preflight: **36** applied rows, 30 `ALREADY_MIGRATED_OK`.
- Run 13H.1 `evidence/rehearsal/post-checks.sql`. Expect:
  - 12 Phase 13 tables;
  - the active-checkout partial unique index;
  - capability columns defaulting to false;
  - **0 rows** in `organization_capability_settings`.
- `prisma migrate status` reports up to date.

### 10. [OWNER] Application deployment

- Merge `release/phase-13 → main` with a **merge commit**.
- Vercel builds with `prisma generate && next build`, which runs no migrations.
- Production env must **not** contain `MAGICCRM_SYNTHETIC_*`, `MAGICCRM_CAPABILITY_OVERRIDES`, `MAGICCRM_PAYMENT_PROVIDER`, `EMAIL_PROVIDER=capture` or `MAGICCRM_SYNTHETIC_EMAIL_CAPTURE`.
- Close #33–#41 and the 13I-0 PR as merged via the release PR.

### 11. Legacy smoke (real staff, read-only)

Check that each of these behaves as before:

- public `/` and `/inquire/<org>`;
- sign-in and Home;
- the inquiry queue, and an inquiry's Overview and Staff quote;
- Bookings and Master Schedule;
- Live Agent;
- operating-hours admin.

### 12. Disabled exposure verification (every role)

- No Proposals tab.
- `/proposal-preview/<inquiryId>` returns **404**.
- `/proposal/<random 43 chars>` shows the generic unavailable page, with `no-store`, `no-referrer` and `noindex`.
- No proposal tiles on Home.
- Read-only: `proposal_sets`, `proposal_checkout_attempts` and `organization_capability_settings` all have count 0.

These are the same assertions the dark E2E makes on the local production build (P2-12). They are checked manually because E2E fixtures are DEV-only.

### 13. Rollback criteria

| Trigger | Action |
|---|---|
| Step 4 or 5 cannot be completed | Stop. Nothing has been read or written |
| Step 6 BLOCKED | Stop before any write → §7 |
| Step 8 fails inside 13B | §7a |
| Step 8 fails in a later migration | §7a pattern for that migration (identify partial state, then restore or forward-repair, then `migrate resolve`) |
| Legacy smoke fails after step 10 | Revert the merge commit (or use Vercel Instant Rollback). Leave the schema |
| Proposals tab or preview visible | Revert immediately; check the capability row count |
| Unexpected capability row | Owner-approved delete; investigate the writer |

### 14. Monitoring (first 72 h)

- `magiccrm.proposal_capabilities` / `capability_settings_unreadable`
- spikes in `CAPABILITY_DISABLED`
- any proposal checkout or delivery events (expected: none)
- daily check that the capability row count is 0

There is no alerting today.

## Activation (unchanged; each a separate [OWNER] decision)

See `../phase-13h1/UPDATED-PRODUCTION-RELEASE-RUNBOOK.md` "Activation after dark deploy" and `MULTI-TENANT-INTEGRATION-ROADMAP.md`.
