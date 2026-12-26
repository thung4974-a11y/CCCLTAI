require("dotenv").config();
const mysql = require("mysql2/promise");

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  const [tables] = await db.query("SHOW TABLES");
  console.log("Tables:", tables.map((t) => Object.values(t)[0]));
  try {
    const [cols] = await db.query("SHOW COLUMNS FROM costs");
    console.log("costs columns:", cols.map((c) => c.Field));
  } catch (e) {
    console.log("costs:", e.message);
  }
  await db.end();
})();
