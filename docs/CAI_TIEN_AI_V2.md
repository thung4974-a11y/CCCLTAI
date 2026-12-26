# Báo Cáo Cải Tiến TourOS AI V2 (A1–A6)

> Tài liệu này ghi lại kết quả khảo sát hiện trạng (Bước 0), xác minh điều khoản dịch vụ chính thức, thiết kế kỹ thuật, bảng phân loại rủi ro 13 công cụ, kết quả kiểm thử chạy thật, quét rò rỉ, giả định, commit gợi ý và các bước triển khai thủ công cho bản nâng cấp TourOS AI V2 (Node.js `18.20.8` CommonJS trên cPanel shared hosting `https://matxanh.online`).

## 1. Hiện trạng trước cải tiến (Bước 0)

| Hạng mục khảo sát | Hiện trạng trước cải tiến | Hướng nâng cấp V2 |
| :--- | :--- | :--- |
| **(a) `get_weather_forecast` & `plan_route`** (`backend/src/ai/agent/tools.js`) | `get_weather_forecast` bị khóa sau cờ `ENABLE_LIVE_EXTERNAL_APIS=false` nên trả dữ liệu mùa vụ giả lập (`open-meteo-fallback`), timeout 4s, không retry, cache 3h. `plan_route` nhân hệ số đường bộ giả lập (`1.32`/`1.52`), không có `map_data` hay link Google Maps. | A1 gọi thật Open-Meteo (8s timeout, tối đa 1 retry, cache 30 phút, lỗi trả `"không khả dụng"` không bịa số, phân loại rủi ro + CC BY 4.0). A6 trả Haversine `"ước tính đường chim bay"`, link Google Maps không cần key, và sự kiện `map_data`. |
| **(b) `trekking_locations.json`** | Cả 6 tuyến trekking và 4 điểm đón đều có tọa độ `lat`/`lng` trong phạm vi Việt Nam (`lat` 21.00–22.62, `lng` 103.58–105.86), chưa có metadata xác minh nguồn. | A6 kiểm tra phạm vi VN và gắn `coord_verified: false` / `[CHƯA XÁC MINH]` cho các tọa độ tham khảo chưa đối chiếu GPS thực địa. |
| **(c) `audit_logs` & `ai_booking_drafts`** | `audit_logs` đã có; `ai_booking_drafts` thiếu `action_type`, `result_json`, `updated_at`, unique key `confirmed_booking_code`, TTL hardcode 15 phút, chưa có khóa chống duyệt đồng thời. | A3 thêm migration idempotent `010_ai_v2_hitl_and_notifications.sql`, TTL mặc định 10 phút (`HITL_DRAFT_TTL_MINUTES`), idempotency nguyên tử, whitelist `edited_args`, kiểm tra quyền sở hữu/RBAC, tab Audit Log không PII. |
| **(d) CSP / Helmet** (`backend/app.js`) | Đang tắt CSP (`contentSecurityPolicy: false`). | A6 bật CSP nghiêm ngặt: giữ `script-src 'self'`, chỉ nới `img-src` thêm `https://tile.openstreetmap.org`. |
| **(e) Chỗ gán cứng 12 công cụ** | `orchestrator.js` (`.slice(0, 12)`), `ai_gemini_live_and_fallback.test.js`, comment `tools.js`, `README.md`, `HUONG_DAN_DEPLOY_CPANEL.md`, `DEFENSE_KNOWLEDGE_PACK.md`. | A5 đồng bộ toàn bộ lên **13 công cụ** sau khi thêm `send_team_notification`. |

## 2. Xác minh điều khoản và tài liệu chính thức (ngày truy cập: 2026-12-26)

Toàn bộ URL dưới đây đã được kiểm tra trực tiếp HTTP 200 vào ngày `2026-12-26`:

