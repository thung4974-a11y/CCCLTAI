-- =============================================================================
-- Migration 009: Tạo bảng booking_bills hỗ trợ nhiều bill cọc cho mỗi khách trong đoàn
-- Hệ thống TourOS - Ngày tạo: 22/11/2026
-- LƯU Ý: KHÔNG TỰ Ý CHẠY TRÊN HOST. Hãy sao lưu (backup) database trước khi chạy.
--
-- Mục đích:
--   1. Cho phép mỗi khách trong đoàn đính kèm tối đa 10 hóa đơn/chứng từ cọc (ảnh hoặc PDF).
--   2. Hỗ trợ soft-delete (xóa mềm qua removed_at & removed_by), lưu vết kiểm toán và giữ file trên đĩa.
--   3. Tự động chuyển toàn bộ chứng từ cọc hiện có từ cột bookings.deposit_proof_url
--      sang bảng booking_bills làm bill số 1, đảm bảo không mất mát dữ liệu cũ.
--   4. Cột bookings.deposit_proof_url vẫn được giữ lại để tương thích ngược 100%.
-- =============================================================================

-- Bước 1: Tạo bảng booking_bills nếu chưa tồn tại
CREATE TABLE IF NOT EXISTS `booking_bills` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `booking_id` INT NOT NULL,
  `file_path` VARCHAR(255) NOT NULL,
  `original_name` VARCHAR(255) NULL,
  `mime_type` VARCHAR(100) NULL,
  `size` INT UNSIGNED NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `uploaded_by` INT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `removed_at` TIMESTAMP NULL DEFAULT NULL,
  `removed_by` INT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_booking_bills_booking_active` (`booking_id`, `removed_at`),
  INDEX `idx_booking_bills_uploaded_by` (`uploaded_by`),
  INDEX `idx_booking_bills_removed_by` (`removed_by`),
  CONSTRAINT `fk_booking_bills_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_booking_bills_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_booking_bills_remover` FOREIGN KEY (`removed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bước 2: Chuyển dữ liệu cũ từ bookings.deposit_proof_url sang booking_bills (làm bill số 1)
INSERT INTO `booking_bills` (`booking_id`, `file_path`, `original_name`, `sort_order`, `uploaded_by`, `created_at`)
SELECT
  b.id AS booking_id,
  TRIM(b.deposit_proof_url) AS file_path,
  SUBSTRING_INDEX(TRIM(b.deposit_proof_url), '/', -1) AS original_name,
  0 AS sort_order,
  b.creator_id AS uploaded_by,
  COALESCE(b.created_at, NOW()) AS created_at
FROM `bookings` b
LEFT JOIN `booking_bills` bb ON bb.booking_id = b.id AND bb.removed_at IS NULL
WHERE b.deposit_proof_url IS NOT NULL
  AND TRIM(b.deposit_proof_url) != ''
  AND b.deposit_proof_url NOT IN ('Chuyển khoản cọc', 'Chuyển khoản cọc 50%')
  AND bb.id IS NULL;

-- Bước 3: Kiểm tra số lượng bản ghi đã tạo
SELECT COUNT(*) AS total_migrated_bills FROM `booking_bills`;

-- =============================================================================
-- ROLLBACK SCRIPT (Chỉ chạy khi muốn hoàn tác về trạng thái trước migration):
-- Cột bookings.deposit_proof_url vẫn được giữ nguyên nên khi rollback dữ liệu gốc
-- của booking không bị ảnh hưởng.
-- =============================================================================
/*
DROP TABLE IF EXISTS `booking_bills`;
*/
