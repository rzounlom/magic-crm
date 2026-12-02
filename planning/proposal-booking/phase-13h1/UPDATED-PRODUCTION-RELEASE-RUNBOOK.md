# Phase 13H.1 — Updated Production release runbook (proposed, NOT executed)

**Date:** 2026-12-01
**Supersedes:** `../phase-13h/PRODUCTION-RELEASE-RUNBOOK.md`. Sections not restated here still apply, including §7, the operational capabilities inventory.
**Status:** proposal for owner review. **No step in this document has been executed.** No merge, deploy, Production connection, backup, or Production write occurred in Phase 13H.1.

`main` auto-deploys to Production on Vercel, so merging to `main` **is** a Production deployment.

[OWNER] marks a step that requires explicit **owner approval** at the time it runs.

---

## Preconditions

| # | Precondition | State after 13H.1 |
|---|---|---|
| C1 | No open P0/P1 on the deployed surface | **Met in code.** P1-D and P1-E are resolved (see FINAL-REPORT §Acceptance). P2/P3 items remain and are documented. |
| C2 | Exposure control, default off | **Met.** `organization_capability_settings`; every flag defaults to false and no rows exist |
| C3 | Migration rehearsal from the `main` baseline | **Met locally** (PG 16, synthetic). Production's actual names are not yet verified (step 6) |
| C4 | Production PG ≥ 15 | **Not checked.** Step 6 |
| C5 | Production's 13B source names match | **Not checked.** Step 6 (preflight) |
| C6 | Full gate suite green on the release-candidate commit | Re-run on the final `release/phase-13` commit (step 3) |
| C7 | [OWNER] Owner sign-off on this runbook and the merge strategy | Pending |

## Procedure

### 1. [OWNER] Owner release authorization

The owner approves the following in writing:

- the release-candidate SHA;
- the deploy window;
- the named operator and the named observer;
- that **all capabilities stay off after deploy**. This is a dark deployment.

Technical readiness is not authorization.

### 2. Release-candidate identification

- Create `release/phase-13` from the final reviewed head. Today that is the 13H.1 branch, which contains 13A → 13H → 13H.1 linearly, with merge-base `14c97e7` against `main`.
- Record the SHA.
- Confirm the branch contains exactly 6 new migration directories after `20261110160000…`:
  - `20261201120000`
  - `20261201180000`
  - `20261201190000`
  - `20261201200000`
  - `20261201210000`
  - `20261202010000`
- Confirm that no Scenario Lab migration or code is present.

### 3. Main compatibility verification

Run `git fetch` and confirm that `origin/main` is still `14c97e7`, or rebase/merge and re-run the gates if it has moved. Then run the full gate suite on the release commit:

- typecheck, lint, unit;
- all integration on TEST;
- `pnpm build`;
- E2E on a production build (dark) and on `next dev` (synthetic).

Open **one** PR, `release/phase-13 → main`.

### 4. Production database identity verification (read-only)

- [OWNER] Obtain the Production `DIRECT_URL` from the owner's secret store, in a shell that has no DEV/TEST env files loaded.
- Record the endpoint id and database name.
- Confirm that the endpoint is **not** `ep-bold-art-avjy5nt4` (DEV), `ep-sparkling-bird-avsqbixx` (TEST), or the Scenario Lab endpoint.

### 5. Backup and recovery prerequisites

- [OWNER] Confirm that the Neon point-in-time-restore window covers the deploy window, or take a named branch/snapshot immediately before step 8.
- Record the restore LSN or timestamp.
- **Restore rehearsal is not required for the dark release.** The owner may require it.

### 6. Read-only schema preflight [OWNER] (first ever Production read for Phase 13)

```
MAGICCRM_PREFLIGHT_DATABASE_URL='<prod direct url>' \
  pnpm exec tsx --tsconfig tsconfig.json scripts/phase-13-migration-preflight.ts --expect-host <prod endpoint id>
```

The script runs entirely in a `READ ONLY` transaction. **Proceed only on `RESULT: SAFE TO DEPLOY`**, with these expected values:

- `server_version` ≥ 15;
- applied rows = 30 (the `main` history), last `20261110160000_organization_customer_facing_name`;
- `13B applied false`;
- rename pairs: **30 pending, 0 failing**;
- no unfinished rows.

Also capture the definitions, read-only, for owner review:

```sql
SELECT conrelid::regclass, conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conname IN (/* 18 source names, MIGRATION-BLOCKER-ANALYSIS §2.1 */)
ORDER BY 1, 2;
```

