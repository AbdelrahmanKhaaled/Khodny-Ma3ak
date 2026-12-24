# Trips, publication assessment and commission acknowledgement (Phase 04)

Code: `backend/src/modules/trips` (trips, capacity primitives, pricing, publication policy port) and `backend/src/modules/terms`.
Schema: `infrastructure/PHASE04_MIGRATION_PROPOSAL.md`. It is a **proposal**, applied to the disposable test database only.
Rules: BUSINESS_RULES.md R-16, R-30..R-37, R-40..R-47, R-60, and the SRS rules carried over in section 7.
Pricing and capacity details: [PRICING_AND_CAPACITY.md](PRICING_AND_CAPACITY.md).

## Aggregate
```
captain_profiles 1─* trips *─1 transport_methods
                      │  *─0..1 vehicles        (composite FK (vehicle_id, captain_id): the captain's own vehicle)
                      │  *─1 cities (origin), *─1 cities (destination)
                      │  0..1─1 trip_commission_assessments  (current_assessment_id, composite FK: same trip)
                      ├─* trip_services *─1 services          (one row per service; capacity_kind SEAT | CARGO)
                      │      ├─0..1 trip_seat_capacity         (composite FK (id, 'SEAT'))
                      │      ├─0..1 trip_cargo_capacity        (composite FK (id, 'CARGO'))
                      │      └─* trip_service_price_versions   (immutable)
                      ├─* trip_status_history                  (append-only)
                      ├─* trip_commission_assessments          (immutable; previous_assessment_id chain)
                      └─* trip_commission_acknowledgements     (one per assessment)
terms_documents 1─* user_terms_acceptances *─1 users
```

### Field rules
- **Owner.** The owner is always the authenticated captain. A client never sends a captain id; other captains' trips answer 404.
- **Services.** A trip offers between one and three of the three approved services.
  - Each service consumes one capacity kind: PASSENGER_RIDE uses seats; LOCAL_SHIPPING and INTERNATIONAL_SHIPPING use cargo.
  - Two services may never draw on the same capacity (`CAPACITY_SHARING_UNRESOLVED`); see the pricing document.
- **Route.** Origin and destination are master-data cities and must differ.
  - LOCAL_SHIPPING needs both cities in the same country. INTERNATIONAL_SHIPPING needs different countries. Both follow from the definitions of the two services.
  - No other route rule is applied.
- **Schedule.** Both `departure_at` and `arrival_at` are stored, in UTC.
  - Input needs an explicit offset or `Z`.
  - Arrival must come after departure, and departure must be in the future.
  - No lead time and no maximum duration have been decided, so none is enforced.
- **Transport method and vehicle.**
  - A transport method with `requires_vehicle` needs one of the captain's active vehicles; any other method refuses a vehicle.
  - Rides need a vehicle-based transport method (approved rule).
  - Capacity must fit the vehicle: seats ≤ `vehicles.seats`, and weight ≤ `vehicles.cargo_capacity_kg` when that is set.
- **Version.** `trips.version` is the optimistic concurrency token. It increases on every material change: draft edit, publication, reschedule, and capacity or price revision.

## Lifecycle
```
            create                 publish (assessment + acknowledgement when commission applies)
   (none) ─────────> DRAFT ───────────────────────────────────────────────────> PUBLISHED
                     │  edit (expectedVersion)                                   │  reschedule (R-35)
                     └──┘                                                        │  capacity / price revisions
                                                                                 └──┘
   ONGOING, COMPLETED: defined (SRS) but NOT implemented (Phase 06; manual completion is DEC-08)
   CANCELLED:          defined (SRS) but NOT implemented (DEC-B5 cancellation policy pending)
```
- Trip status is independent of booking, ride and shipment status (BR-010/011). Nothing in Phase 04 reads or writes those.
- There is no discard or delete for drafts: no such transition is approved.
- There are no admin lifecycle actions: no publish, cancel or reschedule on a captain's behalf, and no eligibility bypass.
- `trip_status_history` records every lifecycle event: CREATED, DRAFT_UPDATED, PUBLISHED, RESCHEDULED, REPRICED, CAPACITY_REVISED. Each row stores the trip version, actor type and actor id.

| Operation | Allowed status | Notes |
|---|---|---|
| edit draft (`PATCH`) | DRAFT | route, schedule, transport, vehicle, services (replace); `TRIP_NOT_EDITABLE` otherwise |
| assess `PUBLICATION` | DRAFT | evaluates the saved trip |
| publish | DRAFT | latest PUBLICATION assessment of the current version |
| assess `RESCHEDULE` | PUBLISHED | evaluates a proposed schedule |
| reschedule | PUBLISHED | refused while any capacity is allocated (`RESCHEDULE_BLOCKED_BY_ALLOCATIONS`, see R-36) |
| capacity / price revision | DRAFT, PUBLISHED | new immutable price version |

