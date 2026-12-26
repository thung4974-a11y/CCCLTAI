-- ====================================================================
-- MIGRATION 007: Thêm Role 'operations' (Vận hành) vào hệ thống TourOS
-- Chạy trên cPanel phpMyAdmin: Chọn database -> tab SQL -> Dán và bấm GO
-- ====================================================================

-- 1. Cập nhật ENUM cột role trong bảng users để chấp nhận giá trị 'operations'
ALTER TABLE users 
  MODIFY COLUMN role ENUM('founder', 'lead_sale', 'lead_hdv', 'nv_sale', 'nv_hdv', 'operations') NOT NULL;

-- 2. Tạo tài khoản mẫu thử nghiệm role Vận Hành (Mật khẩu: 123456)
INSERT INTO users (
  full_name, 
  email, 
  phone, 
  password_hash, 
  role, 
  level, 
  department, 
  status, 
  avatar_initials, 
  avatar_color,
  kpi_target
) VALUES (
  'Chuyên Viên Vận Hành',
  'vanhanh@matxanh.vn',
  '0988888888',
  '$2b$10$aQrL8uix6fvV42AJ3qIhQuB/0RpFoW1qhgVBeSZJ/7vdGWk/Fhaj2',
  'operations',
  'Vận hành',
  'Ban Vận Hành',
  'active',
  'VH',
  '#1e8a5a',
  100
) ON DUPLICATE KEY UPDATE 
  role = 'operations',
  level = 'Vận hành',
  department = 'Ban Vận Hành';
