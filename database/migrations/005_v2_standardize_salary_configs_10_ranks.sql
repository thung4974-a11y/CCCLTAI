-- =============================================================================
-- Migration: 005_v2_standardize_salary_configs_10_ranks.sql
-- Dự án: Tour OS
-- Ngày tạo: 2026-10-14 10:40 (UTC+7)
-- Tương thích: MySQL 8.0+ và MariaDB 10.x+
--
-- 1. BÁO CÁO KẾT QUẢ QUÉT MÃ NGUỒN (CODEBASE SCAN):
--    - Backend và Frontend hiện tại KHÔNG ĐỌC dữ liệu từ bảng `salary_configs`.
--    - Toàn bộ cơ chế tính lương và tỷ lệ hoa hồng Đợt 1 đang được quản lý tập trung
--      bởi nguồn chuẩn Single Source of Truth (SSOT) trong code:
--        + Backend: backend/src/config/commissionPolicy.js
--        + Frontend: frontend/src/constants/policy.ts
--    -> KẾT LUẬN: ĐÂY LÀ FILE THAM KHẢO, KHÔNG BẮT BUỘC PHẢI CHẠY CHO ĐỢT 1.
--       Việc chạy file này chủ yếu để đồng bộ tài liệu tham chiếu cấu hình 10 bậc
--       vào cơ sở dữ liệu nếu Founder mong muốn.
--
-- 2. MỤC ĐÍCH:
--    - Thêm 4 cột bổ trợ (`rank_code`, `tier`, `achieve_condition`, `fail_condition`)
--      vào bảng `salary_configs` một cách an toàn (tự động kiểm tra schema,
--      không dùng cú pháp gây lỗi ADD COLUMN IF NOT EXISTS của MySQL 8.0).
--    - BẢO TỒN NGUYÊN VẸN các dòng cấu hình cũ (`nv_sale`, `lead_sale`, `founder`,
--      `nv_hdv`, `lead_hdv`).
--    - Nạp/Cập nhật 10 dòng cấu hình mới (`s1..s5`, `sl1..sl5`) bằng lệnh UPSERT
--      dựa trên khóa duy nhất UNIQUE `role`.
--    - Kế thừa lương cứng (`base_salary`) và phụ cấp tour (`tour_allowance`) từ
--      dòng cũ (`nv_sale` sang `s1..s5`, `lead_sale` sang `sl1..sl5`) thay vì đặt về 0.
--
-- 3. HƯỚNG DẪN THỰC THI TRONG PHPMYADMIN (TAB SQL):
--    - Bước 1: Mở database trên phpMyAdmin -> chọn tab "SQL".
--    - Bước 2: Dán toàn bộ nội dung file này vào và bấm "Thực hiện" (Go).
--    - Phần 1 (ALTER) chạy ngoài transaction (vì DDL tự động commit trong MySQL).
--    - Phần 2 (INSERT/UPDATE) chạy trong START TRANSACTION ... COMMIT.
--
-- 4. CÁCH KIỂM TRA SAU KHI CHẠY:
--    - Chạy câu lệnh: SELECT * FROM salary_configs ORDER BY id ASC;
--    - Kỳ vọng:
--      + Các dòng cũ `lead_sale` (12tr), `nv_sale` (6tr) vẫn còn nguyên vẹn.
--      + 10 dòng mới `s1..s5` và `sl1..sl5` xuất hiện đầy đủ với tỷ lệ hoa hồng chuẩn.
--      + Các dòng `s1..s5` kế thừa lương cứng của `nv_sale`.
--      + Các dòng `sl1..sl5` kế thừa lương cứng của `lead_sale`.
--
-- 5. CÁCH HOÀN TÁC (ROLLBACK NẾU CẦN):
--    - Chạy câu lệnh để xóa 10 dòng mới, đưa bảng về trạng thái ban đầu:
--      DELETE FROM salary_configs WHERE role IN ('s1','s2','s3','s4','s5','sl1','sl2','sl3','sl4','sl5');
-- =============================================================================
-- Chọn đúng database đích trong phpMyAdmin/MySQL client trước khi chạy.

-- =============================================================================
-- BƯỚC 1: XEM NỘI DUNG SALARY_CONFIGS HIỆN TẠI TRƯỚC KHI THỰC HIỆN
-- =============================================================================
SELECT '--- [NỘI DUNG BẢNG SALARY_CONFIGS HIỆN TẠI] ---' AS log_step;
SELECT * FROM salary_configs;


-- =============================================================================
-- BƯỚC 2: KIỂM TRA VÀ BỔ SUNG CỘT BẰNG DYNAMIC SQL (KHÔNG DÙNG IF NOT EXISTS)
-- Đảm bảo tương thích 100% trên cả MySQL 8.0 (không hỗ trợ ADD COLUMN IF NOT EXISTS)
-- và MariaDB mà không bao giờ báo lỗi trùng cột.
-- =============================================================================

