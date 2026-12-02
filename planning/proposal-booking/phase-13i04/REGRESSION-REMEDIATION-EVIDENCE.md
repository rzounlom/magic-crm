# Phase 13I-0.4 — Regression remediation evidence

## Code / fixture changes

| Area | Change |
|---|---|
| Approved baseline registry | Added local DEV org id `fj3dnrys1y488tg00av6f8sx` (kept Generations + Neon DEV ids) |
| `r5-create-lifecycle-fixture.ts` | Prefer selectable attraction-interest IDs after catalog import |
| Seed / catalog scripts | `assertDevelopmentFixtureDatabase` on sales-knowledge + booking-catalog |
| `seed-dev-synthetic-org.ts` | Emits full `organizationId` + registry reminder |
| `tests/e2e/helpers/quote-db.ts` | Direct `pg` client (Production host refused); in-process waits |
| `quote-acceptance.ts` | Reload when duplicate `[data-wp-staff-quote-draft]` panels |
| Quote specs | Event Sales calls `ensureStaffQuoteDraft`; Admin scopes to draft panel |
| Employee specs | `expectUniquePageMarker` + `.first()` for soft-nav duplicates |
| Local PG | `scripts/local-dev-postgres.mjs` + `pnpm db:local:*` |

## Intermediate failures (this phase)

1. r3/r5 fixture create failed — no recommendation profiles → catalog import.
2. r5 create failed — sales-knowledge attraction IDs invalid after catalog → use selectable interests.
3. Quote Event Sales — missing draft → `ensureStaffQuoteDraft`.
4. Quote approve missing — `plugin_defaults` → register org + recreate WP inquiries.
5. Quote Admin timeouts — tsx-per-poll ~30s → direct `pg`.
6. Quote Admin strict-mode duplicate draft inputs → panel scope + reload.
7. Full chain: one remaining bookings-list strict violation in booking-schedule-nav → unique marker.

## Final quote + employee chain

**Command:** `pnpm exec playwright test --project=quote-* --project=employee-* --no-deps`  
**Log:** `evidence/quote-employee-full2.log`  
**Result:** **58 passed, 77 skipped, 0 failed**.

Expected skips: role-project exclusions (same classification as Phase 13H / 13H.1).

## Gates on remediation tip (pre-commit)

| Gate | Result | Evidence |
|---|---|---|
| Typecheck | Pass | `evidence/typecheck.log` |
| Lint | Pass (warnings only) | `evidence/lint.log` |
| Unit | 1205 passed / 1 skipped | `evidence/unit.log` |
| DB safety unit | 30/30 | `evidence/unit-safety.log` |

## Integration flake (13I-0.3, reaffirmed)

Initial `integration-all` run: Neon WebSocket/`PrismaNeonAdapter` network errors mid-suite (`wp-financial-lifecycle-e2e` + subsequent files aborted via `process.exit`). Rerun of failed subset passed. **Not** a single clean 289/289 process; aggregate after infrastructure interruption. No retry inflation applied in 13I-0.4.

## Production safety

- No Production writes, migrations, or env changes.
- Guards unchanged and still enforced.
- No new schema migration introduced.
