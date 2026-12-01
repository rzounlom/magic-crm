# Phase 13A — Customer experience, communications, booking, security

## Customer experience (ZIP-inspired, MagicCRM components)

A. Branded proposal email (static HTML)  
B. Compare / select options  
C–E. Selected detail, inclusions, expandable itinerary  
F. Authorized catalog optional extras only  
G. Order summary  
H. Deposit / full pay where permitted (tenant policy)  
I. Policy acceptance  
J. Hosted checkout (no card capture in MagicCRM)  
K. Confirmation  
L. Request Changes → employee attention queue  

Hide staff notes, technical provenance, discrepancy warnings, ad-hoc reasons from customers.

No active public checkout routes in 13A–B.

## Communications

Reuse `EmailProvider` + `CommunicationEvent`. Need future tenant From/reply-to. Employee preview before send. Sent revisions remain internally visible; superseded revisions not bookable. No live sends in 13A–B.

## Booking & payment safety (design only)

Expiration, availability revalidation, operating hours, temporary reservation, concurrency, idempotent payment webhooks, abandoned/late payments, refunds. Hosted provider TBD (owner). No processor activation in 13A–B. Future webhook must call `confirmPendingBooking`.

## Permission matrix (proposed)

| Action | Admin | Event Sales | Front Desk |
|---|---|---|---|
| View proposals | Y | Y | N (no inquiry access) |
| Create/edit standard | Y | Y | N |
| Add catalog lines | Y | Y | N |
| Reorder lines/options | Y | Y | N |
| Price override | Y | N | N |
| Ad-hoc manage | Y | N | N |
| Approve | Y | Y | N |
| Send | Y* | Y* | N |
| Catalog manage | Y | N | N |

\*Send still blocked by `canDeliver` / policy until 13I.

## Multi-tenant

Tenant-specific branding, locations, catalogs, prices, resources, deposits, policies, email identity, payment accounts. Catalog picker and mutations never cross tenants. Prove with Tenant A (entertainment) and Tenant B (venue) synthetic fixtures.
