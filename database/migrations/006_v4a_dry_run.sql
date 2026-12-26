-- =============================================================================
-- Migration: 006_v4a_dry_run.sql
-- Dự án: Tour OS
-- Cập nhật sửa lỗi #1109 (phpMyAdmin): 2026-10-14 20:55 (UTC+7)
-- Nguồn dữ liệu đối chiếu: Bản Export Production 11:18 ngày 14/10/2026
-- Tương thích: MySQL 8.0+ và MariaDB 10.x+
--
-- 1. MỤC ĐÍCH (CHẾ ĐỘ DRY-RUN / CHỈ ĐỌC 100%):
--    - Khảo sát và đối chiếu dữ liệu TRƯỚC KHI XÓA.
--    - Hoàn toàn KHÔNG CÓ lệnh DELETE, KHÔNG CÓ START TRANSACTION.
--    - Không làm thay đổi bất kỳ một dòng dữ liệu nào trong database.
--    - Chạy trọn vẹn trong MỘT LƯỢT DUY NHẤT trên phpMyAdmin (tab SQL).
--
-- 2. ĐỐI TƯỢNG KIỂM TRA CHUẨN XÁC THEO DATABASE THẬT:
--    - Tổng số khách hàng hiện tại: 23 khách (ID 11..14, 17..35).
--    - Số khách mục tiêu cần xóa: Đúng 16 khách mẫu/rác
--      (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34).
--    - Số khách thật ĐƯỢC GIỮ LẠI: Đúng 7 khách
--      (28, 29, 30, 31, 32, 33, và khách mới 35).
--    - Số đơn booking thật được bảo vệ: 2 đơn (Booking 41 của khách 35, Booking 42 của khách 28).
--
-- 3. KHẮC PHỤC TRIỆT ĐỂ LỖI #1109 TRONG PHPMYADMIN:
--    - Luôn chọn đúng database đích trong phpMyAdmin trước khi chạy (không hardcode tên DB thật).
--    - Toàn bộ các câu truy vấn thống kê đều có mệnh đề `FROM customers c` tường minh,
--      ngăn chặn việc phpMyAdmin tự động suy diễn sang schema `information_schema`.
-- =============================================================================

-- Chọn đúng database đích trong phpMyAdmin/MySQL client trước khi chạy.

-- =============================================================================
-- BƯỚC 1: KIỂM TRA STORAGE ENGINE CỦA CÁC BẢNG LIÊN QUAN
-- =============================================================================
SELECT '--- [1. KIỂM TRA STORAGE ENGINE CỦA CÁC BẢNG LIÊN QUAN] ---' AS check_step;

SELECT 
    table_name AS 'Tên bảng',
    engine AS 'Storage Engine',
    CASE 
        WHEN engine = 'InnoDB' THEN 'OK - Bảng sử dụng InnoDB hỗ trợ Transaction'
        ELSE '⚠️ CẢNH BÁO: Bảng không phải InnoDB'
    END AS 'Trạng thái Engine'
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('customers', 'bookings', 'vouchers');


-- =============================================================================
-- BƯỚC 2: LIỆT KÊ CÁC KHÓA NGOẠI THAM CHIẾU TỚI BẢNG CUSTOMERS
-- =============================================================================
SELECT '--- [2. KHÓA NGOẠI FORMAL THAM CHIẾU TỚI BẢNG CUSTOMERS] ---' AS check_step;

SELECT 
    table_name AS 'Bảng tham chiếu',
    column_name AS 'Cột khóa ngoại',
    constraint_name AS 'Tên ràng buộc'
FROM information_schema.key_column_usage
WHERE referenced_table_schema = DATABASE()
  AND referenced_table_name = 'customers';


-- =============================================================================
-- BƯỚC 3: QUÉT MỌI CỘT CUSTOMER_ID, CUSTOMERID, CLIENT_ID Ở CÁC BẢNG KHÁC
-- (Dynamic check: Tìm xem có bảng phụ nào khác đang liên kết khách hàng không)
-- =============================================================================
SELECT '--- [3. QUÉT TẤT CẢ CỘT THAM CHIẾU KHÁCH HÀNG Ở CÁC BẢNG KHÁC BOOKINGS & VOUCHERS] ---' AS check_step;

SELECT 
    table_name AS 'Bảng phát hiện',
    column_name AS 'Tên cột',
    data_type AS 'Kiểu dữ liệu'
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name NOT IN ('customers', 'bookings', 'vouchers')
  AND column_name IN ('customer_id', 'customerId', 'client_id');

