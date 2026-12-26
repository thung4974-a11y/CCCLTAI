-- =============================================================================
-- Migration 008: Mở rộng ENUM status của bảng bookings thêm 'forfeited' (Bỏ cọc) và 'pending'
-- Hệ thống TourOS - Ngày tạo: 12/11/2026
-- LƯU Ý: KHÔNG TỰ Ý CHẠY TRÊN HOST. Chỉ chạy sau khi đã kiểm tra & backup DB.
-- Mục đích:
--   1. Hỗ trợ trạng thái 'forfeited' (Bỏ cọc) cho khách trong đoàn:
--      - Giữ lại bản ghi và paid_amount để vẫn tính hoa hồng trên tiền cọc đã thu.
--      - Giải phóng chỗ (không tính vào booked_pax / booked_car_pax).
--      - Không tính phần giá trị còn thiếu vào "Còn phải thu" / doanh thu tour.
--   2. Bổ sung 'pending' vào ENUM cùng với 'unpaid' để khớp hoàn toàn giữa code backend và schema.
-- =============================================================================

ALTER TABLE bookings
  MODIFY COLUMN status ENUM('unpaid', 'pending', 'deposited', 'paid', 'completed', 'cancelled', 'forfeited')
  DEFAULT 'unpaid';

-- Kiểm tra lại kiểu dữ liệu cột status sau migration
SHOW COLUMNS FROM bookings LIKE 'status';

-- =============================================================================
-- ROLLBACK (Chạy thủ công nếu cần khôi phục về ENUM ban đầu)
-- CẢNH BÁO QUAN TRỌNG: Phải chuyển các bản ghi có status 'forfeited' và 'pending'
-- về giá trị hợp lệ trong ENUM cũ TRƯỚC KHI ALTER TABLE, nếu không MySQL sẽ
-- báo lỗi Data truncated hoặc chuyển thành chuỗi rỗng ''.
-- =============================================================================
/*
UPDATE bookings SET status = 'unpaid' WHERE status = 'pending';

-- Chuyển các bản ghi Bỏ cọc về 'cancelled' (lưu ý: nếu rollback về code cũ, 'cancelled' sẽ không tính hoa hồng)
UPDATE bookings
SET status = 'cancelled',
    cancel_reason = COALESCE(NULLIF(cancel_reason, ''), 'Rollback from forfeited status')
WHERE status = 'forfeited';

ALTER TABLE bookings
  MODIFY COLUMN status ENUM('unpaid', 'deposited', 'paid', 'completed', 'cancelled')
  DEFAULT 'unpaid';
*/
