/**
 * Automated Test Suite: Receivables, Expected Revenue & Collected Revenue
 * Version: 2026.11.12-v1 (receivables)
 */

const assert = require('assert');
const {
  normalizeDepartureDateVn,
  getPeriodBoundaries,
  computeBookingReceivable,
  calculateReceivablesSnapshot,
} = require('../src/utils/receivables.util');
const { calculateBookingPayment } = require('../src/utils/bookingPayment.util');
const pool = require('../src/config/db');
const payrollCtrl = require('../src/controllers/payroll.controller');
const teamCtrl = require('../src/controllers/team.controller');
const dashboardCtrl = require('../src/controllers/dashboard.controller');

console.log('================================================================================');
console.log('   RUNNING SUITE: Expected Revenue, Paid & Receivables (2026.11.12-v1)         ');
console.log('================================================================================\n');

let passedTests = 0;

function makeRes() {
  const state = { statusCode: 200, body: null };
  return {
    state,
    status(code) { state.statusCode = code; return this; },
    json(payload) { state.body = payload; return this; },
  };
}

// ── TEST 1: Single booking calculation & parity with calculateBookingPayment ──
console.log('[Test 1] Công thức giá bán / đã thu / còn thiếu / trả dư / hủy khớp calculateBookingPayment:');
{
  // 1a. Ví dụ 1.000.000đ, cọc 300.000đ -> còn thiếu & dư nợ 700.000đ
  const b1 = {
    id: 1,
    total_amount: 1000000,
    paid_amount: 300000,
    pax: 2,
    status: 'deposited',
    special_request: JSON.stringify({ transport: 'Combo (Có xe đưa đón)', has_medal: false }),
  };
  const r1 = computeBookingReceivable(b1);
  const p1 = calculateBookingPayment({ ...b1, seats: 2 });
  assert.strictEqual(r1.expected, 1000000);
  assert.strictEqual(r1.paid, 300000);
  assert.strictEqual(r1.remaining, 700000);
  assert.strictEqual(r1.remaining, p1.remaining);

  // 1b. Giá theo gói + huy chương khi total_amount = 0
  const bPkg = {
    id: 2,
    total_amount: 0,
    paid_amount: 400000,
    pax: 2,
    status: 'pending',
    schedule_base_price: 500000,
    schedule_combo_price: 700000,
    schedule_medal_price: 50000,
    special_request: JSON.stringify({ transport: 'Combo (Có xe đưa đón)', has_medal: true, medal_quantity: 2 }),
  };
  const rPkg = computeBookingReceivable(bPkg);
  const pPkg = calculateBookingPayment({
    ...bPkg,
    seats: 2,
    transport: 'Combo (Có xe đưa đón)',
    has_medal: true,
    medal_quantity: 2,
  }, { base_price: 500000, combo_price: 700000, medal_price: 50000 });
  assert.strictEqual(rPkg.expected, 1500000); // 700k * 2 + 50k * 2
  assert.strictEqual(rPkg.paid, 400000);
  assert.strictEqual(rPkg.remaining, 1100000);
  assert.strictEqual(rPkg.remaining, pPkg.remaining);

  // 1c. Khách trả dư (1.300.000 > 1.000.000) -> còn thiếu = 0 (không âm)
  const bOver = { id: 3, total_amount: 1000000, paid_amount: 1300000, pax: 1, status: 'paid' };
  const rOver = computeBookingReceivable(bOver);
  assert.strictEqual(rOver.expected, 1000000);
  assert.strictEqual(rOver.paid, 1300000);
  assert.strictEqual(rOver.remaining, 0);

  // 1d. Booking hủy -> tất cả = 0
  const bCancel = { id: 4, total_amount: 2000000, paid_amount: 500000, pax: 2, status: 'cancelled' };
  const rCancel = computeBookingReceivable(bCancel);
  assert.strictEqual(rCancel.expected, 0);
  assert.strictEqual(rCancel.paid, 0);
  assert.strictEqual(rCancel.remaining, 0);

  console.log('  ✓ 1.000.000 - 300.000 = 700.000đ; gói Combo+Huy chương khớp calculateBookingPayment; trả dư không âm; hủy = 0đ');
  passedTests++;
}

