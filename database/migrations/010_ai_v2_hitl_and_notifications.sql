-- Migration 010: TourOS AI V2 (HITL TTL, Idempotency, Result Snapshot & Telegram Notifications)
-- SAFE & IDEMPOTENT: Can be run multiple times on MySQL 8 without errors.
-- IMPORTANT: Contains NO `USE <db_name>;` and NO hardcoded database/user names.
-- Select your dedicated matxanh.online database in phpMyAdmin before importing.

CREATE TABLE IF NOT EXISTS ai_booking_drafts (
  draft_id VARCHAR(64) PRIMARY KEY,
  action_type VARCHAR(40) NOT NULL DEFAULT 'create_booking',
  session_id VARCHAR(100) NULL,
  creator_id INT NOT NULL,
  creator_role VARCHAR(30) NOT NULL,
  tour_schedule_id INT NULL,
  vault_id VARCHAR(60) NULL,
  fields_json LONGTEXT NOT NULL,
  missing_fields_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  confirmed_booking_code VARCHAR(64) NULL,
  result_json LONGTEXT NULL,
  expires_at BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_ai_draft_booking_code (confirmed_booking_code),
  INDEX idx_ai_draft_creator (creator_id),
  INDEX idx_ai_draft_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Safely add new columns if ai_booking_drafts already existed from V1
SET @db_name = DATABASE();

SET @sql_action_type = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE ai_booking_drafts ADD COLUMN action_type VARCHAR(40) NOT NULL DEFAULT ''create_booking'' AFTER draft_id',
    'SELECT 1'
  )
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'ai_booking_drafts' AND COLUMN_NAME = 'action_type'
);
PREPARE stmt FROM @sql_action_type;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql_result_json = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE ai_booking_drafts ADD COLUMN result_json LONGTEXT NULL AFTER confirmed_booking_code',
    'SELECT 1'
  )
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'ai_booking_drafts' AND COLUMN_NAME = 'result_json'
);
PREPARE stmt FROM @sql_result_json;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql_updated_at = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE ai_booking_drafts ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at',
    'SELECT 1'
  )
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'ai_booking_drafts' AND COLUMN_NAME = 'updated_at'
);
PREPARE stmt FROM @sql_updated_at;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql_uk_code = (
  SELECT IF(
    COUNT(*) = 0,
    'ALTER TABLE ai_booking_drafts ADD UNIQUE KEY uk_ai_draft_booking_code (confirmed_booking_code)',
    'SELECT 1'
  )
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'ai_booking_drafts' AND INDEX_NAME = 'uk_ai_draft_booking_code'
);
PREPARE stmt FROM @sql_uk_code;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS ai_metrics_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(40) NOT NULL,
  role VARCHAR(30) NOT NULL,
  scope VARCHAR(20) NOT NULL,
  intent_bucket VARCHAR(40) NULL,
  cache_hit TINYINT(1) NOT NULL DEFAULT 0,
  cache_similarity DOUBLE NOT NULL DEFAULT 0,
  llm_calls_made INT NOT NULL DEFAULT 0,
  llm_calls_saved INT NOT NULL DEFAULT 0,
  api_calls_saved INT NOT NULL DEFAULT 0,
  tokens_in INT NOT NULL DEFAULT 0,
  tokens_out INT NOT NULL DEFAULT 0,
  estimated_cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
  ttft_ms INT NOT NULL DEFAULT 0,
  total_latency_ms INT NOT NULL DEFAULT 0,
  fallback_mode TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ai_metrics_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_notifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  draft_id VARCHAR(64) NULL,
  channel VARCHAR(32) NOT NULL DEFAULT 'telegram',
  recipient_alias VARCHAR(64) NOT NULL,
  mode VARCHAR(16) NOT NULL DEFAULT 'dry_run',
  status VARCHAR(32) NOT NULL,
  preview_masked TEXT NOT NULL,
  creator_id INT NULL,
  creator_role VARCHAR(32) NULL,
  error_message TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ai_notif_created (created_at),
  INDEX idx_ai_notif_draft (draft_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