| Nhà cung cấp / Thư viện | Đường dẫn chính thức | Nội dung đã xác minh |
| :--- | :--- | :--- |
| Open-Meteo Docs & Terms | https://open-meteo.com/en/docs · https://open-meteo.com/en/terms | Miễn phí phi thương mại (giới hạn tham khảo: 600/phút, 5.000/giờ, 10.000/ngày); không cần API key; yêu cầu ghi nguồn `Weather data by Open-Meteo.com (CC BY 4.0)`. |
| OpenStreetMap Tile Policy | https://operations.osmfoundation.org/policies/tiles/ | Bắt buộc attribution `© OpenStreetMap contributors`, gửi HTTP Referer/User-Agent chuẩn, không tải hàng loạt/offline. |
| Telegram Bot API & FAQ | https://core.telegram.org/bots/api · https://core.telegram.org/bots/faq | `POST /bot<TOKEN>/sendMessage`, tối đa **4.096 ký tự**, `parse_mode: "HTML"`; giới hạn ~1 tin/giây/chat, ~20 tin/phút/nhóm, ~30 tin/giây toàn cục. |
| Leaflet & Giấy phép | https://leafletjs.com/ · https://raw.githubusercontent.com/Leaflet/Leaflet/main/LICENSE | **BSD 2-Clause License**, thuần JavaScript, tự đóng gói qua npm + Vite (không CDN). |

## 3. Bảng trạng thái từng hạng mục

| Hạng mục | Trạng thái | Ghi chú kiểm chứng |
| :--- | :---: | :--- |
| **Bước 0 — Khảo sát & xác minh chính sách** | Đã làm | 7/7 URL chính thức HTTP 200 ngày 2026-12-26. |
| **A1 — Thời tiết thật (Open-Meteo)** | Đã làm | `ai_a1_weather.test.js` **7/7 PASS** + **Live Smoke PASS** (Hàm Lợn `2026-12-26`: 8.6–16.2°C, `Cần lưu ý`). Bypass Semantic Cache cho `weather` & `route`. *(Lưu ý: cần kiểm tra outbound Open-Meteo trên cPanel thật `[CHƯA KIỂM CHỨNG trên hosting]`.)* |
| **A2 — Mức rủi ro công cụ (`read \| reversible \| confirm`)** | Đã làm | `ai_a2_risk_levels.test.js` **5/5 PASS**; chặn mọi đường ghi trực tiếp cho công cụ `confirm`. |
| **A3 — HITL chắc hơn + Audit Log + Migration** | Đã làm | `ai_a3_hitl.test.js` **6/6 PASS** (đã test RAM mutex concurrent 2x). **Nhánh MySQL 8 `FOR UPDATE` & import migration `010_ai_v2_hitl_and_notifications.sql` trên MySQL thật:** `[CHƯA KIỂM CHỨNG]` (máy local không có `mysqld`/`docker`). |
| **A4 — Đánh giá RAG & Ma trận rò rỉ RBAC** | Đã làm | 45 câu viết tay phủ 14/14 tài liệu; `npm run eval:rag` & `ai_a4_rag_eval.test.js` **4/4 PASS**; RBAC leakage **0/8 (0.00%)**. **Chế độ `vector` (Gemini embedding thật):** `[CHƯA ĐO - cần GEMINI_API_KEY]`. |
| **A5 — Thông báo Telegram (13th tool)** | Đã làm | `ai_a5_telegram.test.js` **7/7 PASS** với mock `https.request` (`dry_run`, `live` 200, 401/429/500, PII scrub, `off`, chặn `chat_id` injection, rate limit). **Gửi Telegram `live` thật với bot token của người dùng:** `[CHƯA KIỂM CHỨNG]`. |
| **A6 — Bản đồ Leaflet cục bộ & CSP** | Đã làm | `ai_a6_maps.test.js` **5/5 PASS**; `frontend npm run build` PASS (4.93s, `leaflet` BSD-2-Clause bundle nội bộ, không CDN); CSP `script-src 'self'` và `img-src` chỉ nới `https://tile.openstreetmap.org`. |
| **Hoàn thiện — Đóng gói, Parity, `golden_ext`, Leak scan** | Đã làm | `golden_ext.json` **14/14 PASS** (chỉ có ở Node), Parity **Py 49/50 \| Node 50/50**, `touros_backend.zip` (197 file) & `touros_db_seed.zip` (5 file) clean-extract boot check PASS, 0 bí mật thật rò rỉ. |
| **Live Gemini Function Calling (13 công cụ) & Embedding** | `[CHƯA KIỂM CHỨNG]` | Bị bỏ qua (`SKIPPED`) do chưa nạp `GEMINI_API_KEY`. |

