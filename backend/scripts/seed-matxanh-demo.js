"use strict";

/**
 * Safe Database Schema + Anonymized Seed CLI for matxanh.online ONLY.
 *
 * SAFETY GUARDS:
 * - Reads DB_* and DEMO_PASSWORD ONLY from process.env (NEVER auto-loads backend/.env).
 * - Blocks HARD if DB_NAME or DB_USER mentions `noibomatxanh` or `nhnoirtm_touros`.
 * - Refuses weak/default demo passwords (e.g. 123456, admin123, password, matxanh123; min 10 chars).
 * - Replaces `__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__` with a fresh bcrypt hash at runtime.
 * - Requires explicit `--confirm-matxanh-db` flag before executing any SQL against MySQL.
 * - Supports `--dry-run`, `--seed-only`, and `--hash-password` (prints bcrypt hash for phpMyAdmin).
 *
 * Usage:
 *   node scripts/seed-matxanh-demo.js --dry-run
 *   DEMO_PASSWORD="YourStrongPassword!2026" node scripts/seed-matxanh-demo.js --hash-password
 *   DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... DEMO_PASSWORD="..." node scripts/seed-matxanh-demo.js --confirm-matxanh-db
 */

const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");

const ROOT_DIR = path.resolve(__dirname, "../..");
const SCHEMA_FILE = path.join(ROOT_DIR, "database", "schema.sql");
const SEED_FILE = path.join(ROOT_DIR, "database", "seed_matxanh_demo.sql");
const HASH_PLACEHOLDER = "__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__";

const args = new Set(process.argv.slice(2));
const isDryRun = args.has("--dry-run");
const isConfirmed = args.has("--confirm-matxanh-db");
const isSeedOnly = args.has("--seed-only");
const isHashOnly = args.has("--hash-password");

const FORBIDDEN_PATTERNS = [/noibomatxanh/i, /nhnoirtm_touros/i, /nhnoirtm_nhnoirtm_touros/i];
const WEAK_PASSWORDS = new Set(["123456", "12345678", "1234567890", "admin123", "password", "matxanh123", "qwerty1234"]);

function validateDemoPassword(pw) {
  const clean = String(pw || "");
  if (!clean) {
    console.error("❌ Thiếu biến môi trường DEMO_PASSWORD. Không cho phép dùng mật khẩu mặc định.");
    process.exit(1);
  }
  if (clean.length < 10) {
    console.error("❌ DEMO_PASSWORD phải có tối thiểu 10 ký tự.");
    process.exit(1);
  }
  if (WEAK_PASSWORDS.has(clean.toLowerCase())) {
    console.error("❌ DEMO_PASSWORD quá yếu hoặc thuộc danh sách mật khẩu bị cấm.");
    process.exit(1);
  }
  return clean;
}

function checkIsolationGuard(dbName, dbUser) {
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.test(String(dbName || "")) || pat.test(String(dbUser || ""))) {
      console.error("⛔ CHẶN AN TOÀN: DB_NAME/DB_USER trùng với định danh của trang thật! Từ chối thực thi.");
      process.exit(2);
    }
  }
}

function printSummary(schemaSql, seedSql) {
  const tableMatches = schemaSql.match(/CREATE TABLE\s+`?[a-zA-Z0-9_]+`?/gi) || [];
  const seedTables = seedSql.match(/INSERT INTO\s+`?[a-zA-Z0-9_]+`?/gi) || [];
  const hasForbidden = FORBIDDEN_PATTERNS.some((p) => p.test(seedSql) || p.test(schemaSql));
  const hasPlaceholder = seedSql.includes(HASH_PLACEHOLDER);
  console.log("=== KIỂM TRA FILE SQL CHO MATXANH.ONLINE ===");
  console.log(`- schema.sql: ${SCHEMA_FILE} (${tableMatches.length} bảng CREATE TABLE)`);
  console.log(`- seed_matxanh_demo.sql: ${SEED_FILE} (${seedTables.length} nhóm lệnh INSERT INTO)`);
  console.log(`- Dùng placeholder mật khẩu (không hardcode 123456): ${hasPlaceholder ? "CÓ (an toàn)" : "KHÔNG"}`);
  console.log(`- Chứa định danh DB thật: ${hasForbidden ? "CÓ (LỖI!)" : "KHÔNG (an toàn)"}`);
  if (hasForbidden) process.exit(3);
}

