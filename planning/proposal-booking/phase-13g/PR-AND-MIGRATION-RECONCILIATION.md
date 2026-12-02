# Phase 13G — PR and migration reconciliation notes

Working notes for the stacked proposal branches. The consolidated version — including the verified `_prisma_migrations` rows on DEV and TEST, Neon notes, and the 13G PR link — is in [`FINAL-REPORT.md`](./FINAL-REPORT.md), which supersedes this file where they differ.

## PR bases

| PR | Phase | Base |
| --- | --- | --- |
| #33 | 13A docs | `main` |
| #34 | 13B domain | `main` |
| #35 | 13C | 13B |
| #36 | 13D | 13C |
| #37 | 13E | 13D |
| #38 | 13F delivery | 13E |
| (unopened) | 13G checkout, branch `phase-13g-proposal-checkout-booking` | 13F |

Retarget each PR to `main` only after its base merges. 13G must not merge before 13F.

## Migration order

1. 13B — `20261201120000_proposal_domain_foundation`
2. 13D — `20261201180000_proposal_ops_foundation`, `20261201190000_proposal_itinerary_line_fk_setnull`
3. 13F — `20261201200000_proposal_delivery_comms`
4. 13G — `20261201210000_proposal_checkout_booking` (additive: `proposal_optional_enhancements`, `proposal_checkout_attempts`, `proposal_payment_events`, plus a partial unique index allowing one active checkout per inquiry)

## Database targets

- DEV: host `ep-bold-art-avjy5nt4` (`.env`). 13G applied.
- TEST: host `ep-sparkling-bird-avsqbixx` (`.env.test`, `MAGICCRM_DATABASE_ROLE=test`). 13G applied.
- Production and Scenario Lab: never targeted.
- Both DEV and TEST contain the Scenario Lab migration rows `20261017180000_scenario_lab_foundation` and `20261017200000_scenario_lab_run_lifecycle`, which are not in this branch. `prisma migrate status` reports them as unknown. Leave those rows and tables alone, and never run `migrate reset` or `migrate dev` against these databases.

## Incident during the 13G DEV deploy

The first `migrate deploy` on DEV failed with a syntax error, because the generated SQL contained a dotenv log line. Postgres rejected the script while parsing it, so no SQL ran. The migration was then marked rolled back with `prisma migrate resolve --rolled-back` and redeployed cleanly. TEST only ever received the corrected file.
