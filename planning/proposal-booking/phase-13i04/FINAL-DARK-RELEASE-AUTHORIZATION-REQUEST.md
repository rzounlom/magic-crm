# Phase 13I-0.4 — Final dark release authorization request

## Request

Owner authorization to perform a **code-only dark Production deployment** of the Phase 13I stack (PRs #33–#43) **without**:

- Production migrations
- Production fixture cleanup
- Vercel environment variable changes
- Capability activation
- Live email / checkout / payment

## Proposed sequence (after explicit authorization)

1. Confirm Vercel Production still has Phase 13 schema already applied (prior ALREADY_MIGRATED_OK evidence).
2. Merge/deploy **code only** per owner-approved PR order (no `prisma migrate` on Production).
3. Smoke: public site, employee sign-in, inquiries, bookings, schedule; Proposals tab **hidden**; delivery/checkout **disabled**.
4. Monitor logs for database guard / capability fail-closed.

## Rollback

Redeploy previous Production build artifact. No migration rollback required for code-only release.

## Limitations retained

- Owner-confirmed Production DB identity via former local admin URL / Neon endpoint `ep-bold-art-avjy5nt4`.
- Vercel secret value **not** independently inspected (platform restriction).
- Historical synthetic rows on Production remain untouched.

## Authorization checklist (owner)

- [ ] Authorize code-only dark deploy of tested candidate SHA
- [ ] Confirm no Production DIRECT_URL / migrate step
- [ ] Confirm capabilities stay disabled
- [ ] Confirm no live email/payment

**Status:** Packet ready. **Awaiting explicit owner authorization.** Do not merge or deploy from this phase.
