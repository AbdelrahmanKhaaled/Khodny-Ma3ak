# Canonical Business Rules (backend)

Status: **approved by the client; supersedes any conflicting statement in the historical SRS, in ERD V2, and in the dashboard's mock-mode documents** (`docs/BUSINESS_DECISIONS.md`, dashboard `CLAUDE.md` rules). The dashboard still runs on the older mock rules until it is realigned (see ROADMAP, Phase 08).

Pending items are listed in [OPEN_DECISIONS.md](OPEN_DECISIONS.md) and are **not** finalized here.

## 1. Platform and identity
- R-01 Two mobile apps (Customer, Captain) plus the existing Admin Dashboard.
- R-02 One user identity may hold both a Customer profile and a Captain profile.
- R-03 Authorization is role-based and permission-based. Verification reviewers are users holding explicit verification permissions; self-approval and unauthorized verification are prevented server-side.

## 2. Revenue, commission, debt
- R-10 No customer packages. No captain usage packages.
- R-11 Revenue = per-booking commissions + paid captain subscriptions.
- R-12 Commission is assessed **independently per successfully completed booking**, and charged after ride completion or successful shipment delivery.
- R-13 Commission rates are configurable **per service** from the dashboard (versioned, auditable).
- R-14 Captain debt limit defaults to **100 EGP**, configurable from the dashboard (versioned, auditable).
- R-15 A negative wallet balance is money owed to the platform.
- R-16 Reaching the debt limit blocks **new trip publication only**. Existing trips and bookings continue under their normal status rules.
- R-17 Debt settlement requires **full** payment (no partial settlement).
- R-18 Buying a subscription never erases debt and never bypasses a debt-related publishing restriction.
- R-19 Customer transport/shipping payment happens directly between customer and captain (no in-app transport payment). Wallet top-up is outside the MVP.
- R-20 Financial corrections are **compensating ledger entries**; ledger rows are never edited or deleted.
- R-21 Commission deductions and verified payment credits carry unique business operation identifiers (idempotent by construction).

## 3. Subscription and commission eligibility (latest amendment)
- R-30 An active paid subscription exempts eligible published trips from commission.
- R-31 Captains with an active subscription **may publish trips scheduled beyond the subscription expiry**; such trips are subject to the **normal per-booking commission**.
- R-32 Before publication the backend computes commission eligibility. When commission applies, publication requires **explicit captain acknowledgement**.
- R-33 Persist at publication: eligibility result, subscription reference, applicable policy versions, acknowledgement record.
- R-34 An exempt trip stays exempt even if booking confirmation or completion happens after the subscription expires, subject to normal booking lifecycle rules. The exemption never extends the trip's normal booking cutoff.
- R-35 Rescheduling an exempt trip beyond the eligible subscription period triggers eligibility **reassessment and a new explicit acknowledgement**.
- R-36 Confirmed booking financial terms are never silently changed.
- R-37 Debt-related publishing restrictions apply regardless of subscription status.
- Open: whether the subscription boundary is departure or arrival time (DEC-B1).

## 4. Capacity and pricing
- R-40 Seat capacity and cargo capacity live in **separate normalized tables**.
- R-41 Cargo capacity requires **both** maximum weight and parcel count.
- R-42 A captain may set an original full-capacity price and a separate per-seat or per-kilogram price.
- R-43 The remaining full-capacity price is computed **proportionally** from the applicable original capacity and price baseline. Rounded prices are never repeatedly subtracted.
- R-44 Existing confirmed booking prices are immutable. Captains may re-price the remaining capacity; price revisions keep historical quotes and **versioned pricing baselines**.
- R-45 Capacity is allocated **only at final booking confirmation**.
- R-46 Seats, cargo weight and parcel capacity must never be overbooked: atomic transactions plus row locking or conditional updates.
- R-47 Critical mutations and financial operations require idempotency keys.

## 5. Shipment delivery verification: Dynamic Secure QR (latest amendment)
Method is a dynamic secure QR code, **not SMS OTP**. No SMS cost, no external QR service.
- R-50 Server generates a shipment-specific challenge from a cryptographically secure random token; only a **hash** of the token is stored.
- R-51 Short expiry. **60 s is a proposed configurable default, not a final requirement.**
- R-52 Single-use, consumed atomically (conditional update inside the completion transaction).
- R-53 Permitted scanners/presenters: customer and authorized receiver present; the **assigned captain** verifies. Shipment status must permit delivery.
- R-54 Challenges can be invalidated and regenerated. Replay protection, rate limiting and a delivery-attempt history are mandatory.
- R-55 Successful verification atomically: completes the shipment, posts the applicable commission, writes transactional outbox events.
- R-56 No admin delivery-verification bypass. No offline delivery confirmation.
- R-57 Receivers without app accounts are supported via revocable secure delivery links; receiver delegation policy is open (DEC-B7).
- Phase 01 prepares the design only; nothing is implemented.

## 6. Legal
- R-60 Terms are versioned and every user acceptance is recorded. Legal content is pending.

## 7. Carried over from the SRS (unchanged)
Exactly three services (local shipping, international shipping, passenger rides). Trips are independent entities. Trip status is independent of booking/shipment status. Price agreement and final confirmation are separate steps. Rides have no receiver or delivery code, and require a registered vehicle. Tracking is per shipment, free, consented, and ends after delivery. Conversation content is accessible only when report-linked, permissioned and audited. Delivery codes/tokens are never displayed or stored in plain form.

## Superseded historical rules
| Historical (SRS / ERD V2 / dashboard mock) | Now |
|---|---|
| Revenue only from captain subscriptions, no commissions | Commissions per booking + subscriptions (R-11) |
| Customer packages admin-activated | No customer packages (R-10) |
| Delivery code, channel/expiry undecided (DEC-06) | Dynamic secure QR (R-50..R-57); expiry value still proposed |
| Reject publication of trips beyond subscription expiry (earlier prompt) | Allowed, commission applies, acknowledgement required (R-31, R-32) |
| ERD V2 `delivery_challenges.code_digest` (keyed code digest) | `token_hash` of a random QR token (see ERD_V3_REVIEW) |