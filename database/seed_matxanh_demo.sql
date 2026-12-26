-- =============================================================================
-- TourOS Demo Seed cho matxanh.online (100% Dữ liệu ẩn danh)
-- Tương thích: MySQL 8.0+ và MariaDB 10.x+ (không dùng ADD COLUMN IF NOT EXISTS)
--
-- HƯỚNG DẪN SỬ DỤNG:
--   1. Tạo database RIÊNG và user MySQL RIÊNG cho matxanh.online trên cPanel.
--   2. Import file database/schema.sql vào database đó trước.
--   3. Chọn đúng database riêng của matxanh.online rồi import file này.
--   4. Tuyệt đối KHÔNG chạy file này lên database của trang thật.
--
-- Mật khẩu tài khoản demo: KHÔNG đặt cứng mật khẩu mặc định.
-- Trước khi import, sinh bcrypt hash từ biến môi trường DEMO_PASSWORD bằng:
--   DEMO_PASSWORD="MatKhauManhCuaBan!" node backend/scripts/seed-matxanh-demo.js --hash-password
-- rồi thay thế placeholder bên dưới (hoặc chạy script seed CLI để tự động thay).
-- =============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- =============================================================================
-- PHẦN A: ĐỒNG BỘ CÁC CỘT & BẢNG MỞ RỘNG (Dynamic SQL, an toàn chạy lại)
-- =============================================================================

-- A1. Mở rộng ENUM users.role thêm 'operations'
ALTER TABLE users
  MODIFY COLUMN role ENUM('founder', 'lead_sale', 'lead_hdv', 'nv_sale', 'nv_hdv', 'operations') NOT NULL;

-- A2. Mở rộng bảng tours
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours' AND COLUMN_NAME = 'cover_image') = 0,
  'ALTER TABLE tours ADD COLUMN cover_image VARCHAR(500) NULL AFTER icon',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours' AND COLUMN_NAME = 'base_price') = 0,
  'ALTER TABLE tours ADD COLUMN base_price BIGINT NOT NULL DEFAULT 0 AFTER cover_image',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours' AND COLUMN_NAME = 'combo_price') = 0,
  'ALTER TABLE tours ADD COLUMN combo_price BIGINT NOT NULL DEFAULT 0 AFTER base_price',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours' AND COLUMN_NAME = 'medal_price') = 0,
  'ALTER TABLE tours ADD COLUMN medal_price BIGINT NOT NULL DEFAULT 0 AFTER combo_price',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours' AND COLUMN_NAME = 'max_pax') = 0,
  'ALTER TABLE tours ADD COLUMN max_pax INT NOT NULL DEFAULT 20 AFTER medal_price',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- A3. Mở rộng bảng tour_schedules
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'combo_price') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN combo_price BIGINT NOT NULL DEFAULT 0 AFTER base_price',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'medal_price') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN medal_price BIGINT NOT NULL DEFAULT 0 AFTER combo_price',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'car_slots') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN car_slots INT NOT NULL DEFAULT 16 AFTER max_pax',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'car_type') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN car_type VARCHAR(40) NULL DEFAULT ''16 chỗ'' AFTER car_slots',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'booked_car_pax') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN booked_car_pax INT NOT NULL DEFAULT 0 AFTER booked_pax',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_food') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_food BIGINT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_equipment') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_equipment BIGINT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_medal') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_medal BIGINT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_insurance') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_insurance BIGINT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_transport') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_transport BIGINT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'cost_guide_custom') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN cost_guide_custom BIGINT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules' AND COLUMN_NAME = 'costs_saved_at') = 0,
  'ALTER TABLE tour_schedules ADD COLUMN costs_saved_at DATETIME NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- A4. Mở rộng bảng bookings
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings' AND COLUMN_NAME = 'note') = 0,
  'ALTER TABLE bookings ADD COLUMN note TEXT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

ALTER TABLE bookings
  MODIFY COLUMN status ENUM('unpaid', 'pending', 'deposited', 'paid', 'completed', 'cancelled', 'forfeited')
  DEFAULT 'unpaid';

