# Phase 13I-0.1 — Release authorization request (not granted)

**Date:** 2026-12-02  
**Status:** **DO NOT AUTHORIZE dark deployment yet.** Preconditions remain open.  
This document is the packet the owner will complete once blockers clear. It is **not** approval.

## 1. Identities

| Item | Value |
|---|---|
| Release candidate head (PR #42 / 13I-0 gates) | `5252445a7dc0171abf7617abc189b3fc9f8efa9f` |
| Stack base chain | PRs #33–#42 OPEN; tip includes 13H.1 `f2368af` |
| Current Production commit | `14c97e76fd64ebb1126cef4c32003e94598d200d` |
| Current Production deployment | `dpl_D9zhHBbVSVjzzPsVkRaYYoS5uzwf` (Ready) |
| Vercel project | `rzounloms-projects/magic-crm` |
| Neon project (integration) | `magic-crm-qa` / `cool-lab-28657038` |
| Neon Production-linked branch | `main` / `ep-bold-art-avjy5nt4` / `neondb` |
| PostgreSQL | 18.7 |
| Preflight | `SAFE TO DEPLOY (rename preflight)` — 18/18 constraints + 12/12 indexes `ALREADY_MIGRATED_OK` |
| Capability rows | 0 |

## 2. Separate authorization checkboxes

Do **not** combine into one blanket approval.

| Scope | Ready to request? | Notes |
|---|---|---|
| A. Schema migration / migrate verify | **No** | Need topology decision, `DATABASE_URL` confirm, `DIRECT_URL`, PITR decision |
| B. Integrate release candidate into `main` | **No** | Depends on A (or explicit “schema already applied; merge-only”) |
| C. Dark Production deployment (merge-triggered) | **No** | Same as B; capabilities must remain disabled |
| D. Employee proposal workspace activation | **No** | Out of scope for 13I-1 dark deploy |
| E. Live customer communication | **No** | Phase 14+ |
| F. Live payment processing | **No** | Phase 14+ |

## 3. Proposed sequence (execute only after A–C authorized)

1. Owner written authorization for the exact scopes above.  
2. Freeze release commit (re-verify SHA).  
3. Verify current `main` still `14c97e7` (or record drift).  
4. Confirm backup/PITR or accepted already-migrated posture.  
5. Confirm Production DB identity (`DATABASE_URL` host == expected endpoint).  
6. Re-run read-only preflight immediately before any migrate.  
7. If any pending migrations exist: `prisma migrate deploy` with Production `DIRECT_URL` from a clean checkout (**not** `pnpm db:deploy`). If none pending: record no-op.  
8. Verify migration completion + schema.  
9. Integrate via **one** `release/phase-13` PR into `main` (do not merge intermediate PRs #33–#41 individually).  
10. Confirm Vercel Production deployment of the release SHA.  
11. Smoke existing staff workflows (Home, Quote, Bookings, Schedule).  
12. Verify Proposals tab absent / preview 404 / zero capability rows.  
13. Monitor logs for `magiccrm.proposal_capabilities` / unexpected proposal events.  
14. Rollback criteria: Vercel Instant Rollback for code; DB restore only with owner auth if schema damaged.

## 4. Expected disabled capabilities after dark deploy

- Employee proposal workspace: disabled (no settings rows; defaults off)  
- Customer delivery / access / checkout: disabled + Production force-off  
- Live payment: disabled  
- Synthetic payment/email: blocked under Production runtime  
- Historical verified-payment recovery: remains available in code

## 5. Open owner decisions required before signing

1. Accept shared `magic-crm-qa/main` as Production **or** provision an isolated Production database.  
2. Confirm Production `DATABASE_URL` Secret host in Vercel UI.  
3. Add Production `DIRECT_URL` if any migrate will run.  
4. Upgrade PITR retention **or** accept already-migrated / merge-only risk with named restore operator.  
5. Approve merge strategy (single release PR) and maintenance window.  
6. Explicitly withhold D–F.

## 6. Signature block (for later)

| Role | Name | Date | Scopes approved (A–F) |
|---|---|---|---|
| Owner | | | |
| Operator | | | |
| Observer | | | |