// ── TEST 2: Period Boundaries (Month end/start, 00:00 Asia/Ho_Chi_Minh, Year rollover, Year mode) ──
console.log('\n[Test 2] Ranh giới tháng, múi giờ Asia/Ho_Chi_Minh 00:00, qua năm và Cả năm:');
{
  // 2026-10-31T17:00:00.000Z === 2026-11-01 00:00:00 Asia/Ho_Chi_Minh
  // 2026-10-31T16:59:59.000Z === 2026-10-31 23:59:59 Asia/Ho_Chi_Minh
  assert.strictEqual(normalizeDepartureDateVn('2026-10-31T17:00:00.000Z'), '2026-11-01');
  assert.strictEqual(normalizeDepartureDateVn('2026-10-31T16:59:59.000Z'), '2026-10-31');

  const users = [{ id: 10, full_name: 'Sale A', role: 'nv_sale', department: 'Ban Sale', status: 'active' }];
  const bookings = [
    { id: 101, creator_id: 10, start_date: '2025-12-31', total_amount: 1000000, paid_amount: 200000, pax: 1, status: 'deposited' }, // 2025 prev -> debt 800k
    { id: 102, creator_id: 10, start_date: '2026-01-01', total_amount: 1500000, paid_amount: 500000, pax: 1, status: 'deposited' }, // 2026-01 -> debt 1.000k
    { id: 103, creator_id: 10, start_date: '2026-10-31T16:59:59.000Z', total_amount: 2000000, paid_amount: 1000000, pax: 2, status: 'deposited' }, // 2026-10-31 -> debt 1.000k
    { id: 104, creator_id: 10, start_date: '2026-10-31T17:00:00.000Z', total_amount: 3000000, paid_amount: 1000000, pax: 3, status: 'deposited' }, // 2026-11-01 00:00 VN -> debt 2.000k
    { id: 105, creator_id: 10, start_date: '2026-11-30', total_amount: 1000000, paid_amount: 1000000, pax: 1, status: 'paid' }, // 2026-11 -> debt 0
  ];

  // Check Nov 2026
  const nov = calculateReceivablesSnapshot({ bookings, users, mode: 'month', ym: '2026-11' });
  assert.strictEqual(nov.totals.expectedRevenue, 4000000, 'T11/2026 chỉ tính 01/11 (00:00 VN) + 30/11 = 4.000.000');
  assert.strictEqual(nov.totals.paidRevenue, 2000000);
  assert.strictEqual(nov.totals.debtPrevious, 2800000, 'Nợ kỳ trước gồm 31/12/2025 (800k) + 01/01/2026 (1.000k) + 31/10/2026 (1.000k)');
  assert.strictEqual(nov.totals.debtInPeriod, 2000000);
  assert.strictEqual(nov.totals.debtTotal, nov.totals.debtPrevious + nov.totals.debtInPeriod);

  // Check Jan 2026 (cross-year)
  const jan = calculateReceivablesSnapshot({ bookings, users, mode: 'month', ym: '2026-01' });
  assert.strictEqual(jan.totals.expectedRevenue, 1500000);
  assert.strictEqual(jan.totals.debtPrevious, 800000, 'Nợ kỳ trước T01/2026 chỉ tính < 2026-01-01 = 800k');
  assert.strictEqual(jan.totals.debtInPeriod, 1000000);
  assert.strictEqual(jan.totals.debtTotal, 1800000);

  // Check Year Mode 2026 ("Cả năm 2026")
  const yr2026 = calculateReceivablesSnapshot({ bookings, users, mode: 'year', year: 2026 });
  assert.strictEqual(yr2026.totals.expectedRevenue, 1500000 + 2000000 + 3000000 + 1000000); // 7.500.000
  assert.strictEqual(yr2026.totals.paidRevenue, 500000 + 1000000 + 1000000 + 1000000); // 3.500.000
  assert.strictEqual(yr2026.totals.debtPrevious, 800000, 'Nợ kỳ trước Cả năm 2026 tính trước 01/01/2026');
  assert.strictEqual(yr2026.totals.debtInPeriod, 4000000);
  assert.strictEqual(yr2026.totals.debtTotal, 4800000);

  console.log('  ✓ T11, T01 qua năm, 00:00 Asia/Ho_Chi_Minh và Cả năm 2026 chính xác 100%');
  passedTests++;
}

