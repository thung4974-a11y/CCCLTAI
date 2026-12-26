const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function setup() {
  console.log('🔄 Đang tự động kết nối và nạp cấu trúc Database touros...');

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    // 1. Create database if not exists
    await connection.query('CREATE DATABASE IF NOT EXISTS touros CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
    await connection.query('USE touros;');
    console.log('✅ Đã chọn Database touros');

    // 2. Read and run schema.sql
    const schemaPath = path.join(__dirname, '../../database/schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await connection.query(schemaSql);
      console.log('✅ Đã tạo toàn bộ bảng trong schema.sql');
    }

    // 3. Seed data đã được dọn sạch khỏi hệ thống
    console.log('ℹ️ Bỏ qua nạp seed.sql (dữ liệu mẫu đã được dọn sạch)');

    console.log('🎉 Setup Database thành công 100%!');
  } catch (err) {
    console.error('❌ Lỗi khi setup DB:', err.message);
  } finally {
    await connection.end();
  }
}

setup();
