-- =============================================================================
-- TourOS - Database Schema (MySQL 8.0+)
-- Hệ thống Quản trị Vận hành & Tài chính Tour Du lịch Mắt Xanh Việt Nam
-- =============================================================================

SET FOREIGN_KEY_CHECKS = 0;

-- 1. USERS & NHÂN SỰ
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS payroll_records;
DROP TABLE IF EXISTS payroll_periods;
DROP TABLE IF EXISTS user_salary_overrides;
DROP TABLE IF EXISTS salary_configs;
DROP TABLE IF EXISTS costs;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS vouchers;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS tour_price_tiers;
DROP TABLE IF EXISTS tour_schedules;
DROP TABLE IF EXISTS tours;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS teams;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_code VARCHAR(24) NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('founder', 'lead_sale', 'lead_hdv', 'nv_sale', 'nv_hdv') NOT NULL,
  level VARCHAR(50) DEFAULT 'Nhân viên',
  department VARCHAR(60) NOT NULL,
  status ENUM('active', 'leave', 'inactive') DEFAULT 'active',
  avatar_initials VARCHAR(4),
  avatar_color VARCHAR(30) DEFAULT 'green',
  joined_date DATE,
  kpi_target INT DEFAULT 100,
  citizen_id TEXT NULL,                  -- Mã hóa đối xứng AES-256-GCM
  citizen_id_masked VARCHAR(20) NULL,    -- Hiển thị trực tiếp toàn bộ số CCCD
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_role (role),
  INDEX idx_user_dept (department)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. TEAMS & PHÂN NHÓM