// ── TEST 3: Reconciliation (Dept = Teams + Unassigned; Payroll = Dept incl Inactive; Paid <= Expected) ──
console.log('\n[Test 3] Đối soát Ban = Các đội + Chưa vào đội, Nhân sự = Ban (gồm đã nghỉ), Đã thu <= Dự kiến:');
{
  const users = [
    { id: 14, full_name: 'Trưởng Ban Sale', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active' }, // Chưa vào đội
    { id: 25, full_name: 'Đỗ Hoàng Việt', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active' }, // Đội 10
    { id: 28, full_name: 'Hùng Trần', role: 'nv_sale', level: 'Sale 1', department: 'Ban Sale', status: 'active' }, // Đội 10
    { id: 27, full_name: 'Phạm Đức Minh', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active' }, // Đội 11
    { id: 99, full_name: 'Nhân Viên Đã Nghỉ', role: 'nv_sale', level: 'Sale 1', department: 'Ban Sale', status: 'inactive' }, // Đã nghỉ
    { id: 15, full_name: 'Nguyễn Minh', role: 'lead_hdv', level: 'HDV Leader', department: 'Ban HDV', status: 'active' },
  ];
  const teams = [
    { id: 10, name: 'Đỗ Việt', dept: 'Sale', leader_id: 25 },
    { id: 11, name: 'Đức Minh', dept: 'Sale', leader_id: 27 },
  ];
  const teamMembers = [
    { team_id: 10, user_id: 25 },
    { team_id: 10, user_id: 28 },
    { team_id: 11, user_id: 27 },
  ];
  const bookings = [
    { id: 1, creator_id: 14, start_date: '2026-11-10', total_amount: 22698000, paid_amount: 5000000, pax: 10, status: 'deposited', customer_name: 'Khách 1', tour_name: 'Hàm Lợn' },
    { id: 2, creator_id: 25, start_date: '2026-11-12', total_amount: 10000000, paid_amount: 8000000, pax: 4, status: 'deposited', customer_name: 'Khách 2', tour_name: 'Phu Sa Phìn' },
    { id: 3, creator_id: 28, start_date: '2026-10-20', total_amount: 4000000, paid_amount: 1000000, pax: 2, status: 'deposited', customer_name: 'Khách 3', tour_name: 'Thành Đẳng' }, // kỳ trước
    { id: 4, creator_id: 27, start_date: '2026-11-15', total_amount: 6000000, paid_amount: 6000000, pax: 3, status: 'paid', customer_name: 'Khách 4', tour_name: 'Tà Xùa' },
    { id: 5, creator_id: 99, start_date: '2026-11-18', total_amount: 3000000, paid_amount: 1000000, pax: 1, status: 'deposited', customer_name: 'Khách 5', tour_name: 'Hàm Lợn' }, // nhân sự đã nghỉ
  ];

  const snap = calculateReceivablesSnapshot({ bookings, users, teams, teamMembers, mode: 'month', ym: '2026-11' });

  const saleDept = snap.byDept.Sale;
  const team10 = snap.byTeam[10];
  const team11 = snap.byTeam[11];
  const unassignedSale = snap.unassignedByDept.Sale;

  assert.strictEqual(saleDept.expectedRevenue, team10.expectedRevenue + team11.expectedRevenue + unassignedSale.expectedRevenue);
  assert.strictEqual(saleDept.paidRevenue, team10.paidRevenue + team11.paidRevenue + unassignedSale.paidRevenue);
  assert.strictEqual(saleDept.debtTotal, team10.debtTotal + team11.debtTotal + unassignedSale.debtTotal);

  const sumUsersExpected = Object.values(snap.byUser).filter(u => u.isSaleDept).reduce((s, u) => s + u.expectedRevenue, 0);
  const sumUsersDebt = Object.values(snap.byUser).filter(u => u.isSaleDept).reduce((s, u) => s + u.debtTotal, 0);
  assert.strictEqual(sumUsersExpected, saleDept.expectedRevenue);
  assert.strictEqual(sumUsersDebt, saleDept.debtTotal);

  assert(team10.paidRevenue <= team10.expectedRevenue);
  assert(team11.paidRevenue <= team11.expectedRevenue);
  assert(saleDept.paidRevenue <= saleDept.expectedRevenue);

  console.log('  ✓ Ban Sale = Đội Đỗ Việt + Đội Đức Minh + Chưa vào đội (Trưởng Ban Sale + Nhân sự đã nghỉ)');
  passedTests++;
}

// ── TEST 4: Controllers, Scoping (Founder / Ops / Sale / Lead Sale) & "Xem đơn" (No PII) ──
console.log('\n[Test 4] Kiểm tra Controllers, Phân quyền Dashboard/Teams/Payroll & Xem đơn không lộ CCCD/SĐT:');
(async () => {
  const usersTable = [
    { id: 1, full_name: 'Admin Founder', role: 'founder', level: 'Founder', department: 'Ban Điều Hành', status: 'active', avatar_initials: 'AF' },
    { id: 14, full_name: 'Trưởng Ban Sale', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active', avatar_initials: 'TS' },
    { id: 25, full_name: 'Đỗ Hoàng Việt', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active', avatar_initials: 'DV' },
    { id: 28, full_name: 'Hùng Trần', role: 'nv_sale', level: 'Sale 1', department: 'Ban Sale', status: 'active', avatar_initials: 'HT' },
    { id: 27, full_name: 'Phạm Đức Minh', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', status: 'active', avatar_initials: 'DM' },
    { id: 99, full_name: 'Lê Đã Nghỉ', role: 'nv_sale', level: 'Sale 1', department: 'Ban Sale', status: 'inactive', avatar_initials: 'LN' },
  ];
  const teamsTable = [
    { id: 10, name: 'Đỗ Việt', dept: 'Sale', leader_id: 25 },
    { id: 11, name: 'Đức Minh', dept: 'Sale', leader_id: 27 },
  ];
  const teamMembersTable = [
    { team_id: 10, user_id: 25 },
    { team_id: 10, user_id: 28 },
    { team_id: 11, user_id: 27 },
  ];
  const bookingsTable = [
    { id: 1, booking_code: 'BK01', tour_schedule_id: 10, customer_id: 1, creator_id: 14, pax: 2, total_amount: 1000000, paid_amount: 300000, status: 'deposited', start_date: '2026-11-10', schedule_label: 'Đợt 1', schedule_base_price: 500000, schedule_combo_price: 500000, schedule_medal_price: 0, tour_name: 'Hàm Lợn', tour_base_price: 500000, tour_combo_price: 500000, tour_medal_price: 0, customer_name: 'Khách A', created_at: '2026-11-01 10:00:00', citizen_id: '001200001111', phone: '0901234567' },
    { id: 2, booking_code: 'BK02', tour_schedule_id: 10, customer_id: 2, creator_id: 25, pax: 1, total_amount: 2000000, paid_amount: 500000, status: 'deposited', start_date: '2026-11-10', schedule_label: 'Đợt 1', schedule_base_price: 2000000, schedule_combo_price: 2000000, schedule_medal_price: 0, tour_name: 'Hàm Lợn', tour_base_price: 2000000, tour_combo_price: 2000000, tour_medal_price: 0, customer_name: 'Khách B', created_at: '2026-11-02 10:00:00', citizen_id: '001200002222', phone: '0902222222' },
    { id: 3, booking_code: 'BK03', tour_schedule_id: 11, customer_id: 3, creator_id: 28, pax: 1, total_amount: 1500000, paid_amount: 0, status: 'pending', start_date: '2026-10-25', schedule_label: 'Đợt cũ', schedule_base_price: 1500000, schedule_combo_price: 1500000, schedule_medal_price: 0, tour_name: 'Phu Sa Phìn', tour_base_price: 1500000, tour_combo_price: 1500000, tour_medal_price: 0, customer_name: 'Khách C', created_at: '2026-10-15 10:00:00', citizen_id: '001200003333', phone: '0903333333' },
    { id: 4, booking_code: 'BK04', tour_schedule_id: 10, customer_id: 4, creator_id: 27, pax: 1, total_amount: 5000000, paid_amount: 5000000, status: 'paid', start_date: '2026-11-10', schedule_label: 'Đợt 1', schedule_base_price: 5000000, schedule_combo_price: 5000000, schedule_medal_price: 0, tour_name: 'Hàm Lợn', tour_base_price: 5000000, tour_combo_price: 5000000, tour_medal_price: 0, customer_name: 'Khách D', created_at: '2026-11-03 10:00:00', citizen_id: '001200004444', phone: '0904444444' },
    { id: 5, booking_code: 'BK05', tour_schedule_id: 10, customer_id: 5, creator_id: 99, pax: 1, total_amount: 1200000, paid_amount: 400000, status: 'deposited', start_date: '2026-11-10', schedule_label: 'Đợt 1', schedule_base_price: 1200000, schedule_combo_price: 1200000, schedule_medal_price: 0, tour_name: 'Hàm Lợn', tour_base_price: 1200000, tour_combo_price: 1200000, tour_medal_price: 0, customer_name: 'Khách E', created_at: '2026-11-04 10:00:00', citizen_id: '001200005555', phone: '0905555555' },
  ];

  const origQuery = pool.query;
  pool.query = async (sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s.includes('FROM bookings b JOIN tour_schedules ts ON b.tour_schedule_id = ts.id')) {
      let filtered = bookingsTable.filter((b) => b.status !== 'cancelled');
      if (s.includes('AND b.creator_id IN (')) {
        const allow = new Set(params.map(Number));
        filtered = filtered.filter((b) => allow.has(b.creator_id));
      }
      return [filtered];
    }
    if (s.startsWith('SELECT id, full_name, role, level, department, status FROM users')) {
      return [usersTable];
    }
    if (s.startsWith('SELECT id, name, dept, leader_id FROM teams')) {
      return [teamsTable];
    }
    if (s.startsWith('SELECT team_id, user_id FROM team_members')) {
      return [teamMembersTable];
    }
    if (s.startsWith('SELECT id FROM teams WHERE leader_id = ?')) {
      return [teamsTable.filter((t) => t.leader_id === Number(params[0]))];
    }
    if (s.startsWith('SELECT DISTINCT user_id FROM team_members WHERE team_id IN')) {
      const tidSet = new Set(params.map(Number));
      return [teamMembersTable.filter((m) => tidSet.has(m.team_id)).map((m) => ({ user_id: m.user_id }))];
    }
    if (s.includes('FROM users u') && s.includes("WHERE u.status = 'active' AND u.role NOT IN")) {
      return [usersTable.filter((u) => u.status === 'active' && u.role !== 'founder')];
    }
    if (s.startsWith("SELECT id FROM users WHERE status = 'active'")) {
      return [usersTable.filter((u) => u.status === 'active' && u.role !== 'founder').map((u) => ({ id: u.id }))];
    }
    if (s.includes('SELECT t.id, t.name, t.dept, t.leader_id, u.full_name as leader_name')) {
      return [teamsTable.map((t) => ({
        ...t,
        leader_name: usersTable.find((u) => u.id === t.leader_id)?.full_name || null,
        members_count: teamMembersTable.filter((m) => m.team_id === t.id).length,
      }))];
    }
    if (s.includes('FROM users u JOIN team_members tm ON u.id = tm.user_id')) {
      const tid = Number(params[params.length - 1]);
      const memIds = new Set(teamMembersTable.filter((m) => m.team_id === tid).map((m) => m.user_id));
      return [usersTable.filter((u) => memIds.has(u.id)).map((u) => ({
        ...u,
        membership_status: 'active',
        commission_rev: 0,
      }))];
    }
    if (s.includes('SELECT id, name FROM teams WHERE leader_id = ?')) {
      return [teamsTable.filter((t) => t.leader_id === Number(params[0]))];
    }
    if (s.includes('FROM payroll_records pr')) return [[]];
    if (s.includes('SUM(COALESCE(paid_amount, 0))') || s.includes('COALESCE(SUM(COALESCE(paid_amount')) {
      return [[{ revenue: 0, deals: 0, pax: 0, my_rev: 0, my_deals: 0, my_pax: 0, year_cost: 0, month_cost: 0, cust_count: 0, pax_count: 0, total_rev: 0, eligible_rev: 0, member_count: 0 }]];
    }
    if (s.includes('FROM users WHERE status !=')) return [[{ total_employees: 5, avg_kpi: 100 }]];
    if (s.includes('FROM tours t')) return [[]];
    if (s.includes('FROM bookings')) return [[{ my_rev: 0, my_deals: 0, my_pax: 0 }]];
    return [[]];
  };

  try {
    // 4a. Payroll list (Founder): Trưởng Ban Sale + Nhân sự đã nghỉ + sum === Ban Sale
    const pRes = makeRes();
    await payrollCtrl.list({ user: { id: 1, role: 'founder' }, query: { period: '2026-11' } }, pRes, (e) => { throw e; });
    assert.strictEqual(pRes.state.statusCode, 200);
    const pRows = pRes.state.body.data;
    const pSum = pRes.state.body.summary;
    const inactiveRow = pRows.find((r) => r.is_inactive_summary);
    assert(inactiveRow, 'Phải có dòng "Nhân sự đã nghỉ" vì user 99 có booking');
    assert.strictEqual(inactiveRow.name, 'Nhân sự đã nghỉ');
    assert.strictEqual(inactiveRow.expected_revenue, 1200000);
    assert.strictEqual(inactiveRow.debt_total, 800000);
    const tblExpectedSum = pRows.reduce((s, r) => s + (r.is_sale_dept ? Number(r.expected_revenue || 0) : 0), 0);
    const tblDebtSum = pRows.reduce((s, r) => s + (r.is_sale_dept ? Number(r.debt_total || 0) : 0), 0);
    assert.strictEqual(tblExpectedSum, pSum.sale_expected_revenue);
    assert.strictEqual(tblDebtSum, pSum.sale_debt_total);

    // 4b. "Xem đơn" (getUserReceivableOrders): only Founder, sorted DESC, zero CCCD/phone
    const orderDeny = makeRes();
    await payrollCtrl.getUserReceivableOrders({ user: { id: 25, role: 'lead_sale' }, params: { userId: '14' }, query: { period: '2026-11' } }, orderDeny, (e) => { throw e; });
    assert.strictEqual(orderDeny.state.statusCode, 403, 'Không phải Founder phải bị chặn 403 khi Xem đơn');

    const orderOk = makeRes();
    await payrollCtrl.getUserReceivableOrders({ user: { id: 1, role: 'founder' }, params: { userId: '14' }, query: { period: '2026-11' } }, orderOk, (e) => { throw e; });
    assert.strictEqual(orderOk.state.statusCode, 200);
    const orders14 = orderOk.state.body.data.orders;
    assert.strictEqual(orders14.length, 1);
    assert.strictEqual(orders14[0].remaining, 700000);
    assert.strictEqual(orders14[0].period_label, 'Phát sinh');
    assert.strictEqual(orders14[0].citizen_id, undefined, 'Không được trả CCCD trong Xem đơn');
    assert.strictEqual(orders14[0].phone, undefined, 'Không được trả SĐT trong Xem đơn');

    // 4c. Teams list, members parity & Operations RBAC hiding
    const tFounder = makeRes();
    await teamCtrl.list({ user: { id: 1, role: 'founder' }, query: { thang: '2026-11' } }, tFounder, (e) => { throw e; });
    const team10Row = tFounder.state.body.data.find((t) => t.id === 10);
    assert.strictEqual(team10Row.expected_revenue, 2000000);
    assert.strictEqual(team10Row.paid_revenue, 500000);
    assert.strictEqual(team10Row.debt_previous, 1500000);
    assert.strictEqual(team10Row.debt_in_period, 1500000);
    assert.strictEqual(team10Row.debt_total, 3000000);

    const mFounder = makeRes();
    await teamCtrl.getMembers({ user: { id: 1, role: 'founder' }, params: { id: '10' }, query: { thang: '2026-11' } }, mFounder, (e) => { throw e; });
    const mSumExp = mFounder.state.body.data.reduce((s, m) => s + Number(m.expected_revenue || 0), 0);
    const mSumDebt = mFounder.state.body.data.reduce((s, m) => s + Number(m.debt_total || 0), 0);
    assert.strictEqual(mSumExp, team10Row.expected_revenue, 'Tổng thành viên modal phải khớp số đội bên ngoài');
    assert.strictEqual(mSumDebt, team10Row.debt_total, 'Tổng dư nợ thành viên modal phải khớp dư nợ đội');

    const tOps = makeRes();
    await teamCtrl.list({ user: { id: 9, role: 'operations' }, query: { thang: '2026-11' } }, tOps, (e) => { throw e; });
    const team10Ops = tOps.state.body.data.find((t) => t.id === 10);
    assert.strictEqual(team10Ops.revenue, undefined);
    assert.strictEqual(team10Ops.expected_revenue, undefined);
    assert.strictEqual(team10Ops.paid_revenue, undefined);
    assert.strictEqual(team10Ops.debt_total, undefined);

    // 4d. Dashboard Admin vs Operations vs Sale vs Leader Sale
    const dFounder = makeRes();
    await dashboardCtrl.getFounderOverview({ user: { id: 1, role: 'founder' }, query: { year: '2026', month: '11', mode: 'month' } }, dFounder, (e) => { throw e; });
    const dmFounder = dFounder.state.body.data.metrics;
    assert.strictEqual(dmFounder.expectedRevenue, 9200000); // 1000k + 2000k + 5000k + 1200k
    assert.strictEqual(dmFounder.debtPrevious, 1500000);
    assert.strictEqual(dmFounder.debtInPeriod, 3000000); // 700k + 1500k + 0 + 800k
    assert.strictEqual(dmFounder.debtTotal, 4500000);

    const dOps = makeRes();
    await dashboardCtrl.getFounderOverview({ user: { id: 9, role: 'operations' }, query: { year: '2026', month: '11', mode: 'month' } }, dOps, (e) => { throw e; });
    const dmOps = dOps.state.body.data.metrics;
    assert.strictEqual(dmOps.expectedRevenue, undefined, 'Operations không được nhận expectedRevenue');
    assert.strictEqual(dmOps.paidRevenue, undefined, 'Operations không được nhận paidRevenue');
    assert.strictEqual(dmOps.debtTotal, undefined, 'Operations không được nhận debtTotal');

    const dSale = makeRes();
    await dashboardCtrl.getSaleOverview({ user: { id: 28, role: 'nv_sale', full_name: 'Hùng Trần', level: 'Sale 1' }, query: { year: '2026', month: '11', mode: 'month' } }, dSale, (e) => { throw e; });
    const dmSale = dSale.state.body.data.metrics;
    assert.strictEqual(dmSale.expectedRevenue, 0);
    assert.strictEqual(dmSale.debtPrevious, 1500000);
    assert.strictEqual(dmSale.debtTotal, 1500000);

    const dLead = makeRes();
    await dashboardCtrl.getLeaderSaleOverview({ user: { id: 25, role: 'lead_sale', full_name: 'Đỗ Hoàng Việt', level: 'Sale Leader 1' }, query: { year: '2026', month: '11', mode: 'month' } }, dLead, (e) => { throw e; });
    const dmLead = dLead.state.body.data.metrics;
    assert.strictEqual(dmLead.expectedRevenue, team10Row.expected_revenue, 'Leader Đỗ Việt thấy khách của mình + đội 10');
    assert.strictEqual(dmLead.debtTotal, team10Row.debt_total);

    const dNoTeamLead = makeRes();
    await dashboardCtrl.getLeaderSaleOverview({ user: { id: 14, role: 'lead_sale', full_name: 'Trưởng Ban Sale', level: 'Sale Leader 1' }, query: { year: '2026', month: '11', mode: 'month' } }, dNoTeamLead, (e) => { throw e; });
    const dmNoTeam = dNoTeamLead.state.body.data.metrics;
    assert.strictEqual(dmNoTeam.expectedRevenue, 1000000, 'Lead không dẫn đội chỉ thấy đơn của chính mình');
    assert.strictEqual(dmNoTeam.debtTotal, 700000);

    const dHdv = makeRes();
    await dashboardCtrl.getHDVOverview({ user: { id: 15, role: 'nv_hdv', full_name: 'HDV', level: 'Senior' }, query: { year: '2026', month: '11', mode: 'month' } }, dHdv, (e) => { throw e; });
    assert.strictEqual(dHdv.state.body.data.metrics.expectedRevenue, undefined, 'HDV không có receivables');
    assert.strictEqual(dHdv.state.body.data.metrics.debtTotal, undefined);
  } finally {
    pool.query = origQuery;
  }

  console.log('  ✓ Đạt toàn bộ đối soát Bảng lương, Quản lý ban, Dashboard theo vai trò, Xem đơn không PII & ẩn với Vận hành/HDV');
  passedTests++;

  console.log('\n--------------------------------------------------------------------------------');
  console.log(`ALL ${passedTests}/4 RECEIVABLES TEST SUITES PASSED FLAWLESSLY!`);
  console.log('================================================================================');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
