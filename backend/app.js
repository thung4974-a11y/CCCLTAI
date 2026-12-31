const express = require("express");
const path = require("path");
const fs = require("fs");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
require("dotenv").config({ path: path.join(__dirname, ".env") });
require("dotenv").config();

// Startup Logging Utility (excludes .env & secrets)
const logStartup = (msg, err = null) => {
  try {
    const timestamp = new Date().toISOString();
    const errStr = err ? ` [ERROR: ${err.message || err}]` : '';
    const logLine = `[${timestamp}] ${msg}${errStr}\n`;
    fs.appendFileSync(path.join(__dirname, "startup.log"), logLine, "utf8");
    console.log(msg);
    if (err && err.stack) console.error(err.stack);
  } catch (_) {}
};

logStartup("🚀 TourOS Backend starting... Version: 2026.11.14-v2 (leader-sale-column), Node: " + process.version + ", Environment: " + (process.env.NODE_ENV || 'production'));

// Process-level crash prevention
process.on("uncaughtException", (err) => {
  logStartup("💥 UNCAUGHT EXCEPTION", err);
  console.error("Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  logStartup("⚠️ UNHANDLED REJECTION", err);
  console.error("Unhandled Rejection:", reason);
});

const authRoutes = require("./src/routes/auth.routes");
const dashboardRoutes = require("./src/routes/dashboard.routes");
const employeeRoutes = require("./src/routes/employee.routes");
const tourRoutes = require("./src/routes/tour.routes");
const customerRoutes = require("./src/routes/customer.routes");
const costRoutes = require("./src/routes/cost.routes");
const bookingRoutes = require("./src/routes/booking.routes");
const notificationRoutes = require("./src/routes/notification.routes");
const payrollRoutes = require("./src/routes/payroll.routes");
const teamRoutes = require("./src/routes/team.routes");
const uploadRoutes = require("./src/routes/upload.routes");
const aiRoutes = require("./src/ai/ai.routes");
const errorHandler = require("./src/middleware/error");
const { authenticateToken } = require("./src/middleware/auth.middleware");
const { requireRole } = require("./src/middleware/rbac.middleware");
const { ROLES } = require("./src/config/rbac");
const pool = require("./src/config/db");
const { decryptPII } = require("./src/utils/crypto.util");
const { ensureEntityCodeColumns } = require("./src/utils/entityCode.util");
const realtimeBus = require("./src/utils/realtimeBus");

// Startup Task Tracking
const startupStatus = {
  startedAt: new Date().toISOString(),
  tasksCompleted: false,
  tasksError: null,
  tasks: {
    usersColumns: "pending",
    bookingsColumns: "pending",
    schedulesColumns: "pending",
    piiUnmask: "pending",
    autoCompleteTours: "pending",
  },
};

// Background startup tasks (executed asynchronously after listener starts to prevent Passenger timeouts)
const runBackgroundStartupTasks = async () => {
  logStartup("🔄 Running background database startup tasks...");
  try {
    // 1. Users Columns Check
    try {
      const [cols] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
      );
      const colNames = cols.map((c) => c.COLUMN_NAME);
      if (colNames.length > 0) {
        if (!colNames.includes('citizen_id')) {
          await pool.query('ALTER TABLE users ADD COLUMN citizen_id TEXT NULL');
          logStartup('✅ Added citizen_id column to users table');
        }
        if (!colNames.includes('citizen_id_masked')) {
          await pool.query('ALTER TABLE users ADD COLUMN citizen_id_masked VARCHAR(20) NULL');
          logStartup('✅ Added citizen_id_masked column to users table');
        }
      }
      startupStatus.tasks.usersColumns = "ok";
    } catch (usersErr) {
      startupStatus.tasks.usersColumns = `error: ${usersErr.message}`;
      logStartup("⚠️ Users columns check error:", usersErr);
    }

    // 2. Bookings note column & booking_bills table
    try {
      const [bookingCols] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings'`
      );
      const bookingColNames = bookingCols.map((c) => c.COLUMN_NAME.toLowerCase());
      if (bookingColNames.length > 0 && !bookingColNames.includes('note')) {
        await pool.query('ALTER TABLE bookings ADD COLUMN note TEXT NULL');
        logStartup('✅ Added note column to bookings table');
      }
      const { ensureBookingBillsTable } = require("./src/utils/bookingBills.util");
      await ensureBookingBillsTable(pool);
      logStartup('✅ Verified booking_bills table and backfilled legacy bills');
      startupStatus.tasks.bookingsColumns = "ok";
    } catch (bookingColErr) {
      startupStatus.tasks.bookingsColumns = `error: ${bookingColErr.message}`;
      logStartup("⚠️ Bookings note/bills check error:", bookingColErr);
    }

    // 3. Tour Schedules costs_saved_at column
    try {
      const [scheduleCols] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tour_schedules'`
      );
      const scheduleColNames = scheduleCols.map((c) => c.COLUMN_NAME.toLowerCase());
      if (scheduleColNames.length > 0 && !scheduleColNames.includes('costs_saved_at')) {
        await pool.query('ALTER TABLE tour_schedules ADD COLUMN costs_saved_at DATETIME NULL AFTER cost_guide_custom');
        logStartup('✅ Added costs_saved_at column to tour_schedules table');

        const [updateRes] = await pool.query(`
          UPDATE tour_schedules
          SET costs_saved_at = COALESCE(updated_at, created_at, NOW())
          WHERE costs_saved_at IS NULL
            AND (
              COALESCE(cost_food, 0) > 0 OR
              COALESCE(cost_equipment, 0) > 0 OR
              COALESCE(cost_medal, 0) > 0 OR
              COALESCE(cost_insurance, 0) > 0 OR
              COALESCE(cost_transport, 0) > 0 OR
              (cost_guide_custom IS NOT NULL AND cost_guide_custom > 0)
            )
        `);
        logStartup(`✅ Backfilled costs_saved_at for ${updateRes.affectedRows} historical tour schedules`);
      }
      startupStatus.tasks.schedulesColumns = "ok";
    } catch (schedColErr) {
      startupStatus.tasks.schedulesColumns = `error: ${schedColErr.message}`;
      logStartup("⚠️ Tour schedules costs_saved_at check error:", schedColErr);
    }

    // 4. Auto-unmask existing records with asterisks in customers & users (OFF by default; enable only with ENABLE_AUTO_UNMASK=true)
    try {
      if (String(process.env.ENABLE_AUTO_UNMASK || "").toLowerCase() !== "true") {
        startupStatus.tasks.piiUnmask = "disabled (default OFF; set ENABLE_AUTO_UNMASK=true to enable)";
        logStartup("ℹ️ Skipped PII auto-unmask task (OFF by default; set ENABLE_AUTO_UNMASK=true to enable)");
      } else {
        const [maskedCusts] = await pool.query(
          "SELECT id, citizen_id FROM customers WHERE citizen_id_masked LIKE '%*%'"
        );
        for (const c of maskedCusts) {
          if (c.citizen_id) {
            const decrypted = decryptPII(c.citizen_id);
            if (decrypted && !decrypted.includes('*')) {
              await pool.query("UPDATE customers SET citizen_id_masked = ? WHERE id = ?", [decrypted, c.id]);
            }
          }
        }
        const [maskedUsers] = await pool.query(
          "SELECT id, citizen_id FROM users WHERE citizen_id_masked LIKE '%*%'"
        );
        for (const u of maskedUsers) {
          if (u.citizen_id) {
            const decrypted = decryptPII(u.citizen_id);
            if (decrypted && !decrypted.includes('*')) {
              await pool.query("UPDATE users SET citizen_id_masked = ? WHERE id = ?", [decrypted, u.id]);
            }
          }
        }
        startupStatus.tasks.piiUnmask = "ok";
      }
    } catch (unmaskErr) {
      startupStatus.tasks.piiUnmask = `skipped: ${unmaskErr.message}`;
    }

    // 5. Auto-complete overdue tour schedules and tours on startup
    try {
      const { autoCompletePastTours } = require("./src/utils/tourStatus.util");
      await autoCompletePastTours(pool);
      startupStatus.tasks.autoCompleteTours = "ok";
      logStartup("✅ Completed autoCompletePastTours");
    } catch (autoCompleteErr) {
      startupStatus.tasks.autoCompleteTours = `error: ${autoCompleteErr.message}`;
      logStartup("⚠️ Could not auto-complete past tours on startup:", autoCompleteErr);
    }

    // 6. Ensure tours.code (T001...) and users.employee_code (NV001...) columns & backfill
    try {
      await ensureEntityCodeColumns(pool);
      startupStatus.tasks.entityCodes = "ok";
      logStartup("✅ Verified tours.code and users.employee_code columns");
    } catch (codeErr) {
      startupStatus.tasks.entityCodes = `error: ${codeErr.message}`;
      logStartup("⚠️ Entity code column check error:", codeErr);
    }

    startupStatus.tasksCompleted = true;
    logStartup("🎉 All background startup tasks completed successfully.");
  } catch (err) {
    startupStatus.tasksError = err.message;
    logStartup("⚠️ Background startup tasks encountered error:", err);
  }
};

