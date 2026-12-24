# Phase 03b Migration: Captains, Vehicles, Documents, Verification (APPLIED to development)

**Status: APPLIED to `khodny_maak_dev` on 2026-12-23** as `prisma/migrations/20261223160704_captains_verification` (local development only, never production), after the Phase 04 closure review.

Artifacts:
- The models in `backend/prisma/schema.prisma`.
- The reviewed SQL, `backend/prisma/proposals/003_captains_verification.sql`.

The applied migration file is **byte-identical** to the proposal, which has two parts:
- **Generated:** produced by Prisma (`migrate dev --create-only`), identical to `migrate diff --from-migrations`.
- **Appended:** a CHECK block, because Prisma cannot generate CHECK constraints.

Content:
- **Adds:** 13 tables, 31 foreign keys and 6 CHECK constraints.
- **Never:** no DROP, and no ALTER of existing tables. Back-relation fields on `users`, `captain_profiles`, `services`, `transport_methods` and `vehicle_types` are Prisma-only.

## Closure review (Phase 04, before applying)
These defects were confirmed and fixed in the proposal **before** it was applied. Application code already enforced every rule; the database did not.

| Finding | Fix (database level) | Regression test |
|---|---|---|
| A document or verification request could reference another captain's vehicle (single-column FK) | `uq_vehicles_id_captain` + composite FKs `fk_documents_vehicle_captain`, `fk_verification_requests_vehicle_captain` (vehicle_id, captain_id) → vehicles(id, captain_id) | `tests/real/captains-integrity.real.test.js` |
| A document's type could belong to the other subject | `uq_document_types_id_subject` + composite FK `fk_documents_type_subject` (document_type_id, subject) | same |
| `subject` / `vehicle_id` / `subject_ref` could disagree | CHECK `chk_documents_subject_ref`, `chk_verification_requests_subject_ref` | same |
| `open_key`, `current_key`, `active_key` could disagree with status | CHECK `chk_verification_requests_open_key`, `chk_document_versions_current`, `chk_policies_active_key` (with explicit `IS NOT NULL`: a NULL comparison would make a CHECK pass; this was caught by the new test) | same |
| Vehicle seats or cargo could be 0 or negative at the database level | CHECK `chk_vehicles_capacity` | same |

Re-verified without change:
- current document version uniqueness;
- active policy uniqueness, and immutable policy versions (no update endpoint);
- request concurrency and stale-review protection (READ COMMITTED, version tokens);
- reviewer permissions and self-review prevention;
- encryption, access authorization and upload compensation;
- eligibility for expired documents and inactive entities;
- Valkey timeout behaviour. Rate limiters fail closed (503) on store timeouts; the timeout stays configurable through `VALKEY_COMMAND_TIMEOUT_MS`, and nothing was weakened.

## Execution record (development, 2026-12-23)
1. Full real-service suite on the test database with the hardened SQL: 104/104 passed.
2. `npx prisma migrate dev --create-only --name captains_verification`: the generated SQL matched the proposal's generated part exactly. The CHECK block was then appended, making the file equal to the proposal byte for byte. It has 13 CREATE TABLE, 31 FK and 6 CHECK statements, nothing destructive, and touches no existing table.
3. `npx prisma migrate deploy` applied `20261223160704_captains_verification`.
4. `node prisma/seed.js` was run twice:
   - both runs reported 36 permissions, 6 roles, 2 document types, 0 links added and 0 removed;
   - no requirement policies or compatibility rows were seeded (DEC-12, B8, B12, 20).
5. Verification:
   - `migrate status` reports 3 migrations, up to date;
   - drift is empty in both directions (dev vs migrations, dev vs schema);
   - the database holds 36 tables, 127 indexes, 35 non-PK unique keys and 46 FKs (all RESTRICT), and the 6 CHECKs are present;
   - 0 users and 0 admin accounts.

## Applying elsewhere (after approval)
```powershell
Set-Location "$repo\backend"
npx prisma migrate deploy        # the migration file is committed with the code; never `migrate reset`
node prisma/seed.js              # adds NATIONAL_ID and PASSPORT document types (no requirements)
```

