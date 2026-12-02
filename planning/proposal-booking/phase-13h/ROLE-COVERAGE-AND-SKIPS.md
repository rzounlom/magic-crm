# Phase 13H — Role coverage and employee E2E skip inventory

**Date:** 2026-12-01  
**Run:** `playwright test --project=employee-admin --project=employee-event-sales --project=employee-front-desk --reporter=list,json` against the local production build (`next start`, :3000, DEV database). JSON report parsed test by test.  
**Result:** **136 tests: 59 passed, 77 skipped, 0 failed** (9.7 min). Of the 59 passed, **4 are auth setup** (`setup-clerk` 1, `setup-auth` 3) and **55 are business tests**.

Authentication used the existing DEV Clerk ticket framework (`playwright/.clerk/{administrator,event-sales,front-desk}.json`, re-authenticated by `setup-auth` on every run). No Production Clerk credentials, no real employee accounts, no new users provisioned, no permission changes.

---

## 1. Passed business tests by project

| Project | Passed | Skipped |
|---|---|---|
| `employee-admin` | 37 | 17 |
| `employee-event-sales` | 9 | 33 |
| `employee-front-desk` | 9 | 27 |
| setup (`setup-clerk`, `setup-auth`) | 4 | 0 |

| Spec | Admin | Event Sales | Front Desk |
|---|---|---|---|
| `employee-booking-schedule-nav.spec.ts` | 5 | — | 2 |
| `employee-bookings-schedule-security.spec.ts` | 3 | 1 | 2 |
| `employee-bookings-schedule.spec.ts` | 9 | 1 | 1 |
| `employee-home-queue.spec.ts` | 4 | 2 | — |
| `employee-live-agent.spec.ts` | 2 | — | — |
| `employee-nav.by-role.spec.ts` | 3 | 4 | 4 |
| `employee-responsive-a11y.spec.ts` | 10 | — | — |
| `employee-wp-workflow.spec.ts` | 1 | 1 | — |

## 2. Exact skip inventory (77)

