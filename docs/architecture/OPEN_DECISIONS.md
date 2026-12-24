# Open Decisions Register

These are **pending client policies**. Nothing here is finalized, none of it blocks Phase 01, and the schema must not hard-code an answer. Where a default is mentioned it is a configurable placeholder.

| ID | Decision | Why it matters / what depends on it | Design stance until decided |
|---|---|---|---|
| DEC-B1 | Subscription boundary: **departure** vs **arrival** time | Decides whether a trip is "within" the subscription window (commission exemption) | Store both timestamps on the trip; eligibility function takes the boundary as a policy parameter |
| DEC-B2 | **Commission-rate snapshot timing**: at publication, at booking confirmation, or at completion | Which `commission_rules` version prices a booking; R-36 forbids silent changes to confirmed terms | Persist `commission_rule_id` and `rate_bps` per assessment; snapshot moment is a policy field |
| DEC-B3 | **Debt changing while a settlement payment is pending** (new commission posted mid-payment) | Full-settlement rule (R-17) vs moving debt amount | Invoice amount is fixed at issue; reconcile remainder as new debt; do not auto-adjust invoices |
| DEC-B4 | Delivery QR **lifetime** and regeneration limits | Proposed default 60 s (configurable) | `ttl_seconds` policy value; no hard-coded constant in schema |
| DEC-B5 | **Cancellation policy** (who, when, compensation, effect on commission) | Booking/trip state machines, wallet adjustments | No cancellation transitions implemented; admin cannot cancel on behalf |
| DEC-B6 | **GPS tracking lifecycle and retention** | Retention job, privacy, `location_points` volume | Keep tracking tables out of the first migrations |
| DEC-B7 | **Receiver delegation policy** (who may present the QR / delivery link, revocation rules) | Delivery links for receivers without accounts | Link table designed revocable; no delegation rules coded |
| DEC-B8 | **Captain verification requirements** (mandatory documents, manual vs automated) | Verification module scope, document types | Generic `verification_requests` + documents; required-document matrix is configuration |
| DEC-B9 | **Payment gateway selection** (and settlement mode, refunds) | `payments` module, webhooks, subscription activation | Provider-agnostic port in `infrastructure/payments`; no provider SDK installed |
| DEC-B10 | **Terms & conditions content** | Legal text, versions to seed | Versioned tables only; no legal text seeded |
| DEC-B11 | Currency scope (EGP only at launch?) | Wallet unique key `(captain, currency)`, limits | EGP default; currency column kept |
| DEC-B12 | Mandatory-vs-optional document rules per service | Part of DEC-B8 | Configuration, not schema |
| DEC-B13 | **Retention** of `outbox_events`, `processed_events`, `idempotency_keys` (and audit logs) | Storage growth vs redelivery/replay safety; deleting `processed_events` too early re-enables duplicate side effects | Nothing is pruned automatically; proposal in `infrastructure/MIGRATION_PROPOSAL.md` |

| DEC-B14 | **Global vehicle plate uniqueness** (may two captains register the same plate?) | Fraud vs shared family cars | Unique per captain only; plates indexed for admin duplicate search |
| DEC-B15 | **Re-verification / revocation** of VERIFIED captains and vehicles; changes to verified vehicle data or accepted documents; expiry of a verified captain's documents | Without it VERIFIED is terminal | Fail closed: verified vehicle fields and accepted documents of verified subjects are locked (`VEHICLE_LOCKED`, `DOCUMENT_LOCKED`); expired documents make eligibility fail |
| DEC-B16 | **Malware scanning** provider and blocking policy | Uploaded PDFs/images reach reviewers | `scan_status` column exists, always NOT_SCANNED; no scanner claimed |
| DEC-B17 | **Rescheduling a trip that already has allocated capacity** (confirmed bookings) and whether the debt limit blocks rescheduling | R-36 (confirmed terms never silently change); R-16 says debt blocks "new trip publication only" | Reschedule refused while any capacity is allocated (`RESCHEDULE_BLOCKED_BY_ALLOCATIONS`); debt does not block a reschedule but is recorded on the assessment |
| DEC-B18 | **Document validity horizon** for publication: valid today, or until departure / arrival? | A document may expire during a published trip | Validity is checked at assessment and publication time (today, UTC); no future-horizon rule |
| DEC-B19 | **Shared physical capacity** between services on one trip (e.g. two cargo services sharing one boot) | Overbooking vs separate offers | A trip may hold at most one service per capacity kind (`CAPACITY_SHARING_UNRESOLVED`); seats and cargo are independent |
| DEC-B20 | **Cargo full-capacity pricing** when parcels run out before weight; any per-parcel price | Full-cargo quotes | Full-cargo price scales by remaining weight only; parcels are a limit, never priced |
| DEC-B21 | **Trip scheduling constraints** (minimum lead time, maximum duration/horizon), **draft discard**, and whether `vehicles.seats` includes the driver | Validation rules for trips | Only arrival > departure and departure in the future; no discard transition; seats offered <= `vehicles.seats` |

