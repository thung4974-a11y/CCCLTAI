-- TourOS migration 001: payroll module, tour_staff, normalized relations
-- Idempotent — safe to re-run on partially migrated databases.

USE touros;

-- ── costs: link to tour + employees ──────────────────────────────────────────
ALTER TABLE costs
  ADD COLUMN IF NOT EXISTS tour_id INT NULL AFTER id,
  ADD COLUMN IF NOT EXISTS created_by INT NULL AFTER note,
  ADD COLUMN IF NOT EXISTS approved_by INT NULL AFTER created_by;

-- FK constraints (ignore if already exist — run manually once if needed)
-- MySQL has no IF NOT EXISTS for constraints; use procedure-style checks below.

SET @fk_exists = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = 'touros' AND TABLE_NAME = 'costs' AND CONSTRAINT_NAME = 'fk_costs_tour');
SET @sql = IF(@fk_exists = 0,
  'ALTER TABLE costs ADD CONSTRAINT fk_costs_tour FOREIGN KEY (tour_id) REFERENCES tours(id) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk_exists = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = 'touros' AND TABLE_NAME = 'costs' AND CONSTRAINT_NAME = 'fk_costs_created_by');
SET @sql = IF(@fk_exists = 0,
  'ALTER TABLE costs ADD CONSTRAINT fk_costs_created_by FOREIGN KEY (created_by) REFERENCES employees(id) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk_exists = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = 'touros' AND TABLE_NAME = 'costs' AND CONSTRAINT_NAME = 'fk_costs_approved_by');
SET @sql = IF(@fk_exists = 0,
  'ALTER TABLE costs ADD CONSTRAINT fk_costs_approved_by FOREIGN KEY (approved_by) REFERENCES employees(id) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Migrate owner name → created_by where possible
UPDATE costs c
  JOIN employees e ON e.full_name = c.owner
SET c.created_by = e.id
WHERE c.created_by IS NULL AND c.owner IS NOT NULL;

-- ── notifications: polymorphic reference ─────────────────────────────────────
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS recipient_id INT NULL AFTER audience,
  ADD COLUMN IF NOT EXISTS related_type ENUM('tour','customer','cost') NULL AFTER recipient_id,
  ADD COLUMN IF NOT EXISTS related_id INT NULL AFTER related_type;

SET @fk_exists = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = 'touros' AND TABLE_NAME = 'notifications' AND CONSTRAINT_NAME = 'fk_notifications_recipient');
SET @sql = IF(@fk_exists = 0,
  'ALTER TABLE notifications ADD CONSTRAINT fk_notifications_recipient FOREIGN KEY (recipient_id) REFERENCES employees(id) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── indexes on existing tables ───────────────────────────────────────────────
SET @idx_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'touros' AND TABLE_NAME = 'tours' AND INDEX_NAME = 'idx_tours_status');
SET @sql = IF(@idx_exists = 0, 'CREATE INDEX idx_tours_status ON tours(status)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'touros' AND TABLE_NAME = 'tours' AND INDEX_NAME = 'idx_tours_start_date');
SET @sql = IF(@idx_exists = 0, 'CREATE INDEX idx_tours_start_date ON tours(start_date)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'touros' AND TABLE_NAME = 'costs' AND INDEX_NAME = 'idx_costs_tour_id');
SET @sql = IF(@idx_exists = 0, 'CREATE INDEX idx_costs_tour_id ON costs(tour_id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'touros' AND TABLE_NAME = 'costs' AND INDEX_NAME = 'idx_costs_incurred_at');
SET @sql = IF(@idx_exists = 0, 'CREATE INDEX idx_costs_incurred_at ON costs(incurred_at)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'touros' AND TABLE_NAME = 'customers' AND INDEX_NAME = 'idx_customers_tour_id');
SET @sql = IF(@idx_exists = 0, 'CREATE INDEX idx_customers_tour_id ON customers(tour_id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Ensure tours.guide_id has ON UPDATE CASCADE (re-add if needed on fresh installs this is noop)
-- guide_id FK already exists from schema.sql with ON DELETE SET NULL

-- ── tour_staff (many-to-many) ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tour_staff (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  tour_id         INT NOT NULL,
  employee_id     INT NOT NULL,
  role_on_tour    ENUM('lead_guide','assistant_guide','sale_owner') NOT NULL,
  commission_rate DECIMAL(5,2) DEFAULT 0,
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tour_id) REFERENCES tours(id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uq_tour_employee_role (tour_id, employee_id, role_on_tour)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Migrate legacy tours.guide_id → tour_staff (lead_guide)
INSERT IGNORE INTO tour_staff (tour_id, employee_id, role_on_tour, commission_rate)
SELECT id, guide_id, 'lead_guide', 5.00
FROM tours
WHERE guide_id IS NOT NULL;

-- ── payroll module ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payroll_periods (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(50) NOT NULL,
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  status     ENUM('open','locked','paid') DEFAULT 'open',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salaries (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  employee_id       INT NOT NULL,
  payroll_period_id INT NOT NULL,
  base_salary       BIGINT NOT NULL DEFAULT 0,
  commission_total  BIGINT NOT NULL DEFAULT 0,
  bonus             BIGINT NOT NULL DEFAULT 0,
  deductions        BIGINT NOT NULL DEFAULT 0,
  net_total         BIGINT GENERATED ALWAYS AS
                       (base_salary + commission_total + bonus - deductions) STORED,
  status            ENUM('draft','approved','paid') DEFAULT 'draft',
  paid_at           DATETIME NULL,
  note              TEXT,
  created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uq_employee_period (employee_id, payroll_period_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_commission_lines (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  salary_id   INT NOT NULL,
  tour_id     INT NOT NULL,
  amount      BIGINT NOT NULL,
  note        VARCHAR(255),
  FOREIGN KEY (salary_id) REFERENCES salaries(id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (tour_id) REFERENCES tours(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
