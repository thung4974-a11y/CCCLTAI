<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Project Environment & Deployment Rules
- **DO NOT MODIFY `.env`**: Do not edit or modify `.env` configuration files unless explicitly instructed by the user.
- **DO NOT DISPLAY VERSION IN UI**: Tuyệt đối không hiển thị dòng phiên bản (ví dụ `v2026.xx.xx-v1 (...)`) trên giao diện người dùng (header, login, thanh điều hướng, các trang) trong tất cả các bản cập nhật hiện tại và tương lai.
- **NEVER INCLUDE `.env` IN DEPLOYMENT ZIP**: When packaging deployment zip files (`touros_backend.zip`, etc.), ALWAYS exclude `.env` (using `--exclude=.env`) so that extracting the archive on cPanel / production servers will never overwrite the user's live production environment configuration.
- **SAVE DEPLOYMENT ZIP FILES IN `deploy/` FOLDER**: Always save/package all backend and frontend deployment zip files (such as `touros_backend.zip`, `touros_frontend_dist.zip`) into the `deploy/` directory.
- **FULL DATA & CODE SYNCHRONIZATION (BẮT BUỘC ĐỒNG BỘ TOÀN DIỆN)**:
  - Mọi thay đổi logic, tính năng, hoặc trường dữ liệu (giá, slot ô tô, lịch trình, đơn đặt chỗ, nhân sự...) PHẢI được đồng bộ đầy đủ và nhất quán trên toàn bộ các tầng:
    1. **Database Schema & Models** (migrations, queries, defaults).
    2. **Backend Controllers & Routes** (tính toán, validation, responses).
    3. **Frontend Components & Pages** (đồng bộ xuyên suốt tất cả các role: Founder, Leader, Sale, HDV).
    4. **Public Distribution**: Khi build frontend (`npm run build`), luôn đồng bộ ngay `frontend/dist/*` vào `backend/public/`.
    5. **Deploy Package**: Luôn cập nhật và đóng gói lại `deploy/touros_backend.zip` (loại trừ `.env` và `node_modules`) để sẵn sàng triển khai.