-- 2.1 Thêm cột rank_code nếu chưa có
SET @exist_rank_code = (
    SELECT COUNT(*) 
    FROM information_schema.columns 
    WHERE table_schema = DATABASE() 
      AND table_name = 'salary_configs' 
      AND column_name = 'rank_code'
);
SET @sql_add_rank_code = IF(
    @exist_rank_code = 0,
    'ALTER TABLE salary_configs ADD COLUMN rank_code VARCHAR(20) NULL AFTER role',
    'SELECT "Cột rank_code đã tồn tại trong salary_configs (Bỏ qua an toàn)" AS alter_status'
);
PREPARE stmt_rc FROM @sql_add_rank_code;
EXECUTE stmt_rc;
DEALLOCATE PREPARE stmt_rc;

-- 2.2 Thêm cột tier nếu chưa có
SET @exist_tier = (
    SELECT COUNT(*) 
    FROM information_schema.columns 
    WHERE table_schema = DATABASE() 
      AND table_name = 'salary_configs' 
      AND column_name = 'tier'
);
SET @sql_add_tier = IF(
    @exist_tier = 0,
    'ALTER TABLE salary_configs ADD COLUMN tier VARCHAR(20) NULL AFTER rank_code',
    'SELECT "Cột tier đã tồn tại trong salary_configs (Bỏ qua an toàn)" AS alter_status'
);
PREPARE stmt_tier FROM @sql_add_tier;
EXECUTE stmt_tier;
DEALLOCATE PREPARE stmt_tier;

-- 2.3 Thêm cột achieve_condition nếu chưa có
SET @exist_achieve = (
    SELECT COUNT(*) 
    FROM information_schema.columns 
    WHERE table_schema = DATABASE() 
      AND table_name = 'salary_configs' 
      AND column_name = 'achieve_condition'
);
SET @sql_add_achieve = IF(
    @exist_achieve = 0,
    'ALTER TABLE salary_configs ADD COLUMN achieve_condition TEXT NULL AFTER description',
    'SELECT "Cột achieve_condition đã tồn tại trong salary_configs (Bỏ qua an toàn)" AS alter_status'
);
PREPARE stmt_ac FROM @sql_add_achieve;
EXECUTE stmt_ac;
DEALLOCATE PREPARE stmt_ac;

-- 2.4 Thêm cột fail_condition nếu chưa có
SET @exist_fail = (
    SELECT COUNT(*) 
    FROM information_schema.columns 
    WHERE table_schema = DATABASE() 
      AND table_name = 'salary_configs' 
      AND column_name = 'fail_condition'
);
SET @sql_add_fail = IF(
    @exist_fail = 0,
    'ALTER TABLE salary_configs ADD COLUMN fail_condition TEXT NULL AFTER achieve_condition',
    'SELECT "Cột fail_condition đã tồn tại trong salary_configs (Bỏ qua an toàn)" AS alter_status'
);
PREPARE stmt_fc FROM @sql_add_fail;
EXECUTE stmt_fc;
DEALLOCATE PREPARE stmt_fc;


-- =============================================================================
-- BƯỚC 3: NẠP DỮ LIỆU 10 BẬC CHUẨN BAN SALE (TRONG TRANSACTION AN TOÀN)
-- =============================================================================

START TRANSACTION;

-- 3.1 Đọc giá trị lương cứng & phụ cấp hiện có từ các vai trò cũ để kế thừa
-- (Nếu trên host nv_sale có 6M thì s1..s5 kế thừa 6M; lead_sale có 12M thì sl1..sl5 kế thừa 12M)
SET @base_sale = COALESCE((SELECT base_salary FROM salary_configs WHERE role = 'nv_sale' LIMIT 1), 0);
SET @tour_sale = COALESCE((SELECT tour_allowance FROM salary_configs WHERE role = 'nv_sale' LIMIT 1), 0);

SET @base_lead = COALESCE((SELECT base_salary FROM salary_configs WHERE role = 'lead_sale' LIMIT 1), 0);
SET @tour_lead = COALESCE((SELECT tour_allowance FROM salary_configs WHERE role = 'lead_sale' LIMIT 1), 0);