## Table inventory
| Table | Purpose | Key constraints | Deletion policy |
|---|---|---|---|
| `captain_services` | services a captain offers | uq (captain_id, service_id); FKs captain_profiles, services | status REMOVED, no delete |
| `captain_transport_methods` | travel modes of a captain | uq (captain_id, transport_method_id) | status REMOVED |
| `transport_method_services` | compatibility matrix (ERD V2; DEC-20) | uq (transport_method_id, service_id); **no seeds** | is_active |
| `vehicles` | captain-owned vehicles (FR-AUTH-009) | uq (captain_id, plate_normalized); idx plate, (captain_id,status), verification | status ARCHIVED, no delete |
| `document_types` | catalogue + slots | uq code | is_active |
| `document_requirement_policies` | versioned requirement sets per subject | uq (subject, version); uq active_key (one ACTIVE per subject) | DRAFT/ACTIVE/RETIRED, never edited after creation |
| `document_requirements` | policy lines (group alternatives, required/optional, expiry, scope) | FKs policy, type, service?, transport_method?, vehicle_type? | belongs to an immutable policy |
| `documents` | slot per subject (captain or vehicle) | uq (subject_ref, document_type_id, slot) (NULL-safe via subject_ref) | never deleted |
| `document_versions` | immutable encrypted files | uq storage_key; uq current_key (one CURRENT per document); uq (document_id, version_no) | never deleted (no retention job) |
| `verification_requests` | submissions per captain/vehicle | uq open_key (one open per subject); idx queue (status, submitted_at) | closed requests kept |
| `verification_review_items` | decision per exact version | uq (request_id, document_version_id) | kept |
| `verification_review_notes` | INTERNAL / CAPTAIN notes | idx (request_id, created_at) | kept |
| `verification_status_history` | append-only status history | idx (subject_ref, created_at), (captain_id, created_at) | append-only |
All foreign keys: `ON DELETE RESTRICT ON UPDATE RESTRICT`. UUIDv7 `CHAR(36)` keys, `DATETIME(3)` UTC, `DATE` for document expiry.

## Relationships
```
captain_profiles 1 ─ * captain_services * ─ 1 services
captain_profiles 1 ─ * captain_transport_methods * ─ 1 transport_methods
transport_methods * ─ * services (transport_method_services)
captain_profiles 1 ─ * vehicles * ─ 1 vehicle_types
captain_profiles 1 ─ * documents (optional (vehicle_id, captain_id) -> vehicles(id, captain_id)) * ─ 1 document_types via (document_type_id, subject) ; documents 1 ─ * document_versions
document_requirement_policies 1 ─ * document_requirements -> document_types, services?, transport_methods?, vehicle_types?
captain_profiles 1 ─ * verification_requests (optional (vehicle_id, captain_id) -> vehicles(id, captain_id), policy_id) 1 ─ * verification_review_items -> document_versions
verification_requests 1 ─ * verification_review_notes ; captain_profiles 1 ─ * verification_status_history (request_id optional)
users <- created_by / uploaded_by / assigned_reviewer / decided_by / reviewer / author (FKs)
```

## State machines
- captain and vehicle `verification_status`: NEW -> UNDER_REVIEW -> VERIFIED | NEEDS_COMPLETION -> UNDER_REVIEW ... (VERIFIED is terminal until DEC-B15)
- `verification_requests.status`: SUBMITTED -> IN_REVIEW -> APPROVED | NEEDS_COMPLETION
- `document_versions.status`: CURRENT -> SUPERSEDED; `review_status`: PENDING -> ACCEPTED | NEEDS_CORRECTION; `scan_status`: NOT_SCANNED (scanner not implemented)
- policies: DRAFT -> ACTIVE -> RETIRED; vehicles: ACTIVE -> ARCHIVED; selections: ACTIVE <-> REMOVED

## Differences from ERD V2 (to confirm)
1. `identity_documents` (bound to one verification request) replaced by `documents` + immutable `document_versions` (owned by the captain/vehicle, reused across requests, version history, encryption metadata, hash, expiry, review and scan status).
2. `verification_reviews` replaced by per-version `verification_review_items`, separate notes, and an explicit status history.
3. New: configurable `document_types` / `document_requirement_policies` / `document_requirements` (DEC-12/B8/B12 stay configuration).
4. `verification_requests` gains subject (CAPTAIN/VEHICLE), `open_key`, policy snapshot, optimistic `version`, reviewer/decider.
5. `vehicles` gains `plate_normalized`, `verification_status`, `version`; `seats` unsigned smallint; plate unique per captain only (DEC-B14).
6. `captain_transport_methods` added (FR-TRV-001..004: a captain's travel modes); `transport_method_services` kept from ERD V2 without data (DEC-20).

## Open points
DEC-12 / DEC-B8 / DEC-B12 (which documents are mandatory, review rules), DEC-20 (compatibility), DEC-B14 (global plate uniqueness), DEC-B15 (re-verification / revocation of VERIFIED, changes to verified vehicles or documents, document expiry handling for verified captains), DEC-B16 (malware scanning provider), DEC-B13 (retention of documents and verification records: nothing is deleted).

## Complete SQL (applied; identical to `backend/prisma/proposals/003_captains_verification.sql`)
```sql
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
```