## Publication eligibility (always re-evaluated, never cached)
The assessment and the publish or reschedule step evaluate the same conditions, from current data and inside the transaction:
1. **Schedule:** `SCHEDULE_IN_PAST`, `SCHEDULE_INVALID`.
2. **Route master data:** `CITY_INACTIVE`, `COUNTRY_INACTIVE` (with `which: origin|destination`).
3. **Offer:** `NO_SERVICES`, `PRICING_MISSING`, `NO_REMAINING_CAPACITY`, `CAPACITY_EXCEEDS_VEHICLE` (per service).
4. **Captain eligibility:** the existing Phase 03b eligibility service, run once per service.
   - Codes: ACCOUNT_NOT_ACTIVE, CAPTAIN_NOT_VERIFIED, SERVICE_INACTIVE, SERVICE_NOT_SELECTED, TRANSPORT_METHOD_INACTIVE, TRANSPORT_METHOD_NOT_SELECTED, COMPATIBILITY_NOT_CONFIGURED, RIDES_REQUIRE_VEHICLE_TRANSPORT, VEHICLE_REQUIRED, VEHICLE_NOT_FOUND, VEHICLE_INACTIVE, VEHICLE_TYPE_INACTIVE, VEHICLE_NOT_VERIFIED, DOCUMENT_POLICY_MISSING, DOCUMENT_MISSING, DOCUMENT_NOT_ACCEPTED, DOCUMENT_EXPIRED, DOCUMENT_EXPIRY_MISSING.
   - Each reason lists the `services` it blocks.
   - A missing requirement policy or compatibility row fails closed.
5. **Financial policy:**
   - `FINANCIAL_POLICY_UNAVAILABLE` when the provider is missing, throws or answers malformed.
   - `DEBT_LIMIT_REACHED` for new publication only (R-16). It applies regardless of subscription (R-37).

**Protection against changes between assessment and publication:**
- The publish and reschedule steps run in one READ COMMITTED idempotent transaction that does three things:
  1. Takes **SHARE** locks on the user row, the captain row, the vehicle row and the transport/service compatibility rows, then an exclusive lock on the trip row. Order: users → captain_profiles → vehicles → transport_method_services → trips → trip_services → capacity.
  2. Re-runs the full evaluation.
  3. Compares it field by field with the stored assessment: input hash, publishability, financial availability, exemption, reason, subscription reference, boundary basis, both policy versions, debt flag and acknowledgement requirement.
- Any difference returns `ASSESSMENT_STALE`, with `changed` and the current blockers. Concurrent verification decisions, status changes, selection changes and compatibility deactivation either wait for the publication commit or are seen by it.
- **Residual risk:** activating a document requirement policy, and master-data `is_active` flags, are not locked; they are read at the latest possible moment. This is documented, not hidden.

## Commission assessment and acknowledgement (R-30..R-37)
**`trip_commission_assessments`** is immutable; a reassessment inserts a new row linked by `previous_assessment_id`. Each row stores:
- the evaluated trip version, purpose and schedule;
- the canonical input hash;
- `publishable` and the blocker list;
- the provider name;
- the exemption result and reason;
- the opaque subscription reference and its validity end;
- the boundary basis and the boundary timestamp;
- the commission and debt policy versions, and the debt flag;
- whether an acknowledgement is required.

**Exemption rule** (deterministic, in `publication-policy.js#decideCommission`):
- `boundaryAt` is the departure or the arrival, chosen by the policy's `boundaryBasis`. DEC-B1 is an explicit **policy input**, never hard-coded.
- Exempt (`SUBSCRIPTION_COVERS`) ⇔ an eligible (active, paid) subscription covers `boundaryAt`, with validFrom ≤ boundaryAt ≤ validUntil.
- Otherwise the trip is not exempt, with one of these reasons: `SUBSCRIPTION_NOT_COVERING_SCHEDULE` (R-31: publication allowed with normal commission), `SUBSCRIPTION_NOT_ELIGIBLE`, or `NO_SUBSCRIPTION`.

