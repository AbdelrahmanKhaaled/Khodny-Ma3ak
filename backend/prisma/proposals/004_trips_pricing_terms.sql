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
