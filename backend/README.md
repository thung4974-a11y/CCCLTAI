# TourOS Backend (reference scaffold)

> Node.js + Express + MySQL backend được scaffold theo cấu trúc trong sơ đồ
> Full Stack System Structure. **Phần này không chạy trong sandbox Lovable**
> (Lovable chỉ chạy frontend TanStack Start). Bạn clone repo về máy hoặc deploy
> lên VPS để chạy.

## Chạy local

```bash
cd backend
cp .env.example .env       # cập nhật DB credentials
npm install
mysql -u root -p < ../database/schema.sql
npm run dev                # http://localhost:4000
```

Frontend đọc URL backend qua `VITE_API_URL` (mặc định `http://localhost:4000/api`).

## Cấu trúc

```
backend/
├── app.js                 # express app, middleware, mount routes
├── server.js              # khởi chạy http server
└── src/
    ├── config/db.js       # mysql2 connection pool
    ├── controllers/       # request handlers
    ├── models/            # truy vấn DB
    ├── routes/            # định nghĩa REST endpoint
    ├── middleware/        # error handler, auth, ...
    └── services/          # business logic (auth, ...)
```

## Endpoints

| Method | Path                              | Mô tả                       |
|--------|-----------------------------------|-----------------------------|
| POST   | /api/auth/login                   | Đăng nhập (stub)            |
| GET    | /api/employees                    | Danh sách nhân viên         |
| GET    | /api/employees/:id                | Chi tiết nhân viên          |
| GET    | /api/tours                        | Danh sách tour              |
| POST   | /api/tours                        | Tạo tour                    |
| GET    | /api/tours/:id                    | Chi tiết tour               |
| POST   | /api/tours/:tourId/customers      | Thêm khách vào tour         |
| GET    | /api/customers                    | Danh sách khách             |
| GET    | /api/costs                        | Danh sách chi phí           |
| POST   | /api/costs                        | Tạo chi phí                 |
| GET    | /api/notifications                | Thông báo                   |
