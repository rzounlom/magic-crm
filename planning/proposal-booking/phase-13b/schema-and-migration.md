# Phase 13B — Schema and migration summary

## Migration

- Folder: `prisma/migrations/20261201120000_proposal_domain_foundation`
- Applied to verified **DEV** (`ep-bold-art…`) and **TEST** (`ep-sparkling-bird…`, role=test) databases via `prisma db execute` + `migrate resolve --applied`
- **Not** applied to Production
- Scenario Lab tables on DEV were left intact (`migrate dev` reset was refused due to drift)

## Tables added

| Table | Purpose |
|---|---|
| `proposal_sets` | One set per inquiry (org + location) |
| `proposal_options` | N alternatives with `displayOrder` |
| `proposal_revisions` | Draft / approved / sent / superseded + optimistic `version` |
| `proposal_line_items` | Catalog or ad-hoc lines with `sortOrder` |

## Compatibility

Existing `EventPlanRecommendation`, WP staff quotes, HOLD, and booking flows unchanged. No historical backfill.
