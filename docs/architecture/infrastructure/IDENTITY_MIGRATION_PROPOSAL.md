# Identity, Access-Control, Master-Data and Audit Migration (Phase 03) — APPLIED to development (Phase 03b)

**Execution record (Phase 03b):** after the Phase 03b security review (fix: composite FK `fk_cities_governorate_country` (governorate_id, country_id) -> governorates(id, country_id) plus `uq_governorates_id_country`, so a city's governorate must belong to the city's country at the database level), `prisma migrate dev --create-only --name identity_access` produced `prisma/migrations/20261223135623_identity_access/migration.sql`, **identical** to the regenerated proposal (20 CREATE TABLE, 15 FKs, no DROP/DELETE/TRUNCATE, no reference to the infrastructure tables). Applied to `khodny_maak_dev` with `migrate deploy`; status up to date; zero drift (DB vs migrations, DB vs schema); 23 application tables, 67 indexes, 20 unique keys, 15 FKs (all RESTRICT). Seeded (idempotent: second run added nothing). **No users or admin accounts exist on development.** Bootstrap the first admin manually with `scripts/create-admin.mjs` (below). The original proposal text follows; its SQL block shows the pre-fix version, the authoritative SQL is the migration file.

**Status: proposal. Applied only to the disposable test database (`khodny_maak_test`) by the real-test harness. NOT applied to `khodny_maak_dev`, NOT to production.**
Artifacts: models in `backend/prisma/schema.prisma` (block after the infrastructure models) and the SQL Prisma generates for them in `backend/prisma/proposals/002_identity_access.sql` (`prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`). The SQL only **adds** 20 tables and their foreign keys; it does not touch the three applied infrastructure tables.
Verification: applied to the test database together with the official infrastructure migration, `prisma migrate diff --from-config-datasource --to-schema` reports no difference other than the harness-only `test_fixture_items` table (automated real test).

## Approval gate and how to apply after approval
Approve this document (tables, relationships, deletion policy, open points below). Then, against development only:
```powershell
Set-Location "$repo\backend"
npx prisma migrate dev --create-only --name identity_access   # inspect: must equal prisma/proposals/002_identity_access.sql
npx prisma migrate deploy                                      # applies without any reset capability
npx prisma db seed                                             # roles, permissions, services, transport methods (idempotent)
$env:ADMIN_BOOTSTRAP_PASSWORD = '<strong password>'; node scripts/create-admin.mjs --email <ops email> --name "<name>" --role SUPER_ADMIN; Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD
```
Until then, endpoints that need these tables answer `503 SCHEMA_NOT_MIGRATED` on the development database (verified live).

## Conventions
UUIDv7 `CHAR(36)` primary keys (composite PKs for pure link tables); `DATETIME(3)` in UTC (connection session forced to `+00:00`); InnoDB `utf8mb4_unicode_ci`; **no hard deletes of identity rows**: every foreign key is `ON DELETE RESTRICT ON UPDATE RESTRICT`; lifecycle via status/`revoked_at` columns; ENUM state columns (adding a state requires a migration, intentionally).

## Table inventory
| Table | Purpose | Key constraints |
|---|---|---|
| `users` | one identity per person (R-02) | PK; `uq_users_phone (phone_e164)` nullable unique (admins without phone); `idx_users_status (status, created_at)` |
| `customer_profiles` | FR-AUTH-004 | `uq_customer_profiles_user (user_id)` 1:1; FK users; email optional, not unique (DEC-17) |
| `captain_profiles` | FR-AUTH-006 personal data; FR-AUTH-008 status | `uq_captain_profiles_user` 1:1; FK users; `idx_captain_profiles_verification` |
| `admin_profiles` | admin credentials (DEC-18 proposed) | `uq_admin_profiles_user` 1:1; `uq_admin_profiles_email`; Argon2id hash, failure counter, lock |
| `user_devices` | device registration (NFR-SEC-02) | FK users; `uq_user_devices_key (user_id, app_type, device_key)`; revoked, never deleted |
| `user_sessions` | device-bound sessions | FK users, FK user_devices (nullable for admin web); `idx_user_sessions_user (user_id, revoked_at, expires_at)`, `idx_user_sessions_device` |
| `refresh_tokens` | rotation family per session | FK user_sessions; `uq_refresh_tokens_hash (token_hash)`; `idx_refresh_tokens_session (session_id, status)`; `replaced_by_id` chain |
| `otp_challenges` | login OTP (FR-AUTH-002) | no FK (exists before any account); `idx_otp_phone_created (phone_e164, purpose, created_at)`, `idx_otp_status_expires` |
| `roles` / `permissions` | RBAC catalogue | `uq_roles_code`, `uq_permissions_code` |
| `role_permissions` | role N:M permission | PK (role_id, permission_id); FKs; `idx_role_permissions_permission` |
| `user_roles` | user N:M role | PK (user_id, role_id); FK users (holder), FK roles, FK users (`assigned_by`, nullable); indexes on role and assigner |
| `countries` | master data | `uq_countries_iso (iso_code)` |
| `governorates` | master data | FK countries; `uq_governorates_code (country_id, code)`, `uq_governorates_name (country_id, name_ar)` |
| `cities` | master data | FK countries, FK governorates (nullable); `uq_cities_code (country_id, code)`; `idx_cities_governorate`, `idx_cities_name` |
| `services` | exactly 3 approved services | `uq_services_code` |
| `transport_methods` | master data | `uq_transport_methods_code`; `requires_vehicle` |
| `shipment_categories` | master data | `uq_shipment_categories_code`; no restricted flag (DEC-13) |
| `vehicle_types` | master data (used by Phase 03b vehicles) | `uq_vehicle_types_code` |
| `audit_logs` | append-only audit | opaque `actor_id` / `resource_id` (no FK: must survive and record anonymous/system actors); indexes by resource, actor, action, created_at |

