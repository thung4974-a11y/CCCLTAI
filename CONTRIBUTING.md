# Hướng dẫn đóng góp (CONTRIBUTING)

Tài liệu này quy định quy trình làm việc nhóm trên repository `CCCLTAI` (TourOS AI V2).

## 1. Quy trình nhánh & Pull Request

1. **Không push thẳng lên `main`.** Luôn tạo nhánh riêng từ `main`:
   - `feat/<ten-ngan>` — tính năng mới
   - `fix/<ten-ngan>` — sửa lỗi
   - `docs/<ten-ngan>` — tài liệu
   - `test/<ten-ngan>` — kiểm thử, đánh giá
   - `chore/<ten-ngan>` — cấu hình CI, Docker, vệ sinh repo
2. **Tiền tố commit bắt buộc:** `feat:`, `fix:`, `docs:`, `test:`, `chore:` kèm mô tả ngắn rõ nghĩa.
3. **Pull Request (PR):**
   - Nhỏ gọn theo từng chủ đề, mô tả rõ mục tiêu, cách kiểm thử và ảnh chụp/output chạy thật.
   - Tối thiểu **1 approval** từ người rà soát theo bảng rà soát chéo trong `.github/CODEOWNERS`.
   - Hai check bắt buộc **`lint`** và **`test`** phải xanh trước khi merge.
   - Giải quyết hết các comment review trước khi hợp nhất.

## 2. Bảng rà soát chéo của nhóm

| Hạng mục | Chịu trách nhiệm | Người rà soát |
| :--- | :--- | :--- |
| Cấu hình GitHub, CI, tài liệu, giao diện | Trần Tiến Hùng | Cao Tiến Bách |
| RAG và dữ liệu (`knowledge_base/`, `rag/`) | Nguyễn Tuấn Minh | Nguyễn Đức Tài |
| Agent và tool (`agent/`, `notify/`) | Cao Tiến Bách | Nguyễn Tuấn Minh |
| Semantic cache & kiểm thử (`cache/`, `tests/`) | Nguyễn Đức Tài | Trần Tiến Hùng |

## 3. Tự kiểm tra trước khi mở PR

```bash
npm run lint
npm run test:ci
npm run scan:secrets
```

Nếu sửa frontend, chạy thêm:

```bash
npm run build:all
```

Nếu thay đổi tài liệu RAG hoặc bộ truy xuất, chạy thêm:

```bash
npm --prefix backend run eval:rag
```

## 4. Khai báo công cụ AI

- Mọi PR có sử dụng công cụ AI hỗ trợ sinh mã hoặc tài liệu (Antigravity, Copilot, ChatGPT...) **phải ghi rõ trong mô tả PR**: công cụ đã dùng, phần nào do AI tạo, và cách thành viên đã tự đọc hiểu/kiểm thử lại.
- Tuyệt đối không chép nguyên output AI chưa kiểm chứng vào báo cáo hoặc nhánh `main`.

## 5. Quy tắc bảo mật & dữ liệu (KHÔNG ĐƯỢC VI PHẠM)

- **Tuyệt đối không commit:** `.env`, `.env.docker`, `.env.production`, khóa API (`GEMINI_API_KEY`, `AIza...`, `AQ....`), `TELEGRAM_BOT_TOKEN`, mật khẩu, tên DB/user thật, file dump `.sql`, ảnh biên lai thật trong `backend/uploads/bills/`, hoặc bất kỳ dữ liệu cá nhân thật (CCCD, SĐT, email) nào.
- Mọi dữ liệu demo phải 100% ẩn danh và dùng placeholder mật khẩu sinh từ `DEMO_PASSWORD`.
- Chỉ dùng file mẫu `.env.example`, `.env.docker.example`, `backend/.env.example` với giá trị giả hiển nhiên.
- Giữ nguyên `ai-service/eval/datasets/golden_50.json` (không sửa khi mở rộng bộ test mới; đặt câu hỏi mới trong `golden_ext.json`).
