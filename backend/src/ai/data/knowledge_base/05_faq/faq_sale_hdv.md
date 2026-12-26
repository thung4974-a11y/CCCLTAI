---
doc_id: "FAQ-INTERNAL"
title: "Câu hỏi thường gặp nội bộ dành cho Sale và HDV"
category: "faq"
access_level: "internal"
effective_date: "2026-01-01"
version: "1.0"
tags: ["faq nội bộ", "sale", "hdv", "forfeited", "bỏ cọc", "hoa hồng leader", "đổi lịch"]
---

# Câu hỏi thường gặp nội bộ dành cho Sale và HDV

## Khi nào một đơn đặt chỗ chuyển sang trạng thái bỏ cọc (`forfeited`)?

Khi khách báo hủy dưới 72 giờ trước giờ khởi hành (không thuộc trường hợp bất khả kháng) hoặc không có mặt tại điểm đón. Tiền cọc khách đã nộp vẫn được giữ lại tính vào doanh thu thực tế của đợt tour, nhưng đơn không còn chiếm `booked_pax` hay `booked_car_pax`.

## Leader không tự chốt đơn trong một đợt tour có nhận hoa hồng đội nhóm không?

Có. Theo `tourCommission.util.js`, Leader (`sl1..sl5` hoặc `s4/s5` quản lý đội trực tiếp) vẫn nhận đầy đủ hoa hồng đội nhóm tính trên doanh thu thực thu (`paid_amount`) của các thành viên trong đội ở đợt tour đó.

## Nhân viên Sale có được xem doanh thu toàn công ty hoặc CCCD đầy đủ qua trợ lý AI không?

Không. Nhân viên `nv_sale` chỉ có phạm vi `OWN` (xem doanh số và tiến độ thăng cấp của chính mình). Không một vai trò nào được truy xuất CCCD nguyên bản 12 số qua trợ lý AI; mọi hiển thị đều được che 8 số đầu (`********1234`).
