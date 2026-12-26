# Báo Cáo Thêm Docker, Vệ Sinh Repository & Cập Nhật CI

> **Phạm vi:** Chuẩn bị Docker cục bộ để kiểm thử/CI, vệ sinh mã nguồn trước khi đưa lên GitHub (chưa push), bổ sung `scan:secrets`, `package:deploy`, tài liệu nhóm (`README.md`, `CONTRIBUTING.md`, `CODEOWNERS`), CI (`lint`, `test`, `test-node20`, `docker-build`, `secret-scan`) và Dependabot.  
> **Deploy production trên cPanel KHÔNG thay đổi:** vẫn là duy nhất 1 Setup Node.js App (`Node 18.20.8`, `deploy/touros_backend.zip`).  
> **Ngày báo cáo:** 2026-12-26

---

## 1. Bảng trạng thái từng hạng mục

| Hạng mục | Trạng thái | Ghi chú kiểm chứng |
| :--- | :---: | :--- |
| **`Dockerfile` nhiều tầng (`node:18-slim`, non-root `node`, `HEALTHCHECK`)** | Đã kiểm chứng (chạy thật) | Đã build ảnh `touros-copy-app` & `touros-copy-seed` thành công trên Docker `29.10.2` (đã sửa dòng 31 thành `RUN mkdir -p ./uploads/bills` vì không có `.gitkeep`). |
| **`docker-compose.yml` (`db` MySQL 8, `seed`, `app`, `adminer` profile `tools`)** | Đã kiểm chứng (chạy thật) | Đã chạy `npm run docker:up` (exit `0`): `db` `Up (healthy)`, `seed` `Exited (0)`, `app` `Up (healthy)` (`node-v18.20.8`) trên `127.0.0.1:4000` & `127.0.0.1:3307`. |
| **`.env.docker.example`, `.dockerignore`, `.gitattributes`** | Đã kiểm chứng (chạy thật) | Đã copy sang `.env.docker` (gitignored); `DB_NAME=touros_docker_demo`, `DB_USER=touros_demo_user` vượt qua Production Isolation Guard khi chạy seed thật. |
| **Root `package.json` (`lint`, `test:ci`, `scan:secrets`, `build:all`, `package:deploy`, `docker:*`)** | Đã kiểm chứng (chạy thật) | Đã chạy thật toàn bộ script local lẫn `docker:up`, `docker:test`, `docker:down`. |
| **`.gitignore` (chặn `.env*`, dump `.sql`, `*.zip`, `embeddings_cache.json`, `uploads/bills/*`, `backend/public/`, legacy SQL có credentials)** | Đã làm | Giữ `!.env.example`, `!.env.docker.example`, `!backend/.env.example`, `!backend/uploads/bills/.gitkeep`. |
| **`npm run scan:secrets` (`scripts/scan-secrets.js`)** | Đã làm | Đã chạy thật trên repo (`EXIT=0`, `442` file, `0` vi phạm + cảnh báo 9 file gitignored local gồm `.env.docker`) và test âm tính trên `AIza...` giả (`EXIT=1`). |
| **`npm run package:deploy` (`scripts/package-deploy.js`)** | Đã làm | Pure Node 18 (không cần Python/zip CLI), allowlist nghiêm ngặt. Đóng gói `deploy/touros_backend.zip` (**164 tệp, 1.420.072 bytes**), `testzip()=None`, `forbidden=[]`. |
| **`ai-service/` README & `requirements.txt`** | Đã làm | Đã xác nhận `ai-service/README.md` ghi rõ *"Bản tham chiếu Python (KHÔNG deploy)"* và `requirements.txt` không chứa bí mật. |
| **`README.md`, `CONTRIBUTING.md`, `.github/CODEOWNERS`** | Đã làm | `CODEOWNERS` đã điền đủ 4 handle GitHub thật (`@thung4974-a11y`, `@Lervan`, `@caotienbach530-beep`, `@ductaik6`) đúng bảng rà soát chéo. |
| **`.eslintrc.cjs`, `.github/workflows/ci.yml`, `.github/dependabot.yml`** | Đã làm | Hai job bắt buộc giữ đúng tên **`lint`** và **`test`** (Node 18, không matrix); thêm **`test-node20`**, **`docker-build`**, **`secret-scan`**. Đã chạy thật `lint` (`EXIT=0`), `tsc` (`EXIT=0`), `test:ci` (`15/15 PASS`), `docker:test` trên Node `v18.20.8` (`15/15 PASS`). |
| **Sửa lỗi `no-undef` (`thangParam`) & làm sạch URL test** | Đã làm | Sửa `ReferenceError` thật tại `dashboard.controller.js:881`; đổi URL test `noibomatxanh.online` → `example.com` trong `booking_multiple_bills.test.js` (`7/7 PASS`). |
| **Kiểm chứng Docker + import MySQL 8 sạch (`docker:up`, `/api/health`, `/ai-demo`, `/login`, đăng nhập demo, Copilot/Public Widget RAG, `docker:test`)** | **Đã kiểm chứng (chạy thật)** | Docker Desktop `29.10.2` / Compose `v5.8.1`: MySQL 8.0 tạo sạch **20 bảng**, seed thành công (`users=10, bookings=15, customers=30`), `/api/v1/db-test` trả **`404`**, `npm run docker:test` **`15/15 PASS`** trên **`node-v18.20.8`**. *(Chưa kiểm chứng live Gemini vì chưa nạp `GEMINI_API_KEY`.)* |

