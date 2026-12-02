# Phase 13H — Release readiness matrix

**Date:** 2026-12-01  
Verdicts: **READY**, **READY WITH CONDITIONS**, **NOT READY**, **NOT VERIFIED**. There is deliberately no overall green status. A passing synthetic payment test does not establish live payment readiness.

| # | Category | Verdict | Evidence | What would change the verdict |
|---|---|---|---|---|
| 1 | Synthetic end-to-end demonstration | **READY WITH CONDITIONS** | Full browser journey (delivery → customer → enhancements → checkout → HOLD → synthetic payment → one confirmed booking → Bookings/Master Schedule) passes on :3001 for `magiccrm-test-center-b`; :3000 production build blocks every synthetic path; 110/110 proposal/booking integration on TEST incl. the 13H durability, race and cross-tenant tests; screenshots in `docs/design/phase-13h-screenshots/` | Conditions: one tenant in the browser (second tenant integration-only, P2-9); non-production runtime only (D1). Remove the conditions by adding a second allow-listed tenant to the checkout E2E |
| 2 | Code integration into `main` | **NOT READY** | `main` auto-deploys to Production. Employee proposal authoring/approval would be live immediately (P1-D, no exposure control). Migration rehearsal not done (P1-E). | Implement D19 exposure control (default off), rehearse migrations (D23), owner approval of the single release-PR merge strategy |
| 3 | Additive Production schema migration | **NOT VERIFIED** | SQL is additive and tenant-safe by inspection; applied cleanly to DEV and TEST (PG 18.7). No rehearsal from the `main` schema on a disposable DB; 18 unguarded 13B `RENAME CONSTRAINT`s not checked against Production; Production PG version unknown | Read-only `pg_constraint` + version check, then rehearsal on a disposable Neon branch from Production |
| 4 | Production dark deployment | **NOT READY** | Customer delivery, access, requests, checkout, payment, HOLDs, booking confirmation, confirmation email, staff retry and inbound email all fail closed under Production identity (unit + :3000 E2E with all synthetic flags set). But the employee authoring surface is not dark (P1-D) | Same as #2 |
| 5 | Employee proposal workspace activation | **NOT READY** | Feature works for Admin/Event Sales and is denied for Front Desk (E2E + integration), but there is no per-tenant activation control (D19), no legacy-quote transition decision (D21), and the responsive/a11y matrix was not re-run (P2-11). Neon `ErrorEvent` still causes intermittent workspace load failures (P2-7; one this phase) | Exposure control, D21, a11y pass, Neon read resilience |
| 6 | Live proposal email delivery | **NOT READY** | Capture transport only; no live provider wiring, no outbox/retry, no Reply-To/DNS (D5–D7, D9, D11); Generations `canDeliver: false` | Live email phase + owner decisions |
| 7 | Live inbound email | **NOT READY** | Signed foundation only (unit-tested); no route, provider or DNS (D8, D9) | Inbound phase |
| 8 | Customer proposal acceptance | **NOT READY** | Works synthetically; depends on live delivery (#6), revocation policy (D16, P2-2), and link expiry (D11) | #6 + D11 + D16 |
| 9 | Live checkout and payment | **NOT READY** | Synthetic provider only; no webhook route (D10), no live adapter (D2/D3), lazy expiry only (P2-5), reconciliation resolution actions missing (P2-4), tenant terms missing (D14/D15/D17) | Provider integration phase + operational prerequisites |
| 10 | Full operational customer booking | **NOT READY** | Requires #4–#9 plus balance collection (D18), monitoring/alerting, support procedures | All of the above |

## P0/P1 status behind these verdicts

- P0: none.
- P1 fixed in 13H: payment event apply-retry (P1-A), HOLD release race (P1-B), stuck `PAYMENT_VERIFIED` recovery (P1-C).
- P1 open: exposure control (P1-D), migration rehearsal (P1-E). Both affect Production paths only; neither affects verdict #1.
