# ERD V3 Review and Change Log (proposal)

Input: `references/database/Khodny_Maak_Master_ERD_V2.dbml` (confidential, unchanged, untracked) reviewed against [BUSINESS_RULES.md](BUSINESS_RULES.md).
Output: this log plus the **delta** in [ERD_V3_DELTA.dbml](ERD_V3_DELTA.dbml). The delta lists only new or changed tables so the confidential V2 file is not reproduced in Git. V3 = V2 + delta.

**Status: proposal for domain tables. No domain migration may run before the client/team approves this document.** Applied so far: the infrastructure migration `20261223125404_infrastructure` (`outbox_events`, `processed_events`, `idempotency_keys`) on `khodny_maak_dev`. `backend/prisma/schema.prisma` also contains the Phase 03 identity/access-control/master-data/audit models, which are a **proposal** (`prisma/proposals/002_identity_access.sql`, see `infrastructure/IDENTITY_MIGRATION_PROPOSAL.md`) applied only to the disposable test database.

**Update (Phase 04):** the captain/vehicle/document/verification block is now **applied** to development (`20261223160704_captains_verification`) after the closure review added composite ownership FKs and 6 CHECK constraints. The trips, capacity, versioned pricing, commission assessment/acknowledgement and terms part of V3 is specified in `infrastructure/PHASE04_MIGRATION_PROPOSAL.md` (10 tables, proposal, test DB only). Deviations from the V3 delta are listed there: cities instead of `locations`, `previous_assessment_id` + `trips.current_assessment_id` instead of `superseded_by_id` (rows stay immutable), nullable policy versions when the financial provider is unavailable, and no `capacity_allocations` yet (Phase 05 with bookings).

**Update (Phase 03b):** the identity/access/master-data/audit block is now **applied** to development (`20261223135623_identity_access`, with the composite city/governorate/country FK added during the security review). The captain/vehicle/document/verification part of V3 is specified concretely in `infrastructure/PHASE03B_MIGRATION_PROPOSAL.md` (13 tables, proposal, test DB only); it replaces V2 `identity_documents` / `verification_reviews` with versioned documents, configurable requirement policies, per-version review items and a status history.

## 1. What V2 already gets right (kept)
One user with customer and captain profiles; roles/permissions tables; reviewer = user (`verification_reviews.reviewer_id`); separate `trip_seat_capacity` / `trip_cargo_capacity`; `booking_commissions.booking_id` unique (one assessment per booking); append-only `wallet_ledger_entries` with unique `operation_key` and `reversal_of_id`; versioned `commission_rules` per service; `idempotency_keys`; `outbox_events` + `processed_events`; `audit_logs`.

## 2. Change log