-- A5. Bảng booking_bills (đa chứng từ cọc)
CREATE TABLE IF NOT EXISTS booking_bills (
  id INT NOT NULL AUTO_INCREMENT,
  booking_id INT NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NULL,
  mime_type VARCHAR(100) NULL,
  size INT UNSIGNED NULL,
  sort_order INT NOT NULL DEFAULT 0,
  uploaded_by INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  removed_at TIMESTAMP NULL DEFAULT NULL,
  removed_by INT NULL,
  PRIMARY KEY (id),
  INDEX idx_booking_bills_booking_active (booking_id, removed_at),
  INDEX idx_booking_bills_uploaded_by (uploaded_by),
  INDEX idx_booking_bills_removed_by (removed_by),
  CONSTRAINT fk_booking_bills_booking FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE CASCADE,
  CONSTRAINT fk_booking_bills_uploader FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_booking_bills_remover FOREIGN KEY (removed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A6. Hai bảng phụ của hệ thống AI (chỉ tạo trong DB riêng của matxanh.online)
CREATE TABLE IF NOT EXISTS ai_booking_drafts (
  draft_id VARCHAR(40) PRIMARY KEY,
  session_id VARCHAR(100),
  creator_id INT NOT NULL,
  creator_role VARCHAR(30) NOT NULL,
  tour_schedule_id INT,
  vault_id VARCHAR(60),
  fields_json LONGTEXT NOT NULL,
  missing_fields_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'pending',
  confirmed_booking_code VARCHAR(40) NULL,
  expires_at BIGINT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_metrics_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(40) NOT NULL,
  role VARCHAR(30) NOT NULL,
  scope VARCHAR(20) NOT NULL,
  intent_bucket VARCHAR(40),
  cache_hit TINYINT(1) DEFAULT 0,
  cache_similarity DOUBLE DEFAULT 0,
  llm_calls_made INT DEFAULT 0,
  llm_calls_saved INT DEFAULT 0,
  api_calls_saved INT DEFAULT 0,
  tokens_in INT DEFAULT 0,
  tokens_out INT DEFAULT 0,
  estimated_cost_usd DECIMAL(10,6) DEFAULT 0,
  ttft_ms INT DEFAULT 0,
  total_latency_ms INT DEFAULT 0,
  fallback_mode TINYINT(1) DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- PHẦN B: NẠP DỮ LIỆU 100% ẨN DANH (Mật khẩu lấy từ biến DEMO_PASSWORD lúc cài)
-- =============================================================================

-- Mốc ngày động để lịch cuối tuần luôn là sắp tới tại thời điểm import
SET @next_sat = DATE_ADD(CURDATE(), INTERVAL ((7 - DAYOFWEEK(CURDATE())) % 7) DAY);
SET @next_sun = DATE_ADD(@next_sat, INTERVAL 1 DAY);
SET @prev_month = DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 15 DAY);
SET @next_month = DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 1 MONTH);
SET @this_month_d05 = CONCAT(DATE_FORMAT(CURDATE(), '%Y-%m'), '-05 09:00:00');
SET @this_month_d10 = CONCAT(DATE_FORMAT(CURDATE(), '%Y-%m'), '-10 10:30:00');

-- 1. USERS (10 tài khoản ẩn danh đủ 6 vai trò; mật khẩu lấy từ biến DEMO_PASSWORD lúc cài)
SET @demo_password_hash = '__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__';
INSERT INTO users (id, full_name, email, phone, password_hash, role, level, department, status, avatar_initials, avatar_color, joined_date, kpi_target, citizen_id, citizen_id_masked) VALUES
(1,  'Founder Demo',               'founder@demo.touros.local',    '0900111001', @demo_password_hash, 'founder',    'Founder',        'Ban Điều Hành',  'active', 'FD', 'green',  '2024-01-01', 100, 'ENC:AES:001099000001', '********0001'),
(2,  'Vận Hành Demo',              'ops@demo.touros.local',        '0900111002', @demo_password_hash, 'operations', 'Vận hành',       'Ban Vận Hành',   'active', 'VH', 'blue',   '2024-03-01', 100, 'ENC:AES:001099000002', '********0002'),
(3,  'Leader Sale Bắc (Demo)',     'leadsale.a@demo.touros.local', '0900111003', @demo_password_hash, 'lead_sale',  'Sale Leader 1',  'Ban Kinh Doanh', 'active', 'LA', 'green',  '2024-02-01', 100, 'ENC:AES:001099000003', '********0003'),
(4,  'Leader Sale Mở Rộng (Demo)', 'leadsale.b@demo.touros.local', '0900111004', @demo_password_hash, 'lead_sale',  'Sale Leader 2',  'Ban Kinh Doanh', 'active', 'LB', 'purple', '2024-02-15', 100, 'ENC:AES:001099000004', '********0004'),
(5,  'Leader HDV Demo',            'leadhdv@demo.touros.local',    '0900111005', @demo_password_hash, 'lead_hdv',   'Leader HDV',     'Ban Hướng Dẫn',  'active', 'LH', 'teal',   '2024-01-15', 100, 'ENC:AES:001099000005', '********0005'),
(6,  'Nguyễn Sale Ba (Demo)',      'sale3@demo.touros.local',      '0900111006', @demo_password_hash, 'nv_sale',    'Sale 3',         'Ban Kinh Doanh', 'active', 'S3', 'amber',  '2025-01-10', 100, 'ENC:AES:001099000006', '********0006'),
(7,  'Trần Sale Một (Demo)',       'sale1@demo.touros.local',      '0900111007', @demo_password_hash, 'nv_sale',    'Sale 1',         'Ban Kinh Doanh', 'active', 'S1', 'green',  '2026-09-01', 100, 'ENC:AES:001099000007', '********0007'),
(8,  'Lê Sale Team B (Demo)',      'sale.b@demo.touros.local',     '0900111008', @demo_password_hash, 'nv_sale',    'Sale 2',         'Ban Kinh Doanh', 'active', 'SB', 'indigo', '2025-06-01', 100, 'ENC:AES:001099000008', '********0008'),
(9,  'Phạm HDV Một (Demo)',        'hdv1@demo.touros.local',       '0900111009', @demo_password_hash, 'nv_hdv',     'HDV Chính',      'Ban Hướng Dẫn',  'active', 'H1', 'teal',   '2024-05-01', 100, 'ENC:AES:001099000009', '********0009'),
(10, 'Đỗ HDV Hai (Demo)',          'hdv2@demo.touros.local',       '0900111010', @demo_password_hash, 'nv_hdv',     'HDV Hỗ trợ',     'Ban Hướng Dẫn',  'active', 'H2', 'cyan',   '2025-03-01', 100, 'ENC:AES:001099000010', '********0010')
ON DUPLICATE KEY UPDATE
  full_name = VALUES(full_name),
  password_hash = VALUES(password_hash),
  role = VALUES(role),
  level = VALUES(level),
  department = VALUES(department),
  citizen_id_masked = VALUES(citizen_id_masked);

-- 2. TEAMS & TEAM MEMBERS
INSERT INTO teams (id, name, dept, leader_id) VALUES
(1, 'Team Sale Miền Bắc', 'Sale', 3),
(2, 'Team Sale Mở Rộng',  'Sale', 4),
(3, 'Team HDV Trekking',  'HDV',  5)
ON DUPLICATE KEY UPDATE name = VALUES(name), leader_id = VALUES(leader_id);

INSERT INTO team_members (team_id, user_id) VALUES
(1, 3), (1, 6), (1, 7),
(2, 4), (2, 8),
(3, 5), (3, 9), (3, 10)
ON DUPLICATE KEY UPDATE team_id = VALUES(team_id);

-- 3. TOURS (5 tuyến trekking chuẩn)
INSERT INTO tours (id, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax) VALUES
(1, 'Núi Hàm Lợn (1 ngày)',     'fixed', 'Sóc Sơn, Hà Nội',     'Cung đường suối và rừng thông 462m phù hợp người mới.',   '⛰️', 1, 'scheduled', 550000,  850000,  120000, 20),
(2, 'Đỉnh Tà Xùa (2N1Đ)',       'fixed', 'Bắc Yên, Sơn La',     'Chinh phục sống lưng khủng long và biển mây 2.865m.',     '☁️', 1, 'scheduled', 2200000, 2950000, 150000, 20),
(3, 'Đỉnh Lảo Thẩn (2N1Đ)',     'fixed', 'Y Tý, Lào Cai',       'Nóc nhà Y Tý 2.860m, đường thoáng dễ đi.',                '🌄', 1, 'scheduled', 2100000, 2850000, 150000, 20),
(4, 'Đỉnh Tả Liên Sơn (3N2Đ)',  'fixed', 'Tam Đường, Lai Châu', 'Rừng rêu cổ thụ và lá phong đỏ 2.996m.',                  '🌲', 1, 'scheduled', 2900000, 3700000, 150000, 16),
(5, 'Bạch Mộc Lương Tử (3N2Đ)', 'fixed', 'Lào Cai - Lai Châu',  'Đỉnh Ky Quan San 3.046m và Núi Muối.',                    '🏔️', 1, 'scheduled', 3200000, 4000000, 180000, 16)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  base_price = VALUES(base_price),
  combo_price = VALUES(combo_price),
  medal_price = VALUES(medal_price),
  max_pax = VALUES(max_pax);

-- 4. TOUR SCHEDULES (12 đợt lịch động; #1 Hàm Lợn còn 4/16 chỗ xe, #2 Tà Xùa hết 0/16 chỗ xe)
INSERT INTO tour_schedules (id, tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, car_slots, car_type, booked_car_pax, base_price, combo_price, medal_price, guide_id, guide_ids, status) VALUES
(1,  1, 'hl_weekend_1', CONCAT('Hàm Lợn cuối tuần (', DATE_FORMAT(@next_sat, '%d/%m/%Y'), ')'),                                      @next_sat,                          @next_sat,                          20, 14, 16, '16 chỗ', 12, 550000,  850000,  120000, 9,    '[9]',    'scheduled'),
(2,  2, 'tx_weekend_1', CONCAT('Tà Xùa cuối tuần (', DATE_FORMAT(@next_sat, '%d/%m'), ' → ', DATE_FORMAT(@next_sun, '%d/%m'), ')'),   @next_sat,                          @next_sun,                          20, 16, 16, '16 chỗ', 16, 2200000, 2950000, 150000, 9,    '[9]',    'scheduled'),
(3,  3, 'lt_next_1',    CONCAT('Lảo Thẩn đợt tới (', DATE_FORMAT(DATE_ADD(@next_sat, INTERVAL 7 DAY), '%d/%m'), ')'),                 DATE_ADD(@next_sat, INTERVAL 7 DAY), DATE_ADD(@next_sun, INTERVAL 7 DAY), 20, 5,  16, '16 chỗ', 4,  2100000, 2850000, 150000, 10,   '[10]',   'scheduled'),
(4,  1, 'hl_prev_1',    CONCAT('Hàm Lợn tháng trước (', DATE_FORMAT(@prev_month, '%d/%m'), ')'),                                      @prev_month,                        @prev_month,                        20, 0,  16, '16 chỗ', 0,  550000,  850000,  120000, 9,    '[9,10]', 'completed'),
(5,  2, 'tx_prev_1',    'Tà Xùa tháng trước',                                                                                         DATE_ADD(@prev_month, INTERVAL 2 DAY), DATE_ADD(@prev_month, INTERVAL 3 DAY), 20, 0, 16, '16 chỗ', 0, 2200000, 2950000, 150000, 10, '[10]', 'completed'),
(6,  4, 'tls_next_1',   CONCAT('Tả Liên Sơn (', DATE_FORMAT(DATE_ADD(@next_sat, INTERVAL 14 DAY), '%d/%m'), ')'),                     DATE_ADD(@next_sat, INTERVAL 14 DAY), DATE_ADD(@next_sat, INTERVAL 16 DAY), 16, 0, 16, '16 chỗ', 0, 2900000, 3700000, 150000, 9, '[9]', 'scheduled'),
(7,  5, 'bm_next_1',    CONCAT('Bạch Mộc Lương Tử (', DATE_FORMAT(DATE_ADD(@next_sat, INTERVAL 21 DAY), '%d/%m'), ')'),               DATE_ADD(@next_sat, INTERVAL 21 DAY), DATE_ADD(@next_sat, INTERVAL 23 DAY), 16, 0, 16, '16 chỗ', 0, 3200000, 4000000, 180000, 10, '[10]', 'scheduled'),
(8,  1, 'hl_next_2',    CONCAT('Hàm Lợn (', DATE_FORMAT(DATE_ADD(@next_sat, INTERVAL 7 DAY), '%d/%m'), ')'),                          DATE_ADD(@next_sat, INTERVAL 7 DAY), DATE_ADD(@next_sat, INTERVAL 7 DAY), 20, 0, 16, '16 chỗ', 0, 550000, 850000, 120000, NULL, '[]', 'scheduled'),
(9,  1, 'hl_next_3',    CONCAT('Hàm Lợn tháng sau (', DATE_FORMAT(DATE_ADD(@next_month, INTERVAL 9 DAY), '%d/%m'), ')'),              DATE_ADD(@next_month, INTERVAL 9 DAY), DATE_ADD(@next_month, INTERVAL 9 DAY), 20, 0, 16, '16 chỗ', 0, 550000, 850000, 120000, 10, '[10]', 'scheduled'),
(10, 2, 'tx_next_2',    'Tà Xùa tháng sau',                                                                                           DATE_ADD(@next_month, INTERVAL 16 DAY), DATE_ADD(@next_month, INTERVAL 17 DAY), 20, 0, 16, '16 chỗ', 0, 2200000, 2950000, 150000, 9, '[9]', 'scheduled'),
(11, 3, 'lt_prev_1',    'Lảo Thẩn tháng trước',                                                                                       DATE_ADD(@prev_month, INTERVAL 5 DAY), DATE_ADD(@prev_month, INTERVAL 6 DAY), 20, 0, 16, '16 chỗ', 0, 2100000, 2850000, 150000, 9, '[9]', 'completed'),
(12, 3, 'lt_next_2',    'Lảo Thẩn tháng sau',                                                                                         DATE_ADD(@next_month, INTERVAL 23 DAY), DATE_ADD(@next_month, INTERVAL 24 DAY), 20, 0, 16, '16 chỗ', 0, 2100000, 2850000, 150000, NULL, '[]', 'scheduled')
ON DUPLICATE KEY UPDATE
  label = VALUES(label),
  start_date = VALUES(start_date),
  end_date = VALUES(end_date),
  booked_pax = VALUES(booked_pax),
  booked_car_pax = VALUES(booked_car_pax);

-- 5. CUSTOMERS (30 khách hàng ẩn danh — không chứa bất kỳ dữ liệu thật nào)
INSERT INTO customers (id, full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id) VALUES
(1,  'Nguyễn Gia An (Demo 01)',    '0900222001', 'khach01@demo.touros.local', 'ENC:AES:001099000101', '********0101', '1991-02-02', 6),
(2,  'Trần Ngọc Bình (Demo 02)',   '0900222002', 'khach02@demo.touros.local', 'ENC:AES:001099000102', '********0102', '1992-03-03', 6),
(3,  'Lê Anh Chi (Demo 03)',       '0900222003', 'khach03@demo.touros.local', 'ENC:AES:001099000103', '********0103', '1993-04-04', 6),
(4,  'Phạm Quốc Dũng (Demo 04)',   '0900222004', 'khach04@demo.touros.local', 'ENC:AES:001099000104', '********0104', '1994-05-05', 6),
(5,  'Hoàng Hải Hà (Demo 05)',     '0900222005', 'khach05@demo.touros.local', 'ENC:AES:001099000105', '********0105', '1995-06-06', 6),
(6,  'Vũ Lan Huy (Demo 06)',       '0900222006', 'khach06@demo.touros.local', 'ENC:AES:001099000106', '********0106', '1996-07-07', 6),
(7,  'Đặng Thu Linh (Demo 07)',    '0900222007', 'khach07@demo.touros.local', 'ENC:AES:001099000107', '********0107', '1997-08-08', 6),
(8,  'Bùi Thanh Mai (Demo 08)',    '0900222008', 'khach08@demo.touros.local', 'ENC:AES:001099000108', '********0108', '1998-09-09', 6),
(9,  'Đỗ Đức Nam (Demo 09)',       '0900222009', 'khach09@demo.touros.local', 'ENC:AES:001099000109', '********0109', '1999-10-10', 6),
(10, 'Ngô Minh Trang (Demo 10)',   '0900222010', 'khach10@demo.touros.local', 'ENC:AES:001099000110', '********0110', '2000-11-11', 6),
(11, 'Nguyễn Gia Mai (Demo 11)',   '0900222011', 'khach11@demo.touros.local', 'ENC:AES:001099000111', '********0111', '2001-12-12', 6),
(12, 'Trần Ngọc Huy (Demo 12)',    '0900222012', 'khach12@demo.touros.local', 'ENC:AES:001099000112', '********0112', '2002-01-13', 6),
(13, 'Lê Anh Linh (Demo 13)',      '0900222013', 'khach13@demo.touros.local', 'ENC:AES:001099000113', '********0113', '2003-02-14', 7),
(14, 'Phạm Quốc An (Demo 14)',     '0900222014', 'khach14@demo.touros.local', 'ENC:AES:001099000114', '********0114', '1990-03-15', 7),
(15, 'Hoàng Hải Bình (Demo 15)',   '0900222015', 'khach15@demo.touros.local', 'ENC:AES:001099000115', '********0115', '1991-04-16', 7),
(16, 'Vũ Lan Chi (Demo 16)',       '0900222016', 'khach16@demo.touros.local', 'ENC:AES:001099000116', '********0116', '1992-05-17', 7),
(17, 'Đặng Thu Dũng (Demo 17)',    '0900222017', 'khach17@demo.touros.local', 'ENC:AES:001099000117', '********0117', '1993-06-18', 7),
(18, 'Bùi Thanh Hà (Demo 18)',     '0900222018', 'khach18@demo.touros.local', 'ENC:AES:001099000118', '********0118', '1994-07-19', 7),
(19, 'Đỗ Đức Nam (Demo 19)',       '0900222019', 'khach19@demo.touros.local', 'ENC:AES:001099000119', '********0119', '1995-08-20', 7),
(20, 'Ngô Minh Trang (Demo 20)',   '0900222020', 'khach20@demo.touros.local', 'ENC:AES:001099000120', '********0120', '1996-09-21', 7),
(21, 'Nguyễn Gia Hà (Demo 21)',    '0900222021', 'khach21@demo.touros.local', 'ENC:AES:001099000121', '********0121', '1997-10-22', 8),
(22, 'Trần Ngọc Dũng (Demo 22)',   '0900222022', 'khach22@demo.touros.local', 'ENC:AES:001099000122', '********0122', '1998-11-23', 8),
(23, 'Lê Anh An (Demo 23)',        '0900222023', 'khach23@demo.touros.local', 'ENC:AES:001099000123', '********0123', '1999-12-24', 8),
(24, 'Phạm Quốc Bình (Demo 24)',   '0900222024', 'khach24@demo.touros.local', 'ENC:AES:001099000124', '********0124', '2000-01-25', 8),
(25, 'Hoàng Hải Chi (Demo 25)',    '0900222025', 'khach25@demo.touros.local', 'ENC:AES:001099000125', '********0125', '2001-02-01', 8),
(26, 'Vũ Lan Huy (Demo 26)',       '0900222026', 'khach26@demo.touros.local', 'ENC:AES:001099000126', '********0126', '2002-03-02', 8),
(27, 'Đặng Thu Linh (Demo 27)',    '0900222027', 'khach27@demo.touros.local', 'ENC:AES:001099000127', '********0127', '2003-04-03', 8),
(28, 'Bùi Thanh Mai (Demo 28)',    '0900222028', 'khach28@demo.touros.local', 'ENC:AES:001099000128', '********0128', '1990-05-04', 8),
(29, 'Đỗ Đức Nam (Demo 29)',       '0900222029', 'khach29@demo.touros.local', 'ENC:AES:001099000129', '********0129', '1991-06-05', 8),
(30, 'Ngô Minh Trang (Demo 30)',   '0900222030', 'khach30@demo.touros.local', 'ENC:AES:001099000130', '********0130', '1992-07-06', 8)
ON DUPLICATE KEY UPDATE
  full_name = VALUES(full_name),
  citizen_id_masked = VALUES(citizen_id_masked);

-- 6. VOUCHERS (2 active, 1 used, 1 expired)
INSERT INTO vouchers (id, code, customer_id, value, issued_reason, status, expiry_date) VALUES
(1, 'TREK500K',    1, 500000, 'Voucher đền bù hủy tour 50% cọc', 'active',  DATE_ADD(NOW(), INTERVAL 12 MONTH)),
(2, 'MATXANH200K', 2, 200000, 'Voucher tri ân khách hàng cũ',    'active',  DATE_ADD(NOW(), INTERVAL 6 MONTH)),
(3, 'USED100K',    3, 100000, 'Voucher đã sử dụng',              'used',    DATE_ADD(NOW(), INTERVAL 6 MONTH)),
(4, 'OLD300K',     4, 300000, 'Voucher hết hạn',                 'expired', DATE_SUB(NOW(), INTERVAL 2 MONTH))
ON DUPLICATE KEY UPDATE status = VALUES(status), value = VALUES(value);

-- 7. BOOKINGS (15 đơn khớp kịch bản Sale 3 = 2.400.000đ, Hàm Lợn 4/16 xe, Tà Xùa 0/16 xe)
INSERT INTO bookings (id, booking_code, tour_schedule_id, customer_id, creator_id, pax, unit_price, total_amount, deposit_amount, paid_amount, special_request, status, note, created_at) VALUES
(1,  'BK-HL-001', 1, 1,  6, 1, 850000,  850000,   425000,  850000,   '{"transport":"Combo (Có xe đưa đón)","has_medal":true,"medal_quantity":1,"medal_engraving":"MINH AN","note":"Khách mẫu kiểm thử"}',   'paid',      'Khách mẫu kiểm thử', @this_month_d05),
(2,  'BK-HL-002', 1, 2,  6, 1, 850000,  850000,   425000,  850000,   '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'paid',      'Khách mẫu kiểm thử', @this_month_d05),
(3,  'BK-HL-003', 1, 3,  6, 2, 850000,  1700000,  850000,  700000,   '{"transport":"Combo (Có xe đưa đón)","has_medal":true,"medal_quantity":1,"medal_engraving":"NHOM HAI","note":"Khách mẫu kiểm thử"}',  'deposited', 'Khách mẫu kiểm thử', @this_month_d10),
(4,  'BK-HL-004', 1, 4,  7, 4, 850000,  3400000,  1700000, 1700000,  '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'deposited', 'Khách mẫu kiểm thử', @this_month_d05),
(5,  'BK-HL-005', 1, 5,  7, 4, 850000,  3400000,  1700000, 3400000,  '{"transport":"Combo (Có xe đưa đón)","has_medal":true,"medal_quantity":2,"medal_engraving":"TEAM A","note":"Khách mẫu kiểm thử"}',    'paid',      'Khách mẫu kiểm thử', @this_month_d10),
(6,  'BK-HL-006', 1, 6,  7, 2, 550000,  1100000,  550000,  550000,   '{"transport":"Tự túc di chuyển","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',              'deposited', 'Khách mẫu kiểm thử', @this_month_d05),
(7,  'BK-HL-007', 1, 7,  7, 1, 850000,  850000,   425000,  0,        '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'cancelled', 'Khách hủy trước giờ', @this_month_d05),
(8,  'BK-HL-008', 1, 8,  8, 1, 850000,  850000,   425000,  425000,   '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'forfeited', 'Bỏ cọc giữ chỗ',     @this_month_d05),
(9,  'BK-TX-001', 2, 9,  8, 4, 2950000, 11800000, 5900000, 11800000, '{"transport":"Combo (Có xe đưa đón)","has_medal":true,"medal_quantity":4,"medal_engraving":"TA XUA 1","note":"Khách mẫu kiểm thử"}',  'paid',      'Khách mẫu kiểm thử', @this_month_d05),
(10, 'BK-TX-002', 2, 10, 8, 4, 2950000, 11800000, 5900000, 5900000,  '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'deposited', 'Khách mẫu kiểm thử', @this_month_d05),
(11, 'BK-TX-003', 2, 11, 7, 4, 2950000, 11800000, 5900000, 11800000, '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'paid',      'Khách mẫu kiểm thử', @this_month_d10),
(12, 'BK-TX-004', 2, 12, 7, 4, 2950000, 11800000, 5900000, 5900000,  '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'deposited', 'Khách mẫu kiểm thử', @this_month_d10),
(13, 'BK-LT-001', 3, 13, 8, 2, 2850000, 5700000,  2850000, 2850000,  '{"transport":"Combo (Có xe đưa đón)","has_medal":true,"medal_quantity":2,"medal_engraving":"LAO THAN","note":"Khách mẫu kiểm thử"}',  'deposited', 'Khách mẫu kiểm thử', @this_month_d05),
(14, 'BK-LT-002', 3, 14, 8, 2, 2850000, 5700000,  2850000, 0,        '{"transport":"Combo (Có xe đưa đón)","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',         'unpaid',    'Chờ chuyển cọc',     @this_month_d10),
(15, 'BK-LT-003', 3, 15, 7, 1, 2100000, 2100000,  1050000, 1050000,  '{"transport":"Tự túc di chuyển","has_medal":false,"medal_quantity":0,"medal_engraving":"","note":"Khách mẫu kiểm thử"}',              'deposited', 'Khách mẫu kiểm thử', @this_month_d10)
ON DUPLICATE KEY UPDATE
  paid_amount = VALUES(paid_amount),
  status = VALUES(status);

-- 8. COSTS (6 khoản chi phí: 4 pending, 2 approved)
INSERT INTO costs (id, tour_schedule_id, category, amount, incurred_date, recorded_by, approved_by, note, status) VALUES
(1, 1,    'tour_expense', 2200000, CURDATE(), 2, NULL, 'Thuê xe 16 chỗ Hàm Lợn',        'pending'),
(2, 1,    'tour_expense', 1800000, CURDATE(), 2, 1,    'Ăn trưa picnic đoàn Hàm Lợn',   'approved'),
(3, 2,    'tour_expense', 7200000, CURDATE(), 2, NULL, 'Xe giường nằm Tà Xùa',          'pending'),
(4, 2,    'tour_expense', 6500000, CURDATE(), 2, 1,    'Lán nghỉ & porter Tà Xùa',      'approved'),
(5, 3,    'equipment',    950000,  CURDATE(), 2, NULL, 'Bổ sung gậy trekking',          'pending'),
(6, NULL, 'marketing',    3500000, CURDATE(), 2, NULL, 'Chạy quảng cáo Tà Xùa',         'pending')
ON DUPLICATE KEY UPDATE
  amount = VALUES(amount),
  status = VALUES(status);

-- 9. SALARY CONFIGS (10 bậc đồng bộ commissionPolicy.js)
INSERT INTO salary_configs (role, base_salary, personal_commission_rate, team_commission_rate, tour_allowance, description) VALUES
('s1',  0, 8.00,  0.00, 0, 'Sale 1 - 8% cá nhân'),
('s2',  0, 9.00,  0.00, 0, 'Sale 2 - 9% cá nhân'),
('s3',  0, 10.00, 0.00, 0, 'Sale 3 - 10% cá nhân'),
('s4',  0, 9.00,  2.00, 0, 'Sale 4 - 9% cá nhân + 2% đội nhóm'),
('s5',  0, 9.50,  2.50, 0, 'Sale 5 - 9.5% cá nhân + 2.5% đội nhóm'),
('sl1', 0, 10.00, 4.00, 0, 'Sale Leader 1 - 10% + 4%'),
('sl2', 0, 10.00, 5.00, 0, 'Sale Leader 2 - 10% + 5%'),
('sl3', 0, 10.00, 6.00, 0, 'Sale Leader 3 - 10% + 6%'),
('sl4', 0, 10.00, 7.00, 0, 'Sale Leader 4 - 10% + 7%'),
('sl5', 0, 10.00, 8.00, 0, 'Sale Leader 5 - 10% + 8%')
ON DUPLICATE KEY UPDATE
  personal_commission_rate = VALUES(personal_commission_rate),
  team_commission_rate = VALUES(team_commission_rate),
  description = VALUES(description);

SET FOREIGN_KEY_CHECKS = 1;
