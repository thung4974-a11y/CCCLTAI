---
doc_id: "SOP-BOOKING-8F"
title: "SOP nhập khách 8 trường, xác thực cọc 50% và khắc huy chương"
category: "sop"
access_level: "internal"
effective_date: "2026-01-01"
version: "1.0"
tags: ["sop", "nhập khách", "8 trường", "cọc 50%", "huy chương", "bill", "hitl"]
---

# SOP nhập khách 8 trường, xác thực cọc 50% và khắc huy chương

## Danh sách 8 trường thông tin bắt buộc

Mỗi khi khách gửi tin nhắn đăng ký tour qua Zalo hoặc Messenger, nhân viên Sale phải thu thập và kiểm tra đủ 8 trường chuẩn sau trước khi lưu đơn:

1. **Họ và tên (`full_name`)**: Ghi đầy đủ dấu tiếng Việt, tối thiểu 2 từ (Title Case).
2. **Số CCCD (`citizen_id`)**: Đúng 12 chữ số phục vụ mua bảo hiểm du lịch và khai báo kiểm lâm. Dữ liệu thật phải được mã hóa AES-256-GCM khi lưu vào CSDL; khi hiển thị qua trợ lý AI chỉ lộ 4 số cuối (`********1234`).
3. **Ngày sinh (`dob`)**: Chuẩn hóa về định dạng `YYYY-MM-DD` (nhận diện cả `dd/mm/yyyy` và `dd-mm-yyyy`).
4. **Số điện thoại (`phone`)**: 10 chữ số đầu số Việt Nam (`03`, `05`, `07`, `08`, `09`). Chuyển `+84` về `0`.
5. **Email (`email`)**: Địa chỉ email hợp lệ để gửi xác nhận lịch trình và phiếu bảo hiểm. Nếu thiếu, hệ thống đánh dấu `missing_fields` để Sale bổ sung.
6. **Phương tiện (`transport`)**: Chỉ sử dụng một trong hai giá trị chuẩn:
   - `Combo (Có xe đưa đón)` — chiếm slot trên xe ô tô (`booked_car_pax`).
   - `Tự túc di chuyển` — không chiếm slot ô tô.
7. **Tên khắc huy chương (`medal_engraving`)**: Nội dung khắc lên huy chương hoàn thành đỉnh (hoặc ghi `"KHÔNG LẤY"` nếu khách không đặt huy chương).
8. **Chứng từ cọc 50% (`deposit_proof`)**: Đường dẫn ảnh/PDF biên lai chuyển khoản lưu tại `/uploads/bills/...`. Nếu khách mới báo miệng đã chuyển khoản, trợ lý phải cảnh báo Sale đính kèm ảnh bill thật trước khi bấm xác nhận.

## Quy trình Human-in-the-Loop (HITL) khi tạo đơn qua AI Copilot

- Sale dán tin nhắn thô của khách vào Copilot Sidebar.
- Lớp **PII Guard** của server tự động tách Email, CCCD 12 số, SĐT, Ngày sinh và thay bằng mã giữ chỗ (`<CCCD_1>`, `<PHONE_1>`, `<DOB_1>`, `<EMAIL_1>`) trước khi gửi nội dung tới LLM.
- Trợ lý gọi công cụ `extract_booking_fields` và `create_draft_booking` để sinh **Action Card nháp** (chưa ghi vào cơ sở dữ liệu).
- Sale rà soát, bổ sung trường còn thiếu, đính kèm biên lai cọc 50% và bấm **Xác nhận tạo đơn**. Chỉ lúc này server mới giải mã tạm, mã hóa AES-256-GCM, ghi đơn và lưu nhật ký `audit_logs`.
