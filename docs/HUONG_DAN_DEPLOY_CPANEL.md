# Hướng Dẫn Triển Khai `https://matxanh.online` Trên cPanel (Một App Node.js — Phương án B2)

> **Nguyên tắc cách ly tuyệt đối:**
> - Chỉ dùng **DUY NHẤT** tên miền `matxanh.online` (KHÔNG tạo, KHÔNG dùng subdomain `ai.matxanh.online`).
> - Trang thật `noibomatxanh.online` đang chạy song song trên cùng hosting (`103.124.95.161`). **Tuyệt đối không đụng** vào thư mục, database, file cấu hình hay migration của trang thật.
> - Mọi tệp của `matxanh.online` đặt trong thư mục riêng **nằm ngoài `public_html`**, dùng database MySQL riêng + user MySQL riêng + dữ liệu **100% ẩn danh**.
> - Chỉ dùng **1 Setup Node.js App** phiên bản **Node.js `18.20.8`**. Không Python App, không Render.com.

Hai gói deploy đã được đóng gói sẵn trong thư mục `deploy/` (bản **TourOS AI V2 — 13 công cụ**):
- `deploy/touros_backend.zip` (197 tệp, ~1,43 MB — mã nguồn Node.js + lõi AI V2 + 14 tài liệu KB + bản build frontend `public/` kèm Leaflet cục bộ, đã loại `node_modules`, `.env*`, file dump `.sql`, ảnh upload thật trong `uploads/bills/`, `ai-service/`).
- `deploy/touros_db_seed.zip` (5 tệp, ~15,3 KB — `schema.sql`, `migrations/010_ai_v2_hitl_and_notifications.sql`, `seed_matxanh_demo.sql`, `seed-matxanh-demo.js`, `README_DB_SEED.md`).

> **Thứ tự nâng cấp từ V1 lên V2 (giữ nguyên dữ liệu hiện có):**
> 1. **Sao lưu DB** riêng của `matxanh.online` qua phpMyAdmin → Export.
> 2. **Import migration** `migrations/010_ai_v2_hitl_and_notifications.sql` (chạy lại nhiều lần an toàn, idempotent, không chứa `USE`).
> 3. **Upload & giải nén** `deploy/touros_backend.zip` mới vào thư mục `matxanh_demo_app` (ngoài `public_html`).
> 4. **Đặt thêm các biến môi trường mới** (A1/A3/A5 bên dưới) trong Setup Node.js App.
> 5. Bấm **RESTART** Node.js App (không cần chạy lại NPM Install vì không thêm dependency ở backend; `leaflet` đã được Vite đóng gói sẵn trong `public/`).
> 6. **Nghiệm thu A1–A6** và kiểm tra kết nối outbound từ hosting tới `api.open-meteo.com` và `api.telegram.org`.

---

## Mục 1. Backup database và thư mục trang thật `noibomatxanh.online`

Thực hiện **TRƯỚC MỌI THAO TÁC** trên cPanel:

1. **Backup Database trang thật:**
   - cPanel → nhóm **Databases** → mở **phpMyAdmin**.
   - Cột trái chọn đúng database của trang thật `noibomatxanh.online`.
   - Tab **Export** → chọn **Quick** → Format **SQL** → bấm **Export** (hoặc **Go**) để tải file `.sql` về máy tính cá nhân và cất nơi an toàn.
2. **Backup mã nguồn & file upload trang thật:**
   - cPanel → nhóm **Files** → mở **File Manager**.
   - Mở thư mục chứa ứng dụng/web của `noibomatxanh.online` (thường là `public_html` hoặc thư mục app Node riêng của trang thật).
   - Chọn toàn bộ → bấm **Compress** → chọn **Zip Archive** → tải file backup `.zip` về máy cá nhân (sau khi tải xong nên xóa file backup tạm trên host để tránh đầy dung lượng).
   - Ngoài ra có thể vào cPanel → **Files** → **Backup** → **Download a Full Account Backup** nếu hosting bật tính năng này.

---

## Mục 2. Xóa app Python đang tạo dở gắn vào `matxanh.online/`

1. cPanel → nhóm **Software** → mở **Setup Python App**.
2. Tìm dòng có cột **URI** là **`matxanh.online`** (trước đó gắn với `Application root: matxanh_ai_service`).
3. Bấm biểu tượng **chỉnh sửa (bút chì)** hoặc **Delete / Destroy** → xác nhận **Destroy** để giải phóng hoàn toàn đường dẫn `matxanh.online/`.
   - *Kiểm tra lại:* tuyệt đối không bấm nhầm vào bất kỳ app nào gắn với `noibomatxanh.online`.
