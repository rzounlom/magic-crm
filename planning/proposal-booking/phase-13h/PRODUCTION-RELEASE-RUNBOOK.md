# Phase 13H — Production release runbook (proposed, not executed)

**Date:** 2026-12-01  
**Status:** proposal for owner review. **Nothing in this document has been executed.** No merge, deploy, Production migration, backup, or Production write occurred in Phase 13H.

`main` is connected to Production (Vercel). Any merge to `main` is a Production deployment.

---

## 0. Preconditions (must all be true before step 1)

| # | Precondition | Current state |
|---|---|---|
| C1 | No open P0/P1 affecting the deployed surface | **Not met** — P1-D (no employee exposure control) and P1-E (migration rehearsal) open |
| C2 | Employee proposal workspace exposure control implemented, default off in Production (D19) | Not implemented |
| C3 | Clean migration rehearsal on a disposable Production-shaped DB (D23) | Not performed |
| C4 | Production PostgreSQL ≥ 15 confirmed (read-only) | Not checked |
| C5 | 18 13B source constraint names confirmed present in Production (read-only `pg_constraint` query) | Not checked |
| C6 | Full gate suite green on the final release-candidate commit | Green on 13H head except recorded intermediate infra failures (see FINAL-REPORT) |
| C7 | Owner sign-off on merge strategy and this runbook | Pending |

## 1. Merge strategy (stacked PRs #33–#39 + 13H)

Verified ancestry (2026-12-01): every Phase 13 branch has merge-base `14c97e7` with `main`; `main` has not moved; history is linear `13A → 13B → … → 13G → 13H`. `ca7d19e` (13A) is an ancestor of 13B, so PR #34's diff against `main` already contains 13A.

