"use strict";

/**
 * Standardized human-friendly ID codes for Tours (T001, T002...) and Employees (NV001, NV002...).
 * Provides safe, idempotent schema checks and backfill helpers.
 */

function formatTourCode(id) {
  const num = Number(id);
  if (!Number.isFinite(num) || num <= 0) return "";
  return `T${String(Math.trunc(num)).padStart(3, "0")}`;
}

function formatEmployeeCode(id) {
  const num = Number(id);
  if (!Number.isFinite(num) || num <= 0) return "";
  return `NV${String(Math.trunc(num)).padStart(3, "0")}`;
}

function normalizeCode(raw) {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim().toUpperCase().replace(/\s+/g, "");
}

function parseTourIdentifier(raw) {
  const s = String(raw || "").trim();
  if (!s) return { numericId: null, code: null };
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return { numericId: n, code: formatTourCode(n) };
  }
  const m = s.match(/^#?T0*(\d+)$/i);
  if (m) {
    const n = Number(m[1]);
    return { numericId: n, code: normalizeCode(s.replace(/^#/, "")) };
  }
  return { numericId: null, code: normalizeCode(s) };
}

function parseEmployeeIdentifier(raw) {
  const s = String(raw || "").trim();
  if (!s) return { numericId: null, code: null };
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return { numericId: n, code: formatEmployeeCode(n) };
  }
  const m = s.match(/^#?NV0*(\d+)$/i);
  if (m) {
    const n = Number(m[1]);
    return { numericId: n, code: normalizeCode(s.replace(/^#/, "")) };
  }
  return { numericId: null, code: normalizeCode(s) };
}

let _ensured = false;
async function ensureEntityCodeColumns(pool) {
  if (_ensured || !pool || !pool.isConfigured) return;
  try {
    const [tourCols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tours'`
    );
    const tourColNames = tourCols.map((c) => String(c.COLUMN_NAME).toLowerCase());
    if (tourColNames.length > 0 && !tourColNames.includes("code")) {
      await pool.query("ALTER TABLE tours ADD COLUMN code VARCHAR(24) NULL AFTER id");
      try {
        await pool.query("CREATE UNIQUE INDEX idx_tours_code ON tours (code)");
      } catch (_) {}
    }
    if (tourColNames.length > 0) {
      await pool.query(
        `UPDATE tours SET code = CONCAT('T', LPAD(id, 3, '0')) WHERE code IS NULL OR TRIM(code) = ''`
      );
    }

    const [userCols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
    );
    const userColNames = userCols.map((c) => String(c.COLUMN_NAME).toLowerCase());
    if (userColNames.length > 0 && !userColNames.includes("employee_code")) {
      await pool.query("ALTER TABLE users ADD COLUMN employee_code VARCHAR(24) NULL AFTER id");
      try {
        await pool.query("CREATE UNIQUE INDEX idx_users_employee_code ON users (employee_code)");
      } catch (_) {}
    }
    if (userColNames.length > 0) {
      await pool.query(
        `UPDATE users SET employee_code = CONCAT('NV', LPAD(id, 3, '0')) WHERE employee_code IS NULL OR TRIM(employee_code) = ''`
      );
    }
    _ensured = true;
  } catch (err) {
    // Non-fatal: controllers still fallback to formatTourCode(id) / formatEmployeeCode(id)
    console.warn("[entityCode] Column ensure warning:", err.message);
  }
}

module.exports = {
  formatTourCode,
  formatEmployeeCode,
  normalizeCode,
  parseTourIdentifier,
  parseEmployeeIdentifier,
  ensureEntityCodeColumns,
};
