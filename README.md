# TourOS AI V2 — Trợ Lý Du Lịch RAG, AI Agent & Semantic Cache

Hệ thống quản trị tour trekking (**TourOS**) tích hợp lõi **Trợ lý AI thuần Node.js 18** (phương án B2: **một ứng dụng Node.js duy nhất**, không Python App, không Redis, không dịch vụ ngoài ngoài Gemini API / Open-Meteo / Telegram tùy chọn).

- **Đề tài:** Đề tài 6 — Môn *Các công cụ lập trình AI* (Nhóm 8, lớp `261AI22001`).
- **Demo triển khai:** `https://matxanh.online` *(dữ liệu 100% ẩn danh, tách biệt hoàn toàn với hệ thống thực tế)*.
- **Repository:** `https://github.com/thung4974-a11y/CCCLTAI`.

---

## 1. Kiến trúc tổng quan

```text
Trình duyệt (Copilot Sidebar / Public Widget / /ai-demo / Leaflet MapCard)
        │  (cùng origin HTTPS, Helmet CSP: script-src 'self', img-src + tile.openstreetmap.org)
        ▼
Express Node.js 18 App (backend/server.js — một app duy nhất)
  ├── RBAC & PII Guard (che CCCD ********1234, chặn Prompt Injection)
  ├── Semantic Cache (phân vùng theo vai trò + Entity Anti-Collision; bypass weather/route)
  ├── Hybrid RAG (14 tài liệu .md / 42 đoạn: BM25 + Embedding Gemini + RRF + Rerank + access_level)
  ├── Agent Orchestrator (13 công cụ, phân mức rủi ro: read | reversible | confirm)
  │     ├── Thời tiết thật: Open-Meteo (8s timeout, retry 1, cache 30 phút, CC BY 4.0)
  │     ├── Bản đồ: Haversine "ước tính đường chim bay" + map_data + link Google Maps
  │     ├── HITL bắt buộc (TTL 10 phút, idempotency, whitelist edited_args, Audit Log)
  │     └── Thông báo Telegram (send_team_notification, NOTIFY_MODE=off|dry_run|live)
  ├── Fallback tự động khi thiếu GEMINI_API_KEY / API lỗi 401/429/5xx (không sập)
  └── MySQL 8 (dữ liệu TourOS + ai_booking_drafts, ai_metrics_logs, ai_notifications)
```

---

## 2. Chạy cục bộ bằng Docker *(chỉ để test/CI — cPanel không dùng Docker)*

> Yêu cầu đã cài Docker Desktop (hoặc Docker Engine + Compose v2). Tất cả cổng chỉ bind `127.0.0.1`.

```bash
# 1. Tạo file biến môi trường giả lập (KHÔNG commit .env.docker)
cp .env.docker.example .env.docker

# 2. Build ảnh Node 18, khởi động MySQL 8, nạp schema + migration 010 + seed ẩn danh, chạy app
npm run docker:up

# 3. Kiểm tra nhanh
curl -sS http://127.0.0.1:4000/api/health
curl -sS http://127.0.0.1:4000/api/v1/ai/health
curl -i  http://127.0.0.1:4000/api/v1/db-test   # phải trả 404 khi NODE_ENV=production

# 4. Chạy bộ test tự động bên trong container
npm run docker:test

# 5. Mở Adminer (tùy chọn)
docker compose --env-file .env.docker --profile tools up -d adminer

# 6. Tắt Docker (giữ dữ liệu volume; thêm -v để xóa sạch DB demo)
npm run docker:down
```

- Truy cập ứng dụng tại `http://127.0.0.1:4000/login` và bảng demo AI tại `http://127.0.0.1:4000/ai-demo`.
- Tài khoản demo dùng mật khẩu **`DEMO_PASSWORD`** trong `.env.docker` (mặc định ví dụ `ChangeMeDemoPass!2026`, không dùng `123456`).

---

## 3. Chạy cục bộ KHÔNG dùng Docker (Node.js 18+)

```bash
# 1. Cài dependencies
npm install
npm --prefix backend ci
npm --prefix frontend ci

# 2. Build frontend và đồng bộ vào backend/public
npm run build:all

# 3. Tạo backend/.env từ backend/.env.example (điền DB_* của MySQL 8 cục bộ)
cp backend/.env.example backend/.env

# 4. Khởi tạo schema & dữ liệu ẩn danh (yêu cầu DEMO_PASSWORD >= 10 ký tự)
DEMO_PASSWORD="YourStrongDemoPassword!2026" DB_HOST=127.0.0.1 DB_USER=touros_demo_user DB_PASSWORD="***" DB_NAME=touros_docker_demo node backend/scripts/seed-matxanh-demo.js --confirm-matxanh-db

# 5. Chạy server (mặc định chế độ không key & NOTIFY_MODE=dry_run)
npm --prefix backend start
```

---

## 4. Biến môi trường chính

Xem mẫu đầy đủ tại [`.env.example`](.env.example), [`backend/.env.example`](backend/.env.example) và [`.env.docker.example`](.env.docker.example).

