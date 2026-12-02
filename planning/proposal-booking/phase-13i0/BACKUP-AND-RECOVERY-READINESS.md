# Phase 13I-0 — Backup and recovery readiness

**Date:** 2026-12-02
**Status:** **BLOCKED / NOT VERIFIED.** The agent environment has no Neon console/API access and no Vercel project access for Production (see `PRODUCTION-IDENTITY-VERIFICATION.md` §2).
Nothing was created, branched, restored or changed in Neon or Vercel.

## 1. Why this matters for this release

A failure inside 13B under `prisma migrate deploy` is **not atomic**. 13H.1 rehearsed it: 13 of 30 renames applied, the 13B tables created, the history row unfinished. Recovery is either a reviewed manual repair followed by `prisma migrate resolve`, or a point-in-time restore. A verified restore point is therefore a precondition for the migration step, even though the dark application deploy itself is reversible by reverting the merge.

## 2. Audit items and status

| # | Item | How the owner verifies it | 13I-0 status |
|---|---|---|---|
| B1 | Neon plan and **history retention (PITR) window** for the Production project | Neon console → Project settings → Storage / History retention. Record the window (for example 7 days) | **NOT VERIFIED** (no Neon access) |
| B2 | Production branch is the root/primary branch that Vercel Production uses | Neon → Branches; compare with Vercel Production `DIRECT_URL` endpoint id | **NOT VERIFIED** |
| B3 | Pre-migration restore point | Immediately before runbook step 8, either (a) record the current LSN/timestamp (`SELECT pg_current_wal_lsn(), now();`, read-only), or (b) create a named Neon branch `pre-phase13-<date>` from Production | **NOT VERIFIED** (not yet due; owner action at release time) |
| B4 | Restore procedure known and tested | Neon "Restore branch to a point in time", or promote the `pre-phase13-*` branch. A restore rehearsal on a throwaway branch is optional for the dark release (13H.1 runbook §5) | **NOT VERIFIED** |
| B5 | Restore impact understood | A restore rolls back **all** writes after the restore point, including live inquiries and bookings. During the deploy window, writes from the old app keep landing. The owner must accept the loss window, or pause intake | **Documented here**; owner acceptance pending |
| B6 | Vercel instant rollback | Vercel → Deployments → previous Production deployment → "Instant Rollback". It reverts code only, never the schema | **NOT VERIFIED** (no Vercel access) |
| B7 | Vercel Production env has none of `MAGICCRM_SYNTHETIC_*`, `MAGICCRM_CAPABILITY_OVERRIDES`, `MAGICCRM_PAYMENT_PROVIDER`, `EMAIL_PROVIDER=capture`, `MAGICCRM_SYNTHETIC_EMAIL_CAPTURE` | Vercel → Settings → Environment Variables → Production | **NOT VERIFIED** (no Vercel access) |
| B8 | Vercel build command does not run migrations | Vercel → Settings → Build. Expected: `pnpm build` = `prisma generate && next build`, which contains no `migrate` (verified in `package.json`) | **Repository side verified**; Vercel override **NOT VERIFIED** |
| B9 | Who can restore | A named owner/operator with Neon project admin rights | **NOT VERIFIED** |

## 3. Recovery paths, by failure point

| Failure | Schema state | Recovery | Needs backup? |
|---|---|---|---|
| Preflight BLOCKED | Untouched | None; stop | No |
| `migrate deploy` fails inside 13B | Partial (see §1) | Option A: owner-reviewed manual completion of the remaining renames and DDL, then `prisma migrate resolve --applied 20261201120000_proposal_domain_foundation`, re-run the preflight, re-run deploy. Option B: PITR to B3, re-run the preflight, fix the cause | B for option B |
| `migrate deploy` fails in a later Phase 13 migration | 13B complete; later migration partial | Same pattern as above for that migration | Possibly |
| Migrations succeed; app deploy breaks legacy flows | Phase 13 schema present, unused by old code | Revert the merge commit on `main` (or Vercel instant rollback). **Leave the schema**; old code ignores the new tables and renamed constraints | No |
| Proposals visible after deploy | — | Revert immediately; check `organization_capability_settings` row count | No |

## 4. What the agent could verify without Production

- `package.json` `build` is `prisma generate && next build`. No build-time migration (B8, repository side).
- The 13H.1 local rehearsal proved forward-only application from the `main` baseline, idempotent re-run, and identical legacy content hashes. It did **not** test a restore.
- `.gitignore` covers `.env`, `.env.test`, `.env*.local`, `.env.e2e` and `.tmp-13h1-rehearsal/`. No credential is tracked.

## 5. Owner steps to unblock

1. [OWNER] Record B1, B2 and B9 in the release ticket.
2. [OWNER] Confirm B6–B8 in Vercel, and screenshot the Production env-var **names** only.
3. [OWNER] At release time, perform B3 and record the LSN/timestamp or branch name.
4. [OWNER] Accept the B5 loss window in writing, or schedule the window when public intake is quiet.

## 6. Verdict

Backup and recovery readiness: **NOT VERIFIED.** It is a hard precondition for runbook step 8 (`migrate deploy`). It is not needed for the read-only preflight.
