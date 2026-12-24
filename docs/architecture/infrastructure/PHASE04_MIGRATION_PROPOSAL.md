# Phase 04 migration proposal: trips, capacity, versioned pricing, publication assessments, terms

**Status: PROPOSAL. Not applied to `khodny_maak_dev`.** Applied only to the disposable `khodny_maak_test` database by the real-test harness (`scripts/lib/test-db.mjs`, `PENDING_PROPOSALS`).
SQL: `backend/prisma/proposals/004_trips_pricing_terms.sql`.
- **Generated part:** produced with `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`.
- **Appended by hand:** an 11-statement CHECK block, because Prisma does not model CHECK constraints.

## Summary
| | Count |
|---|---|
| new tables | 10 |
| foreign keys | 23 (all `ON DELETE RESTRICT ON UPDATE RESTRICT`) |
| CHECK constraints | 11 |
| statements touching existing tables | 0 (no DROP, ALTER COLUMN, RENAME or data change; back-relations on `users`, `captain_profiles`, `services`, `transport_methods`, `vehicles`, `cities` are Prisma-only) |

After applying it the development database would hold **46 application tables**: 3 infrastructure, 20 identity, 13 Phase 03b and 10 Phase 04.

## Tables
| Table | Purpose | Keys and constraints |
|---|---|---|
| `terms_documents` | versioned terms metadata (R-60), content reference only (DEC-B10) | uq (kind, version); uq `active_key` (one ACTIVE per kind); CHECK active_key ⇔ ACTIVE |
| `user_terms_acceptances` | immutable acceptance per user and version | uq (user_id, terms_document_id); FK users, terms_documents |
| `trips` | captain-owned trip | uq reference; uq (id, captain_id); FK captain, transport method, origin/destination city; composite FK (vehicle_id, captain_id) → vehicles(id, captain_id); composite FK (current_assessment_id, id) → assessments(id, trip_id); CHECK arrival > departure; CHECK origin ≠ destination; CHECK non-DRAFT ⇒ published_at and current assessment set |
| `trip_services` | one approved service on a trip | uq (trip_id, service_id); uq (id, capacity_kind); CHECK SEAT↔SEAT pricing, CARGO↔KG pricing, current_price_version ≥ 1 |
| `trip_seat_capacity` | seat limits and allocations | uq trip_service_id; composite FK (trip_service_id, capacity_kind) → trip_services(id, capacity_kind); CHECK kind = SEAT, max ≥ 1, allocated ≤ max (unsigned) |
| `trip_cargo_capacity` | weight + parcel limits and allocations | as above with CARGO; CHECK max_weight > 0, max_parcels ≥ 1, 0 ≤ allocated_weight ≤ max_weight, allocated_parcels ≤ max_parcels |
| `trip_service_price_versions` | immutable price versions | uq (trip_service_id, version); CHECK at least one price, prices > 0, baseline qty > 0 (integer for SEAT), currency `^[A-Z]{3}$` |
| `trip_status_history` | append-only lifecycle history | idx (trip_id, created_at) |
| `trip_commission_assessments` | immutable publication/reschedule assessments | uq (id, trip_id); composite FK (trip_id, captain_id) → trips(id, captain_id); self FK previous_assessment_id; CHECK arrival > departure; CHECK financial fields complete when available; CHECK acknowledgement required ⇔ available and not exempt |
| `trip_commission_acknowledgements` | explicit captain acknowledgement | uq assessment_id; composite FK (assessment_id, trip_id) → assessments(id, trip_id); FK users, terms_documents |

### Relationship notes
- **Reference cycle.** `trips.current_assessment_id` and `trip_commission_assessments.trip_id` reference each other, both nullable on the trips side.
  - Insert order: trip, then assessment, then trip update.
  - The test harness breaks the cycle only in the **test** database before emptying tables. Production never deletes these rows; there is no retention job (DEC-B13).
- **Ownership is enforced by the database:**
  - a trip's vehicle belongs to the trip's captain;
  - an assessment's captain is the trip's captain;
  - an acknowledgement's assessment belongs to the same trip;
  - a capacity row matches its service's capacity kind.
