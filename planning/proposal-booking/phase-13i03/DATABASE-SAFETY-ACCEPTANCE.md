# Phase 13I-0.3 — Database safety acceptance

**Date:** 2026-12-02  
**Evidence:** `evidence/unit-safety.log`, `evidence/guard-reject-*.log`, `tests/unit/database-environment.test.ts`

## Automated coverage (unit)

| Case | Result |
|---|---|
| Local DEV accepted for development | Pass |
| Approved TEST accepted for test | Pass |
| Production direct rejected for development | Pass |
| Production pooled rejected for development | Pass |
| Production rejected when labeled DEV | Pass |
| Production rejected for test + synthetic flags | Pass |
| Unknown endpoint rejected | Pass |
| Missing URL rejected | Pass |
| Contradictory pooled/direct rejected | Pass |
| Unexpected DB name rejected | Pass |
| Scenario Lab rejected | Pass |
| Production runtime preserved only on Vercel Production | Pass (unit) |

**Counts:** safety-focused unit files **30/30** (database-environment + env + test-database-guard). Full unit suite **1205 passed / 1 skipped**.

## Manual / scripted rejection evidence

| Probe | Result |
|---|---|
| Fixture guard against Production admin URLs | Rejected (`evidence/guard-reject-production.log`) |
| All mutation purposes against Production | Rejected (`evidence/guard-reject-env-fallback-production.log`) |
| Local app startup against Production | Denied by `client.ts` / assert path |

## Boundary statement

Repository-supported commands are guarded. Raw SQL clients holding Production credentials are outside application control — credential isolation is mandatory.
