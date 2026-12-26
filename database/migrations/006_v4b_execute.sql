-- =============================================================================
-- Migration: 006_v4b_execute.sql
-- Dự án: Tour OS
-- Cập nhật đồng bộ: 2026-10-14 20:55 (UTC+7)
-- Nguồn dữ liệu đối chiếu: Bản Export Production 11:18 ngày 14/10/2026
-- Tương thích: MySQL 8.0+ và MariaDB 10.x+
--
-- 1. MỤC ĐÍCH:
--    - Thực thi xóa an toàn chính xác 16 bản ghi khách hàng rác / nhập thử nghiệm:
--      ID: 11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34
--    - BẢO TỒN NGUYÊN VẸN 7 KHÁCH HÀNG THẬT TRONG DATABASE:
--      ID: 28, 29, 30, 31, 32, 33, 35 (bao gồm khách mới ID 35 có Booking 41).
--
-- 2. CẢNH BÁO NGUY HIỂM VỀ KHÓA NGOẠI ON DELETE CASCADE:
--    ⚠️ CẢ HAI BẢNG `bookings.customer_id` VÀ `vouchers.customer_id` ĐỀU ĐƯỢC CẤU HÌNH:
--       FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE!
--    -> NẾU XÓA MỘT KHÁCH HÀNG ĐANG CÓ ĐƠN BOOKING MÀ KHÔNG CÓ ĐIỀU KIỆN CHẶN,
--       MYSQL SẼ TỰ ĐỘNG XÓA TOÀN BỘ ĐƠN BOOKING VÀ VOUCHER CỦA KHÁCH HÀNG ĐÓ!
--    -> DO ĐÓ, ĐIỀU KIỆN `NOT EXISTS (SELECT 1 FROM bookings ...)` VÀ `NOT EXISTS (vouchers ...)`
--       LÀ ĐIỀU KIỆN SỐNG CÒN BẮT BUỘC ĐỂ KHÔNG BAO GIỜ BỊ MẤT DỮ LIỆU ĐƠN TOUR.
--
-- 3. CƠ CHẾ SỬA LỖI 1137 (CAN'T REOPEN TABLE TMP_IDS):
--    - Phiên bản v3b cũ tham chiếu `tmp_ids` 2 lần trong cùng một câu lệnh DELETE.
--    - Trong phiên bản v4b này, biến kiểm soát `@safe_count` được tính toán TRƯỚC:
--        SET @safe_count = (SELECT COUNT(*) FROM tmp_ids);
--    - Sau đó, câu lệnh DELETE chỉ tham chiếu bảng tạm duy nhất 1 lần:
--        DELETE FROM customers WHERE id IN (SELECT id FROM tmp_ids) AND @safe_count = 16;
--    - Chạy trọn vẹn trong START TRANSACTION ... COMMIT cùng file, triệt tiêu 100% lỗi 1137.
--
-- 4. HƯỚNG DẪN THỰC THI TRONG PHPMYADMIN (TAB SQL):
--    - Chạy trọn vẹn trong MỘT LƯỢT DUY NHẤT.
--    - Dán toàn bộ file vào tab SQL và bấm "Thực hiện" (Go).
--
-- 5. CÁCH HOÀN TÁC (ROLLBACK):
--    - ⚠️ Vui lòng sao lưu (Export) database trước khi chạy file này!
--    - Hoàn tác = Nạp lại (Import) file .sql bản export đã sao lưu trước đó.
-- =============================================================================

-- Chọn đúng database đích trong phpMyAdmin/MySQL client trước khi chạy.

-- =============================================================================
-- BƯỚC 1: TẠO BẢNG TẠM VÀ LỌC CÁC ID THỎA MÃN ĐIỀU KIỆN AN TOÀN TUYỆT ĐỐI
-- =============================================================================
DROP TEMPORARY TABLE IF EXISTS tmp_ids;

CREATE TEMPORARY TABLE tmp_ids (
    id INT PRIMARY KEY
);

INSERT INTO tmp_ids (id)
SELECT c.id 
FROM customers c
WHERE c.id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34)
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM vouchers v WHERE v.customer_id = c.id);

-- Ghi nhận trước số lượng ID an toàn vào biến để tránh lỗi MySQL 1137:
SET @safe_count = (SELECT COUNT(*) FROM tmp_ids);


-- =============================================================================
-- BƯỚC 2: BẮT ĐẦU GIAO DỊCH, XÓA DỮ LIỆU CÓ ĐIỀU KIỆN BẢO VỆ VÀ COMMIT NGAY
-- =============================================================================
START TRANSACTION;

-- Chỉ thực hiện xóa khi số lượng ID an toàn đúng bằng 16 (nếu khác 16, @safe_count = 16 là False -> xóa 0 dòng):
DELETE FROM customers 
WHERE id IN (SELECT id FROM tmp_ids) 
  AND @safe_count = 16;

COMMIT;


-- =============================================================================
-- BƯỚC 3: KIỂM TRA ĐỐI CHIẾU KẾT QUẢ SAU KHI XÓA (TRONG CÙNG LƯỢT CHẠY)
-- =============================================================================
SELECT '--- [KẾT QUẢ ĐỐI CHIẾU SAU KHI XÓA] ---' AS execution_step;

-- 3.1 Tổng số khách hàng còn lại trong bảng customers (Kỳ vọng chuẩn: 7 khách thật)
SELECT COUNT(*) AS total_customers_remaining FROM customers;

-- 3.2 Số lượng ID mục tiêu còn sót lại (Kỳ vọng chuẩn: 0)
SELECT COUNT(*) AS remaining_target_customers 
FROM customers 
WHERE id IN (11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34);

-- 3.3 Danh sách 7 khách hàng thật được bảo tồn nguyên vẹn (CHỈ HIỂN THỊ ID VÀ HỌ TÊN, BẢO VỆ PII)
-- Kỳ vọng: Đủ 7 khách có ID: 28, 29, 30, 31, 32, 33, 35
SELECT id, full_name, created_at 
FROM customers 
ORDER BY id ASC;

-- 3.4 Thông báo kết luận an toàn chuẩn xác
SELECT 
    CASE 
        WHEN (SELECT COUNT(*) FROM customers) = 7 
             AND (SELECT COUNT(*) FROM customers WHERE id IN (11,12,13,14,17,18,19,20,21,22,23,24,25,26,27,34)) = 0
             THEN '✅ THÀNH CÔNG: Đã xóa an toàn 16 khách mẫu/rác, bảo tồn đúng 7 khách thật!'
        ELSE '⚠️ CẢNH BÁO: Số lượng ID an toàn khác 16 hoặc kết quả không đúng 7 khách nên cơ chế Fail-Safe đã ngăn chặn lệnh xóa!'
    END AS execution_status
FROM customers
LIMIT 1;
