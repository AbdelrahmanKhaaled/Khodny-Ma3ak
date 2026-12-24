# Capacity and versioned pricing (Phase 04, R-40..R-47)

Code: `backend/src/modules/trips/{capacity.js,money.js,trips.service.js}`. Tables: `trip_seat_capacity`, `trip_cargo_capacity`, `trip_service_price_versions` (proposal, see `infrastructure/PHASE04_MIGRATION_PROPOSAL.md`).

## Capacity (R-40, R-41, R-45, R-46)
| | Seats (PASSENGER_RIDE) | Cargo (LOCAL / INTERNATIONAL_SHIPPING) |
|---|---|---|
| table | `trip_seat_capacity` | `trip_cargo_capacity` |
| limits | `max_seats` (integer ≥ 1) | `max_weight_kg` DECIMAL(10,3) > 0 **and** `max_parcels` (integer ≥ 1), both mandatory |
| allocated | `allocated_seats` | `allocated_weight_kg`, `allocated_parcels` |
| remaining | derived: max − allocated (never stored) | derived per dimension |

### Invariants
Each is enforced by MySQL CHECK constraints, unsigned columns and the composite FK, and again by the code:
- 0 ≤ allocated ≤ max for seats, weight and parcels. Capacity is never negative, and allocated never exceeds max.
- A capacity row can only reference a trip service of its own kind. The FK `(trip_service_id, capacity_kind)` → `trip_services(id, capacity_kind)` plus `CHECK capacity_kind = 'SEAT'|'CARGO'` makes seat and cargo capacity mutually exclusive per service.
- **No shared capacity.** A trip can never hold two services of the same capacity kind (`CAPACITY_SHARING_UNRESOLVED`), so one physical capacity is never counted twice. No shared-capacity policy is approved, so none is invented.
  - In practice LOCAL and INTERNATIONAL shipping are mutually exclusive on one trip, because of the route-scope rule.
  - Seats and cargo are independent dimensions.
- **Vehicle limits.** Seats ≤ `vehicles.seats`. Weight ≤ `vehicles.cargo_capacity_kg` when the vehicle records it (`CAPACITY_EXCEEDS_VEHICLE`).
  - Open question: whether `vehicles.seats` counts the driver seat. It is treated as the offerable seat count.
- **No reduction below allocations.** Capacity cannot drop below what is allocated: a conditional `UPDATE ... WHERE allocated <= new_max` returns `CAPACITY_BELOW_ALLOCATED` when 0 rows are affected.
- **Allocation at final confirmation only (R-45).** Phase 04 has no holds, reservations or customer allocations, and no HTTP endpoint allocates.

### Primitives for Phase 05
`createCapacityPrimitives()` provides `allocateSeats(tx, { tripServiceId, seats })` and `allocateCargo(tx, { tripServiceId, weightKg, parcels })`:
- **One statement.** Each allocation is a single conditional `UPDATE` joined to `trip_services` and `trips`. Its WHERE clause carries the whole invariant: `allocated + n <= max` for every dimension, service ACTIVE, trip PUBLISHED.
- **Refusal.** 0 affected rows → `INSUFFICIENT_CAPACITY`, and nothing changes. There are no read-modify-write races.
- **Exact weight.** Weight goes to MySQL as a canonical decimal string and is cast to DECIMAL(10,3). JavaScript floats are refused.
- **Tested** with six concurrent one-seat allocations on three seats (exactly three succeed), and four concurrent 3.333 kg one-parcel allocations on 10 kg / 2 parcels (exactly two succeed; parcels bind first).
- **Not provided: release.** Releasing capacity is intentionally absent because it depends on DEC-B5.

## Pricing (R-42..R-44)
Each trip service has **immutable** price versions:
```
trip_service_price_versions(trip_service_id, version UNIQUE per service, pricing_unit SEAT|KG, currency,
  unit_price DECIMAL(14,4) NULL, baseline_full_price DECIMAL(14,2) NULL,   -- at least one, both > 0 (CHECK)
  baseline_capacity_qty DECIMAL(10,3) > 0, reason INITIAL|DRAFT_EDIT|REPRICE|CAPACITY_CHANGE, created_by, created_at)
```
- **Independent prices.** The unit price (per SEAT for rides, per KG for shipping) and the full-capacity price are independent; neither is derived from the other.
- **Baseline.** `baseline_capacity_qty` is the **remaining** capacity when the version was created. For a new or edited service it is the full capacity. For a revision on a trip with allocations it is what is left.
- **New versions only.** A re-price or capacity change inserts a new version and moves `trip_services.current_price_version`. Older versions are never updated or deleted (R-44), so a future booking keeps referencing the version it was quoted on, and confirmed financial terms never change (R-36).
- **Positive remaining capacity.** A version can only be created while remaining capacity is positive (`NO_REMAINING_CAPACITY`).

### Remaining full-capacity price (R-43)
```
remaining_full_price = round_half_up( baseline_full_price × remaining_qty / baseline_capacity_qty , 2 )
```
- **Always from the current version's baseline.** It is computed from the baseline every time it is shown and never stored. Rounded amounts are never subtracted repeatedly.
- **Zero remaining** returns `0.00` without dividing. A zero baseline cannot exist (CHECK constraint).

| Case | Baseline | Remaining | Result |
|---|---|---|---|
| requirement example | 300.00 for 3 seats | 2 seats | **200.00** |
| thirds, rounded once from the baseline | 100.00 for 3 | 2 → 1 → 0 | 66.67 → 33.33 → 0.00 (not 66.67 − 33.33 chains) |
| cargo | 150.00 for 10.000 kg | 7.500 kg | 112.50 |
| after re-pricing 2 remaining seats at 150.00 | 150.00 for 2 | 1 | 75.00 |
| half-up | 0.01 for 2 | 1 | 0.01 (0.005 → 0.01) |
| sold out | any | 0 | 0.00 |

**Unit quote (Phase 05):** `round_half_up(unit_price × quantity, 2)`, for example 12.3456 × 1.5 kg = 18.5184 → **18.52**.

### Decimal arithmetic and precision
- **No floats, ever.** Money and quantities are BigInt fixed-point values (`money.js`), converted only from and to decimal **strings**.
  - JSON input: decimals must be strings such as `"120.50"`. Integer JSON numbers are accepted; floats are rejected with 422.
  - Responses return strings with a fixed scale.
- **Precision limits:**

  | Value | Decimals | Integer digits |
  |---|---|---|
  | full-capacity price | 2 | 12 |
  | unit price | 4 | 10 |
  | weight and quantity | 3 | 7 |

  More decimals than allowed are rejected, never silently rounded.
- **Rounding** happens once, at the end, to 2 decimals, half-up (all amounts are non-negative).
- **Currency** comes from `SUPPORTED_CURRENCIES` (default `EGP`) with `DEFAULT_CURRENCY` (default `EGP`); DEC-B11 is pending. Every supported currency is assumed to have 2 minor-unit decimals (a documented limitation). The currency is stored on each price version.

### Unresolved pricing cases (documented, not invented)
- **No per-parcel price formula.** Parcels are a capacity limit only. The full-cargo price scales by remaining **weight**.
- **Full-cargo price when parcels run out first.** When parcels are exhausted while weight remains, "remaining full price" is still computed by weight. Whether full-cargo booking is then possible is a Phase 05 or product decision.
- **Capacity increases need new prices.** Increasing capacity on a published trip creates a new version that requires explicit prices; nothing is scaled automatically.