---

## 2. Phát hiện bảo mật quan trọng từ `npm run scan:secrets`

> **CẢNH BÁO ĐỎ — CẦN BẠN KIỂM TRA LỊCH SỬ GIT NGAY:**  
> Lần chạy `scan:secrets` đầu tiên phát hiện **2 file SQL cũ trong `database/` chứa email và mật khẩu admin thật dạng rõ (đã ẩn giá trị tại đây)**:
> 1. `database/clean_reset.sql` (dòng 4, 48)
> 2. `database/create_admin.sql` (dòng 3, 20)
>
> Ngoài ra có 2 tài liệu nội bộ cũ đề cập domain sản xuất: `BAO_CAO_HIEN_TRANG.md` và `TAI_LIEU_CACH_TINH_01_ADMIN.md`.
>
> **Hành động đã thực hiện:** Đã thêm cả 4 file (cùng `Tour_Web_Database_Management_Audit.docx`) vào `.gitignore` và loại 2 file SQL khỏi `.dockerignore` (không tự ý xóa file trên máy của bạn).  
> **Việc bạn phải làm:** Nếu bất kỳ file nào trong số trên từng được push lên repository GitHub public, hãy **đổi ngay mật khẩu admin đó** và bỏ theo dõi file khỏi git.

---

## 3. Output kiểm thử chạy thật

### 3.1. Kiểm thử Docker Desktop `29.10.2` / Compose `v5.8.1` (Node `v18.20.8` + MySQL `8.0`)

| Lệnh / Kiểm tra | Mã thoát | Tóm tắt output thật |
| :--- | :---: | :--- |
| `npm run docker:up` | **`0`** | `touros-copy-db-1` `Up (healthy)` (`127.0.0.1:3307->3306`), `touros-copy-seed-1` `Exited (0)`, `touros-copy-app-1` `Up (healthy)` (`127.0.0.1:4000->4000`, `Node: v18.20.8`, `Environment: production`). |
| `logs seed` + kiểm tra MySQL 8 sạch | **`0`** | **20 bảng** (`ai_booking_drafts`, `ai_metrics_logs`, `ai_notifications`, `audit_logs`, `booking_bills`, `bookings`, `costs`, `customers`, `payroll_periods`, `payroll_records`, `salary_configs`, `team_member_requests`, `team_members`, `teams`, `tour_price_tiers`, `tour_schedules`, `tours`, `user_salary_overrides`, `users`, `vouchers`). Số dòng: `users=10`, `teams=3`, `tours=5`, `tour_schedules=12`, `customers=30`, `bookings=15`, `costs=6`, `salary_configs=10`, `vouchers=4`, `ai_*=0`. |
| `GET /api/health` | **`0`** | `HTTP=200` `{"ok":true}` |
| `GET /api/v1/ai/health` | **`0`** | `HTTP=200` `runtime: "node-v18.20.8"`, `kb_files: 14`, `kb_chunks: 42`, `llm_mode: "fallback_no_key"`, `storage_mode: "memory_fallback"`, `semantic_cache_enabled: true`. |
| `HEAD /ai-demo` & `HEAD /login` | **`0`** | Cả hai trả `HTTP/1.1 200 OK`; CSP giữ `script-src 'self'` và chỉ nới `img-src ... https://tile.openstreetmap.org`. |
| `GET /api/v1/db-test` | **`0`** | **`HTTP=404`** (`Cannot GET /api/v1/db-test`). |
| `POST /api/v1/auth/login` (tài khoản demo) | **`0`** | `status: 200`, `success: true`, `hasToken: true`, `role: "founder"` *(không lưu mật khẩu hay JWT)*. |
| `POST /api/v1/ai/chat` (Copilot, Fallback) | **`0`** | Câu giá tour: `200 OK`, `tool_trace: ["calculate_tour_quote"]`, nhãn `"Chế độ không dùng key (Fallback)"`. Câu chính sách cọc: `200 OK`, `citations_count: 3`, `citation_docs: ["POL-BOOKING-2026"]`. |
| `POST /api/v1/ai/public/chat` (Public Widget) | **`0`** | Câu giá tour: `200 OK`, `tool_trace: ["calculate_tour_quote"]`. Câu đồ leo núi: `200 OK`, `citations_count: 3`, `citation_docs: ["POL-SAFETY-GEAR"]`. |
| `npm run docker:test` | **`0`** | `=== TourOS CI Test Suite (Node v18.20.8, 15 suites) ===` → **`=== ✅ ALL 15 CI SUITES PASSED ===`** (A1 live Open-Meteo smoke PASS, A4 `hybrid_rerank` R@1=95.6% / R@5=100.0% / MRR=0.9778 / RBAC 0/8 rò rỉ, Parity chạy Node-only `50/50 PASS`, Schema `7/7`, Startup `6/6` trên 125 file JS). |
| `npm run docker:down` | **`0`** | Gỡ sạch container và network `touros-copy_default`; `ps -a` trống. |