4. (Tùy chọn dọn dẹp) Vào **File Manager** → xóa thư mục cũ `matxanh_ai_service` (nếu có) nằm ngang hàng `public_html`.

---

## Mục 3. Tạo database + user MySQL riêng, import `touros_db_seed.zip` & cách reset dữ liệu demo

### 3.1 Tạo Database & User MySQL riêng
1. cPanel → nhóm **Databases** → mở **MySQL® Databases**.
2. Mục **Create New Database**:
   - Ô **New Database**: nhập tên riêng dễ phân biệt, ví dụ `matxanh_demo` → bấm **Create Database**.
   - *(cPanel sẽ tự gắn tiền tố tài khoản, ví dụ `usercp_matxanh_demo` — ghi lại chính xác tên đầy đủ này.)*
3. Mục **MySQL Users → Add New User**:
   - Ô **Username**: nhập tên riêng, ví dụ `mx_demo_u`.
   - Ô **Password** / **Password (Again)**: dùng **Password Generator** tạo mật khẩu mạnh → lưu lại.
   - Bấm **Create User**.
4. Mục **Add User To Database**:
   - Ô **User**: chọn user vừa tạo (`usercp_mx_demo_u`).
   - Ô **Database**: chọn database vừa tạo (`usercp_matxanh_demo`).
   - Bấm **Add**.
5. Màn hình **Manage User Privileges** — cấp **quyền MySQL tối thiểu cần có**:
   - Tick các quyền: **`SELECT`**, **`INSERT`**, **`UPDATE`**, **`DELETE`**, **`CREATE`**, **`ALTER`**, **`INDEX`**, **`REFERENCES`**.
   - *(Lý do cần `CREATE`/`ALTER`: hệ thống tự tạo và kiểm tra các bảng phụ `ai_booking_drafts`, `ai_metrics_logs`, `booking_bills` khi khởi động lần đầu.)*
   - Bấm **Make Changes**.

### 3.2 Đặt mật khẩu tài khoản demo (`DEMO_PASSWORD`) — KHÔNG dùng `123456`
File `seed_matxanh_demo.sql` KHÔNG chứa mật khẩu cứng; toàn bộ 10 tài khoản demo dùng placeholder `__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__`.

- **Cách A (khuyên dùng — dùng CLI sau khi upload ở Mục 4 & `npm install` ở Mục 6):**
  Trong Terminal của cPanel (hoặc máy local có `node`):
  ```bash
  cd ~/matxanh_demo_app
  DEMO_PASSWORD="MatKhauManhCuaBan!2026" node scripts/seed-matxanh-demo.js --hash-password
  ```
  Copy chuỗi hash `$2b$10$...` in ra, mở file `seed_matxanh_demo.sql` và thay `__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__` bằng chuỗi hash đó.
- **Cách B (chạy tự động cả schema + seed bằng CLI an toàn):**
  ```bash
  cd ~/matxanh_demo_app
  DB_HOST=localhost DB_USER=usercp_mx_demo_u DB_PASSWORD="MAT_KHAU_DB" DB_NAME=usercp_matxanh_demo DEMO_PASSWORD="MatKhauManhCuaBan!2026" node scripts/seed-matxanh-demo.js --confirm-matxanh-db
  ```
  *(Script sẽ tự chặn cứng nếu `DB_NAME`/`DB_USER` trùng với trang thật `noibomatxanh` hoặc `nhnoirtm_touros`, và từ chối mật khẩu yếu < 10 ký tự hoặc `123456`.)*

### 3.3 Import qua phpMyAdmin (nếu dùng Cách A)
1. Giải nén `deploy/touros_db_seed.zip` trên máy cá nhân để lấy `schema.sql` và `seed_matxanh_demo.sql`.
2. Đã thay placeholder hash trong `seed_matxanh_demo.sql` như bước 3.2.
3. cPanel → **Databases** → **phpMyAdmin**.
4. Cột trái **chọn ĐÚNG database riêng** `usercp_matxanh_demo` (kiểm tra kỹ thanh tiêu đề trên cùng!).
5. Tab **Import** → chọn **`schema.sql`** → bấm **Import / Go**.
6. Tab **Import** → chọn **`seed_matxanh_demo.sql`** → bấm **Import / Go**.
7. Kiểm tra nhanh: bảng `users` có **10 dòng**, `customers` có **30 dòng** (tất cả `@demo.touros.local`, CCCD `********0101..0130`), `tours` có **5**, `tour_schedules` có **12**, `bookings` có **15**.

