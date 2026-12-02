# Phase 13I-0.2 — Updated release readiness matrix

**Date:** 2026-12-02  
**Supersedes:** `../phase-13i01/UPDATED-RELEASE-READINESS-MATRIX.md`  
**Frozen tested RC:** `5252445` (docs-only deltas through this phase)  
**Scale:** READY · READY WITH CONDITIONS · NOT READY · NOT VERIFIED

| # | Category | Verdict | Verified facts | Recommendations / conditions | Owner decision |
|---|---|---|---|---|---|
| 1 | Production database identity | **READY WITH CONDITIONS** | Neon `main` = Vercel Production branch; endpoint `ep-bold-art-avjy5nt4` / `neondb`; local `.env` same | Confirm Vercel `DATABASE_URL` Secret host in UI | Yes — confirm host |
| 2 | Historical DB operation integrity | **READY WITH CONDITIONS** | Phase 13 migrations + synthetic fixtures applied under DEV naming; Generations proposal rows = 0 | Stop mutations; optional later synthetic cleanup auth | Accept assessment |
| 3 | DEV / Production isolation | **NOT READY** | Same physical DB today | Provision isolated DEV (plan A/B); retarget `.env` | Approve provisioning |
| 4 | TEST isolation | **READY WITH CONDITIONS** | Separate branch/endpoint; role=`test`; isolated from `.env` URLs | Keep using TEST only for automation | None blocking |
| 5 | Production schema compatibility | **READY** | All Phase 13 migrations finished; rename SAFE; tables present; caps=0; PG 18.7 OK | None for code-only | None |
| 6 | Code-only dark deployment | **READY WITH CONDITIONS** | No auto-migrate; schema ready; capabilities dark | Host confirm; stop/isolate DEV writes; single release merge; smoke | Authorize C only after conditions |
| 7 | Migration-based deployment | **NOT READY** | Not needed on this DB now; PITR 6h weak for contested migrate | If ever needed: `DIRECT_URL` + longer retention / pre-branch | Do not authorize now |
| 8 | Employee proposal workspace activation | **NOT READY** | Caps disabled | Separate phase | Withhold |
| 9 | Live email | **NOT READY** | — | Phase 14 | Withhold |
| 10 | Live inbound email | **NOT READY** | — | Phase 14 | Withhold |
| 11 | Customer acceptance | **NOT READY** | — | Depends on email | Withhold |
| 12 | Live checkout / payments | **NOT READY** | — | Phase 14 / Stripe | Withhold |
| 13 | Full operational booking | **NOT READY** | — | All prior | Withhold |

## Finding register (13I-0.2)

| ID | Sev | Summary |
|---|---|---|
| P0-13I02-1 | P0 | DEV `.env` == Production-linked Neon `main` |
| P0-13I02-2 | P0 | Fixture allowlist treats Production endpoint as DEV |
| P1-13I02-3 | P1 | Synthetic contamination on Production DB (non-Generations); cleanup not authorized |
| P1-13I02-4 | P1 | Vercel `DATABASE_URL` Secret host still needs UI confirmation |
| P2-13I02-5 | P2 | `MCRM_*` on Preview unused by app; Needs Attention UI noise |
| P2-13I02-6 | P2 | 6h PITR OK for code-only rollback story; insufficient for future contested DDL |