const app = express();

// ── 0. TRUST PROXY (LiteSpeed / cPanel reverse proxy) ────────────────────────
app.set("trust proxy", 1);

// ── 1. SECURITY HEADERS (HELMET + CSP for A6 OpenStreetMap tiles) ──────────
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"], // Strictly self — NO unsafe-inline, NO unsafe-eval, NO CDN
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:", "https://tile.openstreetmap.org"], // Only OSM tiles added for A6 MapCard
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" }, // Allow loading /uploads/bills across www & non-www
  })
);

// ── 2. CORS CONFIGURATION ───────────────────────────────────────────────────
const corsOrigin = process.env.CORS_ORIGIN || "http://localhost:5173";
app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);

// ── 3. RATE LIMITING ────────────────────────────────────────────────────────
// Global API Limiter
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 5000, // Configurable for high load
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Quá nhiều yêu cầu từ IP này. Vui lòng thử lại sau." },
});
app.use("/api/", globalApiLimiter);

// Strict Auth Limiter (Brute-force protection)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15, // Max 15 login attempts per 15 mins
  message: { success: false, message: "Quá nhiều lần đăng nhập không thành công. Vui lòng thử lại sau 15 phút." },
});
app.use("/api/v1/auth/login", authLimiter);
app.use("/api/auth/login", authLimiter);

