---
doc_id: "COM-10-RANKS"
title: "Quy chế hoa hồng và thăng cấp 10 bậc Ban Kinh doanh"
category: "commission"
access_level: "internal"
effective_date: "2026-01-01"
version: "1.0"
tags: ["hoa hồng", "thăng cấp", "10 bậc", "sale", "sale leader", "s1", "s3", "s4", "sl1"]
---

# Quy chế hoa hồng và thăng cấp 10 bậc Ban Kinh doanh

## Bảng tổng hợp 10 bậc Sale và Sale Leader

Hệ thống TourOS áp dụng đồng bộ quy chế hoa hồng 10 bậc (5 bậc Cấp 1 từ `s1` đến `s5` và 5 bậc Cấp 2 từ `sl1` đến `sl5`). Doanh thu tính hoa hồng dựa trên số tiền thực thu (`paid_amount`) của các đơn booking chưa hủy.

| Mã bậc | Vị trí | Cấp | Hoa hồng cá nhân | Hoa hồng đội nhóm | Điều kiện đạt / thăng cấp | Ngưỡng trượt / giáng bậc |
|---|---|---|---:|---:|---|---|
| `s1` | Sale 1 | Cấp 1 | 8% | 0% | Pass phỏng vấn đầu vào | < 500.000đ |
| `s2` | Sale 2 | Cấp 1 | 9% | 0% | 2,5tr doanh thu / tháng | < 700.000đ |
| `s3` | Sale 3 | Cấp 1 | 10% | 0% | 3tr doanh thu / tháng | < 1.000.000đ |
| `s4` | Sale 4 | Cấp 1 | 9% | 2% | 3tr doanh thu / tháng + kèm 2 Sale 1 (`2s1`) | < 1.700.000đ |
| `s5` | Sale 5 | Cấp 1 | 9.5% | 2.5% | 9tr doanh thu / tháng + kèm 2 Sale 3 (`2s3`) | < 5.000.000đ |
| `sl1` | Sale Leader 1 | Cấp 2 | 10% | 4% | Phát triển 2 Sale 4/5 (`2s4,5`) + đạt chỉ tiêu văn phòng | < 6tr DT |
| `sl2` | Sale Leader 2 | Cấp 2 | 10% | 5% | Duy trì chỉ tiêu văn phòng | < 7tr DT |
| `sl3` | Sale Leader 3 | Cấp 2 | 10% | 6% | Phát triển 4 Sale 4/5 (`4s4,5`) + đạt chỉ tiêu mới | < 8tr DT |
| `sl4` | Sale Leader 4 | Cấp 2 | 10% | 7% | Phát triển 1 Sale Leader cấp dưới (`1sl`) + duy trì chỉ tiêu | < 8tr DT |
| `sl5` | Sale Leader 5 | Cấp 2 | 10% | 8% | Phát triển 2 Sale Leader cấp dưới (`2sl`) + đạt chỉ tiêu vùng | < 10tr DT |

## Nguyên tắc tính hoa hồng cá nhân và đội nhóm

- Hoa hồng cá nhân bằng tổng doanh thu thực thu của các đơn do nhân sự trực tiếp tạo (`creator_id`) nhân với `personal_rate`.
- Hoa hồng đội nhóm chỉ áp dụng cho `s4`, `s5` (khi được giao phụ trách đội trực tiếp) và `sl1..sl5` (Sale Leader). Doanh thu của nhân sự đã là Leader một đội độc lập khác sẽ không cộng dồn lên Leader cấp trên để tránh tính trùng.
- Ngay cả khi Leader không có doanh số cá nhân trong một đợt tour, Leader vẫn nhận đầy đủ hoa hồng đội nhóm từ doanh thu các thành viên trong đội.
- Khi cần tra cứu tiến độ thực tế của bản thân (ví dụ: *"tháng này còn thiếu bao nhiêu để lên Sale 4?"*), trợ lý bắt buộc gọi công cụ `get_my_commission_progress` để đối chiếu số liệu trực tiếp trong cơ sở dữ liệu thay vì tự ước lượng.

## Ví dụ tính điều kiện thăng cấp từ Sale 3 lên Sale 4

Một nhân sự bậc `s3` (Sale 3) muốn lên bậc `s4` (Sale 4) cần đáp ứng đồng thời hai điều kiện:
1. Đạt tối thiểu **3.000.000đ** doanh thu thực thu cá nhân trong tháng.
2. Kèm đủ **2 nhân sự Sale 1 (`2s1`)**.

Nếu hiện tại doanh thu tháng là 2.400.000đ và đang kèm 1 Sale 1, nhân sự còn thiếu **600.000đ doanh thu** và **1 Sale 1**.