async function main() {
  if (isHashOnly) {
    const pw = validateDemoPassword(process.env.DEMO_PASSWORD);
    const hash = bcrypt.hashSync(pw, 10);
    console.log(hash);
    process.exit(0);
  }

  if (!fs.existsSync(SCHEMA_FILE) || !fs.existsSync(SEED_FILE)) {
    console.error("❌ Không tìm thấy database/schema.sql hoặc database/seed_matxanh_demo.sql");
    process.exit(1);
  }

  const schemaSql = fs.readFileSync(SCHEMA_FILE, "utf8");
  const seedSql = fs.readFileSync(SEED_FILE, "utf8");

  if (isDryRun) {
    printSummary(schemaSql, seedSql);
    console.log("✅ DRY-RUN hoàn tất. Không kết nối hay ghi vào bất kỳ database nào.");
    process.exit(0);
  }

  if (!isConfirmed) {
    console.error(
      "⚠️ Thiếu cờ xác nhận bắt buộc `--confirm-matxanh-db`.\n" +
      "   Kiểm tra file không kết nối DB: --dry-run\n" +
      "   Sinh bcrypt hash cho phpMyAdmin: DEMO_PASSWORD=\"...\" --hash-password\n" +
      "   Nạp DB riêng matxanh.online: truyền DB_* + DEMO_PASSWORD + --confirm-matxanh-db."
    );
    process.exit(1);
  }

  const required = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
  const missing = required.filter((k) => !process.env[k] || !String(process.env[k]).trim());
  if (missing.length > 0) {
    console.error(`❌ Thiếu biến môi trường bắt buộc: ${missing.join(", ")}. Script này KHÔNG đọc backend/.env tự động.`);
    process.exit(1);
  }

  const dbHost = process.env.DB_HOST;
  const dbPort = Number(process.env.DB_PORT || 3306);
  const dbUser = process.env.DB_USER;
  const dbPassword = process.env.DB_PASSWORD;
  const dbName = process.env.DB_NAME;

  checkIsolationGuard(dbName, dbUser);
  const demoPw = validateDemoPassword(process.env.DEMO_PASSWORD);
  const demoHash = bcrypt.hashSync(demoPw, 10);
  printSummary(schemaSql, seedSql);

  const finalSeedSql = seedSql.split(HASH_PLACEHOLDER).join(demoHash);

  console.log(`\n🔄 Đang kết nối MySQL (${dbHost}:${dbPort}, db=${dbName})...`);
  const connection = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName,
    multipleStatements: true,
    charset: "utf8mb4",
  });

  try {
    if (!isSeedOnly) {
      await connection.query(schemaSql);
      console.log("✅ Đã chạy xong database/schema.sql");
    } else {
      console.log("ℹ️ Bỏ qua schema.sql (--seed-only)");
    }

    await connection.query(finalSeedSql);
    console.log("✅ Đã nạp xong dữ liệu ẩn danh (hash mật khẩu sinh từ DEMO_PASSWORD).");

    const [counts] = await connection.query(`
      SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM teams) AS teams,
        (SELECT COUNT(*) FROM tours) AS tours,
        (SELECT COUNT(*) FROM tour_schedules) AS tour_schedules,
        (SELECT COUNT(*) FROM customers) AS customers,
        (SELECT COUNT(*) FROM vouchers) AS vouchers,
        (SELECT COUNT(*) FROM bookings) AS bookings,
        (SELECT COUNT(*) FROM costs) AS costs,
        (SELECT COUNT(*) FROM salary_configs) AS salary_configs
    `);
    console.log("📊 Thống kê bản ghi sau khi seed:", JSON.stringify(counts[0]));
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error("❌ Lỗi khi seed database matxanh.online:", err.message);
  process.exit(1);
});