## Phase 04 handling of pending decisions
| Decision | Phase 04 handling |
|---|---|
| DEC-B1 (subscription boundary) | Both `departure_at` and `arrival_at` stored; the boundary basis is an explicit input from the financial policy and is recorded on every assessment |
| DEC-B2 (rate snapshot timing) | No rate snapshotted; only `commission_policy_version` recorded on the assessment |
| DEC-B5 (cancellation) | No CANCELLED transition and no capacity release primitive; the state exists in the ENUM only |
| DEC-08 (completion with open bookings) | No ONGOING/COMPLETED transitions (Phase 06) |
| DEC-B10 (terms content) | Versioned metadata + immutable acceptances only; nothing seeded; no gate depends on terms |
| DEC-B11 (currency scope) | `SUPPORTED_CURRENCIES` / `DEFAULT_CURRENCY` (default EGP); currency stored per price version |
| DEC-13 (restricted categories) | `trip_category_rules` not created |
| Phase 07 financial policies (debt limit, commission rules, subscriptions) | Provider port; production adapter `disabled` => every publication fails closed with `FINANCIAL_POLICY_UNAVAILABLE` |

## Phase 03b notes on SRS decisions
| SRS DEC | Phase 03b handling |
|---|---|
| DEC-12 (verification provider, acceptance rules, duration) | Manual review workflow implemented; acceptance rules = configurable requirement policies; **no policy seeded** -> verification and eligibility fail closed until one is approved and activated |
| DEC-20 (transport/service compatibility) | `transport_method_services` matrix, admin-configured, **no defaults**; only the approved rule "rides need a vehicle transport" is enforced |
| FR-AUTH-010 / DEC-02 (subscription step in activation) | Not implemented (Phase 07) |

## Phase 03 notes on SRS decisions
| SRS DEC | Phase 03 handling |
|---|---|
| DEC-06 (login OTP length, lifetime, attempts, resend; SMS channel) | Implemented as **configuration** with proposed defaults (6 digits, 300 s, 5 attempts, 60 s cooldown, 5 sends/hour). SMS provider unchosen: production adapter `disabled` (503). Delivery verification is QR (approved), unaffected. |
| DEC-12 (captain verification) | Captain profile starts `NEW`; no transitions implemented (Phase 03b). |
| DEC-13 (restricted categories) | No platform-restriction flag on shipment categories. |
| DEC-17 (customer email mandatory?) | Email optional on `customer_profiles`. |
| DEC-18 (admin scope) | Admin auth + six roles mirroring the dashboard are implemented as a **proposed** capability; roles re-mappable without migration. |
| DEC-20 (transport/service compatibility) | Not modelled; only `requires_vehicle` on transport methods. |

Older SRS decisions (DEC-01..DEC-20, see `docs/BUSINESS_DECISIONS.md`) remain as listed there unless overridden by [BUSINESS_RULES.md](BUSINESS_RULES.md). In particular DEC-01 (usage without package), DEC-02 (subscription payment provider) and DEC-06 (delivery code channel) are largely answered by the approved rules, with the remaining parts above.