| # | Area | V2 | V3 proposal | Rule |
|---|---|---|---|---|
| 1 | Per-booking commission | `booking_commissions` has rule, rate snapshot, optional exemption subscription | Add `service_id`, `trip_assessment_id`, `operation_key` (unique), status `PENDING/POSTED/REVERSED`, `completed_at`; ledger debit created in the same transaction as completion | R-12, R-21 |
| 2 | Publication-time eligibility | none (exemption decided at booking time, `decision_at`) | New `trip_commission_assessments` (exempt or commission-applies, subscription ref, policy versions, boundary basis, `superseded_by_id` on reschedule) and `trip_commission_acknowledgements` | R-31..R-35 |
| 3 | Configurable, auditable rules | `commission_rules` versioned; debt limit stored on each wallet row | Keep `commission_rules`; add versioned `debt_limit_policies` (default 100 EGP); remove per-wallet `debt_limit`; changes recorded in `audit_logs` | R-13, R-14 |
| 4 | Debt gate | Note only | Gate evaluated in service from `debt = max(0, -balance)` vs effective policy; blocks **publish only**; independent of subscription | R-16, R-18, R-37 |
| 5 | Full debt settlement | Invoice purpose `DEBT_SETTLEMENT`, partial settlement an open question | Invoice amount = debt at issue; payment must equal invoice amount; credit posts one ledger entry; no partial payments | R-17 |
| 6 | Immutable ledger | Append-only by convention | Same plus DB hardening: app DB user has no `UPDATE/DELETE` on the table; `entry_type` + `source_type/source_id`; `balance_after` verified by transactional wallet row lock | R-20 |
| 7 | Idempotency | `idempotency_keys` | Add `request_digest` check on replay, `locked_until`, link to produced resource; business-level unique keys on `booking_commissions.operation_key` and ledger `operation_key` | R-21, R-47 |
| 8 | Versioned pricing | `trip_services.price_version` counter, derived values not stored | New immutable `trip_service_price_versions` (baseline capacity qty + original full price + unit price). Bookings store `price_version_id` and frozen agreed price. Remaining full price = `round(baseline_price * remaining / baseline_qty)` computed from the current baseline, never by repeated subtraction | R-42..R-44 |
| 9 | Separate capacity | Separate tables, `max_parcels` nullable | Keep split; `max_weight_kg` and `max_parcels` both NOT NULL; CHECK `0 <= allocated <= max` | R-40, R-41, R-46 |
| 10 | Allocation timing | `capacity_reservations` hold counters earlier (DEC-07) | Replace holds with `capacity_allocations`, one row per booking written **at final confirmation** with conditional `UPDATE ... WHERE allocated + n <= max` | R-45, R-46 |
| 11 | Terms | none | `terms_documents` (versioned, content pending) and `user_terms_acceptances` | R-60 |
| 12 | Delivery | `delivery_challenges.code_digest` (code digest), `delivery_attempts` thin | `delivery_challenges.token_hash`, short expiry, single-use consume, one ACTIVE per shipment (generated-column unique index); richer `delivery_attempts` (result enum, ip/device hash); optional revocable `delivery_links` (open DEC-B7) | R-50..R-57 |
| 13 | Outbox | basic | **Implemented and applied** (Phase 02/03): `id` is the canonical event id (no separate `event_id`), `event_version`, `correlation_id`, `causation_id`, lease via `claim_token` + `lease_expires_at` (no `topic`, `locked_at`, `locked_by`); payloads minimal and never contain tokens | arch |
| 14 | Subscriptions | start/expiry only | Unchanged structurally; `starts_at/expires_at` plus both trip boundaries kept for DEC-B1; subscription purchase never touches wallet | R-18, R-30 |

## 3. Issues found in V2
1. V2 treats subscription as the sole revenue path in notes; approved rules add commission, so notes on `bookings` and `subscription_plans` are partly stale.
2. `captain_wallets.debt_limit` makes the limit per wallet, conflicting with a single dashboard-configurable, auditable value.
3. Holds-before-confirmation (`capacity_reservations`) contradicts allocate-at-confirmation.
4. `trips` has `departure_at` and `expected_arrival_at` (nullable); DEC-B1 needs arrival to be reliably present if arrival is chosen. Keep nullable until decided.
5. `delivery_challenges.code_digest` assumes a short human code (low entropy, brute-forceable); QR tokens are high-entropy and hashed.
6. `shipment_request_details.receiver_*` duplicates `shipment_receivers`; V3 keeps request details as input and `shipment_receivers` as the frozen snapshot.
7. `service_requests.quoted_price_version` is an integer without a referent; replaced by `price_version_id` FK.

## 4. Decisions that the schema deliberately does not fix
See [OPEN_DECISIONS.md](OPEN_DECISIONS.md): subscription departure vs arrival, commission-rate snapshot timing, debt moving during pending settlement, QR lifetime, cancellation, GPS lifecycle/retention, document verification rules, receiver delegation, payment provider, terms content. Each is a policy value or nullable/optional structure, not a hard-coded rule.

## 5. Approval gate for Phase 02
Approve: (a) this change log, (b) the delta DBML, (c) first-migration scope (identity, access control, master data only; financial and booking tables come with their modules).