app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

// ── 3.1 MALFORMED URI GUARD (Prevents URIError: Failed to decode param) ─────
app.use((req, res, next) => {
  try {
    decodeURIComponent(req.path);
    next();
  } catch (err) {
    return res.status(400).json({ success: false, message: "Bad Request: Invalid URI encoding" });
  }
});

// ── 4. HEALTH CHECK & DB TEST ──────────────────────────────────────────────
app.get("/api/health", (_req, res) => res.json({ ok: true, timestamp: new Date() }));
app.get("/api/v1/health", (_req, res) => res.json({ ok: true, timestamp: new Date() }));

async function getSchemaStatus() {
  try {
    const [rows] = await pool.query(`
      SELECT TABLE_NAME, COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('bookings', 'booking_bills', 'tour_schedules', 'customers', 'tours', 'users')
    `);
    const tableSet = new Set(rows.map(r => r.TABLE_NAME.toLowerCase()));
    const colSet = new Set(rows.map(r => `${r.TABLE_NAME.toLowerCase()}.${r.COLUMN_NAME.toLowerCase()}`));
    return {
      status: "ok",
      tables: {
        booking_bills: tableSet.has("booking_bills"),
      },
      columns: {
        "bookings.deposit_proof_url": colSet.has("bookings.deposit_proof_url"),
        "bookings.note": colSet.has("bookings.note"),
        "bookings.special_request": colSet.has("bookings.special_request"),
        "bookings.paid_amount": colSet.has("bookings.paid_amount"),
        "bookings.total_amount": colSet.has("bookings.total_amount"),
        "bookings.status": colSet.has("bookings.status"),
        "tour_schedules.costs_saved_at": colSet.has("tour_schedules.costs_saved_at"),
        "tour_schedules.cost_transport": colSet.has("tour_schedules.cost_transport"),
        "tour_schedules.car_slots": colSet.has("tour_schedules.car_slots"),
        "tour_schedules.booked_car_pax": colSet.has("tour_schedules.booked_car_pax"),
        "tour_schedules.cost_food": colSet.has("tour_schedules.cost_food"),
        "tour_schedules.cost_equipment": colSet.has("tour_schedules.cost_equipment"),
        "tour_schedules.cost_medal": colSet.has("tour_schedules.cost_medal"),
        "tour_schedules.cost_insurance": colSet.has("tour_schedules.cost_insurance"),
        "tour_schedules.cost_guide_custom": colSet.has("tour_schedules.cost_guide_custom"),
        "users.citizen_id_masked": colSet.has("users.citizen_id_masked"),
        "customers.citizen_id_masked": colSet.has("customers.citizen_id_masked"),
      },
      transportStorage: "bookings.special_request (JSON format)",
    };
  } catch (err) {
    return {
      status: "check_failed",
      error: "Unable to inspect schema: " + err.message,
    };
  }
}