**Do not merge the stack one PR at a time into `main`.** Each intermediate merge would auto-deploy an incomplete state (e.g. 13B schema without the 13D follow-up FK fix, or 13F delivery without 13G's ledger), and each would run Production migrations separately.

**Recommended: single release-candidate merge.**

1. Implement C2 on a new branch stacked on 13H (Phase 13I), get it reviewed.
2. Create `release/phase-13` from the final stacked head (13I or 13H) — it already contains 13A–13H linearly.
3. Open one PR `release/phase-13 → main`. Body links #33–#39 and the 13H/13I PRs as the reviewed units.
4. Run the full gate suite on that PR (CI + local E2E per FINAL-REPORT).
5. **Merge commit** (not squash) so individual phase commits and the migration files keep their history and `git bisect` stays useful. Squash would also be acceptable for code, but loses per-phase traceability; rebase-merge is not recommended for a 15+-commit release.
6. After merge, close #33–#39 (and 13H/13I) as "merged via release/phase-13", not merged individually.
7. Disable Vercel auto-promotion to Production for the merge window if the team has that control; otherwise schedule the merge for the deploy window in §3.

Alternative (if the owner prefers merging the existing PRs): retarget #35–#39 to `main` only after each base merges, with Vercel Production deployments paused for the whole sequence and migrations applied once at the end. Higher risk; not recommended.

## 2. Pre-release checks (read-only)

1. Confirm Production DB identity (endpoint id, database name) against the owner's records; record it. Never reuse DEV/TEST URLs.
2. `SELECT current_setting('server_version')` → must be ≥ 15.
3. `SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 10` → last row must be `20261110160000_organization_customer_facing_name`; no unfinished rows.
4. `SELECT conname FROM pg_constraint WHERE conname IN (…18 names from MIGRATION-ACCEPTANCE §4…)` → all 18 present.
5. Confirm a point-in-time restore window / backup exists (Neon history retention or a snapshot) — **verify only, do not create in this phase**.
6. Confirm Production env has **none** of: `MAGICCRM_SYNTHETIC_*`, `EMAIL_PROVIDER=capture`, `MAGICCRM_PAYMENT_PROVIDER`; and has `VERCEL_ENV=production`.

## 3. Deployment ordering

Schema first, then code — the Phase 13 schema is additive and old code ignores the new tables.

1. **Migrate:** `pnpm db:deploy` (`prisma migrate deploy`) against Production with an owner present. Expected: 5 migrations applied in order (13B, 13D, 13D follow-up, 13F, 13G). Never `migrate dev`/`reset`.
2. **Verify schema** (read-only): 11 new tables exist (4 from 13B, 1 from 13D, 3 from 13F, 3 from 13G); partial unique index `proposal_checkout_attempts_active_inquiry_unique` exists; old application still healthy (it is still serving `main`).
3. **Deploy code** by merging the release PR (§1). The exposure control (D19) must default to **off**.
4. **Dark verification** (§4).

If step 1 fails: stop. The failed migration row blocks later migrations; resolve with `prisma migrate resolve` only after diagnosing which statement failed. Old code keeps running.

## 4. Smoke tests after deploy

Read-only, unauthenticated:
- `/` and public intake pages load; `/proposal/<random>` returns the generic unavailable page with `no-store`, `no-referrer`, `noindex` headers.

Authenticated (real staff, no writes):
- Home, inquiry queue, an existing inquiry, Bookings, Master Schedule load.
- **Exposure check:** the inquiry page does **not** show the Proposals workspace for any role while D19 is off. Direct calls to proposal server actions return the typed disabled error.
- Legacy quote editor, Live Agent and existing booking flows behave as before.
- Home shows no proposal request / checkout reconciliation tiles (no data).

Feature-exposure verification (must all be blocked in Production):
- Synthetic delivery, customer access, customer requests, checkout, payment sessions, payment events, HOLD creation, booking confirmation, confirmation email, staff retry, inbound email.

## 5. Rollback

| Trigger | Action |
|---|---|
| Smoke failure in legacy workflows | Revert the release merge commit on `main` (Vercel redeploys previous code). Leave the schema in place — old code ignores the new tables. |
| Migration failure | Do not deploy code. Diagnose; fix forward with a reviewed migration. |
| Data issue in new tables (after activation) | Disable exposure (D19), keep data, fix forward. |

**Database recovery limitations:**
- Do not drop Phase 13 tables once any proposal data exists; that destroys customer-facing history and audit evidence.
- The 13B constraint renames need no rollback for an application revert.
- Point-in-time restore of the whole database would also roll back unrelated legacy writes since the migration; use only for catastrophic corruption, with owner approval.

**Newly created proposal data during a rollback window:** stays in place, invisible to old code. When the feature is re-deployed it reappears unchanged. No synthetic or customer-facing records can exist in Production because every customer/checkout path fails closed.

## 6. Activation stages after dark deploy (each a separate owner decision)

1. Employee workspace for one tenant (D19, D21) — internal proposals only, no delivery.
2. Live proposal email for one tenant (D5–D7, D9, D11) — requires live email provider work (not built).
3. Customer requests/inbound (D8) — optional.
4. Live checkout (D2–D4, D10, D12–D17, D22) — requires a real provider adapter, webhook route, background expiry sweep, and reconciliation actions (not built).

## 7. Operational capabilities — exists vs prepared vs deferred

| Capability | State |
|---|---|
| Reservation expiry cleanup | Lazy only (on reads/initiation). **Background sweep deferred** — prerequisite for live checkout. |
| Payment event processing | Signed synthetic verifier + idempotent ledger exist; **no webhook route**; no live provider. |
| Payment reconciliation | Persistent `RECONCILIATION_REQUIRED` state, Home tile, timeline; staff retry for `PAYMENT_VERIFIED` (13H). **Resolution actions deferred.** |
| Communication retries | Capture transport only; failed send reverts to `PREPARED`. **No live retry queue/outbox.** |
| Inbound email | Signed foundation, no route/DNS/provider. |
| Secret management | Env vars; synthetic payment secret must be ≥ minimum length. **No rotation procedure.** |
| Provider credential rotation | Not applicable yet. |
| Tenant merchant configuration | Not modeled. |
| Tenant email configuration | Customer-facing name only; no per-tenant sender domain. |
| Error monitoring | Structured console logs (`magiccrm.proposal` scope). **No alerting** on reconciliation or stuck states. |
| Audit retention / customer data retention | Audit events written; **no retention policy**. |
| Support / incident procedures | Not written. |