**Acknowledgement (R-32):**
- When commission applies, publish and reschedule require `acknowledgeCommission: true`; otherwise they return `COMMISSION_ACKNOWLEDGEMENT_REQUIRED`.
- The `trip_commission_acknowledgements` row is bound to the exact assessment (UNIQUE `assessment_id`, composite FK to the same trip) and to its trip version. It records the ACTIVE COMMISSION terms version when one exists.
- It cannot be reused:
  - a used assessment belongs to an older trip version;
  - a second acknowledgement for the same assessment violates the unique key (`ACKNOWLEDGEMENT_ALREADY_USED`);
  - an older assessment answers `ASSESSMENT_SUPERSEDED` or `ASSESSMENT_STALE`.
- Replaying the same `Idempotency-Key` returns the stored response without a second row.

**Exemption over time:**
- **R-34:** a published exempt trip keeps its governing assessment (`trips.current_assessment_id`). Nothing reassesses it automatically when the subscription later expires.
- **R-35:** every reschedule needs a RESCHEDULE assessment of the proposed schedule.
  - Inside the subscription period the trip stays exempt and no acknowledgement is needed.
  - Beyond it, commission applies and a **new** explicit acknowledgement is required.
  - The debt limit does not block a reschedule, following R-16 ("new trip publication only"); `debt_blocked` is still recorded.
- **R-36:** confirmed booking terms never change. Phase 04 has no bookings; rescheduling a trip that has allocated capacity is refused until a policy exists.
- **DEC-B2:** no commission rate is snapshotted. Only `commission_policy_version` is recorded; the snapshot moment stays open.

## Financial provider boundary (Phase 07)
`publication-policy.js` defines the port. `facts(tx, input)` returns:
- `boundaryBasis`;
- `commissionPolicyVersion` and `debtPolicyVersion`;
- `debtBlocked`;
- the subscription as `{ ref, validFrom, validUntil, eligible }`, or null.

Requirements for any adapter:
- **In-process and inside the publication transaction:** it may lock wallet or subscription rows, and must never call a remote service.
- **Validated:** answers are checked with Zod, and invalid answers count as unavailable.

Adapters:

| Adapter | Where | Behaviour |
|---|---|---|
| `disabled` | default everywhere, production | always unavailable → every publication blocked with `FINANCIAL_POLICY_UNAVAILABLE`; drafts stay editable |
| `test` | `NODE_ENV=test` only (`buildApi` refuses it elsewhere) | deterministic scenarios for end-to-end tests |
| Phase 07 adapter | future | reads `debt_limit_policies`, `commission_rules`, `captain_subscriptions`, wallets |

Nothing assumes zero debt, no subscription, an exemption or a default approval.

## Terms foundation (R-60, DEC-B10)
- **`terms_documents`** holds versioned metadata only:
  - the kind (CUSTOMER, CAPTAIN or COMMISSION), a `content_ref` and an optional `content_sha256`;
  - lifecycle DRAFT → ACTIVE → RETIRED, with at most one ACTIVE version per kind (`active_key`, plus a CHECK constraint).
- **Not seeded:** there is no legal text and no seeded version. The current-terms endpoint answers `TERMS_NOT_AVAILABLE` until an admin with `terms.manage` creates and activates a version.
- **`user_terms_acceptances`:**
  - One immutable row per (user, version), written only by the user's own explicit request.
  - The customer app may accept CUSTOMER terms; the captain app may accept CAPTAIN and COMMISSION terms.
  - Only the ACTIVE version can be accepted. A repeat returns the existing row.
  - No acceptance is ever assumed or migrated to a newer version.
- Whether accepting terms gates registration, or commission acknowledgement, is pending DEC-B10. Nothing gates on terms in Phase 04.

## Events (outbox, versioned, no personal data)
`trip.draft_created`, `trip.draft_updated`, `trip.assessed`, `trip.published`, `trip.rescheduled`, `trip.offer_revised`, `terms.activated`, `terms.accepted`.
- **Contents:** payloads carry ids, versions, service codes, UTC times and the exemption flag.
- **Never included:** names, phones, documents, prices of individual customers or subscription references.
- **Registration:** contracts are registered in the API and the worker. No consumers exist yet.

## Future booking-confirmation integration (Phase 05)
Inside the confirmation transaction, Phase 05 will:
1. Lock the trip row.
2. Check that the trip is PUBLISHED.
3. Call `capacity.allocateSeats` or `capacity.allocateCargo`, which return `INSUFFICIENT_CAPACITY` when 0 rows are affected.
4. Insert the booking with the **price version id** it was quoted on.
5. Write its outbox event.

`unitQuote()` and `remainingFullPrice()` give the exact quote amounts. Releasing capacity depends on DEC-B5.
