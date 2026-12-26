---
doc_id: "FIN-ADMIN-RULES"
title: "Quy chuẩn tính doanh thu, chi phí 8 hạng mục và phân quyền quản trị"
category: "finance"
access_level: "management"
effective_date: "2026-01-01"
version: "1.0"
tags: ["tài chính", "doanh thu", "phương án c", "chi phí", "lợi nhuận ròng", "founder", "operations"]
---

# Quy chuẩn tính doanh thu, chi phí 8 hạng mục và phân quyền quản trị

## Công thức Doanh thu thực tế (Dòng tiền Phương án C)

Doanh thu thực tế được ghi nhận theo **ngày khách nộp tiền vào hệ thống**:
- **Khoản 1 (Tiền cọc / thanh toán ban đầu)**: Ghi nhận vào tháng của `created_at` với giá trị `min(deposit_amount, paid_amount)` (hoặc toàn bộ `paid_amount`).
- **Khoản 2 (Tiền tất toán còn lại)**: Ghi nhận vào tháng của `updated_at` với giá trị `paid_amount - Khoản 1`.
- Loại trừ hoàn toàn các đơn `cancelled`. Các đơn `deposited`, `paid`, `completed` và `forfeited` đều được tính phần tiền thực thu.

## 8 hạng mục chi phí của một đợt tour

1. Chi phí ăn uống (`cost_food`)
2. Chi phí dụng cụ, lều trại (`cost_equipment`)
3. Chi phí huy chương (`cost_medal`)
4. Chi phí bảo hiểm (`cost_insurance`)
5. Chi phí xe đưa đón (`cost_transport`)
6. Thù lao HDV thực tế (`cost_guide_custom`)
7. Hoa hồng Sale (tính tự động theo quy chế 10 bậc `s1..s5`, `sl1..sl5`)
8. Các chi phí phát sinh khác đã lưu của đợt tour (`costs`).

Lợi nhuận ròng = Tổng doanh thu thực thu – Tổng chi phí thực tế.

## Ranh giới bảo mật giữa Founder (Admin) và Vận hành (Operations)

- **Founder (`GLOBAL`)**: Xem đầy đủ doanh thu, chi phí, lợi nhuận ròng, bảng lương và các chi phí đang chờ duyệt (`pending`).
- **Operations (`GLOBAL` phi tài chính)**: Xem được lịch tour, sức chứa, `car_slots`, danh sách đoàn và phân công HDV; **tuyệt đối bị chặn** không được xem doanh thu, lợi nhuận, bảng lương hoặc gọi công cụ `get_finance_summary`.
