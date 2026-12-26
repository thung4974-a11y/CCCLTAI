# `ai-service/` — Bản tham chiếu Python (KHÔNG deploy)

Thư mục này là **bản triển khai tham chiếu bằng Python/FastAPI** được giữ lại trong repository để:
1. Đối chiếu kết quả tương đương giữa bản Python và bản Node.js (`backend/src/ai/`) ở Bước 4.
2. Lưu giữ bằng chứng quá trình phát triển và các biểu đồ thực nghiệm (`eval/reports/`).

**Lưu ý triển khai:**
- Bản chạy thực tế trên cPanel (`https://matxanh.online`) là **duy nhất 1 app Node.js (`backend/`)**, đã port toàn bộ lõi AI sang `backend/src/ai/`.
- Thư mục `ai-service/` **bị loại trừ hoàn toàn** khỏi gói triển khai `deploy/touros_backend.zip`.
- Không chạy Python App hay dịch vụ ngoài Render.com cho môi trường production.