*(Lưu ý khi debug Docker: đã sửa 3 điểm thực tế — `Dockerfile` dòng 31 `RUN mkdir -p ./uploads/bills`, `scripts/docker-test.js` cô lập `DB_*` + `--no-deps` + mount `frontend/src:ro`, và `backend/tests/ai_parity_py_vs_node.test.js` bỏ qua tham chiếu Python khi chạy môi trường Node-only để CI/Docker xanh mà không ghi đè báo cáo Python vs Node local.)*

### 3.2. Kiểm thử cục bộ sau khi cập nhật (Node `v24.18.0`)

| Lệnh đã chạy | Mã thoát | Tóm tắt output thật |
| :--- | :---: | :--- |
| `npm run lint` | **`0`** | `✖ 32 problems (0 errors, 32 warnings)` (toàn bộ 32 cảnh báo là `no-unused-vars` cũ không chặn; 0 lỗi cú pháp / 0 `no-undef`). |
| `Push-Location frontend; npx tsc -p tsconfig.json --noEmit` | **`0`** | Không có lỗi TypeScript. |
| `npm run scan:secrets` | **`0`** | `Files inspected: 442`, `✅ CLEAN: 0 secrets or forbidden references detected.` *(kèm `[WARN]` 9 file gitignored local: 5 `.env*` gồm `.env.docker`, 2 SQL legacy, 2 tài liệu nội bộ cũ)*. |
| `node scripts/scan-secrets.js --dir <tmp_fake_AIza>` | **`1`** | `❌ FOUND 1 POTENTIAL SECRET/POLICY VIOLATION(S): [google_gemini_api_key] leak.js:1 -> const k = "AIza[REDACTED]";` |
| `node backend/tests/booking_multiple_bills.test.js` | **`0`** | `✅ TẤT CẢ 7/7 BỘ TEST MULTIPLE BOOKING BILLS ĐỀU THÀNH CÔNG!` |
| `npm run test:ci` | **`0`** | `=== ✅ ALL 15 CI SUITES PASSED ===` (gồm cả đối chiếu Python `49/50` \| Node `50/50`, Node khắc phục D10; 2 live test Gemini `SKIPPED — CHƯA KIỂM CHỨNG`). |
| `npm run package:deploy` + Python `zipfile.testzip()` | **`0`** | `deploy/touros_backend.zip (164 tệp, 1,420,072 bytes)`, `testzip()=None`, `forbidden=[]`. |
| `node backend/scripts/seed-matxanh-demo.js --dry-run` | **`0`** | `schema.sql` (15 `CREATE TABLE`), `seed_matxanh_demo.sql` (10 nhóm `INSERT INTO`), placeholder mật khẩu = `CÓ`, chứa định danh DB thật = `KHÔNG`. |
| YAML validation (`docker-compose.yml`, `ci.yml`, `dependabot.yml`) | **`0`** | `CI jobs: ['lint', 'test', 'test-node20', 'docker-build', 'secret-scan']`; `test` = Node `18`; `test-node20` = Node `20`. |

---

## 4. Danh sách file mới và file đã sửa

### File mới
- `Dockerfile`
- `.env.docker.example`
- `.dockerignore`
- `.gitattributes`
- `package.json` & `package-lock.json`
- `.eslintrc.cjs`
- `scripts/scan-secrets.js`
- `scripts/sync-public.js`
- `scripts/package-deploy.js`
- `scripts/run-ci-tests.js`
- `scripts/docker-test.js`
- `CONTRIBUTING.md`
- `.github/CODEOWNERS`
- `.github/dependabot.yml`
- `docs/DOCKER_VA_REPO.md`