- **Reserved trip states.** The `trip_status` ENUM contains `ONGOING`, `COMPLETED` and `CANCELLED` (SRS states) so later phases need no ALTER. No transition to them exists in Phase 04.
- **No subscription FK yet.** `subscription_ref` is an opaque VARCHAR(64) with no FK, because `captain_subscriptions` arrives in Phase 07. Whether it becomes a FK is a Phase 07 decision.

### Indexes
| Table | Indexes |
|---|---|
| `trips` | captain (captain_id, status, departure_at); route (origin_city_id, destination_city_id, status, departure_at); (status, departure_at); transport method; (vehicle_id, captain_id) |
| `trip_services` | (service_id, status) |
| assessments | (trip_id, evaluated_at); (captain_id, evaluated_at) |
| acknowledgements | trip_id |
| `user_terms_acceptances` | terms_document_id |

All other lookups use the unique keys.

## Deletion and immutability policy
- **Never updated after insert (by design and by API):** price versions, assessments, acknowledgements, acceptances, history.
- **Trip services** are set to `REMOVED`, never deleted.
- **Terms versions** move DRAFT → ACTIVE → RETIRED.
- **No hard deletes:** no endpoint deletes any of these rows and every FK is RESTRICT.

## Differences from ERD V2 / V3 delta
| ERD | This proposal | Why |
|---|---|---|
| `trips.origin_id/destination_id → locations` | `origin_city_id/destination_city_id → cities` | no `locations` table exists; cities are the existing master data |
| `trips.expected_arrival_at` nullable | `arrival_at` NOT NULL | DEC-B1 needs both timestamps stored |
| `trip_services.full_capacity_price/unit_booking_price/price_version` | moved to immutable `trip_service_price_versions`; `trip_services.current_price_version` pointer | R-44 versioned baselines (ERD V3) |
| `trip_cargo_capacity.max_parcels` nullable | NOT NULL, ≥ 1 | R-41 |
| `capacity_reservations` (+ history) | not created | R-45: no holds; `capacity_allocations` is created with bookings in Phase 05 |
| `trip_category_rules`, `planned_routes` | not created | DEC-13 pending; no planned-route requirement in Phase 04 |
| V3 `trip_commission_assessments.superseded_by_id` | `previous_assessment_id` + `trips.current_assessment_id` | rows stay immutable (no later UPDATE to mark supersession) |
| V3 assessment `commission_policy_version`/`debt_policy_version` NOT NULL | nullable, required by CHECK when the provider answered | unavailable financial policy is recorded honestly instead of inventing versions |
| V3 `terms_documents.content_ref` nullable | NOT NULL + optional `content_sha256`, `created_by`, `active_key` | a version must point at something; integrity and one-active rule |

## Approval gate and procedure
1. Approve this proposal, and approve or confirm: the trip state set; the route-scope rule for local and international shipping; seats ≤ `vehicles.seats`; and the pending decisions listed in OPEN_DECISIONS.md.
2. In `backend/`, run `npx prisma migrate dev --create-only --name trips_pricing_terms` against dev. Append the CHECK block from the proposal, and confirm the file is byte-identical to `prisma/proposals/004_trips_pricing_terms.sql`.
3. Apply with `npx prisma migrate deploy` (never `migrate reset`).
4. Run the seed (`node prisma/seed.js`). It adds `trips.assessments.view` and `terms.manage`, giving 38 permissions, and seeds no terms, policies or compatibility.
5. Verify: `migrate status` up to date, zero drift both ways, 46 tables, 11 new CHECKs present.
6. Move the proposal from `PENDING_PROPOSALS` to the official migration list in the test harness, as done for Phase 03b.
7. Production publication stays blocked (`FINANCIAL_POLICY_UNAVAILABLE`) until the Phase 07 financial provider and approved commission, debt and subscription policies exist.