## Relationships and cardinalities
```
users 1 ─ 0..1 customer_profiles      users 1 ─ 0..1 captain_profiles      users 1 ─ 0..1 admin_profiles
users 1 ─ * user_devices 1 ─ * user_sessions 1 ─ * refresh_tokens          users 1 ─ * user_sessions
users * ─ * roles (user_roles, assigned_by -> users)    roles * ─ * permissions (role_permissions)
countries 1 ─ * governorates 1 ─ * cities ; countries 1 ─ * cities (governorate optional, same country enforced in service)
otp_challenges, services, transport_methods, shipment_categories, vehicle_types, audit_logs: no FKs
```

## Lifecycle states
`users.status ACTIVE | SUSPENDED | DEACTIVATED` · `captain_profiles.verification_status NEW | UNDER_REVIEW | NEEDS_COMPLETION | VERIFIED` (only NEW used; transitions DEC-12, Phase 03b) · `otp_challenges.status PENDING | VERIFIED | LOCKED | SUPERSEDED | DELIVERY_FAILED` (+ `consumed_at`; expiry computed from `expires_at`) · `refresh_tokens.status ACTIVE | ROTATED | REVOKED` · sessions/devices via `revoked_at` + `revoke_reason` · master data via `is_active`.

## Decisions taken in this proposal (please confirm)
1. Customer email lives on `customer_profiles` (optional, not unique) and admin email on `admin_profiles` (unique, login identifier) instead of ERD V2 `users.email`; a person's mobile identity stays the phone.
2. `users.phone_e164` is nullable to allow admin-only accounts.
3. `user_devices.push_token` (ERD V2) is deferred to the notifications phase (FCM not implemented).
4. `otp_challenges.user_id` (ERD V2) is dropped: challenges are keyed by phone and exist before an account.
5. `refresh_tokens` table added (ERD V2 stored one `token_hash` on the session): needed for rotation and reuse detection.
6. Master data gets stable `code` columns on governorates/cities and `is_active` everywhere; `services.name_en`, `sort_order` added.
7. Not included: `customer_addresses`, `locations`, `transport_method_services` (DEC-20), `discovery_banners`, terms tables (content pending), captain services/vehicles/verification (Phase 03b), retention jobs (DEC-B13).

## Open points (not resolved by this schema)
DEC-06 OTP parameters and SMS provider · DEC-12 captain verification rules · DEC-13 restricted categories · DEC-17 customer email mandatory? · DEC-18 admin console scope and role set · DEC-20 transport/service compatibility · DEC-B13 retention of audit logs, OTP challenges, sessions and refresh tokens (nothing is pruned).