| Nhóm | Biến tiêu biểu | Mặc định an toàn |
| :--- | :--- | :--- |
| **Cơ sở dữ liệu** | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Bắt buộc (không có giá trị mặc định hardcode) |
| **Bảo mật & Auth** | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `PII_ENCRYPTION_KEY`, `ENABLE_AUTO_UNMASK` | `ENABLE_AUTO_UNMASK=false` |
| **AI & Gemini** | `GEMINI_API_KEY`, `LLM_MODEL`, `EMBEDDING_MODEL`, `SEMANTIC_CACHE_ENABLED`, `AI_DEMO_MODE` | Trống → tự chạy Fallback không key |
| **HITL & Thời tiết** | `HITL_DRAFT_TTL_MINUTES`, `WEATHER_API_BASE_URL`, `WEATHER_TIMEOUT_MS`, `WEATHER_CACHE_TTL_MS` | `10` phút / Open-Meteo `8000ms` / cache `30` phút |
| **Telegram (A5)** | `NOTIFY_MODE`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID*`, `NOTIFY_MAX_LENGTH`, `NOTIFY_USER_RPM` | `NOTIFY_MODE=dry_run` (không gửi thật) |
| **Demo seed** | `DEMO_PASSWORD` | Bắt buộc >= 10 ký tự, cấm `123456` |

---

## 5. Kiểm thử, đánh giá RAG, Lint & Quét bí mật

```bash
npm run lint           # ESLint 8 tối thiểu (lỗi cú pháp, no-undef, no-redeclare, cảnh báo unused)
npm run test:ci        # Chạy toàn bộ 15 bộ test AI V2 + Schema + Startup (không cần key)
npm run scan:secrets   # Quét AIza, AQ., token Telegram, mật khẩu cứng, tên DB/domain cấm
npm --prefix backend run eval:rag   # Đánh giá RAG 45 câu viết tay + ma trận RBAC 7x5 -> eval/reports/
```

---

## 6. Triển khai lên cPanel (`https://matxanh.online`)

Deploy production vẫn là **duy nhất 1 Setup Node.js App (`Node 18.20.8`)** — **không** dùng Docker trên cPanel:

```bash
npm run build:all        # Build frontend/dist -> backend/public
npm run package:deploy   # Đóng gói deploy/touros_backend.zip theo allowlist (không .env/node_modules/.sql)
```

Xem hướng dẫn từng bước đầy đủ (backup DB, import migration `010_ai_v2_hitl_and_notifications.sql`, cấu hình biến môi trường, nghiệm thu và xử lý sự cố) tại [`docs/HUONG_DAN_DEPLOY_CPANEL.md`](docs/HUONG_DAN_DEPLOY_CPANEL.md).

---

## 7. Cấu trúc thư mục

```text
.
├── backend/                 # Ứng dụng Express Node.js 18 (deploy chính lên cPanel)
│   ├── app.js, server.js    # Khởi động server, Helmet CSP, trust proxy, routes
│   ├── src/ai/              # Lõi AI V2: rag/, agent/, cache/, notify/, llm/, db/, scripts/
│   ├── scripts/             # seed-matxanh-demo.js (có Production Isolation Guard)
│   ├── public/              # Bản build SPA (gitignore, tái lập bằng `npm run build:all`)
│   └── tests/               # Bộ kiểm thử AI V2, Schema, Startup và nghiệp vụ TourOS
├── frontend/                # Giao diện React 18 + Vite + Tailwind + Leaflet cục bộ
├── database/                # schema.sql, seed_matxanh_demo.sql, migrations/ (001..010)
├── scripts/                 # Công cụ workspace: scan-secrets, package-deploy, sync-public, run-ci-tests
├── eval/reports/            # Báo cáo đánh giá RAG CSV/JSON/Markdown
├── docs/                    # Báo cáo V2, hướng dẫn deploy cPanel, kịch bản test 60 lượt, tài liệu bảo vệ
├── ai-service/              # Bản tham chiếu Python/FastAPI cũ (KHÔNG deploy, loại khỏi zip)
├── Dockerfile               # Multi-stage Node 18 slim (non-root) cho test/CI cục bộ
├── docker-compose.yml       # db (mysql:8.0) + seed + app + adminer (profile tools)
├── .github/                 # CI (lint, test, test-node20, docker-build, secret-scan), CODEOWNERS, dependabot
└── CONTRIBUTING.md          # Quy ước nhánh, commit, PR, rà soát chéo và khai báo công cụ AI
```

---

## 8. Giới hạn đã biết

- **Gemini live API & vector embedding:** cần nạp `GEMINI_API_KEY` để hiệu chỉnh ngưỡng `RAG_LIVE_MIN_VEC` / `RAG_LIVE_MIN_BM25` và lấp ô `vector` trong `eval/reports/`.
- **Khoảng cách bản đồ (`plan_route`):** tính theo Haversine (`ước tính đường chim bay`), không gọi dịch vụ định tuyến đường bộ công cộng; tọa độ tham khảo trong `trekking_locations.json` đang gắn cờ `[CHƯA XÁC MINH]` cho tới khi đối chiếu GPS thực địa.
- **Ngưỡng rủi ro thời tiết (A1):** là ngưỡng quy ước nội bộ của nhóm đặt tại `backend/src/ai/config.js`, không phải chuẩn cảnh báo khí tượng quốc gia.
- **Test cũ ngoài phạm vi AI V2:** `backend/tests/finance_month.test.js:92` gán cứng `futurePeriod = '2026-12'`, nên khi ngày hệ thống là `2026-12-26` bài test này lệch kỳ vọng; `npm run test:ci` chạy độc lập 15 bộ test AI V2 + Schema + Startup.
- **Quyền sở hữu thư mục (`CODEOWNERS`):** cần bổ sung GitHub handle chính xác của 3 thành viên còn lại (đã đánh dấu `# TODO` trong `.github/CODEOWNERS`).