## Full SQL
```sql
-- CreateTable
CREATE TABLE `terms_documents` (
    `id` CHAR(36) NOT NULL,
    `kind` ENUM('CUSTOMER', 'CAPTAIN', 'COMMISSION') NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `active_key` VARCHAR(16) NULL,
    `content_ref` VARCHAR(255) NOT NULL,
    `content_sha256` CHAR(64) NULL,
    `effective_from` DATETIME(3) NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `activated_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_terms_documents_active`(`active_key`),
    UNIQUE INDEX `uq_terms_documents_kind_version`(`kind`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_terms_acceptances` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `terms_document_id` CHAR(36) NOT NULL,
    `app_type` ENUM('CUSTOMER', 'CAPTAIN', 'ADMIN') NOT NULL,
    `accepted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_terms_acceptances_document`(`terms_document_id`),
    UNIQUE INDEX `uq_terms_acceptances_user_document`(`user_id`, `terms_document_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trips` (
    `id` CHAR(36) NOT NULL,
    `reference` VARCHAR(20) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `transport_method_id` CHAR(36) NOT NULL,
    `vehicle_id` CHAR(36) NULL,
    `origin_city_id` CHAR(36) NOT NULL,
    `destination_city_id` CHAR(36) NOT NULL,
    `departure_at` DATETIME(3) NOT NULL,
    `arrival_at` DATETIME(3) NOT NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'ONGOING', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `current_assessment_id` CHAR(36) NULL,
    `published_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_trips_reference`(`reference`),
    INDEX `idx_trips_captain`(`captain_id`, `status`, `departure_at`),
    INDEX `idx_trips_route`(`origin_city_id`, `destination_city_id`, `status`, `departure_at`),
    INDEX `idx_trips_status`(`status`, `departure_at`),
    INDEX `idx_trips_transport_method`(`transport_method_id`),
    INDEX `idx_trips_vehicle`(`vehicle_id`, `captain_id`),
    UNIQUE INDEX `uq_trips_id_captain`(`id`, `captain_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_services` (
    `id` CHAR(36) NOT NULL,
    `trip_id` CHAR(36) NOT NULL,
    `service_id` CHAR(36) NOT NULL,
    `capacity_kind` ENUM('SEAT', 'CARGO') NOT NULL,
    `pricing_unit` ENUM('SEAT', 'KG') NOT NULL,
    `status` ENUM('ACTIVE', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
    `current_price_version` INTEGER UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_trip_services_service`(`service_id`, `status`),
    UNIQUE INDEX `uq_trip_services_trip_service`(`trip_id`, `service_id`),
    UNIQUE INDEX `uq_trip_services_id_kind`(`id`, `capacity_kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_seat_capacity` (
    `id` CHAR(36) NOT NULL,
    `trip_service_id` CHAR(36) NOT NULL,
    `capacity_kind` ENUM('SEAT', 'CARGO') NOT NULL DEFAULT 'SEAT',
    `max_seats` SMALLINT UNSIGNED NOT NULL,
    `allocated_seats` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_trip_seat_capacity_service`(`trip_service_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_cargo_capacity` (
    `id` CHAR(36) NOT NULL,
    `trip_service_id` CHAR(36) NOT NULL,
    `capacity_kind` ENUM('SEAT', 'CARGO') NOT NULL DEFAULT 'CARGO',
    `max_weight_kg` DECIMAL(10, 3) NOT NULL,
    `max_parcels` SMALLINT UNSIGNED NOT NULL,
    `allocated_weight_kg` DECIMAL(10, 3) NOT NULL DEFAULT 0,
    `allocated_parcels` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_trip_cargo_capacity_service`(`trip_service_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_service_price_versions` (
    `id` CHAR(36) NOT NULL,
    `trip_service_id` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL,
    `pricing_unit` ENUM('SEAT', 'KG') NOT NULL,
    `currency` CHAR(3) NOT NULL,
    `unit_price` DECIMAL(14, 4) NULL,
    `baseline_full_price` DECIMAL(14, 2) NULL,
    `baseline_capacity_qty` DECIMAL(10, 3) NOT NULL,
    `reason` VARCHAR(24) NOT NULL,
    `created_by` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_price_versions_service_version`(`trip_service_id`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_status_history` (
    `id` CHAR(36) NOT NULL,
    `trip_id` CHAR(36) NOT NULL,
    `from_status` ENUM('DRAFT', 'PUBLISHED', 'ONGOING', 'COMPLETED', 'CANCELLED') NULL,
    `to_status` ENUM('DRAFT', 'PUBLISHED', 'ONGOING', 'COMPLETED', 'CANCELLED') NOT NULL,
    `event` VARCHAR(32) NOT NULL,
    `trip_version` INTEGER UNSIGNED NOT NULL,
    `actor_type` VARCHAR(16) NOT NULL,
    `actor_id` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_trip_history_trip`(`trip_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_commission_assessments` (
    `id` CHAR(36) NOT NULL,
    `trip_id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `trip_version` INTEGER UNSIGNED NOT NULL,
    `purpose` ENUM('PUBLICATION', 'RESCHEDULE') NOT NULL,
    `departure_at` DATETIME(3) NOT NULL,
    `arrival_at` DATETIME(3) NOT NULL,
    `input_hash` CHAR(64) NOT NULL,
    `publishable` BOOLEAN NOT NULL,
    `blockers` JSON NOT NULL,
    `financial_available` BOOLEAN NOT NULL,
    `provider` VARCHAR(40) NOT NULL,
    `is_exempt` BOOLEAN NULL,
    `reason` VARCHAR(40) NULL,
    `subscription_ref` VARCHAR(64) NULL,
    `subscription_valid_until` DATETIME(3) NULL,
    `boundary_basis` ENUM('DEPARTURE', 'ARRIVAL') NULL,
    `boundary_at` DATETIME(3) NULL,
    `commission_policy_version` INTEGER UNSIGNED NULL,
    `debt_policy_version` INTEGER UNSIGNED NULL,
    `debt_blocked` BOOLEAN NULL,
    `requires_acknowledgement` BOOLEAN NOT NULL,
    `previous_assessment_id` CHAR(36) NULL,
    `evaluated_by` CHAR(36) NOT NULL,
    `evaluated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_assessments_trip`(`trip_id`, `evaluated_at`),
    INDEX `idx_assessments_captain`(`captain_id`, `evaluated_at`),
    UNIQUE INDEX `uq_assessments_id_trip`(`id`, `trip_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trip_commission_acknowledgements` (
    `id` CHAR(36) NOT NULL,
    `assessment_id` CHAR(36) NOT NULL,
    `trip_id` CHAR(36) NOT NULL,
    `trip_version` INTEGER UNSIGNED NOT NULL,
    `captain_user_id` CHAR(36) NOT NULL,
    `terms_document_id` CHAR(36) NULL,
    `acknowledged_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_acknowledgements_assessment`(`assessment_id`),
    INDEX `idx_acknowledgements_trip`(`trip_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `terms_documents` ADD CONSTRAINT `fk_terms_documents_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_terms_acceptances` ADD CONSTRAINT `fk_terms_acceptances_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_terms_acceptances` ADD CONSTRAINT `fk_terms_acceptances_document` FOREIGN KEY (`terms_document_id`) REFERENCES `terms_documents`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_transport_method` FOREIGN KEY (`transport_method_id`) REFERENCES `transport_methods`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_vehicle_captain` FOREIGN KEY (`vehicle_id`, `captain_id`) REFERENCES `vehicles`(`id`, `captain_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_origin_city` FOREIGN KEY (`origin_city_id`) REFERENCES `cities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_destination_city` FOREIGN KEY (`destination_city_id`) REFERENCES `cities`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trips` ADD CONSTRAINT `fk_trips_current_assessment` FOREIGN KEY (`current_assessment_id`, `id`) REFERENCES `trip_commission_assessments`(`id`, `trip_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_services` ADD CONSTRAINT `fk_trip_services_trip` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_services` ADD CONSTRAINT `fk_trip_services_service` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_seat_capacity` ADD CONSTRAINT `fk_trip_seat_capacity_service` FOREIGN KEY (`trip_service_id`, `capacity_kind`) REFERENCES `trip_services`(`id`, `capacity_kind`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_cargo_capacity` ADD CONSTRAINT `fk_trip_cargo_capacity_service` FOREIGN KEY (`trip_service_id`, `capacity_kind`) REFERENCES `trip_services`(`id`, `capacity_kind`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_service_price_versions` ADD CONSTRAINT `fk_price_versions_trip_service` FOREIGN KEY (`trip_service_id`) REFERENCES `trip_services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_service_price_versions` ADD CONSTRAINT `fk_price_versions_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_status_history` ADD CONSTRAINT `fk_trip_history_trip` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `fk_assessments_trip_captain` FOREIGN KEY (`trip_id`, `captain_id`) REFERENCES `trips`(`id`, `captain_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `fk_assessments_previous` FOREIGN KEY (`previous_assessment_id`) REFERENCES `trip_commission_assessments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `fk_assessments_evaluated_by` FOREIGN KEY (`evaluated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_acknowledgements` ADD CONSTRAINT `fk_acknowledgements_assessment_trip` FOREIGN KEY (`assessment_id`, `trip_id`) REFERENCES `trip_commission_assessments`(`id`, `trip_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_acknowledgements` ADD CONSTRAINT `fk_acknowledgements_trip` FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_acknowledgements` ADD CONSTRAINT `fk_acknowledgements_user` FOREIGN KEY (`captain_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `trip_commission_acknowledgements` ADD CONSTRAINT `fk_acknowledgements_terms` FOREIGN KEY (`terms_document_id`) REFERENCES `terms_documents`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Phase 04 integrity CHECK constraints. Prisma does not model CHECK constraints, so they live only in this SQL;
-- tests/real/trips-integrity.real.test.js asserts that each exists and rejects violations.
-- Comparisons on nullable columns state IS NOT NULL explicitly (a NULL comparison would make a CHECK pass).
ALTER TABLE `terms_documents` ADD CONSTRAINT `chk_terms_documents_active_key` CHECK ((`status` = 'ACTIVE' AND `active_key` IS NOT NULL AND `active_key` = `kind`) OR (`status` <> 'ACTIVE' AND `active_key` IS NULL));

ALTER TABLE `trips` ADD CONSTRAINT `chk_trips_schedule` CHECK (`arrival_at` > `departure_at`);

ALTER TABLE `trips` ADD CONSTRAINT `chk_trips_route` CHECK (`origin_city_id` <> `destination_city_id`);

ALTER TABLE `trips` ADD CONSTRAINT `chk_trips_published` CHECK (`status` = 'DRAFT' OR (`published_at` IS NOT NULL AND `current_assessment_id` IS NOT NULL));

ALTER TABLE `trip_services` ADD CONSTRAINT `chk_trip_services_unit` CHECK (`current_price_version` >= 1 AND ((`capacity_kind` = 'SEAT' AND `pricing_unit` = 'SEAT') OR (`capacity_kind` = 'CARGO' AND `pricing_unit` = 'KG')));

ALTER TABLE `trip_seat_capacity` ADD CONSTRAINT `chk_trip_seat_capacity` CHECK (`capacity_kind` = 'SEAT' AND `max_seats` >= 1 AND `allocated_seats` <= `max_seats`);

ALTER TABLE `trip_cargo_capacity` ADD CONSTRAINT `chk_trip_cargo_capacity` CHECK (`capacity_kind` = 'CARGO' AND `max_weight_kg` > 0 AND `max_parcels` >= 1 AND `allocated_weight_kg` >= 0 AND `allocated_weight_kg` <= `max_weight_kg` AND `allocated_parcels` <= `max_parcels`);

ALTER TABLE `trip_service_price_versions` ADD CONSTRAINT `chk_price_versions_amounts` CHECK (`version` >= 1 AND `baseline_capacity_qty` > 0 AND (`unit_price` IS NOT NULL OR `baseline_full_price` IS NOT NULL) AND (`unit_price` IS NULL OR `unit_price` > 0) AND (`baseline_full_price` IS NULL OR `baseline_full_price` > 0) AND REGEXP_LIKE(`currency`, '^[A-Z]{3}$', 'c') AND ((`pricing_unit` = 'SEAT' AND `baseline_capacity_qty` = FLOOR(`baseline_capacity_qty`)) OR `pricing_unit` = 'KG'));

ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `chk_assessments_schedule` CHECK (`arrival_at` > `departure_at`);

ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `chk_assessments_financial` CHECK (`financial_available` = 0 OR (`is_exempt` IS NOT NULL AND `reason` IS NOT NULL AND `boundary_basis` IS NOT NULL AND `commission_policy_version` IS NOT NULL AND `debt_policy_version` IS NOT NULL AND `debt_blocked` IS NOT NULL));

ALTER TABLE `trip_commission_assessments` ADD CONSTRAINT `chk_assessments_acknowledgement` CHECK ((`requires_acknowledgement` = 1 AND `financial_available` = 1 AND `is_exempt` IS NOT NULL AND `is_exempt` = 0) OR (`requires_acknowledgement` = 0 AND (`financial_available` = 0 OR (`is_exempt` IS NOT NULL AND `is_exempt` = 1))));
```
