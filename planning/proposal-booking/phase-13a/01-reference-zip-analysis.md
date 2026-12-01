# Phase 13A — FEC OPS reference ZIP analysis

**Archive:** `FEC_OPS_Customer_Event_Booking_v1.0.0.zip`  
**Extracted:** `planning/proposal-booking/phase-13a/reference/fec-ops-event-booking/`  
**Nature:** Inspiration / test-mode prototype only. Not production-ready MagicCRM code.

## Archive structure (verified)

| Path | Role |
|---|---|
| `readme.txt` | Test-mode disclaimer; no DB/email/payment/reservation |
| `fec-ops-event-booking.php` | WP admin menu + iframe shortcode (administrators only) |
| `assets/preview.html` | Self-contained customer demo (HTML/CSS/JS + embedded imagery) |

Do **not** install on live WordPress. Do **not** copy the iframe embedding pattern into MagicCRM.

## Customer flow (verified from `preview.html`)

Pages: `email` → `checkout` → `confirmation` | `request`.

1. **Proposal email presentation** — Brand header (sample Generations Adventureplex), package option cards.
2. **Best Value / Best Match / Premium Experience** — Three sample packages with prices and inclusion lists (labels are presentation, not a MagicCRM hard rule).
3. **Selected package detail** — Intro copy + itemized inclusions.
4. **Activity inclusion cards** — Bowling, laser tag, dining, arcade-style rows in sample data.
5. **Expandable itinerary** — Collapsible schedule section.
6. **Optional extras** — Qty steppers for add-ons (sample dollar amounts).
7. **Order summary** — Package + add-ons → total.
8. **Deposit vs full payment** — Sample uses 25% deposit of computed total (demo math only).
9. **Policy acceptance** — Required checkbox before confirm.
10. **Simulated booking confirmation** — Client-side only; no reservation/payment.
11. **Request Changes** — Returns customer to a change-request surface from email or checkout.

## Screenshots

See `docs/design/phase-13a/reference-screenshots/`.

## What MagicCRM should take vs reject

| Take (UX inspiration) | Reject |
|---|---|
| Clear multi-option comparison | WP plugin iframe isolation |
| Branded static email → secure link | Sample prices as Production prices |
| Deposit vs balance framing | Hardcoded Generations branding |
| Request Changes path | Client-side authoritative pricing |
| Inclusion cards + expandable itinerary | Exactly-three-packages rule |

Sample prices and package names are **not** approved Production catalog prices.
