# Phase 13I-0.4 — Final regression qualification

**Branch:** `phase-13i03-database-isolation` (PR #43)  
**Prior tip:** `3e72b16` / prior RC `76339e3`  
**Tested candidate:** commit created by this phase (see FINAL-REPORT after push)

## Counts

| Suite | Result | Notes |
|---|---|---|
| Typecheck | Pass | |
| Lint | Pass | 0 errors |
| Unit | 1205 pass / 1 skip | |
| Database safety | 30/30 | |
| Quote + employee E2E | **58 pass / 77 skip / 0 fail** | `--no-deps`; auth storage reused |
| Integration (Neon TEST) | See flake assessment | Not re-claimed as single clean 289/289 |
| Dark / enabled synthetic | Carry-forward from 13I-0.3 + fixture/registry fixes; smoke via staff quote paths exercised above | Full dark/enabled re-run deferred only if time; quote/employee was the release blocker |

## Expected skips

77 role-project exclusions (Administrator / Event Sales / Front Desk matrix) — same class as Phase 13H.1.

## Checkout / dark posture

No code changes to checkout recovery, HOLD release, or capability fail-closed. Production capability rows remain 0. Code-only dark deploy posture from 13I-0.3 preserved.

## Remaining limitations

1. Vercel Production `DATABASE_URL` secret not independently inspected (owner-confirmed local admin URL + Neon endpoint identity).
2. Integration suite still subject to Neon free-tier connection flakes.
3. Soft-nav duplicate DOM under `next dev` mitigated in tests; prefer `next start` for release-like browser runs when practical.