## 4. Phân loại mức rủi ro (`risk_level`) — 13 công cụ (A2 & A5)

| # | Tên công cụ | `risk_level` | Lý do phân loại |
| :---: | :--- | :---: | :--- |
| 1 | `search_knowledge_base` | `read` | Chỉ truy xuất tài liệu KB đã lọc theo `access_level`. |
| 2 | `get_available_tours` | `read` | Chỉ đọc lịch mở bán và sức chứa còn trống. |
| 3 | `check_car_slots` | `read` | Chỉ đọc số slot xe còn lại. |
| 4 | `calculate_tour_quote` | `read` | Chỉ tính báo giá dự kiến, không ghi dữ liệu. |
| 5 | `extract_booking_fields` | `read` | Bóc tách 8 trường trên chuỗi đã che PII, không ghi DB. |
| 6 | `create_draft_booking` | `confirm` | Liên quan tác vụ ghi đơn `bookings` — ép buộc chỉ tạo bản nháp chờ HITL xác nhận, không bao giờ ghi trực tiếp. |
| 7 | `get_my_commission_progress` | `read` | Chỉ đọc tiến độ hoa hồng trong phạm vi RBAC (`OWN`/`TEAM`/`GLOBAL`). |
| 8 | `get_weather_forecast` | `read` | Chỉ gọi Open-Meteo đọc dự báo thời tiết. |
| 9 | `plan_route` | `read` | Tính Haversine cục bộ và sinh `map_data`, không ghi dữ liệu. |
| 10 | `get_tour_manifest_masked` | `read` | Chỉ đọc danh sách đoàn với CCCD đã che 8 số đầu. |
| 11 | `suggest_hdv_assignment` | `read` | Chỉ gợi ý HDV trống lịch, chưa gán vào tour. |
| 12 | `get_finance_summary` | `read` | Chỉ đọc báo cáo tài chính (chỉ `lead_sale`/`lead_hdv`/`founder`). |
| 13 | `send_team_notification` | `confirm` | Gửi thông báo ra bên ngoài (Telegram) — ép buộc qua bản nháp HITL, kiểm tra allowlist người nhận và che PII. |

*(Cơ chế nhánh `reversible` đã được hiện thực và kiểm thử đầy đủ trong `orchestrator._runTool` + `ai_a2_risk_levels.test.js`: thực thi ngay và tự động ghi `audit_logs` `AI_REVERSIBLE_TOOL_EXEC`.)*

## 5. Thay đổi CSP (`backend/app.js`) & Thư viện mới

- **Thư viện thêm mới (chỉ trong `frontend/`):**
  - `leaflet` (**BSD 2-Clause License**, thuần JS — đóng gói qua Vite kèm CSS và 3 ảnh marker cục bộ, KHÔNG CDN).
  - `@types/leaflet` (chỉ devDependency cho TypeScript).
  - `backend/` **không thêm bất kỳ dependency nào**.
- **CSP trong `backend/app.js`:**
  ```
  default-src 'self'; base-uri 'self'; font-src 'self' data: https://fonts.gstatic.com;
  form-action 'self'; frame-ancestors 'self';
  img-src 'self' data: blob: https://tile.openstreetmap.org;
  object-src 'none'; script-src 'self'; script-src-attr 'none';
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; connect-src 'self'
  ```
  Giữ nguyên **`script-src 'self'`** (không `'unsafe-inline'`, không `'unsafe-eval'`, không CDN); chỉ bổ sung duy nhất `https://tile.openstreetmap.org` vào `img-src`.