| Count | Skip reason (verbatim) | Skipped in | Spec | Class |
|---|---|---|---|---|
| 12 | `Responsive overflow under employee-admin` | Event Sales 6, Front Desk 6 | bookings-schedule | Role-project exclusion |
| 8 | `Project employee-event-sales is for event_sales` | Event Sales 8 | nav.by-role | Role-project exclusion (other roles' cases) |
| 8 | `Project employee-front-desk is for front_desk` | Front Desk 8 | nav.by-role | Role-project exclusion |
| 8 | `Project employee-admin is for administrator` | Admin 8 | nav.by-role | Role-project exclusion |
| 6 | `Responsive copy under employee-admin` | Event Sales 3, Front Desk 3 | booking-schedule-nav | Role-project exclusion |
| 3 | `Admin home/queue runs under employee-admin only` | Event Sales 3 | home-queue | Role-project exclusion |
| 2 | `Front Desk booking detail under employee-front-desk` | Admin 1, Event Sales 1 | booking-schedule-nav | Role-project exclusion |
| 2 | `Front Desk schedule under employee-front-desk` | Admin 1, Event Sales 1 | booking-schedule-nav | Role-project exclusion |
| 2 | `Booking detail nav under employee-admin` | Event Sales 1, Front Desk 1 | booking-schedule-nav | Role-project exclusion |
| 2 | `Schedule block nav under employee-admin` | Event Sales 1, Front Desk 1 | booking-schedule-nav | Role-project exclusion |
| 2 | `Front Desk new-booking denial under employee-front-desk` | Admin 1, Event Sales 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `Event Sales new-booking under employee-event-sales` | Admin 1, Front Desk 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `Front Desk deep-link under employee-front-desk` | Admin 1, Event Sales 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `Deep-link safety under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `HOLD legend under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `Booking filter a11y under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule-security | Role-project exclusion |
| 2 | `Event Sales bookings/schedule UX runs under employee-event-sales` | Admin 1, Front Desk 1 | bookings-schedule | Role-project exclusion |
| 2 | `Front Desk bookings/schedule UX runs under employee-front-desk` | Admin 1, Event Sales 1 | bookings-schedule | Role-project exclusion |
| 2 | `Admin bookings/schedule UX runs under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule | Role-project exclusion |
| 2 | `Continuity check under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule | Role-project exclusion |
| 2 | `Keyboard a11y under employee-admin` | Event Sales 1, Front Desk 1 | bookings-schedule | Role-project exclusion |
| 1 | `Event Sales home runs under employee-event-sales only` | Admin 1 | home-queue | Role-project exclusion |
| 1 | `No denied routes for this role` | Admin 1 | nav.by-role | Intentional (Administrator has no denied routes) |

### Classification totals

| Class | Count |
|---|---|
| Role-project exclusions | **76** |
| Intentional / by design | **1** |
| Missing authentication state | 0 |
| Missing synthetic fixture / data (`No synthetic bookings…`, `!wp.ok`, `!fixture.ok`) | 0 (DEV has synthetic bookings and WP fixtures) |
| Opt-in mutation tests | 0 |
| External dependency | 0 |
| Obsolete tests | 0 |
| Genuine missing coverage | 0 within this suite (see §4 for gaps outside it) |

Every role-project-excluded test **ran and passed in its own role's project** in the same run (0 failures). The 77 skips therefore represent routing noise, not lost coverage.

## 3. Other suites' skips in Phase 13H

| Suite | Server | Skipped | Reason | Class |
|---|---|---|---|---|
| Customer proposals | :3000 | 1 (issued link) | synthetic issuance blocked on production build | Intentional environment exclusion (covered on :3001: 4/4) |
| Proposal communications | :3000 | 1 | fail-closed on production build | Intentional (covered on :3001: 1/1) |
| Proposal checkout | :3000 | 1 (happy path) | fail-closed on production build | Intentional (covered on :3001) |
| Proposal checkout | :3001 | 1 (blocked path) | server is synthetic | Intentional (covered on :3000) |
| Unit | — | 1 | `live PHP ↔ TypeScript engine compare (skipped)` placeholder — runs only when PHP is **absent**. PHP 8.5 (`tmp/mamba-root/envs/php85`) and the checked-in plugin 3.5 source were present, so the real comparison ran: **16/16 passed** | Intentional inverse placeholder |

## 4. Role coverage summary

| Role | Browser session | Proposal coverage | Booking/schedule coverage | Gaps |
|---|---|---|---|---|
| Administrator | Yes (DEV Clerk) | proposal-admin E2E (create, catalog, custom, override, reorder, duplicate, preview), checkout E2E (enhancements, approve, deliver, booking visibility), comms E2E | employee-admin (37) | Reconciliation retry button not exercised in browser (integration only) |
| Event Sales | Yes | proposal-event-sales E2E (multi-proposal catalog edits; custom/override blocked) | employee-event-sales (9), quote-event-sales | Synthetic delivery as Event Sales not run in browser (integration/unit) |
| Front Desk | Yes | proposal-front-desk E2E (no builder editing) | employee-front-desk (9), new-booking denial, deep links | — |
| Operations | **No** | unit/integration denials only | — | P2-10: no DEV Operations session |
| Accounting / Managers | **No** | integration (retry denied) | — | No browser session |

Authentication setup tests are **not** counted as business workflow acceptance anywhere in the Phase 13H reports.

## 5. Recommendations

1. Give `employee-admin` a precise `testMatch` (or tag role tests and use `grep`) so the 76 role-routed tests are discovered only by their own project.
2. Fail the run on unexpected skip reasons (allowlist the role/environment ones) so `!auth.ok` or missing data can never pass silently.
3. Make `customer-proposals`, `proposal-communications` and `proposal-checkout` depend on `setup-auth`.
4. Provision a DEV-only Operations user through the existing Clerk ticket script; do not change Production roles.
