---
doc_id: "SOP-OPS-CAR-HDV"
title: "SOP điều phối slot ô tô, sức chứa đoàn và phân công HDV"
category: "sop"
access_level: "internal"
effective_date: "2026-01-01"
version: "1.0"
tags: ["slot xe", "ô tô", "car_slots", "max_pax", "hdv", "phân công", "bảo mật cccd"]
---

# SOP điều phối slot ô tô, sức chứa đoàn và phân công HDV

## Quản lý sức chứa đoàn và slot xe ô tô

Mỗi đợt khởi hành (`tour_schedules`) theo dõi đồng thời hai ngưỡng giới hạn riêng biệt:
- **Sức chứa toàn đoàn (`max_pax`)**: Tổng số khách tối đa của đợt tour (gồm cả khách đi xe và khách tự túc), tính trên các đơn không thuộc trạng thái `cancelled` và `forfeited`.
- **Slot ô tô (`car_slots` / `booked_car_pax`)**: Mặc định 16 chỗ cho xe 16 chỗ. Chỉ những đơn chọn phương tiện `Combo (Có xe đưa đón)` mới trừ vào `car_slots`.
- Công thức chỗ xe còn trống: `remaining_car_slots = max(0, car_slots - booked_car_pax)`.

Dữ liệu phương tiện, số lượng huy chương, tên khắc huy chương và ghi chú được lưu ở dạng JSON trong cột `bookings.special_request`.

## Quy tắc phân công Hướng dẫn viên (HDV)

- Một đợt tour có thể phân công **nhiều HDV** (`guide_id` là HDV chính và `guide_ids` là danh sách HDV hỗ trợ).
- Khi gợi ý phân công HDV cho đợt tour mới, Leader HDV hoặc Vận hành kiểm tra các nhân sự `nv_hdv` **không trùng khoảng ngày `start_date..end_date`** với bất kỳ đợt tour chưa hủy nào khác.
- Khi HDV xem danh sách đoàn qua trợ lý AI, thông tin CCCD luôn được **che 8 số đầu (`********1234`)** để đảm bảo an toàn dữ liệu cá nhân.