## 6. Kết quả kiểm thử chạy thật (Node `v24.18.0` local)

> **Lưu ý minh bạch:** Máy cục bộ chạy Node `v24.18.0`; hosting cPanel mục tiêu chạy **Node `18.20.8`**. Mã nguồn chỉ sử dụng API tương thích Node 18 CommonJS (`https`, `crypto`, `URLSearchParams`, `engines: {"node": ">=18"}`).

### 6.1 Tổng hợp 15 bộ test AI + Schema + Startup (100% PASS)

| Bộ test | Kết quả |
| :--- | :--- |
| `tests/ai_a1_weather.test.js` | **7/7 offline PASS + Live Smoke PASS** (Open-Meteo Hàm Lợn: 8.6–16.2°C, `Cần lưu ý`) |
| `tests/ai_a2_risk_levels.test.js` | **5/5 PASS** (13/13 công cụ có `risk_level` hợp lệ) |
| `tests/ai_a3_hitl.test.js` | **6/6 PASS** (idempotency 2x -> 1 đơn, TTL `expired`, whitelist `edited_args`, phân quyền, Audit Log không PII, migration sạch) |
| `tests/ai_a4_rag_eval.test.js` + `npm run eval:rag` | **4/4 PASS** (45 câu viết tay, 14/14 docs, RBAC leakage **0/8 = 0.00%**, `vector` đánh dấu `[CHƯA ĐO]`) |
| `tests/ai_a5_telegram.test.js` | **7/7 PASS** (RBAC, `dry_run`, chặn `chat_id` injection, `off`, `live` 200, 401/429/500 không lộ secret, rate limit 5/phút) |
| `tests/ai_a6_maps.test.js` | **5/5 PASS** (tọa độ trong phạm vi VN, `"ước tính đường chim bay"`, SSE `event: map_data` & JSON, CSP header hợp lệ, không CDN) |
| `tests/ai_golden_ext.test.js` (`golden_ext.json`) | **14/14 PASS** *(tính năng mở rộng — **chỉ có ở Node**)* |
| `tests/ai_pii_guard.test.js` | **6/6 PASS** |
| `tests/ai_semantic_cache.test.js` | **0/32 False Positives**, 19/24 (79.2%) HIT trên nhóm cacheable tại ngưỡng `0.50` *(đã bypass `weather` & `route`)* |
| `tests/ai_out_of_scope_and_resilience.test.js` | **5/5 PASS** |
| `tests/ai_step3_data_and_ingest.test.js` | **4/4 PASS** |
| `tests/ai_gemini_live_and_fallback.test.js` | **5/5 offline PASS** (13 công cụ) \| **2 SKIPPED** `[CHƯA KIỂM CHỨNG]` |
| `tests/ai_parity_py_vs_node.test.js` | **Python 49/50 \| Node 50/50 \| Parity 49/50** (Node khắc phục D10; `golden_50.json` giữ nguyên không sửa) |
| `tests/schema_parity.test.js` | **7/7 PASS** (71 file JS trong `backend/src`, 0 lỗi cột) |
| `tests/verify_package_and_startup.test.js` | **6/6 PASS** (125 file syntax check, 45 core module require, `trust proxy=1`, `/api/health`, malformed URI guard) |

> **Ghi chú lỗi sẵn có ngoài phạm vi AI V2:** Trong `npm test` cũ, `backend/tests/finance_month.test.js:92` gán cứng `const futurePeriod = '2026-12';` giả định tháng hiện tại là `2026-11`; do ngày chạy hôm nay là `2026-12-26`, bài test cũ này trả `200 !== 400`. Không sửa file này vì không thuộc phạm vi A1–A6.

### 6.2 Kết quả `npm run eval:rag` (`eval/reports/`)

Chế độ `fallback_no_key` | Corpus hash: `fe4dfa0fab27184ef28d8f3fc211eed9911b39c87a7aac72e5b202e5380ba9c2` | 45 câu viết tay:

| Chế độ | Recall@1 | Recall@3 | Recall@5 | MRR |
| :--- | :---: | :---: | :---: | :---: |
| `bm25` | 95.6% | 100.0% | 100.0% | 0.9741 |
| `vector` | `[CHƯA ĐO - cần GEMINI_API_KEY]` | `[CHƯA ĐO]` | `[CHƯA ĐO]` | `[CHƯA ĐO]` |
| `hybrid` | 95.6% | 100.0% | 100.0% | 0.9778 |
| `hybrid_rerank` | 95.6% | 100.0% | 100.0% | 0.9778 |
| `fallback_tfidf_char` *(không phải Gemini embedding)* | 95.6% | 100.0% | 100.0% | 0.9741 |

### 6.3 Build Frontend, Clean-Extract Zip & Quét chuỗi rò rỉ

- **Frontend build:** `tsc -b && vite build` PASS (4.93s), đồng bộ sạch `frontend/dist/*` → `backend/public/`.
- **Đóng gói:**
  - `deploy/touros_backend.zip`: **197 files, 1,425,823 bytes** — `Forbidden files: []` (không `node_modules`, không `.env*` ngoài `.env.example`, không `.sql`, không ảnh thật `uploads/bills/*`).
  - `deploy/touros_db_seed.zip`: **5 files, 15,338 bytes** (`schema.sql`, `migrations/010_ai_v2_hitl_and_notifications.sql`, `seed_matxanh_demo.sql`, `seed-matxanh-demo.js`, `README_DB_SEED.md`).
- **Clean-extract boot check (`NODE_ENV=production`):**
  - `GET /api/health` → `200 OK`
  - `GET /api/v1/ai/health` → `200 OK` (`kb_files: 14, kb_chunks: 42, llm_mode: "fallback_no_key"`)
  - `GET /ai-demo` → `200 OK` (SPA)
  - `GET /login` → `200 OK` (SPA)
  - `GET /api/v1/db-test` → `404`
  - Header `Content-Security-Policy` có `img-src 'self' data: blob: https://tile.openstreetmap.org` và `script-src 'self'`.
- **Quét chuỗi rò rỉ trên cả 2 zip giải nén:**
  - `AIza`: **0 file**
  - `AQ.`: **0 file**
  - `tg_bot_token_live`: **0 file**
  - `password_literal_123456`: **0 file**
  - `nhnoirtm`: 2 file (`seed-matxanh-demo.js` ở cả 2 zip — chỉ là regex khóa an toàn chặn chạy nhầm DB thật)
  - `noibomatxanh`: 4 file (`seed-matxanh-demo.js`, `README_DB_SEED.md`, và comment mô tả URL ở `backend/src/utils/bookingBills.util.js:145`)

## 7. Danh sách file thay đổi chính & Gợi ý commit

Do workspace cục bộ không có `.git`, các commit được gợi ý theo đúng tiền tố `feat:` / `test:` / `docs:` để bạn áp dụng vào repo chính:

