-- CreateTable
CREATE TABLE `outbox_events` (
    `id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(100) NOT NULL,
    `event_version` SMALLINT NOT NULL,
    `aggregate_type` VARCHAR(80) NOT NULL,
    `aggregate_id` VARCHAR(64) NOT NULL,
    `correlation_id` VARCHAR(64) NULL,
    `causation_id` VARCHAR(64) NULL,
    `payload` JSON NOT NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'PUBLISHING', 'PUBLISHED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `attempt_count` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `available_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `claimed_by` VARCHAR(80) NULL,
    `claim_token` CHAR(36) NULL,
    `claimed_at` DATETIME(3) NULL,
    `lease_expires_at` DATETIME(3) NULL,
    `published_at` DATETIME(3) NULL,
    `last_error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_outbox_claim`(`status`, `available_at`, `created_at`),
    INDEX `idx_outbox_lease`(`status`, `lease_expires_at`),
    INDEX `idx_outbox_aggregate`(`aggregate_type`, `aggregate_id`, `created_at`),
    INDEX `idx_outbox_published_at`(`published_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `processed_events` (
    `id` CHAR(36) NOT NULL,
    `event_id` CHAR(36) NOT NULL,
    `consumer` VARCHAR(100) NOT NULL,
    `processed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_processed_events_processed_at`(`processed_at`),
    UNIQUE INDEX `uq_processed_event_consumer`(`event_id`, `consumer`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `idempotency_keys` (
    `id` CHAR(36) NOT NULL,
    `actor_id` VARCHAR(64) NOT NULL,
    `operation` VARCHAR(100) NOT NULL,
    `request_key` VARCHAR(160) NOT NULL,
    `request_fingerprint` CHAR(64) NOT NULL,
    `status` ENUM('IN_PROGRESS', 'COMPLETED') NOT NULL DEFAULT 'IN_PROGRESS',
    `lock_token` CHAR(36) NULL,
    `locked_until` DATETIME(3) NULL,
    `attempt_count` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    `response_status` SMALLINT NULL,
    `response_body` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `idx_idempotency_lock`(`status`, `locked_until`),
    INDEX `idx_idempotency_expires`(`expires_at`),
    UNIQUE INDEX `uq_idempotency_scope`(`actor_id`, `operation`, `request_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

