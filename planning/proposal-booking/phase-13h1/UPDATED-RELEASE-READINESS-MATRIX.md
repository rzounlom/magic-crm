# Phase 13H.1 — Updated release readiness matrix

**Date:** 2026-12-01
**Supersedes:** `../phase-13h/RELEASE-READINESS-MATRIX.md`
**Verdict scale:** READY, READY WITH CONDITIONS, NOT READY, NOT VERIFIED. There is no overall green. Technical readiness is **not** owner authorization.

| # | Category | 13H | **13H.1** | Evidence | Remaining conditions / technical blockers | Business decisions | Owner authorization |
|---|---|---|---|---|---|---|---|
| 1 | Synthetic end-to-end demonstration | READY WITH CONDITIONS | **READY WITH CONDITIONS** | :3001 E2E with org-scoped capability overrides: customer 4/4, communications 1/1, checkout lifecycle 1 passed (1 expected skip), proposal roles 3/3 (see FINAL-REPORT §Regression); integration 66/66 proposal on TEST | Browser lifecycle on one tenant only (P2-9); non-production runtime only | — | Not needed for demos on DEV |
| 2 | Main integration (code) | NOT READY | **READY WITH CONDITIONS** | P1-D resolved (capability resolver, default off, server-side enforcement, dark E2E); P1-E resolved for the code path (rehearsal + preflight). Typecheck, lint, unit 1197/1198 (1 expected skip), build all pass | Merging = Production deploy, so it must follow the runbook: Production preflight SAFE → migrate → merge. Single `release/phase-13` PR, not stacked merges. Gates must be re-run on the final release commit | Merge strategy (single release PR, merge commit) | **Required** |
| 3 | Production schema migration | NOT VERIFIED | **NOT VERIFIED** (rehearsal **verified**) | Full sequence rehearsed from `main` on PG 16: applied, idempotent re-run, legacy content hashes identical, drift failure blocked by preflight. DEV/TEST at 38 rows, 30/30 renames OK | Production PG version and 13B source names are unread. Run the read-only preflight (runbook step 6). The 13B failure mode is non-atomic, so a BLOCKED result must stop the release | Backup/PITR confirmation | **Required** for the first Production read and for migrate |
| 4 | Production dark deployment | NOT READY | **READY WITH CONDITIONS** | Production build with no capability rows: Proposals tab absent, preview 404, Staff quote/Home/Bookings/Schedule intact (E `proposal-dark` 1/1, screenshots 01–06). Delivery, access and checkout are forced off under Production identity even if a row is on (U, I). No new tables are written while dark | #3 must pass first. Production env must not contain synthetic/override vars. Smoke and exposure checks per runbook steps 11–12 | — | **Required** |
| 5 | Employee proposal workspace activation | NOT READY | **NOT READY** | Mechanism exists (per-tenant row) and workspace E2E passes when enabled | Legacy-quote transition (D21); Neon read resilience (P2-7); a11y matrix (P2-11); second-tenant browser run (P2-9); activation script and audit for the row write | D19 (which tenant, when), D21 | **Required** per tenant |
| 6 | Live proposal email delivery | NOT READY | **NOT READY** | Capture transport only; delivery forced off under Production identity | Live provider, outbox/retry, DNS/Reply-To; code change to lift the Production force-off | D5–D7, D9, D11 | Required |
| 7 | Live inbound email | NOT READY | **NOT READY** | Signed foundation only; now also gated by `customerProposalAccess` | Route, provider, DNS; a dedicated capability when the route exists | D8, D9 | Required |
| 8 | Customer proposal acceptance | NOT READY | **NOT READY** | Synthetic only | Depends on #6, D11 (expiry), D16 (revocation) | D11, D16 | Required |
| 9 | Live checkout and payment | NOT READY | **NOT READY** | Synthetic provider only; `livePayment` hard-off | Provider adapter, webhook route, background expiry (P2-5), reconciliation actions (P2-4), tenant terms | D2–D4, D10, D12–D17, D22 | Required |
| 10 | Full operational customer booking | NOT READY | **NOT READY** | — | All of #4–#9, balance collection (D18), monitoring/alerting, support procedures | D18 + above | Required |

## P0/P1 status

- P0: none.
- P1-A, P1-B, P1-C (13H checkout fixes): still fixed. The 13H recovery tests (6/6) pass on the 13H.1 tree.
- **P1-D (employee exposure control): RESOLVED.**
- **P1-E (migration rehearsal / 13B renames): RESOLVED** for code and rehearsal. The Production read-only preflight is a documented release precondition (runbook step 6), not an open code defect.

## What would change each remaining condition

- **#2 and #4 → READY:** owner authorization plus a passing Production preflight.
- **#3 → READY:** the Production preflight returns `SAFE TO DEPLOY` and the definitions dump is reviewed.
- **#5:** D19/D21 decisions, P2-7 resilience work, and an a11y pass.