- `feat(ai-a1): integrate live Open-Meteo weather with risk levels and cache bypass` — `backend/src/ai/config.js`, `backend/src/ai/agent/tools.js`, `backend/src/ai/agent/orchestrator.js`, `backend/src/ai/cache/semanticCache.js`, `backend/tests/ai_a1_weather.test.js`, `backend/tests/ai_semantic_cache.test.js`
- `feat(ai-a2): enforce tool risk_level guard (read|reversible|confirm)` — `backend/src/ai/agent/tools.js`, `backend/src/ai/agent/orchestrator.js`, `backend/tests/ai_a2_risk_levels.test.js`
- `feat(ai-a3): harden HITL with TTL, idempotency, edited_args whitelist, Audit Log UI & migration 010` — `database/migrations/010_ai_v2_hitl_and_notifications.sql`, `backend/src/ai/db/aiDataStore.js`, `backend/src/ai/agent/tools.js`, `backend/src/ai/ai.controller.js`, `backend/src/ai/ai.routes.js`, `frontend/src/components/ai/BookingDraftActionCard.tsx`, `frontend/src/pages/AIDemoConsole.tsx`, `backend/tests/ai_a3_hitl.test.js`
- `test(ai-a4): add 45 hand-authored RAG eval queries and 7x5 RBAC leakage matrix` — `backend/src/ai/data/eval/rag_eval_45.json`, `backend/src/ai/scripts/evalRag.js`, `backend/package.json`, `eval/reports/*`, `backend/tests/ai_a4_rag_eval.test.js`
- `feat(ai-a5): add Telegram notifier (13th tool) via HITL and sync tool count to 13` — `backend/src/ai/notify/telegramNotifier.js`, `backend/src/ai/agent/rbac.js`, `backend/src/ai/agent/tools.js`, `backend/src/ai/agent/orchestrator.js`, `backend/src/ai/ai.controller.js`, `backend/src/ai/ai.routes.js`, `backend/tests/ai_gemini_live_and_fallback.test.js`, `backend/tests/ai_a5_telegram.test.js`
- `feat(ai-a6): add Haversine map_data, bundled Leaflet MapCard, and Helmet CSP` — `backend/src/ai/data/structured/trekking_locations.json`, `backend/app.js`, `frontend/package.json`, `frontend/src/components/ai/MapCard.tsx`, `frontend/src/components/ai/aiApi.ts`, `frontend/src/components/ai/CopilotSidebar.tsx`, `frontend/src/components/ai/PublicChatWidget.tsx`, `frontend/src/pages/AIDemoConsole.tsx`, `backend/tests/ai_a6_maps.test.js`
- `docs(ai-v2): add golden_ext, env examples, deploy guide, and V2 report` — `.env.example`, `backend/.env.example`, `backend/src/ai/data/eval/golden_ext.json`, `backend/tests/ai_golden_ext.test.js`, `README.md`, `docs/HUONG_DAN_DEPLOY_CPANEL.md`, `docs/bao-ve/DEFENSE_KNOWLEDGE_PACK.md`, `docs/CAI_TIEN_AI_V2.md`, `deploy/touros_backend.zip`, `deploy/touros_db_seed.zip`

## 8. Việc bạn cần làm thủ công

1. **Tạo bot Telegram (chỉ khi muốn chuyển từ `dry_run` sang `live`):**
   - Nhắn `@BotFather` → `/newbot` → lưu `TELEGRAM_BOT_TOKEN` (tuyệt đối không dán vào chat/GitHub).
   - Tạo nhóm Telegram nội bộ (ví dụ nhóm Vận hành, nhóm HDV), thêm bot vào nhóm, gửi 1 tin nhắn mẫu rồi lấy `chat_id` (thường là số âm `-100...`).
2. **Triển khai lên cPanel `https://matxanh.online` theo đúng thứ tự:**
   - Backup DB riêng → Import `migrations/010_ai_v2_hitl_and_notifications.sql` → Upload & giải nén `deploy/touros_backend.zip` → Thêm các biến môi trường mới (`HITL_DRAFT_TTL_MINUTES`, `WEATHER_*`, `NOTIFY_MODE=dry_run` trước rồi mới thử `live` nếu cần) → **RESTART** app.
3. **Kiểm tra kết nối outbound từ hosting cPanel:** chạy 2 lệnh `curl -sI --max-time 8` tới `api.open-meteo.com` và `api.telegram.org` (có sẵn trong `docs/HUONG_DAN_DEPLOY_CPANEL.md`).
4. **Kiểm thử phần `[CHƯA KIỂM CHỨNG]` sau khi có key/MySQL 8:**
   - Nạp `GEMINI_API_KEY` → chạy `npm run ai:ingest`, `npm run eval:rag` (lấp ô `vector`), và `node tests/ai_gemini_live_and_fallback.test.js`.
   - Đối chiếu tọa độ GPS thực địa cho các đỉnh núi trong `trekking_locations.json` nếu muốn gỡ nhãn `[CHƯA XÁC MINH]`.
   - Duyệt riêng đề xuất cập nhật `.github/workflows/` (không tự động sửa trong lần nâng cấp này).
