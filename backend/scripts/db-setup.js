/**
 * Kiểm tra kết nối MySQL, tạo DB nếu thiếu, chạy migration + seed.
 * Usage: node scripts/db-setup.js
 */
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const ROOT = path.join(__dirname, "../..");

async function runSqlFile(conn, filePath) {
  const sql = fs.readFileSync(filePath, "utf8");
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("--"));
  for (const stmt of statements) {
    if (!stmt) continue;
    try {
      await conn.query(stmt);
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY" || e.code === "ER_TABLE_EXISTS_ERROR") continue;
      throw e;
    }
  }
}

async function main() {
  const cfg = {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    multipleStatements: true,
  };

  console.log("→ Kết nối MySQL...");
  const root = await mysql.createConnection(cfg);
  await root.query(
    `CREATE DATABASE IF NOT EXISTS ${process.env.DB_NAME || "touros"}
     DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await root.end();

  const db = await mysql.createConnection({ ...cfg, database: process.env.DB_NAME || "touros" });
  console.log("✓ Kết nối OK — database:", process.env.DB_NAME || "touros");

  const schemaPath = path.join(ROOT, "database/schema.sql");
  const migrationPath = path.join(ROOT, "database/migrations/001_add_payroll_and_relations.sql");
  const seedPath = path.join(ROOT, "database/seed.sql");

  console.log("→ Chạy schema.sql...");
  await runSqlFile(db, schemaPath);

  console.log("→ Chạy migration 001...");
  await runSqlFile(db, migrationPath);

  const [tables] = await db.query("SHOW TABLES");
  console.log("✓ Bảng hiện có:", tables.map((t) => Object.values(t)[0]).join(", "));

  const required = ["tour_staff", "payroll_periods", "salaries", "salary_commission_lines"];
  const tableNames = tables.map((t) => Object.values(t)[0]);
  const missing = required.filter((t) => !tableNames.includes(t));
  if (missing.length) {
    console.error("✗ Thiếu bảng:", missing.join(", "));
    process.exit(1);
  }

  // Seed data đã được dọn sạch khỏi hệ thống
  console.log("→ Bỏ qua seed.sql (dữ liệu mẫu đã được dọn sạch)");

  const [summary] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM tours) AS tours,
      (SELECT COUNT(*) FROM customers) AS customers,
      (SELECT COUNT(*) FROM employees) AS employees,
      (SELECT COUNT(*) FROM tour_staff) AS tour_staff,
      (SELECT COUNT(*) FROM payroll_periods) AS payroll_periods,
      (SELECT COUNT(*) FROM salaries) AS salaries
  `);
  console.log("✓ Dữ liệu:", summary[0]);

  await db.end();
  console.log("\n✅ MySQL sẵn sàng!");
}

main().catch((e) => {
  console.error("✗ Lỗi:", e.message);
  process.exit(1);
});