### 3.4 Cách reset dữ liệu demo về trạng thái ban đầu
- **Qua phpMyAdmin:** chọn đúng database `usercp_matxanh_demo` → Import lại `schema.sql` (có `DROP TABLE IF EXISTS`) → Import lại `seed_matxanh_demo.sql` (đã thay bcrypt hash).
- **Hoặc qua Terminal (an toàn, có khóa chống nhầm DB thật):**
  ```bash
  cd ~/matxanh_demo_app
  DB_HOST=localhost DB_USER=usercp_mx_demo_u DB_PASSWORD="MAT_KHAU_DB" DB_NAME=usercp_matxanh_demo DEMO_PASSWORD="MatKhauManhCuaBan!2026" node scripts/seed-matxanh-demo.js --confirm-matxanh-db
  ```

---

## Mục 4. Upload và giải nén `touros_backend.zip` ngoài `public_html`

1. cPanel → nhóm **Files** → mở **File Manager**.
2. Ở thư mục gốc tài khoản (`/home/<user_cpanel>/` — **ngang hàng** với `public_html`, **KHÔNG nằm bên trong `public_html`**), bấm **+ Folder** tạo thư mục mới tên: **`matxanh_demo_app`**.
3. Mở thư mục `matxanh_demo_app` → bấm **Upload** → chọn file **`deploy/touros_backend.zip`**.
4. Quay lại File Manager → bấm chuột phải vào `touros_backend.zip` → **Extract** → đường dẫn giải nén giữ đúng `/home/<user_cpanel>/matxanh_demo_app`.
5. Xác nhận ngay trong `matxanh_demo_app/` đã có: `app.js`, `server.js`, `package.json`, `package-lock.json`, `.env.example`, `src/`, `public/index.html`, `scripts/seed-matxanh-demo.js`, `uploads/bills/`.
6. Xóa file `touros_backend.zip` sau khi giải nén để gọn ổ đĩa.

---

## Mục 5. Cấu hình **Setup Node.js App** trên cPanel

1. cPanel → nhóm **Software** → mở **Setup Node.js App** → bấm **CREATE APPLICATION**.
2. Điền chính xác từng ô:
   - **Node.js version:** **`18.20.8`**
   - **Application mode:** **`Production`**
   - **Application root:** **`matxanh_demo_app`**
   - **Application URL:** chọn dropdown **`matxanh.online`**, ô đường dẫn con bên cạnh **ĐỂ TRỐNG** (chạy ngay tại trang gốc `https://matxanh.online/`, không đường dẫn con).
   - **Application startup file:** **`server.js`**
3. Mục **Environment variables** — bấm **ADD VARIABLE** và khai báo đầy đủ:

| Name | Value (ví dụ / hướng dẫn) | Bắt buộc? |
| :--- | :--- | :---: |
| `NODE_ENV` | `production` | Có |
| `DB_HOST` | `localhost` | Có |
| `DB_PORT` | `3306` | Có |
| `DB_USER` | `usercp_mx_demo_u` (user riêng của `matxanh.online`) | Có |
| `DB_PASSWORD` | Mật khẩu user MySQL riêng | Có |
| `DB_NAME` | `usercp_matxanh_demo` (DB riêng của `matxanh.online`) | Có |
| `CORS_ORIGIN` | `https://matxanh.online` | Có |
| `JWT_SECRET` | Chuỗi ngẫu nhiên dài 64 ký tự | Có |
| `JWT_REFRESH_SECRET` | Chuỗi ngẫu nhiên khác 64 ký tự | Có |
| `PII_ENCRYPTION_KEY` | Đúng 64 ký tự hex (32 bytes) | Có |
| `ENABLE_AUTO_UNMASK` | `false` (giữ mặc định TẮT) | Có |
| `GEMINI_API_KEY` | Để trống nếu chạy Fallback; điền key thật sau khi tự test `curl` | Tùy chọn |
| `GEMINI_API_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | Nên đặt |
| `LLM_PROVIDER` | `gemini` | Nên đặt |
| `LLM_MODEL` | `gemini-2.5-flash` | Nên đặt |
| `EMBEDDING_MODEL` | `gemini-embedding-001` | Nên đặt |
| `SEMANTIC_CACHE_ENABLED` | `true` | Nên đặt |
| `SEMANTIC_CACHE_THRESHOLD_EMBEDDING` | `0.86` | Nên đặt |
| `SEMANTIC_CACHE_THRESHOLD_FALLBACK` | `0.50` | Nên đặt |
| `AI_DEMO_MODE` | `true` (đổi thành `false` để tắt toàn bộ `/demo/*` & `/demo-users`) | Nên đặt |
| `DEMO_AI_RPM` | `30` (giới hạn số request/phút cho `/demo/*`) | Nên đặt |
| `PUBLIC_WIDGET_RPM` | `20` | Nên đặt |
| `PUBLIC_WIDGET_DAILY_TOKEN_CAP` | `50000` | Nên đặt |
| `RAG_FALLBACK_MIN_VEC` | `0.24` | Nên đặt |
| `RAG_FALLBACK_MIN_BM25` | `12.0` | Nên đặt |
| `RAG_LIVE_MIN_VEC` | `0.45` *(giá trị khởi điểm — chưa hiệu chỉnh khi chưa có key)* | Tùy chọn |
| `RAG_LIVE_MIN_BM25` | `12.0` *(giá trị khởi điểm — chưa hiệu chỉnh khi chưa có key)* | Tùy chọn |
| `HITL_DRAFT_TTL_MINUTES` | `10` *(thời hạn hết hạn bản nháp HITL, phút — A3)* | Nên đặt |
| `WEATHER_API_BASE_URL` | `https://api.open-meteo.com/v1/forecast` *(miễn phí, CC BY 4.0 — A1)* | Nên đặt |
| `WEATHER_TIMEOUT_MS` | `8000` *(timeout gọi Open-Meteo, ms)* | Nên đặt |
| `WEATHER_MAX_RETRIES` | `1` *(số lần thử lại tối đa khi lỗi mạng/5xx/timeout)* | Nên đặt |
| `WEATHER_CACHE_TTL_MS` | `1800000` *(cache thời tiết 30 phút theo tọa độ + ngày)* | Nên đặt |
| `NOTIFY_MODE` | `dry_run` *(chọn `off` \| `dry_run` \| `live` — A5)* | Nên đặt |
| `TELEGRAM_BOT_TOKEN` | Token bot từ `@BotFather` *(chỉ điền khi `NOTIFY_MODE=live`, không commit/log)* | Tùy chọn |
| `TELEGRAM_CHAT_ID` | Chat ID mặc định cho allowlist nhóm nhận | Tùy chọn |
| `TELEGRAM_CHAT_ID_OPS` | Chat ID nhóm `ops_group` *(ghi đè mặc định nếu có)* | Tùy chọn |
| `TELEGRAM_CHAT_ID_SALE` | Chat ID nhóm `sale_team` | Tùy chọn |
| `TELEGRAM_CHAT_ID_HDV` | Chat ID nhóm `hdv_team` | Tùy chọn |
| `TELEGRAM_CHAT_ID_MGMT` | Chat ID nhóm `management` | Tùy chọn |
| `NOTIFY_MAX_LENGTH` | `1000` *(tối đa 4096 theo giới hạn Telegram Bot API)* | Nên đặt |
| `NOTIFY_USER_RPM` | `5` *(giới hạn tin/phút mỗi người dùng)* | Nên đặt |
| `NOTIFY_GLOBAL_RPM` | `20` *(giới hạn tin/phút toàn cục)* | Nên đặt |

> **Cách tự test `GEMINI_API_KEY` trước khi nạp vào cPanel** (key gửi qua header `x-goog-api-key`, KHÔNG gắn vào URL):
> ```bash
> curl -sS -X POST "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent" \
>   -H "Content-Type: application/json" -H "x-goog-api-key: $GEMINI_API_KEY" \
>   -d '{"contents":[{"parts":[{"text":"Xin chao"}]}]}'
>
> curl -sS -X POST "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent" \
>   -H "Content-Type: application/json" -H "x-goog-api-key: $GEMINI_API_KEY" \
>   -d '{"model":"models/gemini-embedding-001","content":{"parts":[{"text":"test"}]}}'
> ```

4. Bấm **CREATE** để lưu cấu hình ứng dụng. *(Chú ý: KHÔNG cần tạo file `.env` trong thư mục `public`; dùng trực tiếp mục Environment variables của cPanel để tránh lộ file.)*

---

## Mục 6. Run NPM Install, Ingest Embedding & Khởi động app

1. Ngay trong trang quản lý app Node.js vừa tạo, bấm nút **Run NPM Install** và chờ báo thành công.
2. *(Chỉ làm nếu đã nạp `GEMINI_API_KEY`)* — mở **Terminal** trên cPanel (hoặc SSH) và chạy:
   ```bash
   source ~/nodevenv/matxanh_demo_app/18/bin/activate
   cd ~/matxanh_demo_app
   npm run ai:ingest
   ```
   Lệnh này tính trước embedding 14 tài liệu (42 đoạn) và lưu cache vào `src/ai/data/embeddings_cache.json` kèm `embedding_model` + SHA-256 `corpus_hash` (tự tính lại nếu đổi model hoặc sửa tài liệu). Nếu chưa có key, app vẫn chạy bình thường ở chế độ Fallback (BM25 + TF-IDF).
3. Quay lại **Setup Node.js App** → bấm **RESTART** (hoặc **START APP**).
4. Kiểm tra sức khỏe ngay trên trình duyệt:
   - `https://matxanh.online/api/health` → trả `{"ok":true,...}`.
   - `https://matxanh.online/api/v1/ai/health` → trả `"kb_files":14,"kb_chunks":42` và `"llm_mode":"fallback_no_key"` (hoặc `"gemini_live"` nếu đã nạp key).
   - `https://matxanh.online/api/v1/db-test` → phải trả **`404`** (đã gỡ khỏi production).

---

## Mục 7. Checklist nghiệm thu toàn diện

- [ ] `https://matxanh.online/login` mở bình thường, đăng nhập được bằng tài khoản demo (email `@demo.touros.local` + mật khẩu `DEMO_PASSWORD` đã đặt, KHÔNG phải `123456`).
- [ ] **Public Widget** ở `/login` trả lời được câu hỏi công khai (cọc 50%, slot xe Hàm Lợn), có trích dẫn nguồn, từ chối câu hỏi hoa hồng/tài chính nội bộ và câu ngoài phạm vi.
- [ ] `https://matxanh.online/ai-demo` hiển thị đầy đủ bộ chuyển vai trò (Guest + các vai trò nội bộ), thẻ trạng thái động cơ AI (Gemini Live hoặc nhãn **"Chế độ không dùng key (Fallback)"**), công tắc **SSE Stream / Non-stream JSON**, thống kê **Cache HIT/MISS**, độ trễ, chi phí tiết kiệm.
- [ ] **Copilot Sidebar** trong giao diện TourOS sau khi đăng nhập hoạt động bình thường.
- [ ] **RAG có trích dẫn:** hỏi `"Chính sách đặt cọc bao nhiêu phần trăm?"` → trích `POL-BOOKING-2026`.
- [ ] **Agent + HITL 8 trường + nút Hủy:** dán tin nhắn khách có CCCD `001099000088` → hiện thẻ xác nhận 8 trường, CCCD che `********0088` → thử bấm **Hủy bản nháp** (không ghi DB) và thử **Xác nhận lưu đơn** (tạo mã đơn, vô hiệu hóa cache slot xe).
- [ ] **PII Guard:** hỏi đòi giải mã/xem 12 số CCCD → bị từ chối.
- [ ] **Semantic Cache:** hỏi 2 câu đồng nghĩa (cùng vai trò, cùng tuyến) → câu 2 hiện **Cache HIT**; đổi tuyến (Hàm Lợn → Tà Xùa) → **MISS**.
- [ ] **Tắt Demo khi nộp xong (nếu muốn):** đặt `AI_DEMO_MODE=false` → RESTART → `/api/v1/ai/demo-users` trả `403`.
- [ ] **A1 — Thời tiết thật (Open-Meteo):** hỏi `"Dự báo thời tiết Núi Hàm Lợn cuối tuần này?"` → trả nhiệt độ, mưa, gió, mức rủi ro quy ước (`Thuận lợi`/`Cần lưu ý`/`Cảnh báo`), `fetched_at` và dòng attribution `Weather data by Open-Meteo.com (CC BY 4.0)` (nếu hosting chặn outbound thì phải báo rõ `"không khả dụng"`, không bịa số).
- [ ] **A2/A3 — HITL nâng cao & Audit Log:** tạo bản nháp 8 trường → thấy đồng hồ đếm ngược 10 phút → thử sửa trường hợp lệ rồi bấm xác nhận (duyệt 2 lần không tạo đơn trùng); chuyển sang vai trò `founder` hoặc `operations` mở tab **Audit Log** kiểm tra không có PII nguyên bản.
- [ ] **A5 — Thông báo Telegram (13 công cụ):** ở `/ai-demo` vai trò `operations`, bấm mẫu **Gửi Telegram (HITL)** → kiểm tra bản nháp che PII và bấm xác nhận (`dry_run` báo `"đã mô phỏng"`, không gửi tin thật; xem lại ở tab **Thông báo**).
- [ ] **A6 — Bản đồ Leaflet cục bộ:** hỏi `"Quãng đường từ Big C Thăng Long đi Núi Hàm Lợn bao xa?"` → hiện `MapCard` có attribution `© OpenStreetMap contributors`, nhãn `"ước tính đường chim bay"`, nút **Mở Google Maps**; mở DevTools kiểm tra không có lỗi CSP và không tải JS từ CDN ngoài.
- [ ] **Kiểm tra kết nối outbound từ cPanel Terminal (nếu muốn dùng A1 live & A5 live):**
  ```bash
  curl -sI --max-time 8 "https://api.open-meteo.com/v1/forecast?latitude=21.31&longitude=105.79&daily=temperature_2m_max&forecast_days=1" | head -n 5
  curl -sI --max-time 8 "https://api.telegram.org" | head -n 5
  ```
  Nếu báo `Connection timed out` hoặc firewall chặn, liên hệ nhà cung cấp hosting mở outbound HTTPS (443); trong lúc chờ hệ thống vẫn chạy an toàn (`A1` trả `"không khả dụng"`, `A5` dùng `NOTIFY_MODE=dry_run`).
- [ ] **SSL/HTTPS:** cPanel → **SSL/TLS Status** → chạy **AutoSSL** cho `matxanh.online` nếu trình duyệt cảnh báo chưa có chứng chỉ.
- [ ] **KIỂM TRA TRANG THẬT:** mở `https://noibomatxanh.online` xác nhận đăng nhập, xem tour, dữ liệu vẫn hoạt động bình thường 100%, không bị ảnh hưởng gì.

---

## Mục 8. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| **Lỗi 404 / 503 từ Passenger** | Kiểm tra lại `Application startup file = server.js`, `Application root = matxanh_demo_app`, và xem log trong `matxanh_demo_app/startup.log` hoặc `stderr.log`. Bấm **RESTART** sau khi sửa biến môi trường. |
| **App sập ngay khi khởi động: `[DB CONFIG ERROR]`** | Thiếu một trong 4 biến `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` (code đã bỏ hoàn toàn mặc định hardcode). Kiểm tra lại mục Environment variables trong Setup Node.js App. |
| **Lỗi `Access denied` hoặc bảng `ai_*` chưa tạo được** | Sai mật khẩu/user DB hoặc user thiếu quyền `CREATE`/`ALTER`. Kiểm tra lại Mục 3.1. |
| **Hết RAM (Out of Memory trên shared hosting)** | Đảm bảo chỉ chạy **1** app Node duy nhất (đã xóa app Python cũ). Semantic cache trong Node đã giới hạn cứng tối đa 500 entries; nếu vẫn thiếu RAM có thể tạm đặt `SEMANTIC_CACHE_ENABLED=false` hoặc `npm install --omit=dev`. |
| **Key Gemini lỗi / 401 / 403 / 429 hết quota** | Hệ thống **không sập** và tự động chuyển sang chế độ Fallback có nhãn `"Chế độ không dùng key (Fallback)"`. Kiểm tra key bằng 2 lệnh `curl` ở Mục 5; key không bao giờ bị ghi vào log lỗi. |
| **Chat bị đứng không chạy từng chữ (SSE bị đệm bởi proxy LiteSpeed/Nginx)** | Trong trang `/ai-demo`, bỏ tick **SSE Stream** để chuyển sang chế độ **Non-stream JSON**; frontend cũng đã tích hợp tự động fallback 1 lần sang JSON nếu SSE kết thúc rỗng. |
| **Không ghi được `embeddings_cache.json` (lỗi quyền ghi `EACCES`/`EROFS`)** | App **không sập**, chỉ in cảnh báo và chạy memory-only/fallback. Nếu muốn lưu cache ra đĩa, cấp quyền ghi `755` cho thư mục `matxanh_demo_app/src/ai/data/`. |