const handleVersionRequest = async (_req, res) => {
  let dbConnected = false;
  let schema = null;
  try {
    const [rows] = await pool.query("SELECT 1 as alive");
    if (rows && rows.length > 0) dbConnected = true;
    schema = await getSchemaStatus();
  } catch (err) {
    dbConnected = false;
    schema = { status: "check_failed", error: err.message };
  }

  return res.json({
    success: true,
    version: "2026.11.14-v2",
    buildTime: "2026.11.14 22:45",
    commit: "leader-sale-column",
    dbConnected,
    startupStatus,
    schema,
  });
};

app.get("/api/version", handleVersionRequest);
app.get("/api/v1/version", handleVersionRequest);

// /api/v1/db-test is disabled (404) in production; only available outside production with Founder auth
if ((process.env.NODE_ENV || "production").toLowerCase() !== "production") {
  app.get("/api/v1/db-test", authenticateToken, requireRole(ROLES.FOUNDER), async (_req, res) => {
    try {
      const [rows] = await pool.query("SELECT COUNT(*) as user_count FROM users");
      return res.json({
        success: true,
        connected: true,
        userCount: rows[0].user_count,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        connected: false,
        error: "Database connection failed",
        code: err.code || "DB_ERROR",
      });
    }
  });
}

// ── 5. AUDIT LOGS ENDPOINT (FOUNDER ONLY) ───────────────────────────────────
app.get("/api/v1/audit-logs", authenticateToken, requireRole(ROLES.FOUNDER), async (req, res, next) => {
  try {
    const [logs] = await pool.query(
      `SELECT al.id, al.user_id, u.full_name as user_name, u.role as user_role,
              al.action, al.target_entity, al.target_id, al.old_values, al.new_values,
              al.ip_address, al.user_agent, al.created_at
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       ORDER BY al.id DESC
       LIMIT 100`
    );
    return res.status(200).json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
});

// ── 6. ROUTE REGISTRATIONS ──────────────────────────────────────────────────
// Static files (Bills, receipts, tour images)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use("/api/v1/upload", uploadRoutes);
app.use("/api/upload", uploadRoutes);

app.use("/api/v1/auth", authRoutes);
app.use("/api/auth", authRoutes);

app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/dashboard", dashboardRoutes);

app.use("/api/v1/employees", employeeRoutes);
app.use("/api/employees", employeeRoutes);

app.use("/api/v1/tours", tourRoutes);
app.use("/api/tours", tourRoutes);

app.use("/api/v1/customers", customerRoutes);
app.use("/api/customers", customerRoutes);

app.use("/api/v1/costs", costRoutes);
app.use("/api/costs", costRoutes);

app.use("/api/v1/bookings", bookingRoutes);
app.use("/api/bookings", bookingRoutes);

app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/notifications", notificationRoutes);

app.use("/api/v1/payroll", payrollRoutes);
app.use("/api/payroll", payrollRoutes);

app.use("/api/v1/teams", teamRoutes);
app.use("/api/teams", teamRoutes);

app.use("/api/v1/ai", aiRoutes);
app.use("/api/ai", aiRoutes);

// Real-time SSE data change stream (auto-refresh UI without manual F5)
const handleRealtimeEvents = (req, res) => {
  realtimeBus.addClient(req, res, {
    userId: req.user?.id || null,
    role: req.user?.role || "guest",
  });
};
app.get("/api/v1/events/stream", authenticateToken, handleRealtimeEvents);
app.get("/api/events/stream", authenticateToken, handleRealtimeEvents);

// ── 7. FRONTEND STATIC SERVING & SPA FALLBACK ──────────────────────────────
const publicDir = path.join(__dirname, "public");
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/uploads")) {
      return next();
    }
    res.sendFile(path.join(publicDir, "index.html"));
  });
}

// ── 8. GLOBAL ERROR HANDLER ─────────────────────────────────────────────────
app.use(errorHandler);

// ── 9. SERVER STARTUP & PASSENGER INTEGRATION ───────────────────────────────
let _startupTasksTriggered = false;
const startBackgroundTasksOnce = () => {
  if (_startupTasksTriggered) return;
  _startupTasksTriggered = true;
  setTimeout(runBackgroundStartupTasks, 100);
};
app.startBackgroundTasksOnce = startBackgroundTasksOnce;

if (typeof PhusionPassenger !== "undefined") {
  PhusionPassenger.configure({ autoInstall: false });
  app.listen("passenger", () => {
    logStartup("✅ Phusion Passenger listener started successfully on socket 'passenger'");
    startBackgroundTasksOnce();
  });
} else if (require.main === module || !module.parent) {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    logStartup(`✅ TourOS backend listening on port: ${PORT}`);
    startBackgroundTasksOnce();
  });
}

module.exports = app;