CREATE TABLE teams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  dept ENUM('Sale', 'HDV', 'Media', 'Other') NOT NULL,
  leader_id INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (leader_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE team_members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  team_id INT NOT NULL,
  user_id INT NOT NULL,
  joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_team_user (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. TOURS (DANH MỤC TOUR)
CREATE TABLE tours (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(24) NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  type ENUM('fixed', 'custom') DEFAULT 'fixed',
  location VARCHAR(180) NOT NULL,
  description TEXT,
  icon VARCHAR(50) DEFAULT '',
  created_by INT NULL,
  status ENUM('draft', 'scheduled', 'ongoing', 'completed', 'cancelled') DEFAULT 'scheduled',
  profit_manual_override BIGINT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. TOUR SCHEDULES (LỊCH KHỞI HÀNH / ĐỢT TOUR)
CREATE TABLE tour_schedules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tour_id INT NOT NULL,
  slot_code VARCHAR(40) NOT NULL, -- vd: 't1_jun_2025'
  label VARCHAR(100) NOT NULL,     -- vd: 'Lịch tháng 6/2025'
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  max_pax INT DEFAULT 50,
  booked_pax INT DEFAULT 0,
  base_price BIGINT NOT NULL,
  guide_id INT NULL,
  guide_ids TEXT NULL,
  status ENUM('draft', 'scheduled', 'ongoing', 'completed', 'cancelled') DEFAULT 'scheduled',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tour_id) REFERENCES tours(id) ON DELETE CASCADE,
  FOREIGN KEY (guide_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_schedule_date (start_date, end_date),
  INDEX idx_schedule_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. TOUR PRICE TIERS (MENU BẢNG GIÁ)
CREATE TABLE tour_price_tiers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tour_id INT NOT NULL,
  tier_name VARCHAR(100) NOT NULL,
  price BIGINT NOT NULL,
  description VARCHAR(255),
  is_default BOOLEAN DEFAULT FALSE,
  FOREIGN KEY (tour_id) REFERENCES tours(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. CUSTOMERS (KHÁCH HÀNG & PII AES-256)
CREATE TABLE customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(190),
  citizen_id TEXT NULL,                  -- Mã hóa đối xứng AES-256-GCM
  citizen_id_masked VARCHAR(20) NULL,    -- Hiển thị trực tiếp toàn bộ số CCCD
  dob DATE NULL,
  creator_id INT NULL,                   -- Sale sở hữu khách hàng
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_customer_phone (phone),
  INDEX idx_customer_creator (creator_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. VOUCHERS (ĐỀN BÙ HỦY TOUR 50% CỌC - HẠN 12 THÁNG)
CREATE TABLE vouchers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  value BIGINT NOT NULL,
  issued_reason VARCHAR(255) NOT NULL,
  source_tour_id INT NULL,
  source_booking_id INT NULL,
  status ENUM('active', 'used', 'expired') DEFAULT 'active',
  expiry_date DATETIME NOT NULL,
  used_in_booking_id INT NULL,
  used_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_voucher_code (code),
  INDEX idx_voucher_cust (customer_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. BOOKINGS (ĐƠN ĐẶT CHỖ & STATE MACHINE)
CREATE TABLE bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(30) NOT NULL UNIQUE,
  tour_schedule_id INT NOT NULL,
  customer_id INT NOT NULL,
  creator_id INT NOT NULL,               -- Sale phụ trách
  tier_id INT NULL,
  pax INT DEFAULT 1,
  unit_price BIGINT NOT NULL,
  total_amount BIGINT NOT NULL,
  deposit_amount BIGINT NOT NULL,        -- 30% giá trị
  deposit_proof_url VARCHAR(500) NULL,   -- Đường dẫn file ảnh/PDF chứng từ cọc
  paid_amount BIGINT DEFAULT 0,
  voucher_id INT NULL,
  voucher_discount BIGINT DEFAULT 0,
  payment_deadline DATETIME NULL,        -- Thời gian bắt đầu tour - 12h
  special_request TEXT,
  status ENUM('unpaid', 'deposited', 'paid', 'completed', 'cancelled') DEFAULT 'unpaid',
  cancel_reason TEXT,
  cancelled_by INT NULL,
  refund_amount BIGINT DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tour_schedule_id) REFERENCES tour_schedules(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (tier_id) REFERENCES tour_price_tiers(id) ON DELETE SET NULL,
  FOREIGN KEY (voucher_id) REFERENCES vouchers(id) ON DELETE SET NULL,
  FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_booking_schedule (tour_schedule_id),
  INDEX idx_booking_creator (creator_id),
  INDEX idx_booking_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. COSTS (QUẢN LÝ CHI PHÍ & PHÊ DUYỆT)
CREATE TABLE costs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tour_schedule_id INT NULL,
  category ENUM('tour_expense', 'salary', 'marketing', 'office', 'equipment', 'other') NOT NULL,
  amount BIGINT NOT NULL,
  incurred_date DATE NOT NULL,
  recorded_by INT NOT NULL,
  approved_by INT NULL,
  note TEXT,
  receipt_url VARCHAR(255),
  status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tour_schedule_id) REFERENCES tour_schedules(id) ON DELETE SET NULL,
  FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_costs_schedule (tour_schedule_id),
  INDEX idx_costs_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. CẤU HÌNH LƯƠNG & OVERRIDES CHO TỪNG NHÂN SỰ (FOUNDER TÙY BIẾN)
CREATE TABLE salary_configs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role VARCHAR(50) NOT NULL UNIQUE,
  base_salary BIGINT DEFAULT 0,
  personal_commission_rate DECIMAL(5,2) DEFAULT 0.00,  -- vd: 10.00 (%)
  team_commission_rate DECIMAL(5,2) DEFAULT 0.00,      -- vd: 2.00 (%) cho Leader
  tour_allowance BIGINT DEFAULT 0,                     -- vd: 200000 VNĐ cho HDV
  description VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_salary_overrides (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  custom_base_salary BIGINT NULL,
  custom_personal_commission_rate DECIMAL(5,2) NULL,
  custom_team_commission_rate DECIMAL(5,2) NULL,
  custom_tour_allowance BIGINT NULL,
  note TEXT,
  updated_by INT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. PAYROLL RECORDS (BẢNG LƯƠNG TỪNG THÁNG)
CREATE TABLE payroll_periods (
  id INT AUTO_INCREMENT PRIMARY KEY,
  period_name VARCHAR(20) NOT NULL UNIQUE, -- vd: '2025-06'
  status ENUM('open', 'locked', 'approved', 'paid') DEFAULT 'open',
  payment_date DATE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  period_id INT NOT NULL,
  user_id INT NOT NULL,
  base_salary BIGINT DEFAULT 0,
  commission_personal BIGINT DEFAULT 0,
  commission_team BIGINT DEFAULT 0,
  tour_allowance BIGINT DEFAULT 0,
  bonus BIGINT DEFAULT 0,
  deductions BIGINT DEFAULT 0,
  net_salary BIGINT DEFAULT 0,
  status ENUM('draft', 'pending_approval', 'approved', 'paid') DEFAULT 'draft',
  approved_by INT NULL,
  approved_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_period_user (period_id, user_id),
  FOREIGN KEY (period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. AUDIT LOGS (APPEND-ONLY - GHI VẾT PII & THAY ĐỔI TÀI CHÍNH)
CREATE TABLE audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  action VARCHAR(60) NOT NULL, -- 'VIEW_PII', 'CANCEL_BOOKING', 'SALARY_OVERRIDE', 'ISSUE_VOUCHER'
  target_entity VARCHAR(60) NOT NULL,
  target_id VARCHAR(60) NOT NULL,
  old_values JSON NULL,
  new_values JSON NULL,
  ip_address VARCHAR(45),
  user_agent VARCHAR(255),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_action (action),
  INDEX idx_audit_user (user_id),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
