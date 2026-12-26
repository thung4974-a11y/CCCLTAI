# Hợp đồng API & SSE — TourOS AI Assistant (`docs/api-spec.md`)

Tài liệu đặc tả giao tiếp giữa **Frontend (React/TypeScript)**, **API Gateway (Express — `/api/v1/ai/*`)** và **AI Core Service (FastAPI — `:8000`)**.

---

## 1. Danh sách Endpoint chuẩn

| Endpoint (Express Gateway) | Endpoint (FastAPI) | Phương thức | Quyền truy cập | Mô tả |
|---|---|---|---|---|
| `/api/v1/ai/public/chat` | `/ai/public/chat` | `POST` | Public (ép `role=guest`, `scope=PUBLIC`) | Widget chỉ đọc cho khách chưa đăng nhập; áp dụng Rate Limit RPM + Daily Token Cap. |
| `/api/v1/ai/chat` | `/ai/chat` | `POST` | Đã đăng nhập (JWT) | Copilot Sidebar trả về luồng **SSE (`text/event-stream`)**. Gateway tự inject `x-touros-user-id`, `x-touros-role`, `x-touros-team-id`. |
| `/api/v1/ai/drafts/:draftId/confirm` | `/ai/drafts/{draft_id}/confirm` | `POST` | `nv_sale`, `lead_sale`, `operations`, `founder` | Xác nhận HITL để mã hóa CCCD và ghi đơn nháp 8 trường vào DB + `audit_logs` + vô hiệu hóa cache `tour_availability`. |
| `/api/v1/ai/metrics/summary` | `/ai/metrics/summary` | `GET` | `founder` (demo console đọc trực tiếp `:8000`) | Báo cáo Cache Hit Rate, LLM/API calls saved, chi phí trước/sau, độ trễ trung bình. |
| — | `/ai/demo-users` | `GET` | Demo Console | Danh sách 6 vai trò ẩn danh kèm số lượng tool & `access_level` được phép. |
| — | `/ai/cache/invalidate` | `POST` | Nội bộ Express | Xóa chủ động cache theo bucket (`["tour_availability"]`) khi có thay đổi booking/tour. |
| — | `/health` | `GET` | Public | Kiểm tra trạng thái `ai-service`, số chunk RAG và chế độ LLM (`gemini_live` / `deterministic_fallback`). |

---

## 2. Request Body mẫu (`/ai/chat` & `/ai/public/chat`)

```json
{
  "session_id": "sess_a1b2c3d4",
  "message": "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?",
  "role": "nv_sale",
  "user_id": 6,
  "team_id": 1,
  "use_cache": true,
  "rag_mode": "hybrid_rerank",
  "context": { "current_page": "/tours" }
}
```

> **Nguyên tắc bảo mật:** Khi đi qua Express Gateway (`POST /api/v1/ai/chat`), danh tính thực tế luôn lấy từ JWT (`req.user`) và truyền qua các header server-side (`x-touros-role`, `x-touros-user-id`, `x-touros-team-id`); không bao giờ tin tham số `user_id`/`role` do LLM hay client tự gửi.

---

## 3. Định dạng 8 SSE Events

Mọi sự kiện SSE tuân theo chuẩn `event: <name>\ndata: <json>\n\n`:

1. `cache_info`: `{ "hit": false, "similarity": 0.0, "saved_cost_usd": 0.0 }`
2. `tool_start`: `{ "step": 1, "tool": "check_car_slots", "args_preview": { "tour": "Núi Hàm Lợn" } }`
3. `tool_result`: `{ "step": 1, "tool": "check_car_slots", "latency_ms": 3, "status": "ok" }`
4. `citation`: `{ "doc_id": "POL-BOOKING-2026", "title": "...", "section": "...", "access_level": "public", "snippet": "...", "score": 0.92 }`
5. `token`: `{ "delta": "Đợt Hàm Lợn cuối tuần..." }`
6. `hitl_draft`: `{ "draft_id": "drf_abc123", "tour_schedule_id": 1, "fields": { "citizen_id_display": "********0088", ... }, "missing_fields": [], "warnings": [], "requires_confirm": true }`
7. `done`: `{ "tokens_in": 240, "tokens_out": 68, "ttft_ms": 2, "total_ms": 5, "mode": "deterministic_agent", "intent_bucket": "tour_availability", "security": { "blocked": false, "pii_redacted": [] } }`
8. `error`: `{ "code": "RATE_LIMITED", "message": "Bạn đã gửi quá 20 yêu cầu/phút..." }`

---

## 4. Xác nhận HITL (`POST /ai/drafts/{draft_id}/confirm`)

```json
{
  "edited_fields": {
    "full_name": "Nguyễn Minh Tuấn",
    "dob": "1999-05-14",
    "phone": "0900111088",
    "email": "tuannm@demo.touros.local",
    "transport": "Combo (Có xe đưa đón)",
    "medal_engraving": "MINH TUAN",
    "deposit_proof": "/uploads/bills/demo_bill_01.jpg",
    "seats": 1,
    "tour_schedule_id": 1
  }
}
```
Response trả về mã đơn `booking_code`, CCCD đã che `********0088`, `total_amount`, `deposit_50_percent`, `audit_logged: true` và `cache_invalidated_entries`.
