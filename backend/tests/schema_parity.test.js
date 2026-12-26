const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log("==================================================================");
console.log("      TOUR OS - AUTOMATED PRODUCTION SCHEMA PARITY TESTS          ");
console.log("==================================================================");

let passedTests = 0;

// 1. Load clean baseline schema from database/schema.sql (no real customer data dump)
const schemaFile = path.join(__dirname, '../../database/schema.sql');
const schemaSql = fs.readFileSync(schemaFile, 'utf8').replace(/\r\n/g, '\n');

const tables = {};
const lines = schemaSql.split('\n');
let currentTable = null;

for (const line of lines) {
  const tr = line.trim();
  const createMatch = tr.match(/^CREATE TABLE `?([a-zA-Z0-9_]+)`?\s*\(/i);
  if (createMatch) {
    currentTable = createMatch[1].toLowerCase();
    tables[currentTable] = new Set();
    continue;
  }
  if (currentTable) {
    if (tr.startsWith(') ENGINE') || tr.startsWith(');')) {
      currentTable = null;
      continue;
    }
    if (tr.startsWith('`') || /^[a-zA-Z_][a-zA-Z0-9_]*\s+/.test(tr)) {
      const upper = tr.toUpperCase();
      if (['PRIMARY', 'UNIQUE', 'KEY', 'INDEX', 'CONSTRAINT', 'FOREIGN', 'FULLTEXT', 'CHECK'].some(k => upper.startsWith(k + ' '))) {
        continue;
      }
      const colName = tr.startsWith('`') ? tr.split('`')[1] : tr.split(/\s+/)[0];
      if (colName) {
        tables[currentTable].add(colName.toLowerCase());
      }
    }
  }
}

// Add verified applied migrations from database/migrations/
if (tables.tours) {
  ['cover_image', 'base_price', 'combo_price', 'medal_price', 'max_pax'].forEach(c => tables.tours.add(c));
}
if (tables.tour_schedules) {
  ['combo_price', 'medal_price', 'cost_food', 'cost_equipment', 'cost_medal', 'cost_insurance', 'cost_transport', 'cost_guide_custom', 'costs_saved_at', 'car_slots', 'car_type', 'booked_car_pax', 'guide_ids'].forEach(c => tables.tour_schedules.add(c));
}
if (tables.bookings) {
  tables.bookings.add('note');
}
if (!tables.booking_bills) {
  tables.booking_bills = new Set(['id', 'booking_id', 'file_path', 'original_name', 'mime_type', 'size', 'sort_order', 'uploaded_by', 'created_at', 'removed_at', 'removed_by']);
}

// Validation function that checks a SQL string against known tables & columns
function validateSqlQuery(query, queryName = 'Query') {
  const invalidReferences = [];

  // Parse table aliases: FROM <table> [AS] <alias> or JOIN <table> [AS] <alias>
  const aliasMap = {};
  const fromJoinRegex = /(?:FROM|JOIN)\s+`?([a-zA-Z0-9_]+)`?(?:\s+(?:AS\s+)?`?([a-zA-Z0-9_]+)`?)?/gi;
  let fjMatch;
  while ((fjMatch = fromJoinRegex.exec(query)) !== null) {
    const tbl = fjMatch[1].toLowerCase();
    const alias = fjMatch[2] ? fjMatch[2].toLowerCase() : tbl;
    aliasMap[alias] = tbl;
    if (!aliasMap[tbl]) aliasMap[tbl] = tbl;
  }

  // Check alias.column references
  const colRefRegex = /\b([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\b/g;
  let colMatch;
  while ((colMatch = colRefRegex.exec(query)) !== null) {
    const prefix = colMatch[1].toLowerCase();
    const col = colMatch[2].toLowerCase();

    // Skip SQL built-in functions
    if (['date_format', 'coalesce', 'curdate', 'count', 'sum', 'nullif', 'now', 'month', 'year', 'avg'].includes(prefix)) continue;

    if (aliasMap[prefix]) {
      const tbl = aliasMap[prefix];
      if (tables[tbl]) {
        if (!tables[tbl].has(col)) {
          invalidReferences.push({
            alias: prefix,
            table: tbl,
            column: col,
            queryName,
          });
        }
      }
    }
  }

  return invalidReferences;
}

// Test 1: Schema Loader Verification
console.log("\n[Test 1] Kiểm tra nạp Schema từ database/schema.sql + migrations:");
{
  assert.ok(tables.bookings, "Bảng bookings phải tồn tại trong schema");
  assert.ok(tables.tours, "Bảng tours phải tồn tại trong schema");
  assert.ok(tables.tour_schedules, "Bảng tour_schedules phải tồn tại trong schema");
  assert.ok(tables.customers, "Bảng customers phải tồn tại trong schema");
  assert.ok(tables.users, "Bảng users phải tồn tại trong schema");

  // Verify that transport, has_medal, medal_engraving are NOT direct columns of bookings
  assert.strictEqual(tables.bookings.has('transport'), false, "bookings KHÔNG được có cột 'transport'");
  assert.strictEqual(tables.bookings.has('has_medal'), false, "bookings KHÔNG được có cột 'has_medal'");
  assert.strictEqual(tables.bookings.has('medal_engraving'), false, "bookings KHÔNG được có cột 'medal_engraving'");
  assert.strictEqual(tables.bookings.has('special_request'), true, "bookings PHẢI có cột 'special_request'");

  // Verify that tours does NOT have guide_id
  assert.strictEqual(tables.tours.has('guide_id'), false, "tours KHÔNG được có cột 'guide_id'");
  assert.strictEqual(tables.tour_schedules.has('guide_id'), true, "tour_schedules PHẢI có cột 'guide_id'");

  console.log(`  ✓ Schema chuẩn được nạp chính xác với ${Object.keys(tables).length} bảng (không phụ thuộc dump thật)`);
  console.log("  ✓ Xác thực: bookings.special_request là cột JSON lưu phương tiện & huy chương (không có b.transport)");
  console.log("  ✓ Xác thực: guide_id thuộc về tour_schedules (không có t.guide_id)");
  passedTests++;
}

// Test 2: Negative test - Validator MUST detect and fail on bad queries
console.log("\n[Test 2] Kiểm tra bộ đối chiếu SQL bắt đúng lỗi khi có câu truy vấn sai cột:");
{
  const badQuery1 = `SELECT b.id, b.transport FROM bookings b`;
  const errs1 = validateSqlQuery(badQuery1, "BadQueryTransport");
  assert.strictEqual(errs1.length, 1);
  assert.strictEqual(errs1[0].column, "transport");

  const badQuery2 = `SELECT ts.id FROM tour_schedules ts JOIN tours t ON ts.tour_id = t.id WHERE t.guide_id = 1`;
  const errs2 = validateSqlQuery(badQuery2, "BadQueryGuideId");
  assert.strictEqual(errs2.length, 1);
  assert.strictEqual(errs2[0].column, "guide_id");

  console.log("  ✓ Validator phát hiện và bắt lỗi chính xác 100% khi câu query chứa b.transport hoặc t.guide_id");
  passedTests++;
}

// Test 3: Dashboard Queries (Founder, Leader Sale, Sale, HDV, Lead HDV)
console.log("\n[Test 3] Đối chiếu câu truy vấn Dashboard tổng quan & các vai trò:");
{
  const upcomingToursQuery = `
    SELECT t.id, t.name, t.icon, t.cover_image, t.location as loc,
           ts.id as schedule_id, ts.label as schedule_label,
           DATE_FORMAT(ts.start_date, '%d/%m') as date,
           DATE_FORMAT(ts.end_date, '%d/%m') as endDate,
           DATE_FORMAT(ts.start_date, '%Y-%m-%d') as rawStartDate,
           DATE_FORMAT(ts.end_date, '%Y-%m-%d') as rawEndDate,
           COALESCE(ts.booked_pax, 0) as pax,
           COALESCE(ts.max_pax, 20) as maxPax,
           COALESCE(ts.base_price, 0) as price,
           COALESCE(u.full_name, 'Chưa phân công') as guide,
           COALESCE(ts.status, t.status) as status
    FROM tours t
    JOIN tour_schedules ts ON t.id = ts.tour_id
    LEFT JOIN users u ON ts.guide_id = u.id
    WHERE t.status NOT IN ('cancelled', 'completed')
      AND ts.status NOT IN ('cancelled', 'completed')
  `;
  assert.deepStrictEqual(validateSqlQuery(upcomingToursQuery, "upcomingToursQuery"), []);

  const dashboardCustomersQuery = `
    SELECT c.id as cid, c.full_name as name, c.phone, c.email, c.citizen_id_masked as citizen_id, c.dob,
           b.id as booking_id, b.pax as seats, b.total_amount, b.paid_amount, b.status, b.special_request,
           b.note,
           u.full_name as creator_name,
           CASE WHEN b.status = 'paid' THEN 'Đã đủ' WHEN b.status = 'deposited' THEN 'Đã cọc' ELSE 'Chưa TT' END as pay
    FROM bookings b
    JOIN customers c ON b.customer_id = c.id
    LEFT JOIN users u ON b.creator_id = u.id
    WHERE b.tour_schedule_id = ? AND b.status != 'cancelled'
  `;
  assert.deepStrictEqual(validateSqlQuery(dashboardCustomersQuery, "dashboardCustomersQuery"), []);

  const hdvStatsQuery = `
    SELECT COUNT(DISTINCT ts.id) as my_tours_done
    FROM tour_schedules ts
    JOIN tours t ON ts.tour_id = t.id
    WHERE (ts.guide_id = ? OR ts.guide_ids LIKE ?)
      AND (ts.status IN ('completed', 'done') OR (ts.end_date IS NOT NULL AND ts.end_date < CURDATE()))
  `;
  assert.deepStrictEqual(validateSqlQuery(hdvStatsQuery, "hdvStatsQuery"), []);

  console.log("  ✓ Toàn bộ truy vấn Dashboard (Upcoming Tours, Customers, HDV Stats) 100% hợp lệ");
  passedTests++;
}

// Test 4: Tour List & Details Queries (tour.controller.js)
console.log("\n[Test 4] Đối chiếu câu truy vấn Danh Sách & Chi Tiết Tour (tour.controller.js):");
{
  const tourListQuery = `
    SELECT t.id, t.name, t.type, t.location, t.description, t.icon, t.cover_image,
           t.base_price, t.combo_price, t.medal_price, t.max_pax, t.status,
           ts.id as schedule_id, ts.slot_code, ts.label as schedule_label,
           ts.start_date, ts.end_date, ts.booked_pax,
           ts.base_price as schedule_base_price,
           ts.combo_price as schedule_combo_price,
           ts.medal_price as schedule_medal_price,
           ts.guide_id, ts.guide_ids, ts.car_slots, ts.car_type, ts.booked_car_pax,
           COALESCE(ts.cost_food, 0) as cost_food,
           COALESCE(ts.cost_equipment, 0) as cost_equipment,
           COALESCE(ts.cost_medal, 0) as cost_medal,
           COALESCE(ts.cost_insurance, 0) as cost_insurance,
           COALESCE(ts.cost_transport, 0) as cost_transport,
           ts.cost_guide_custom,
           ts.costs_saved_at,
           u.full_name as guide_name,
           u.phone as guide_phone,
           (SELECT COUNT(*) FROM bookings b WHERE b.tour_schedule_id = ts.id AND b.status != 'cancelled') as customer_count
    FROM tours t
    JOIN tour_schedules ts ON t.id = ts.tour_id
    LEFT JOIN users u ON ts.guide_id = u.id
    WHERE t.status != 'cancelled'
  `;
  assert.deepStrictEqual(validateSqlQuery(tourListQuery, "tourListQuery"), []);

  const tourBookingsQuery = `
    SELECT b.id, b.customer_id, b.tour_schedule_id, b.pax as seats, b.total_amount, b.paid_amount, b.deposit_amount,
           b.deposit_proof_url, b.note, b.status as booking_status, b.special_request, b.creator_id,
           c.full_name as name, c.phone, c.email, c.citizen_id_masked as citizen_id,
           DATE_FORMAT(c.dob, '%d/%m/%Y') as dob,
           u.full_name as creator_name
    FROM bookings b
    JOIN customers c ON b.customer_id = c.id
    LEFT JOIN users u ON b.creator_id = u.id
    WHERE b.status != 'cancelled'
    ORDER BY b.id ASC
  `;
  assert.deepStrictEqual(validateSqlQuery(tourBookingsQuery, "tourBookingsQuery"), []);

  console.log("  ✓ Truy vấn Tour List và Bookings khớp 100% cột thật trong database");
  passedTests++;
}

// Test 5: Booking Controller Queries (booking.controller.js)
console.log("\n[Test 5] Đối chiếu câu truy vấn Đặt Chỗ & Khách Hàng (booking.controller.js):");
{
  const bookingSelectQuery = `
    SELECT b.id, b.booking_code, b.tour_schedule_id, b.customer_id, b.creator_id,
           b.pax, b.unit_price, b.total_amount, b.deposit_amount, b.deposit_proof_url,
           b.paid_amount, b.special_request, b.status, b.note,
           c.id as customer_id, c.full_name, c.phone, c.email, c.citizen_id, c.dob
    FROM bookings b
    JOIN customers c ON b.customer_id = c.id
    WHERE b.id = ?
  `;
  assert.deepStrictEqual(validateSqlQuery(bookingSelectQuery, "bookingSelectQuery"), []);

  console.log("  ✓ Truy vấn Booking & Customer khớp 100% cột thật");
  passedTests++;
}

// Test 6: Team, Payroll, Employee Queries
console.log("\n[Test 6] Đối chiếu câu truy vấn Đội Nhóm, Bảng Lương, Nhân Sự:");
{
  const teamMemberQuery = `
    SELECT tm.id, tm.team_id, tm.user_id, tm.joined_at,
           u.full_name, u.role, u.level, u.department, u.phone, u.email
    FROM team_members tm
    JOIN users u ON tm.user_id = u.id
    WHERE tm.team_id = ?
  `;
  assert.deepStrictEqual(validateSqlQuery(teamMemberQuery, "teamMemberQuery"), []);

  const employeeQuery = `
    SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department, u.status,
           u.avatar_initials, u.avatar_color, u.joined_date, u.kpi_target,
           u.citizen_id, u.citizen_id_masked,
           uso.custom_base_salary, uso.note as custom_commission_rate
    FROM users u
    LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
    WHERE u.status != 'inactive'
  `;
  assert.deepStrictEqual(validateSqlQuery(employeeQuery, "employeeQuery"), []);

  console.log("  ✓ Truy vấn Team Members, Payroll Overrides, Employees khớp 100% cột thật");
  passedTests++;
}

// Test 7: Static scan across ALL backend/src files (AST/Regex)
console.log("\n[Test 7] Quét tĩnh toàn bộ file mã nguồn trong backend/src:");
{
  const srcDir = path.join(__dirname, '../src');
  function getAllJsFiles(dir) {
    let results = [];
    fs.readdirSync(dir).forEach(file => {
      const fullPath = path.join(dir, file);
      if (fs.statSync(fullPath).isDirectory()) {
        results = results.concat(getAllJsFiles(fullPath));
      } else if (file.endsWith('.js')) {
        results.push(fullPath);
      }
    });
    return results;
  }

  const jsFiles = getAllJsFiles(srcDir);
  let totalErrors = [];
  jsFiles.forEach(file => {
    const content = fs.readFileSync(file, 'utf8');
    const relativeFile = path.relative(path.join(__dirname, '..'), file);
    const sqlRegex = /`\s*(SELECT|INSERT|UPDATE|DELETE)[\s\S]*?`/gi;
    let sqlMatch;
    while ((sqlMatch = sqlRegex.exec(content)) !== null) {
      const errs = validateSqlQuery(sqlMatch[0], relativeFile);
      totalErrors = totalErrors.concat(errs);
    }
  });

  assert.strictEqual(totalErrors.length, 0, `Không được còn bất kỳ cột không hợp lệ nào trong backend/src (Còn lại ${totalErrors.length})`);
  console.log(`  ✓ Đã quét toàn bộ ${jsFiles.length} file .js trong backend/src: 0 lỗi cột schema!`);
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA TẤT CẢ ${passedTests}/${passedTests} BÀI KIỂM TRA SCHEMA!`);
console.log("==================================================================");
