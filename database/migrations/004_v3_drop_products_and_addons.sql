-- =============================================================================
-- Migration: 004_v3_drop_products_and_addons.sql
-- Dự án: Tour OS
-- Ngày tạo: 2026-10-14 11:58 (UTC+7)
-- Nguồn dữ liệu đối chiếu: Bản Export Production 11:18 ngày 14/10/2026
-- Tương thích: MySQL 8.0+ và MariaDB 10.x+
--
-- 1. MỤC ĐÍCH:
--    - Khảo sát an toàn nội dung của 2 bảng liên quan đến dịch vụ phụ trợ:
--      `addon_services` (hiện có 1 dòng ID 8) và `booking_addons` (hiện đang rỗng / 0 dòng).
--    - Lưu ý: Bảng `products` và `product_categories` KHÔNG TỒN TẠI trong database thật
--      nên đã được loại bỏ hoàn toàn khỏi file này.
--    - KHÔNG tự ý DROP bảng. Phần DROP được đặt trong chú thích (comment).
--
-- 2. ⚠️ LƯU Ý QUAN TRỌNG VỀ ĐỒNG BỘ GIÁ TOUR 17 (TRẢI NGHIỆM THÀNH ĐẲNG):
--    - Trong bảng `addon_services`, dòng ID 8 ('Thành Đẳng') đang lưu:
--      + Giá gốc (default_price): 449.000đ
--      + Giá combo (combo_price): 559.000đ
--      + Giá huy chương (medal_price): 79.999đ
--    - Trong bảng `tours`, Tour ID 17 ('Trải Nghiệm Thành Đẳng') hiện có:
--      + combo_price: 559.000đ (ĐÃ CÓ)
--      + medal_price: 0đ (CHƯA CÓ GIÁ HUY CHƯƠNG 79.999đ!)
--    - NHẮC NHỞ FOUNDER:
--      Trước khi mở chú thích để DROP bảng `addon_services`, Founder cần kiểm tra
--      và cập nhật giá huy chương 79.999đ cho Tour 17 trên giao diện quản trị tour
--      hoặc chạy lệnh: UPDATE tours SET medal_price = 79999 WHERE id = 17;
--      để không bị thất lạc cấu hình giá huy chương này.
--
-- 3. HƯỚNG DẪN CHẠY TRONG PHPMYADMIN (TAB SQL):
--    - Bước 1: Dán toàn bộ file vào tab SQL và bấm "Thực hiện" (Go).
--    - Bước 2: Quan sát kết quả đối chiếu giữa addon_services và tours.
--    - Bước 3: Chỉ mở khối DROP (bỏ /* và */) ở Phần B khi đã cập nhật xong Tour 17.
-- =============================================================================
-- Chọn đúng database đích trong phpMyAdmin/MySQL client trước khi chạy.

-- =============================================================================
-- PHẦN A: KHẢO SÁT CHỈ ĐỌC (AN TOÀN - KHÔNG THAY ĐỔI DỮ LIỆU)
-- =============================================================================

SELECT '--- [1. KIỂM TRA SỰ TỒN TẠI VÀ SỐ DÒNG CỦA CÁC BẢNG TRONG DATABASE THẬT] ---' AS inspection_step;

SELECT 
    table_name AS 'Tên bảng',
    table_rows AS 'Số dòng ước tính',
    engine AS 'Storage Engine',
    create_time AS 'Thời gian tạo'
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('addon_services', 'booking_addons');

-- -----------------------------------------------------------------------------
-- 2. Kiểm tra chi tiết nội dung bảng addon_services (Cột chuẩn: default_price, combo_price, medal_price)
-- -----------------------------------------------------------------------------
SELECT '--- [2. CHI TIẾT NỘI DUNG BẢNG ADDON_SERVICES (DÒNG ID 8)] ---' AS inspection_step;

SET @sql_inspect_addon = IF(
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'addon_services') > 0,
    'SELECT id, name, category, default_price, combo_price, medal_price, status, created_at FROM addon_services ORDER BY id ASC',
    'SELECT "addon_services: Bảng không tồn tại trong database (Đã bỏ qua an toàn)" AS inspection_result'
);
PREPARE stmt_addon FROM @sql_inspect_addon;
EXECUTE stmt_addon;
DEALLOCATE PREPARE stmt_addon;

-- -----------------------------------------------------------------------------
-- 3. Kiểm tra số dòng bảng booking_addons (Kỳ vọng trong DB thật: 0 dòng)
-- -----------------------------------------------------------------------------
SELECT '--- [3. KIỂM TRA SỐ DÒNG BẢNG BOOKING_ADDONS] ---' AS inspection_step;

SET @sql_inspect_booking_addons = IF(
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_addons') > 0,
    'SELECT "booking_addons" AS table_name, COUNT(*) AS total_rows FROM booking_addons',
    'SELECT "booking_addons: Bảng không tồn tại trong database (Đã bỏ qua an toàn)" AS inspection_result'
);
PREPARE stmt_ba FROM @sql_inspect_booking_addons;
EXECUTE stmt_ba;
DEALLOCATE PREPARE stmt_ba;

-- -----------------------------------------------------------------------------
-- 4. ĐỐI CHIẾU TRỰC TIẾP GIÁ TOUR 17 VỚI DÒNG ADDON_SERVICES ID 8
-- -----------------------------------------------------------------------------
SELECT '--- [4. ĐỐI CHIẾU GIÁ TOUR 17 (THÀNH ĐẲNG) VỚI ADDON ID 8 TRƯỚC KHI DROP] ---' AS inspection_step;

SELECT 
    t.id AS 'ID Tour',
    t.name AS 'Tên Tour',
    t.combo_price AS 'Tour combo_price',
    t.medal_price AS 'Tour medal_price (Hiện tại)',
    a.combo_price AS 'Addon combo_price (Gốc)',
    a.medal_price AS 'Addon medal_price (Gốc: 79.999đ)',
    CASE 
        WHEN t.medal_price = 79999 AND t.combo_price = 559000 THEN '✅ ĐÃ ĐỒNG BỘ ĐẦY ĐỦ: An toàn để DROP bảng addon_services!'
        WHEN t.combo_price = 559000 AND (t.medal_price IS NULL OR t.medal_price = 0) 
             THEN '⚠️ CẢNH BÁO: Tour 17 đã có combo_price 559k nhưng medal_price đang là 0đ! Hãy cập nhật tours.medal_price = 79999 trước khi DROP!'
        ELSE '⚠️ CẦN KIỂM TRA LẠI: Chưa khớp cả giá combo và giá huy chương!'
    END AS 'Trạng thái đồng bộ'
FROM tours t
LEFT JOIN addon_services a ON a.id = 8
WHERE t.id = 17;


-- =============================================================================
-- PHẦN B: LỆNH XÓA BẢNG (CHỈ BẬT SAU KHI FOUNDER ĐÃ DUYỆT VÀ CẬP NHẬT XONG TOUR 17)
-- =============================================================================
/*
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Xóa bảng chi tiết đặt dịch vụ phụ trợ (đang rỗng)
DROP TABLE IF EXISTS booking_addons;

-- 2. Xóa bảng dịch vụ phụ trợ
DROP TABLE IF EXISTS addon_services;

SET FOREIGN_KEY_CHECKS = 1;

SELECT '✅ ĐÃ DROP THÀNH CÔNG 2 BẢNG ADDON_SERVICES VÀ BOOKING_ADDONS!' AS final_result;
*/
