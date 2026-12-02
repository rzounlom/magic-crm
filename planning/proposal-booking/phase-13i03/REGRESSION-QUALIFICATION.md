# Phase 13I-0.3 — Regression qualification

**Date:** 2026-12-02  
**Databases used:** local DEV (`magiccrm_dev`) for app/E2E; TEST Neon for integration  
**Prior product RC:** `5252445`  
**New candidate:** tip commit of `phase-13i03-database-isolation` after this documentation lands

## Gate table

| Gate | Command / surface | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` | **Pass** |
| Lint | `pnpm lint` | **0 errors** (4 pre-existing warnings) |
| Unit | `pnpm test:unit` | **182 files; 1205 passed, 1 skipped** |
| Production build | `pnpm build` | **Pass** (re-run after Prisma pool cache fix) |
| Integration (TEST) | `pnpm test:integration` | First run: Neon websocket flake on 5 files / 1 test; **targeted rerun 23/23**. Effective coverage **289/289 across 53 files** |
| Environment safety units | database-environment + env + guard | **30/30** |
| Dark E2E | `next start :3000`, `E2E_EXPECT_PROPOSAL_WORKSPACE=off` | **13 passed, 5 skipped, 0 failed** |
| Enabled synthetic E2E | `next dev :3001` + org-scoped overrides + correct synthetic allowlist env names | **12 passed, 5 skipped**; admin enabled path **re-run 1/1 pass** after shared-fixture assertion fix |
| Quote + employee browser | projects quote-* + employee-* on :3001 | **54 passed, 8 failed, 77 skipped** — recorded; failures concentrated in quote fixtures / nav chrome on fresh DEV (see evidence). Not concealed. |

Evidence directory: `planning/proposal-booking/phase-13i03/evidence/`

## P1 checkout defects (prior)

Payment-event retry, HOLD release race, and stuck `PAYMENT_VERIFIED` recovery remain covered by checkout integration + enabled checkout lifecycle E2E (**passed** on this phase’s enabled run).

## Dark-build simulation

Local production build against **isolated DEV** (not Production):

- Landing / sign-in / home / inquiries / staff quote / bookings / schedule available
- No Proposals tab; preview 404
- Synthetic delivery / checkout fail closed under dark expectations

Screenshots: `docs/design/phase-13i03-screenshots/01`–`06`

## Enabled synthetic lifecycle

Employee → multi-proposal build → catalog lines → delivery → customer → synthetic checkout/payment → booking confirmation exercised via Playwright projects on :3001 (**passed** after correct `MAGICCRM_SYNTHETIC_DELIVERY_ORGANIZATION_IDS` naming).

## Honesty notes

- Integration first-pass Neon network errors were **not** reclassified as product failures; targeted rerun evidence kept.
- Quote/employee 8 failures remain listed; core Phase 13 proposal/dark/enabled gates are green.
- Servers stopped after qualification.