### File đã sửa
- `docker-compose.yml` *(thay bản cũ có Redis / Python `ai-service` / mật khẩu `root` bằng stack tối giản `db` + `seed` + `app` + `adminer` profile `tools`, cổng chỉ bind `127.0.0.1`)*
- `.gitignore`
- `README.md`
- `.github/workflows/ci.yml`
- `backend/src/controllers/dashboard.controller.js` *(sửa lỗi `no-undef` `thangParam` trong `getSaleOverview`)*
- `backend/src/utils/bookingBills.util.js` *(đổi domain ví dụ trong comment sang `example.com`)*
- `backend/tests/booking_multiple_bills.test.js` *(đổi URL test `noibomatxanh.online` sang `example.com`)*
- `backend/tests/ai_parity_py_vs_node.test.js` *(bỏ qua tham chiếu Python khi chạy môi trường Node-only như Docker/CI, giữ nguyên xác minh Node 50/50 và không ghi đè báo cáo Python vs Node local)*
- `backend/scripts/test-auth-security.js` *(bỏ mật khẩu cứng `'admin123'`)*

---

## 5. Đề xuất chia 5 Pull Request (PR1–PR5)

Workspace cục bộ hiện không có `.git` (`Test-Path .git = False`), nên bạn đưa các thay đổi vào bản clone repo `CCCLTAI` và chia nhánh theo đúng 5 PR sau:

- **PR1 — `chore/docker-local-stack`:**
  - Files: `Dockerfile`, `docker-compose.yml`, `.env.docker.example`, `.dockerignore`, `.gitattributes`, `scripts/docker-test.js`, `package.json` (các script `docker:*`).
  - Commit: `chore(docker): add multi-stage Node 18 Dockerfile and local MySQL 8 compose stack`
- **PR2 — `chore/repo-hygiene-and-security`:**
  - Files: `.gitignore`, `scripts/scan-secrets.js`, `scripts/sync-public.js`, `scripts/package-deploy.js`, `scripts/run-ci-tests.js`, `package.json`, `package-lock.json`.
  - Commit: `chore(repo): harden .gitignore, add secret scanner and reproducible allowlist packager`
- **PR3 — `docs/readme-contributing-codeowners`:**
  - Files: `README.md`, `CONTRIBUTING.md`, `.github/CODEOWNERS`, `docs/DOCKER_VA_REPO.md`.
  - Commit: `docs(repo): update README, CONTRIBUTING, CODEOWNERS and add Docker/repo readiness report`
- **PR4 — `chore/ci-node18-and-dependabot`:**
  - Files: `.eslintrc.cjs`, `.github/workflows/ci.yml`, `.github/dependabot.yml`.
  - Commit: `chore(ci): migrate CI to Node 18 lint/test checks, add optional jobs and dependabot`
- **PR5 — `fix/lint-undef-and-test-cleanup`:**
  - Files: `backend/src/controllers/dashboard.controller.js`, `backend/src/utils/bookingBills.util.js`, `backend/scripts/test-auth-security.js`, `backend/tests/booking_multiple_bills.test.js`, `backend/tests/ai_parity_py_vs_node.test.js`.
  - Commit: `fix(backend): define thangParam in getSaleOverview and make tests CI/Node-only safe`

---

## 6. Việc bạn cần tự làm để đẩy lên GitHub

*(Phần Docker cục bộ, import MySQL 8 sạch, kiểm tra endpoint, Copilot/Public Widget fallback và `npm run docker:test` trên Node `v18.20.8` đã được chạy xong và đạt 100% ở Mục 3.1.)*

1. **Kiểm tra Git index trước khi push** (trong bản clone repo `CCCLTAI`):
   - Nếu `backend/public/` đang bị track: chạy `git rm -r --cached backend/public`.
   - Kiểm tra xem `database/clean_reset.sql` hoặc `database/create_admin.sql` có từng nằm trong lịch sử git không: `git log --all --stat -- database/clean_reset.sql database/create_admin.sql`. Nếu có, **đổi ngay mật khẩu admin đó** và cân nhắc gỡ khỏi git.
2. **`.github/CODEOWNERS`:** đã cập nhật đủ 4 handle GitHub thật (`@thung4974-a11y`, `@Lervan`, `@caotienbach530-beep`, `@ductaik6`).
3. **Chạy `npm run scan:secrets`** trong bản clone repo trước khi commit để xác nhận `0` vi phạm.
4. **Push các nhánh PR1–PR5** theo Mục 5 và mở Pull Request theo đúng thứ tự; xác nhận hai check bắt buộc **`lint`** và **`test`** xanh trên GitHub Actions (không sửa rule bảo vệ nhánh).
5. *(Tùy chọn)* Khi muốn xóa luôn volume MySQL 8 cục bộ sau khi xong: `docker compose --env-file .env.docker down -v`.