## Complete SQL (`backend/prisma/proposals/002_identity_access.sql`)
```sql
-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `phone_e164` VARCHAR(16) NULL,
    `status` ENUM('ACTIVE', 'SUSPENDED', 'DEACTIVATED') NOT NULL DEFAULT 'ACTIVE',
    `status_changed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_users_phone`(`phone_e164`),
    INDEX `idx_users_status`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_profiles` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `email` VARCHAR(254) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_customer_profiles_user`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `captain_profiles` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `verification_status` ENUM('NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED') NOT NULL DEFAULT 'NEW',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_captain_profiles_user`(`user_id`),
    INDEX `idx_captain_profiles_verification`(`verification_status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `admin_profiles` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `display_name` VARCHAR(160) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `password_changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `failed_login_count` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_admin_profiles_user`(`user_id`),
    UNIQUE INDEX `uq_admin_profiles_email`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_devices` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `app_type` ENUM('CUSTOMER', 'CAPTAIN', 'ADMIN') NOT NULL,
    `platform` ENUM('IOS', 'ANDROID', 'WEB') NOT NULL,
    `device_key` VARCHAR(128) NOT NULL,
    `label` VARCHAR(80) NULL,
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_user_devices_key`(`user_id`, `app_type`, `device_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_sessions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `device_id` CHAR(36) NULL,
    `app_type` ENUM('CUSTOMER', 'CAPTAIN', 'ADMIN') NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `last_used_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revoked_at` DATETIME(3) NULL,
    `revoke_reason` VARCHAR(40) NULL,
    `ip_hash` CHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_user_sessions_user`(`user_id`, `revoked_at`, `expires_at`),
    INDEX `idx_user_sessions_device`(`device_id`, `revoked_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_tokens` (
    `id` CHAR(36) NOT NULL,
    `session_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `status` ENUM('ACTIVE', 'ROTATED', 'REVOKED') NOT NULL DEFAULT 'ACTIVE',
    `expires_at` DATETIME(3) NOT NULL,
    `rotated_at` DATETIME(3) NULL,
    `replaced_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_refresh_tokens_hash`(`token_hash`),
    INDEX `idx_refresh_tokens_session`(`session_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `otp_challenges` (
    `id` CHAR(36) NOT NULL,
    `phone_e164` VARCHAR(16) NOT NULL,
    `purpose` ENUM('LOGIN') NOT NULL DEFAULT 'LOGIN',
    `app_type` ENUM('CUSTOMER', 'CAPTAIN', 'ADMIN') NOT NULL,
    `code_hash` CHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'VERIFIED', 'LOCKED', 'SUPERSEDED', 'DELIVERY_FAILED') NOT NULL DEFAULT 'PENDING',
    `attempt_count` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `max_attempts` SMALLINT UNSIGNED NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `verified_at` DATETIME(3) NULL,
    `consumed_at` DATETIME(3) NULL,
    `request_ip_hash` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_otp_phone_created`(`phone_e164`, `purpose`, `created_at`),
    INDEX `idx_otp_status_expires`(`status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roles` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `description` VARCHAR(255) NULL,
    `is_system` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_roles_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `permissions` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(100) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_permissions_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_permissions` (
    `role_id` CHAR(36) NOT NULL,
    `permission_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_role_permissions_permission`(`permission_id`),
    PRIMARY KEY (`role_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_roles` (
    `user_id` CHAR(36) NOT NULL,
    `role_id` CHAR(36) NOT NULL,
    `assigned_by` CHAR(36) NULL,
    `assigned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_user_roles_role`(`role_id`),
    INDEX `idx_user_roles_assigner`(`assigned_by`),
    PRIMARY KEY (`user_id`, `role_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `countries` (
    `id` CHAR(36) NOT NULL,
    `iso_code` CHAR(2) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `dial_code` VARCHAR(6) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_countries_iso`(`iso_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `governorates` (
    `id` CHAR(36) NOT NULL,
    `country_id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_governorates_code`(`country_id`, `code`),
    UNIQUE INDEX `uq_governorates_name`(`country_id`, `name_ar`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cities` (
    `id` CHAR(36) NOT NULL,
    `country_id` CHAR(36) NOT NULL,
    `governorate_id` CHAR(36) NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(120) NOT NULL,
    `name_en` VARCHAR(120) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_cities_governorate`(`governorate_id`),
    INDEX `idx_cities_name`(`country_id`, `name_ar`),
    UNIQUE INDEX `uq_cities_code`(`country_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `services` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` SMALLINT NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_services_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transport_methods` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NOT NULL,
    `requires_vehicle` BOOLEAN NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_transport_methods_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shipment_categories` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_shipment_categories_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicle_types` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name_ar` VARCHAR(100) NOT NULL,
    `name_en` VARCHAR(100) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_vehicle_types_code`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `actor_type` ENUM('USER', 'ADMIN', 'SYSTEM', 'ANONYMOUS') NOT NULL,
    `actor_id` VARCHAR(64) NULL,
    `action` VARCHAR(120) NOT NULL,
    `resource_type` VARCHAR(80) NOT NULL,
    `resource_id` VARCHAR(64) NULL,
    `outcome` ENUM('SUCCESS', 'FAILURE', 'DENIED') NOT NULL,
    `correlation_id` VARCHAR(64) NULL,
    `ip_hash` CHAR(64) NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_audit_resource`(`resource_type`, `resource_id`, `created_at`),
    INDEX `idx_audit_actor`(`actor_id`, `created_at`),
    INDEX `idx_audit_action`(`action`, `created_at`),
    INDEX `idx_audit_created`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `customer_profiles` ADD CONSTRAINT `fk_customer_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `captain_profiles` ADD CONSTRAINT `fk_captain_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `admin_profiles` ADD CONSTRAINT `fk_admin_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_devices` ADD CONSTRAINT `fk_user_devices_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_sessions` ADD CONSTRAINT `fk_user_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_sessions` ADD CONSTRAINT `fk_user_sessions_device` FOREIGN KEY (`device_id`) REFERENCES `user_devices`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `fk_refresh_tokens_session` FOREIGN KEY (`session_id`) REFERENCES `user_sessions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `fk_role_permissions_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `fk_role_permissions_permission` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_roles` ADD CONSTRAINT `fk_user_roles_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_roles` ADD CONSTRAINT `fk_user_roles_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_roles` ADD CONSTRAINT `fk_user_roles_assigner` FOREIGN KEY (`assigned_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `governorates` ADD CONSTRAINT `fk_governorates_country` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `cities` ADD CONSTRAINT `fk_cities_country` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `cities` ADD CONSTRAINT `fk_cities_governorate` FOREIGN KEY (`governorate_id`) REFERENCES `governorates`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
```
