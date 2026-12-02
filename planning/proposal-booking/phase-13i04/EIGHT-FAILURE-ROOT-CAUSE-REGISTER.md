# Phase 13I-0.4 — Eight-failure root-cause register

**Source run:** Phase 13I-0.3 `evidence/e2e-quote-employee-regression.log` (54 passed / 8 failed / 77 skipped).  
**Remediation verification:** `evidence/quote-employee-full2.log` — **58 passed / 0 failed / 77 skipped**.

| # | File / test | Project / role | Env / mode | Expected | Actual (13I-0.3) | Classification | Root cause | Correction | Final verification |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `quote-admin.acceptance.spec.ts` — dollar save/reload… | quote-admin / Administrator | local DEV `magiccrm_dev` / next dev | `$49.99`/`$55.00` persist as cents; invalids rejected | 90s timeout on `fill("abc")` | Timing + fixture + harness | (a) Local synthetic org ID missing from `approved-plugin-baseline-orgs.json` (only Neon DEV id `huqlb9…`). (b) Quote DB helpers spawned `pnpm exec tsx` per poll (~30s under load) burning timeout. (c) Soft-nav duplicate draft panels caused later strict-mode hangs. | Register local org `fj3dnrys1y488tg00av6f8sx`; recreate WP admin inquiry; rewrite `quote-db` to direct `pg`; scope locators to `[data-wp-staff-quote-draft]`; reload on duplicate panels. | **PASS** (18.6s) |
| 2 | `quote-event-sales.acceptance.spec.ts` — locked unit dollars… | quote-event-sales / Event Sales | same | Unit price locked; qty save; override FORBIDDEN; approve gated | No `/Unit price (\$)/` (no draft) | Missing fixture + incomplete seed | Fresh DEV lacked staff quote draft on shared WP inquiry; pricing was `plugin_defaults` so approve gated incorrectly once draft existed. | `ensureStaffQuoteDraft`; register org for approved baseline; recreate WP inquiry. | **PASS** |
| 3 | `employee-booking-schedule-nav.spec.ts` — copy usable at 768px | employee-admin / Administrator | same | Schedule copy visible once | Strict mode: 2× “do not occupy…” | Soft-nav duplicate trees under `next dev` | Duplicate RSC trees left two copy nodes. | Assert `.first()`; `expectUniquePageMarker` elsewhere. | **PASS** |
| 4 | `employee-bookings-schedule.spec.ts` — Admin bookings hierarchy… | employee-admin | same | One `[data-bookings-list]` | Strict mode: 2 lists | Soft-nav / HMR duplicate | Same. | `expectUniquePageMarker` + reload-once. | **PASS** |
| 5 | Same file — overflow at 375px | employee-admin | same | One schedule board | 2× `[data-master-schedule-board]` | Soft-nav duplicate | Same. | Unique marker helper. | **PASS** |
| 6 | Same file — overflow at 1024px | employee-admin | same | One `[data-schedule-timeline]` | Strict mode: 2 timelines | Soft-nav duplicate | Same. | Main-scoped `.first()`. | **PASS** |
| 7 | `employee-live-agent.spec.ts` — READY TO BOOK… | employee-admin | same | Staff fixture inquiry with selected plan | Fixture missing / Production-era host | Stale fixture + incomplete catalog | `staff-inquiry.json` pointed at Production pooler host; local seed lacked recommendation profiles → no event plans. | Import booking catalog + sales knowledge; recreate r3/r5 fixtures on `127.0.0.1`. | **PASS** |
| 8 | `employee-nav.by-role.spec.ts` — home dashboard chrome (event_sales) | employee-event-sales | same | One `[data-employee-dashboard]` | Strict mode: 2 dashboards | Soft-nav duplicate | Same as 3–6. | `expectUniquePageMarker`. | **PASS** |

## Prior phase comparison

| Suite | Phase 13H.1 | Phase 13I-0.3 | Phase 13I-0.4 |
|---|---|---|---|
| Quote + employee | 62 passed (incl. 4 setup), 77 skips, 0 fail | 54 pass / 8 fail / 77 skip | 58 pass / 0 fail / 77 skip (--no-deps; setup not counted) |

All eight failures correspond to tests that **previously passed** on Neon DEV (`huqlb9…`) under 13H.1. Failures were induced by local DEV re-seed gaps + harness/timeout/soft-nav issues — not intentional product permission changes.