-- 3.2 Nạp 10 bậc mới bằng UPSERT (ON DUPLICATE KEY UPDATE dựa trên UNIQUE role)
-- BẢO VỆ TUYỆT ĐỐI CÁC DÒNG CŨ (lead_sale, nv_sale KHÔNG BỊ XÓA)
INSERT INTO salary_configs (
    role, rank_code, tier, base_salary,
    personal_commission_rate, team_commission_rate, tour_allowance,
    description, achieve_condition, fail_condition
) VALUES
-- -----------------------------------------------------------------------------
-- NHÓM SALE 1 .. 5 (CẤP 1)
-- Ghi chú: Các mức điều kiện không đạt được đặt rõ đơn vị theo giả định của Founder:
-- Sale 1: "< 500.000đ", Sale 2: "< 700.000đ", Sale 3: "< 1.000.000đ (yêu cầu xây CTV)",
-- Sale 4: "< 1.700.000đ (yêu cầu xây đội)", Sale 5: "< 5.000.000đ (yêu cầu xây page)".
-- Cần Founder xác nhận lại trước khi chốt áp dụng thực tế.
-- -----------------------------------------------------------------------------
('s1', 's1', 'Cấp 1', @base_sale, 8.00, 0.00, @tour_sale,
 'Sale 1: 8% cá nhân / 0% đội nhóm',
 'Pass phỏng vấn đầu vào', '< 500.000đ'),

('s2', 's2', 'Cấp 1', @base_sale, 9.00, 0.00, @tour_sale,
 'Sale 2: 9% cá nhân / 0% đội nhóm',
 '2,5tr doanh thu / tháng', '< 700.000đ'),

('s3', 's3', 'Cấp 1', @base_sale, 10.00, 0.00, @tour_sale,
 'Sale 3: 10% cá nhân / 0% đội nhóm',
 '3tr doanh thu / tháng', '< 1.000.000đ (yêu cầu xây CTV)'),

('s4', 's4', 'Cấp 1', @base_sale, 9.00, 2.00, @tour_sale,
 'Sale 4: 9% cá nhân + 2% đội nhóm (lập đội riêng, độc lập với đội khác)',
 '3tr doanh thu / tháng + kèm 2 Sale 1 (2s1)', '< 1.700.000đ (yêu cầu xây đội)'),

('s5', 's5', 'Cấp 1', @base_sale, 9.50, 2.50, @tour_sale,
 'Sale 5: 9.5% cá nhân + 2.5% đội nhóm (lập đội riêng, độc lập với đội khác)',
 '9tr doanh thu / tháng + kèm 2 Sale 3 (2s3)', '< 5.000.000đ (yêu cầu xây page)'),

-- -----------------------------------------------------------------------------
-- NHÓM SALE LEADER 1 .. 5 (CẤP 2 - BẢO LƯU CHO ĐỢT 2)
-- Giữ nguyên đơn vị triệu đồng (tr DT) như bảng chính sách gốc
-- -----------------------------------------------------------------------------
('sl1', 'sl1', 'Cấp 2', @base_lead, 10.00, 4.00, @tour_lead,
 'Sale Leader 1: 10% cá nhân + 4% đội nhóm',
 'Phát triển 2 Sale 4/5 (2s4,5) + đạt chỉ tiêu văn phòng', '< 6tr DT'),

('sl2', 'sl2', 'Cấp 2', @base_lead, 10.00, 5.00, @tour_lead,
 'Sale Leader 2: 10% cá nhân + 5% đội nhóm',
 'Duy trì chỉ tiêu văn phòng', '< 7tr DT'),

('sl3', 'sl3', 'Cấp 2', @base_lead, 10.00, 6.00, @tour_lead,
 'Sale Leader 3: 10% cá nhân + 6% đội nhóm',
 'Phát triển 4 Sale 4/5 (4s4,5) + đạt chỉ tiêu mới', '< 8tr DT'),

('sl4', 'sl4', 'Cấp 2', @base_lead, 10.00, 7.00, @tour_lead,
 'Sale Leader 4: 10% cá nhân + 7% đội nhóm',
 'Phát triển 1 Sale Leader cấp dưới (1sl) + duy trì chỉ tiêu', '< 8tr DT'),

('sl5', 'sl5', 'Cấp 2', @base_lead, 10.00, 8.00, @tour_lead,
 'Sale Leader 5: 10% cá nhân + 8% đội nhóm',
 'Phát triển 2 Sale Leader cấp dưới (2sl) + duy trì chỉ tiêu', '< 9tr DT')

ON DUPLICATE KEY UPDATE
    rank_code = VALUES(rank_code),
    tier = VALUES(tier),
    base_salary = VALUES(base_salary),
    personal_commission_rate = VALUES(personal_commission_rate),
    team_commission_rate = VALUES(team_commission_rate),
    tour_allowance = VALUES(tour_allowance),
    description = VALUES(description),
    achieve_condition = VALUES(achieve_condition),
    fail_condition = VALUES(fail_condition);

COMMIT;

-- =============================================================================
-- BƯỚC 4: ĐỐI CHIẾU KẾT QUẢ SAU KHI NẠP
-- =============================================================================
SELECT '--- [BẢNG SALARY_CONFIGS SAU KHI NẠP THÀNH CÔNG] ---' AS final_step;
SELECT id, role, rank_code, tier, base_salary, personal_commission_rate, team_commission_rate, description, fail_condition 
FROM salary_configs 
ORDER BY id ASC;
