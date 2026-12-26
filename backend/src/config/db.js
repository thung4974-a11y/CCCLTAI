const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, "../../../.env") });
require("dotenv").config({ path: path.join(__dirname, "../../.env") });
require("dotenv").config({ path: path.join(__dirname, "../.env") });
require("dotenv").config();

function getMissingDbEnvVars() {
  const missing = [];
  if (!process.env.DB_HOST || !String(process.env.DB_HOST).trim()) missing.push("DB_HOST");
  if (!process.env.DB_USER || !String(process.env.DB_USER).trim()) missing.push("DB_USER");
  if (process.env.DB_PASSWORD === undefined) missing.push("DB_PASSWORD");
  if (!process.env.DB_NAME || !String(process.env.DB_NAME).trim()) missing.push("DB_NAME");
  return missing;
}

const missingDbVars = getMissingDbEnvVars();
const allowMissingForUnitTest = String(process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST || "").toLowerCase() === "true";

if (missingDbVars.length > 0 && !allowMissingForUnitTest) {
  const message =
    `[DB CONFIG ERROR] Thiếu biến môi trường bắt buộc: ${missingDbVars.join(", ")}. ` +
    "Hệ thống đã bỏ toàn bộ giá trị DB mặc định hardcode để tránh kết nối nhầm database trang thật. " +
    "Vui lòng cấu hình đầy đủ DB_HOST, DB_USER, DB_PASSWORD, DB_NAME trên cPanel hoặc file .env.";
  console.error(message);
  throw new Error(message);
}

const pool = missingDbVars.length === 0
  ? mysql.createPool({
      host: String(process.env.DB_HOST).trim(),
      port: Number(process.env.DB_PORT || 3306),
      user: String(process.env.DB_USER).trim(),
      password: String(process.env.DB_PASSWORD),
      database: String(process.env.DB_NAME).trim(),
      waitForConnections: true,
      connectionLimit: 10,
      charset: "utf8mb4",
    })
  : {
      query: async () => {
        throw new Error(`DB pool chưa sẵn sàng (thiếu: ${missingDbVars.join(", ")})`);
      },
      getConnection: async () => {
        throw new Error(`DB pool chưa sẵn sàng (thiếu: ${missingDbVars.join(", ")})`);
      },
    };

pool.isConfigured = missingDbVars.length === 0;
module.exports = pool;