-- Đánh giá tổng hợp bằng truy vấn có FROM chuẩn:
SELECT 
    CASE 
        WHEN COUNT(DISTINCT table_name) = 0 
        THEN '✅ AN TOÀN TUYỆT ĐỐI: Không có bất kỳ bảng nào khác tham chiếu tới khách hàng ngoài bookings và vouchers.'
        ELSE CONCAT('⚠️ PHÁT HIỆN BẢNG PHỤ: Cần kiểm tra thêm các bảng sau: ', GROUP_CONCAT(DISTINCT table_name))
    END AS 'Đánh giá liên kết toàn cục'
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name NOT IN ('customers', 'bookings', 'vouchers')
  AND column_name IN ('customer_id', 'customerId', 'client_id');


-- =============================================================================
-- BƯỚC 4: BẢNG THỐNG KÊ SỐ LƯỢNG TỔNG QUAN (ĐỐI CHIẾU VỚI DATABASE THẬT)
-- (Sử dụng mệnh đề FROM customers c tường minh, khắc phục 100% lỗi #1109)
-- =============================================================================
SELECT '--- [4. THỐNG KÊ SỐ LƯỢNG TỔNG QUAN THEO DATABASE THẬT] ---' AS check_step;

SELECT 
    -- Tổng số khách hiện tại trong hệ thống (kỳ vọng chuẩn: 23 khách)
    COUNT(*) AS 'Tổng khách hiện có (Kỳ vọng: 23)',
    
    -- Số khách trong 16 ID đủ điều kiện xóa (kỳ vọng chuẩn: 16 khách)
    COUNT(CASE 
        WHEN c.id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
         AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id)
        THEN 1 
    END) AS 'Số khách SẼ ĐƯỢC XÓA (Kỳ vọng: 16)',

    -- Số khách trong 16 ID bị chặn bởi khóa ngoại (kỳ vọng chuẩn: 0)
    COUNT(CASE 
        WHEN c.id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
         AND (
             EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
             OR EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id)
         )
        THEN 1 
    END) AS 'Số khách BỊ CHẶN KHÓA NGOẠI (Kỳ vọng: 0)',

    -- Số khách thật được bảo vệ giữ lại (kỳ vọng chuẩn: 7 khách)
    COUNT(CASE 
        WHEN c.id NOT IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
        THEN 1 
    END) AS 'Số khách thật ĐƯỢC GIỮ LẠI (Kỳ vọng: 7)'
FROM customers c;


-- =============================================================================
-- BƯỚC 5: DANH SÁCH CHI TIẾT CÁC KHÁCH TRONG 16 ID SẼ ĐƯỢC XÓA
-- (Bảo mật: Chỉ hiển thị ID và Họ tên, TUYỆT ĐỐI KHÔNG xuất phone, email, CCCD)
-- =============================================================================
SELECT '--- [5. DANH SÁCH 16 KHÁCH MẪU / RÁC ĐỦ ĐIỀU KIỆN XÓA] ---' AS check_step;

SELECT 
    c.id, 
    c.full_name, 
    c.created_at,
    'Hợp lệ - Không có đơn tour hoặc voucher ràng buộc' AS 'Đánh giá an toàn'
FROM customers c
WHERE c.id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id)
ORDER BY c.id ASC;


-- =============================================================================
-- BƯỚC 6: DANH SÁCH CÁC KHÁCH BỊ CHẶN BỞI KHÓA NGOẠI (NẾU CÓ)
-- (Kỳ vọng: 0 dòng)
-- =============================================================================
SELECT '--- [6. DANH SÁCH KHÁCH BỊ CHẶN BỞI KHÓA NGOẠI (KỲ VỌNG: TRỐNG / 0 DÒNG)] ---' AS check_step;

SELECT 
    c.id, 
    c.full_name,
    CASE 
        WHEN EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id) 
             AND EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id) 
             THEN '⚠️ BỊ CHẶN: Có cả Đơn tour (bookings) VÀ Voucher (vouchers)'
        WHEN EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id) 
             THEN '⚠️ BỊ CHẶN: Đang có Đơn đặt tour trong bảng bookings'
        WHEN EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id) 
             THEN '⚠️ BỊ CHẶN: Đang có Voucher trong bảng vouchers'
        ELSE 'Không bị chặn'
    END AS 'Lý do chặn'
FROM customers c
WHERE c.id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
  AND (
      EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
      OR EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id)
  )
ORDER BY c.id ASC;


-- =============================================================================
-- BƯỚC 7: DANH SÁCH 7 KHÁCH HÀNG THẬT ĐƯỢC BẢO TỒN NGUYÊN VẸN
-- (Kỳ vọng: Đủ 7 khách có ID 28, 29, 30, 31, 32, 33, 35)
-- =============================================================================
SELECT '--- [7. DANH SÁCH 7 KHÁCH HÀNG THẬT ĐƯỢC BẢO VỆ NGUYÊN VẸN] ---' AS check_step;

SELECT 
    c.id, 
    c.full_name, 
    c.created_at,
    (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.id) AS 'Số đơn booking liên kết'
FROM customers c
WHERE c.id NOT IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
ORDER BY c.id ASC;
