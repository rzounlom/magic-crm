# Phase 13I-0.4 — Environment and fixture verification

## Environment loading

| Consumer | Intended DB | Verified |
|---|---|---|
| `next dev` / local app | local `magiccrm_dev` via `.env` | Yes |
| Prisma migrate/deploy scripts | Guarded; DEV only for fixture/migrate purposes | Yes (guards unchanged) |
| Integration tests | Neon TEST `ep-sparkling-bird-avsqbixx` | Role=`test` (13I-0.3 evidence) |
| Playwright | App on `http://localhost:3000`; DB probes use `DATABASE_URL` | Yes; Production host refused in `quote-db` |
| Fixture scripts | `assertDevelopmentFixtureDatabase` | Extended to sales-knowledge + booking-catalog imports |

Production endpoint `ep-bold-art-avjy5nt4` remains denylisted. No Production credential fallback. Capture-only email / synthetic payment restrictions unchanged.

## Synthetic fixture completeness (local DEV)

| Dependency | Status after 13I-0.4 |
|---|---|
| Org `magiccrm-test-center-b` (`fj3dnrys1y488tg00av6f8sx`) | Present; Clerk linked |
| Security groups / E2E users | Provisioned |
| Sales knowledge | Seeded (41 items) |
| Booking catalog + recommendation profiles | Imported (3 profiles) |
| R5 venue hours + attractions | Prepared |
| Staff inquiry + r5 lifecycle fixtures | Recreated on `127.0.0.1` |
| WP inquiry + dedicated quote-admin inquiry | Recreated with `approved_plugin_baseline` |
| Proposal capability settings | Still 0 rows (fail-closed) |

## Authentication

- `pnpm test:e2e:auth` storage under `playwright/.clerk/` (Administrator / Event Sales / Front Desk).
- Origin: `http://localhost:3000` (not `127.0.0.1`).
- Organization selection: MagicCRM Test Center B.

## ADHOC assertion (13I-0.3)

Administrator enabled-lifecycle ADHOC assertion was corrected to expect Admin Package options on the shared WordPress inquiry (catalog-backed path). Admin-only ad-hoc creation and Event Sales restrictions remain enforced; assertion was not weakened to hide authorization regressions. No further change in 13I-0.4.