Each definition must be a composite `("organizationId", x)` FK to the parent's `("organizationId", id)`.

### 7. Constraint migration prerequisites

- **If the preflight is SAFE:** no prerequisite. 13B stays immutable.
- **If the preflight is BLOCKED:** **stop.** Do not run `migrate deploy`. A failure inside 13B leaves a partially applied schema (rehearsed; see MIGRATION-BLOCKER-ANALYSIS §5). Write a reviewed normalization migration that sorts before `20261201120000`, guarded with `DO $$ … IF EXISTS`, using the actual names reported. Rehearse it on a Neon branch of Production [OWNER], then restart from step 2.

### 8. [OWNER] Migration execution order

Run from the operator workstation with Production `DIRECT_URL`, owner present:

```
pnpm db:deploy        # prisma migrate deploy; never migrate dev / reset / resolve
```

Expected: 6 migrations applied in timestamp order, then "All migrations have been successfully applied."

The old application, still `main`, keeps serving throughout. It never reads the new tables, and constraint renames are invisible to it.

### 9. Schema verification (read-only)

- Re-run the preflight. Expect 36 applied rows and 30 `ALREADY_MIGRATED_OK`.
- Run the post-checks from `evidence/rehearsal/post-checks.sql`. Expect:
  - 12 Phase 13 tables;
  - the active-checkout partial unique index;
  - capability columns defaulting to false;
  - **0 rows in `organization_capability_settings`**.
- Run `prisma migrate status`. Expect it to report up to date.

### 10. [OWNER] Coherent application deployment

- Merge `release/phase-13 → main` as a **merge commit**. Vercel builds; `pnpm build` does **not** run migrations.
- Do **not** set any `MAGICCRM_SYNTHETIC_*`, `MAGICCRM_CAPABILITY_OVERRIDES`, `MAGICCRM_PAYMENT_PROVIDER` or `EMAIL_PROVIDER=capture` in Production.
- Close #33–#40 and the 13H.1 PR as "merged via release/phase-13".

### 11. Existing workflow smoke tests (real staff, read-only)

Check that each of these loads or behaves as before:

- public `/` and `/inquire/<org>`;
- sign-in;
- Home;
- inquiry queue and an existing inquiry (Overview, Staff quote);
- legacy quote editor;
- Bookings;
- Master Schedule;
- Live Agent;
- operating-hours admin.

### 12. Disabled feature exposure verification

Each of these must hold for **every** role:

- The inquiry page shows **no Proposals tab**.
- `/proposal-preview/<inquiryId>` returns 404.
- `/proposal/<random 43 chars>` shows the generic unavailable page with `no-store`, `no-referrer` and `noindex`.
- Home shows no proposal-request or checkout-reconciliation tiles.

Read-only check: `SELECT count(*) FROM proposal_sets` = 0, and the same for `proposal_checkout_attempts`.

### 13. Rollback decision criteria

| Trigger | Action |
|---|---|
| Step 6 blocked | Stop before any write. Go to step 7 |
| Step 8 fails | **Do not deploy code.** Diagnose using `_prisma_migrations` and the preflight. 13B failures are partial: either complete the renames manually after review and then run `migrate resolve --applied`, or restore from step 5 [OWNER] |
| Legacy smoke fails after step 10 | Revert the merge commit on `main`. Leave the schema; old code ignores it |
| Proposals tab or preview visible (step 12) | Revert immediately. This indicates either a resolver regression or a capability row inserted without approval |
| Capability row appears unexpectedly | Delete the row (owner-approved). Investigate who wrote it |

### 14. Post-deployment monitoring (first 72 h)

Watch the Vercel logs for:

- `magiccrm.proposal_capabilities` / `capability_settings_unreadable`;
- `CAPABILITY_DISABLED` spikes;
- any `magiccrm.proposal` checkout or delivery events (there should be none).

Check daily that `organization_capability_settings` row count = 0 until activation is approved. There is no alerting today (13H §7).

## Activation after dark deploy (each a separate [OWNER] decision)

1. **Employee workspace for one tenant.** Insert one row with `employeeProposalWorkspace = true` through a reviewed script. Prerequisites: D19, D21, Neon resilience (P2-7), an a11y pass (P2-11).
2. **Delivery / access / checkout.** These require a code change, because they are force-off under Production identity, plus live email (D5–D9, D11) and a live payment provider (D2–D4, D10, D12–D17).
3. **Live payment.** Requires a provider adapter phase.
