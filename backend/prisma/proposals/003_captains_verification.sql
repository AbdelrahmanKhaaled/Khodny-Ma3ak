-- CreateTable
CREATE TABLE `captain_services` (
    `id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `service_id` CHAR(36) NOT NULL,
    `status` ENUM('ACTIVE', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_captain_services_service`(`service_id`, `status`),
    UNIQUE INDEX `uq_captain_services`(`captain_id`, `service_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `captain_transport_methods` (
    `id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `transport_method_id` CHAR(36) NOT NULL,
    `status` ENUM('ACTIVE', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_captain_tm_method`(`transport_method_id`, `status`),
    UNIQUE INDEX `uq_captain_transport_methods`(`captain_id`, `transport_method_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transport_method_services` (
    `id` CHAR(36) NOT NULL,
    `transport_method_id` CHAR(36) NOT NULL,
    `service_id` CHAR(36) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_tms_service`(`service_id`),
    UNIQUE INDEX `uq_transport_method_services`(`transport_method_id`, `service_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicles` (
    `id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `vehicle_type_id` CHAR(36) NOT NULL,
    `plate_number` VARCHAR(40) NOT NULL,
    `plate_normalized` VARCHAR(40) NOT NULL,
    `model` VARCHAR(100) NOT NULL,
    `seats` SMALLINT UNSIGNED NOT NULL,
    `cargo_capacity_kg` DECIMAL(10, 3) NULL,
    `status` ENUM('ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `verification_status` ENUM('NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED') NOT NULL DEFAULT 'NEW',
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_vehicles_captain`(`captain_id`, `status`),
    INDEX `idx_vehicles_plate`(`plate_normalized`),
    INDEX `idx_vehicles_verification`(`verification_status`),
    UNIQUE INDEX `uq_vehicles_captain_plate`(`captain_id`, `plate_normalized`),
    UNIQUE INDEX `uq_vehicles_id_captain`(`id`, `captain_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_types` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `subject` ENUM('CAPTAIN', 'VEHICLE') NOT NULL,
    `slots` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_document_types_code`(`code`),
    UNIQUE INDEX `uq_document_types_id_subject`(`id`, `subject`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_requirement_policies` (
    `id` CHAR(36) NOT NULL,
    `subject` ENUM('CAPTAIN', 'VEHICLE') NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `active_key` VARCHAR(16) NULL,
    `notes` VARCHAR(500) NULL,
    `created_by` CHAR(36) NOT NULL,
    `activated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_policies_active`(`active_key`),
    UNIQUE INDEX `uq_policies_subject_version`(`subject`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_requirements` (
    `id` CHAR(36) NOT NULL,
    `policy_id` CHAR(36) NOT NULL,
    `document_type_id` CHAR(36) NOT NULL,
    `group_code` VARCHAR(40) NOT NULL,
    `is_required` BOOLEAN NOT NULL,
    `requires_expiry` BOOLEAN NOT NULL DEFAULT false,
    `required_slots` JSON NULL,
    `service_id` CHAR(36) NULL,
    `transport_method_id` CHAR(36) NULL,
    `vehicle_type_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_requirements_policy`(`policy_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `documents` (
    `id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `subject` ENUM('CAPTAIN', 'VEHICLE') NOT NULL,
    `vehicle_id` CHAR(36) NULL,
    `subject_ref` CHAR(36) NOT NULL,
    `document_type_id` CHAR(36) NOT NULL,
    `slot` VARCHAR(30) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_documents_captain`(`captain_id`),
    UNIQUE INDEX `uq_documents_subject_slot`(`subject_ref`, `document_type_id`, `slot`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_versions` (
    `id` CHAR(36) NOT NULL,
    `document_id` CHAR(36) NOT NULL,
    `version_no` INTEGER UNSIGNED NOT NULL,
    `status` ENUM('CURRENT', 'SUPERSEDED') NOT NULL DEFAULT 'CURRENT',
    `current_key` CHAR(36) NULL,
    `review_status` ENUM('PENDING', 'ACCEPTED', 'NEEDS_CORRECTION') NOT NULL DEFAULT 'PENDING',
    `scan_status` ENUM('NOT_SCANNED', 'CLEAN', 'INFECTED', 'ERROR') NOT NULL DEFAULT 'NOT_SCANNED',
    `storage_key` CHAR(64) NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `size_bytes` INTEGER UNSIGNED NOT NULL,
    `mime_type` VARCHAR(50) NOT NULL,
    `file_extension` VARCHAR(8) NOT NULL,
    `original_filename` VARCHAR(120) NULL,
    `enc_key_id` VARCHAR(32) NOT NULL,
    `expires_on` DATE NULL,
    `uploaded_by` CHAR(36) NOT NULL,
    `uploaded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reviewed_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_document_versions_current`(`current_key`),
    UNIQUE INDEX `uq_document_versions_storage`(`storage_key`),
    INDEX `idx_document_versions_review`(`review_status`),
    UNIQUE INDEX `uq_document_versions_no`(`document_id`, `version_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification_requests` (
    `id` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `subject` ENUM('CAPTAIN', 'VEHICLE') NOT NULL,
    `vehicle_id` CHAR(36) NULL,
    `subject_ref` CHAR(36) NOT NULL,
    `status` ENUM('SUBMITTED', 'IN_REVIEW', 'NEEDS_COMPLETION', 'APPROVED') NOT NULL DEFAULT 'SUBMITTED',
    `open_key` CHAR(36) NULL,
    `policy_id` CHAR(36) NOT NULL,
    `version` INTEGER UNSIGNED NOT NULL DEFAULT 1,
    `assigned_reviewer_id` CHAR(36) NULL,
    `decided_by` CHAR(36) NULL,
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `review_started_at` DATETIME(3) NULL,
    `decided_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_verification_requests_open`(`open_key`),
    INDEX `idx_verification_requests_queue`(`status`, `submitted_at`),
    INDEX `idx_verification_requests_captain`(`captain_id`, `submitted_at`),
    INDEX `idx_verification_requests_subject`(`subject_ref`, `submitted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification_review_items` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `document_version_id` CHAR(36) NOT NULL,
    `decision` ENUM('ACCEPTED', 'NEEDS_CORRECTION') NOT NULL,
    `note` VARCHAR(500) NULL,
    `reviewer_id` CHAR(36) NOT NULL,
    `reviewed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_review_items_version`(`document_version_id`),
    UNIQUE INDEX `uq_review_items_request_version`(`request_id`, `document_version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification_review_notes` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NOT NULL,
    `visibility` ENUM('INTERNAL', 'CAPTAIN') NOT NULL,
    `body` VARCHAR(1000) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_review_notes_request`(`request_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification_status_history` (
    `id` CHAR(36) NOT NULL,
    `subject` ENUM('CAPTAIN', 'VEHICLE') NOT NULL,
    `subject_ref` CHAR(36) NOT NULL,
    `captain_id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NULL,
    `from_status` ENUM('NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED') NULL,
    `to_status` ENUM('NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED') NOT NULL,
    `actor_type` VARCHAR(16) NOT NULL,
    `actor_id` VARCHAR(64) NULL,
    `reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_verification_history_subject`(`subject_ref`, `created_at`),
    INDEX `idx_verification_history_captain`(`captain_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `captain_services` ADD CONSTRAINT `fk_captain_services_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `captain_services` ADD CONSTRAINT `fk_captain_services_service` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `captain_transport_methods` ADD CONSTRAINT `fk_captain_tm_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `captain_transport_methods` ADD CONSTRAINT `fk_captain_tm_method` FOREIGN KEY (`transport_method_id`) REFERENCES `transport_methods`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `transport_method_services` ADD CONSTRAINT `fk_tms_method` FOREIGN KEY (`transport_method_id`) REFERENCES `transport_methods`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `transport_method_services` ADD CONSTRAINT `fk_tms_service` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vehicles` ADD CONSTRAINT `fk_vehicles_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `vehicles` ADD CONSTRAINT `fk_vehicles_type` FOREIGN KEY (`vehicle_type_id`) REFERENCES `vehicle_types`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirement_policies` ADD CONSTRAINT `fk_policies_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirements` ADD CONSTRAINT `fk_requirements_policy` FOREIGN KEY (`policy_id`) REFERENCES `document_requirement_policies`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirements` ADD CONSTRAINT `fk_requirements_type` FOREIGN KEY (`document_type_id`) REFERENCES `document_types`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirements` ADD CONSTRAINT `fk_requirements_service` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirements` ADD CONSTRAINT `fk_requirements_method` FOREIGN KEY (`transport_method_id`) REFERENCES `transport_methods`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_requirements` ADD CONSTRAINT `fk_requirements_vehicle_type` FOREIGN KEY (`vehicle_type_id`) REFERENCES `vehicle_types`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `fk_documents_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `fk_documents_vehicle_captain` FOREIGN KEY (`vehicle_id`, `captain_id`) REFERENCES `vehicles`(`id`, `captain_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `fk_documents_type_subject` FOREIGN KEY (`document_type_id`, `subject`) REFERENCES `document_types`(`id`, `subject`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_versions` ADD CONSTRAINT `fk_document_versions_document` FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `document_versions` ADD CONSTRAINT `fk_document_versions_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_requests` ADD CONSTRAINT `fk_verification_requests_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_requests` ADD CONSTRAINT `fk_verification_requests_vehicle_captain` FOREIGN KEY (`vehicle_id`, `captain_id`) REFERENCES `vehicles`(`id`, `captain_id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_requests` ADD CONSTRAINT `fk_verification_requests_policy` FOREIGN KEY (`policy_id`) REFERENCES `document_requirement_policies`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_requests` ADD CONSTRAINT `fk_verification_requests_reviewer` FOREIGN KEY (`assigned_reviewer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_requests` ADD CONSTRAINT `fk_verification_requests_decider` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_review_items` ADD CONSTRAINT `fk_review_items_request` FOREIGN KEY (`request_id`) REFERENCES `verification_requests`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_review_items` ADD CONSTRAINT `fk_review_items_version` FOREIGN KEY (`document_version_id`) REFERENCES `document_versions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_review_items` ADD CONSTRAINT `fk_review_items_reviewer` FOREIGN KEY (`reviewer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_review_notes` ADD CONSTRAINT `fk_review_notes_request` FOREIGN KEY (`request_id`) REFERENCES `verification_requests`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_review_notes` ADD CONSTRAINT `fk_review_notes_author` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_status_history` ADD CONSTRAINT `fk_verification_history_captain` FOREIGN KEY (`captain_id`) REFERENCES `captain_profiles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `verification_status_history` ADD CONSTRAINT `fk_verification_history_request` FOREIGN KEY (`request_id`) REFERENCES `verification_requests`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Phase 03b closure: integrity CHECK constraints. Prisma does not model CHECK constraints, so they live only in
-- this SQL; tests/real/captains-integrity.real.test.js asserts that each exists and rejects violations.
-- Comparisons on nullable keys state IS NOT NULL explicitly (a NULL comparison would make a CHECK pass).
ALTER TABLE `vehicles` ADD CONSTRAINT `chk_vehicles_capacity` CHECK (`seats` >= 1 AND (`cargo_capacity_kg` IS NULL OR `cargo_capacity_kg` >= 0));

ALTER TABLE `documents` ADD CONSTRAINT `chk_documents_subject_ref` CHECK ((`subject` = 'CAPTAIN' AND `vehicle_id` IS NULL AND `subject_ref` = `captain_id`) OR (`subject` = 'VEHICLE' AND `vehicle_id` IS NOT NULL AND `subject_ref` = `vehicle_id`));

ALTER TABLE `document_versions` ADD CONSTRAINT `chk_document_versions_current` CHECK ((`status` = 'CURRENT' AND `current_key` IS NOT NULL AND `current_key` = `document_id`) OR (`status` = 'SUPERSEDED' AND `current_key` IS NULL));

ALTER TABLE `document_requirement_policies` ADD CONSTRAINT `chk_policies_active_key` CHECK ((`status` = 'ACTIVE' AND `active_key` IS NOT NULL AND `active_key` = `subject`) OR (`status` <> 'ACTIVE' AND `active_key` IS NULL));

ALTER TABLE `verification_requests` ADD CONSTRAINT `chk_verification_requests_subject_ref` CHECK ((`subject` = 'CAPTAIN' AND `vehicle_id` IS NULL AND `subject_ref` = `captain_id`) OR (`subject` = 'VEHICLE' AND `vehicle_id` IS NOT NULL AND `subject_ref` = `vehicle_id`));

ALTER TABLE `verification_requests` ADD CONSTRAINT `chk_verification_requests_open_key` CHECK ((`status` IN ('SUBMITTED', 'IN_REVIEW') AND `open_key` IS NOT NULL AND `open_key` = `subject_ref`) OR (`status` IN ('NEEDS_COMPLETION', 'APPROVED') AND `open_key` IS NULL));
