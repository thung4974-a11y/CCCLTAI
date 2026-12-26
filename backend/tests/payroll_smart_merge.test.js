const assert = require('assert');
const path = require('path');
const pool = require('../src/config/db');
const payrollCtrl = require('../src/controllers/payroll.controller');

console.log("==================================================================");
console.log("     TOUR OS - AUTOMATED PAYROLL SMART MERGE & APPROVAL TESTS     ");
console.log("==================================================================");

// --- IN-MEMORY TEST FIXTURES ---
let periodsTable = [
  { id: 1, period_name: '2026-10', status: 'open' }
];

let recordsTable = []; // starts empty for scenario (a)

const usersTable = [
  {
    id: 1,
    full_name: 'Nguyễn Founder',
    role: 'founder',
    level: 'Founder',
    department: 'Ban Giám Đốc',
    status: 'active',
    avatar_initials: 'NF',
    custom_base_salary: 0,
    custom_commission_rate: null,
    team_id: null,
  },
  {
    id: 14,
    full_name: 'Trưởng Ban Sale',
    role: 'lead_sale',
    level: 'Sale Leader 1 (sl1)',
    department: 'Ban Sale',
    status: 'active',
    avatar_initials: 'TB',
    custom_base_salary: 0,
    custom_commission_rate: '10% (cá nhân) + 4% (đội nhóm)',
    team_id: null,
  },
  {
    id: 25,
    full_name: 'Đỗ Hoàng Việt',
    role: 'lead_sale',
    level: 'Sale Leader 1 (sl1)',
    department: 'Ban Sale',
    status: 'active',
    avatar_initials: 'DV',
    custom_base_salary: 0,
    custom_commission_rate: '10% (cá nhân) + 4% (đội nhóm)',
    team_id: 10,
  },
  {
    id: 27,
    full_name: 'Phạm Đức Minh',
    role: 'lead_sale',
    level: 'Sale Leader 1 (sl1)',
    department: 'Ban Sale',
    status: 'active',
    avatar_initials: 'DM',
    custom_base_salary: 0,
    custom_commission_rate: '10% (cá nhân) + 4% (đội nhóm)',
    team_id: 11,
  },
  {
    id: 28,
    full_name: 'Hùng Trần',
    role: 'nv_sale',
    level: 'Sale 1',
    department: 'Ban Sale',
    status: 'active',
    avatar_initials: 'HT',
    custom_base_salary: 0,
    custom_commission_rate: '8% (cá nhân)',
    team_id: 10,
  },
  {
    id: 31,
    full_name: 'Nguyễn Danh Phong',
    role: 'nv_sale',
    level: 'Sale 3',
    department: 'Ban Sale',
    status: 'active',
    avatar_initials: 'DP',
    custom_base_salary: 0,
    custom_commission_rate: '10% (cá nhân)',
    team_id: 10,
  },
  {
    id: 99,
    full_name: 'Lê Văn Nghỉ',
    role: 'nv_sale',
    level: 'Sale 1',
    department: 'Ban Sale',
    status: 'inactive',
    avatar_initials: 'LN',
    custom_base_salary: 0,
    custom_commission_rate: '8% (cá nhân)',
    team_id: null,
  }
];

const teamsTable = [
  { id: 10, leader_id: 25, name: 'Team Việt' },
  { id: 11, leader_id: 27, name: 'Team Minh' },
];

const teamMembersTable = [
  { team_id: 10, user_id: 25 },
  { team_id: 10, user_id: 28 },
  { team_id: 10, user_id: 31 },
  { team_id: 11, user_id: 27 },
];

const bookingsTable = [
  { id: 41, creator_id: 25, paid_amount: 500000, total_amount: 3390000, status: 'confirmed', created_at: '2026-10-05 10:00:00' },
  { id: 42, creator_id: 25, paid_amount: 350000, total_amount: 2233000, status: 'confirmed', created_at: '2026-10-12 15:30:00' },
];

let recordIdSeq = 1;
let periodIdSeq = 2;

pool.query = async (sql, params = []) => {
  const normSql = sql.replace(/\s+/g, ' ').trim();

  // 1. SELECT bookings for user
  if (normSql.includes('FROM bookings') && normSql.includes('WHERE creator_id = ?')) {
    const userId = params[0];
    const period = params[1];
    const userBookings = bookingsTable.filter(b => 
      b.creator_id === userId && 
      b.status !== 'cancelled' && 
      b.created_at.startsWith(period)
    );
    const revenue = userBookings.reduce((sum, b) => sum + (b.paid_amount || b.total_amount || 0), 0);
    const deals = userBookings.length;
    return [[{ revenue, deals }]];
  }

  // 2. SELECT tour_schedules for guide
  if (normSql.includes('FROM tour_schedules')) {
    return [[{ tours: 0 }]];
  }

  // 3. SELECT teams WHERE leader_id = ?
  if (normSql.includes('FROM teams WHERE leader_id = ?')) {
    const leaderId = params[0];
    const matched = teamsTable.filter(t => t.leader_id === leaderId);
    return [matched];
  }

  // 4. Team revenue queries (queryTeamRevenueExcludingLeader)
  if (normSql.includes('FROM bookings b JOIN team_members tm ON b.creator_id = tm.user_id')) {
    const leaderId = params[1];
    const period = params[2];
    const memberBookings = bookingsTable.filter(b => 
      b.creator_id !== leaderId &&
      b.status !== 'cancelled' &&
      b.created_at.startsWith(period)
    );
    const teamRev = memberBookings.reduce((sum, b) => sum + (b.paid_amount || b.total_amount || 0), 0);
    return [[{ team_revenue: teamRev }]];
  }

  // 5. SELECT payroll_periods WHERE period_name = ?
  if (normSql.includes('FROM payroll_periods WHERE period_name = ?')) {
    const periodName = params[0];
    const p = periodsTable.filter(x => x.period_name === periodName);
    return [p];
  }

  // 6. INSERT INTO payroll_periods
  if (normSql.includes('INSERT INTO payroll_periods')) {
    const periodName = params[0];
    const newP = { id: periodIdSeq++, period_name: periodName, status: 'open' };
    periodsTable.push(newP);
    return [{ insertId: newP.id }];
  }

  // 7. UPDATE payroll_periods SET status = ?
  if (normSql.includes('UPDATE payroll_periods SET status = ?')) {
    const status = params[0];
    const periodName = params[1];
    for (const p of periodsTable) {
      if (p.period_name === periodName) p.status = status;
    }
    return [{ affectedRows: 1 }];
  }

  // 8. SELECT saved rows from payroll_records for period
  if (normSql.includes('FROM payroll_records pr JOIN payroll_periods pp ON pr.period_id = pp.id JOIN users u ON pr.user_id = u.id')) {
    const periodName = params[0];
    const period = periodsTable.find(p => p.period_name === periodName);
    if (!period) return [[]];

    const matchedRecords = recordsTable.filter(r => r.period_id === period.id);
    const rows = matchedRecords.map(r => {
      const u = usersTable.find(x => x.id === r.user_id) || {};
      return {
        id: r.id,
        period: period.period_name,
        user_id: r.user_id,
        name: u.full_name,
        role: u.role,
        dept: u.department,
        av: u.avatar_initials,
        user_status: u.status,
        level: u.level,
        base: r.base_salary,
        comm: r.commission_personal + r.commission_team,
        commission_personal: r.commission_personal,
        commission_team: r.commission_team,
        tour_allowance: r.tour_allowance,
        bonus: r.bonus,
        deductions: r.deductions,
        net: r.net_salary,
        status: r.status,
        approved_by: r.approved_by,
        approved_at: r.approved_at,
        custom_commission_rate: u.custom_commission_rate,
        team_id: u.team_id
      };
    }).filter(row => row.role !== 'founder' && row.role !== 'admin' && row.user_id !== 1);
    return [rows];
  }

  // 9. SELECT active users for payroll
  if (normSql.includes('FROM users u') && normSql.includes("WHERE u.status = 'active' AND u.role NOT IN ('founder', 'admin') AND u.id != 1")) {
    const activeList = usersTable.filter(u => u.status === 'active' && u.role !== 'founder' && u.role !== 'admin' && u.id !== 1).map(u => ({
      id: u.id,
      full_name: u.full_name,
      role: u.role,
      department: u.department,
      level: u.level,
      avatar_initials: u.avatar_initials,
      user_status: u.status,
      custom_base_salary: u.custom_base_salary,
      custom_commission_rate: u.custom_commission_rate,
      team_id: u.team_id
    }));
    return [activeList];
  }

  // 10. SELECT single user for approveRecord
  if (normSql.includes('FROM users u') && normSql.includes('WHERE u.id = ? AND u.role NOT IN')) {
    const uid = params[0];
    const u = usersTable.find(x => x.id === uid && x.role !== 'founder' && x.role !== 'admin' && x.id !== 1);
    if (!u) return [[]];
    return [[{
      id: u.id,
      full_name: u.full_name,
      role: u.role,
      department: u.department,
      level: u.level,
      avatar_initials: u.avatar_initials,
      custom_base_salary: u.custom_base_salary,
      custom_commission_rate: u.custom_commission_rate,
      team_id: u.team_id
    }]];
  }

  // 11. SELECT pr.* FROM payroll_records pr WHERE pr.id = ? OR (pr.period_id = ? AND pr.user_id = ?)
  if (normSql.includes('FROM payroll_records pr WHERE pr.id = ? OR (pr.period_id = ? AND pr.user_id = ?)')) {
    const targetId = params[0];
    const periodId = params[1];
    const userId = params[2];
    const found = recordsTable.filter(r => r.id === targetId || (r.period_id === periodId && r.user_id === userId));
    return [found];
  }

  // 12. SELECT id, user_id, status FROM payroll_records WHERE period_id = ?
  if (normSql.includes('FROM payroll_records WHERE period_id = ?')) {
    const pid = params[0];
    const found = recordsTable.filter(r => r.period_id === pid);
    return [found.map(r => ({ id: r.id, user_id: r.user_id, status: r.status }))];
  }

  // 13. UPDATE payroll_records SET status = 'approved'
  if (normSql.includes("UPDATE payroll_records SET status = 'approved'")) {
    const approvedBy = params[0];
    const recId = params[1];
    for (const r of recordsTable) {
      if (r.id === recId) {
        r.status = 'approved';
        r.approved_by = approvedBy;
        r.approved_at = new Date();
      }
    }
    return [{ affectedRows: 1 }];
  }

  // 14. INSERT INTO payroll_records
  if (normSql.includes('INSERT INTO payroll_records')) {
    const [period_id, user_id, base_salary, commission_personal, commission_team, tour_allowance, bonus, deductions, net_salary, approved_by] = params;
    const newRecord = {
      id: recordIdSeq++,
      period_id,
      user_id,
      base_salary,
      commission_personal,
      commission_team,
      tour_allowance,
      bonus,
      deductions,
      net_salary,
      status: 'approved',
      approved_by,
      approved_at: new Date()
    };
    recordsTable.push(newRecord);
    return [{ insertId: newRecord.id }];
  }

  return [[]];
};

function createMockRes() {
  let statusCode = 200;
  let responseData = null;
  return {
    res: {
      status(code) {
        statusCode = code;
        return this;
      },
      json(data) {
        responseData = data;
        return data;
      }
    },
    getStatusCode: () => statusCode,
    getData: () => responseData
  };
}

let passedTests = 0;

async function runTests() {
  const periodMonth = '2026-10';
  const founderUser = { id: 1, role: 'founder' };

  // SCENARIO (a): Chưa ai duyệt
  console.log("\n[Kịch bản a] Chưa ai duyệt: đủ danh sách, status 'draft', đếm số lượng chờ duyệt chính xác");
  recordsTable = [];

  const mockA = createMockRes();
  await payrollCtrl.list({ user: founderUser, query: { period: periodMonth } }, mockA.res, (err) => { if (err) throw err; });
  
  assert.strictEqual(mockA.getStatusCode(), 200);
  const listA = mockA.getData().data;

  assert.strictEqual(listA.length, 5, 'Phải hiển thị đủ 5 nhân sự active');
  const pendingA = listA.filter(x => x.status === 'draft' || x.status === 'pending');
  assert.strictEqual(pendingA.length, 5, 'Tất cả 5 nhân sự phải ở trạng thái draft/pending khi chưa ai duyệt');
  
  for (const emp of listA) {
    assert.strictEqual(emp.status, 'draft');
    assert.strictEqual(emp.is_saved, false);
    assert.strictEqual(emp.record_id, null);
  }

  const totalBaseA = listA.reduce((sum, e) => sum + (e.base || 0), 0);
  const totalCommA = listA.reduce((sum, e) => sum + (e.comm || 0), 0);
  console.log(`  ✓ Đủ ${listA.length} nhân sự, 100% status = 'draft', 'Duyệt tất cả (${pendingA.length} chưa duyệt)'`);
  console.log(`  ✓ Tổng lương cứng: ${totalBaseA.toLocaleString('vi-VN')} đ | Tổng hoa hồng: ${totalCommA.toLocaleString('vi-VN')} đ`);
  passedTests++;

  // REAL OCTOBER 2026 DATA TEST: Đỗ Hoàng Việt
  console.log("\n[Kiểm tra dữ liệu thật Tháng 10/2026] Đỗ Hoàng Việt (User 25, sl1):");
  const vietData = listA.find(e => e.user_id === 25);
  assert(vietData, 'Không tìm thấy Đỗ Hoàng Việt trong danh sách bảng lương!');

  assert.strictEqual(vietData.commission_personal, 85000, 'Hoa hồng cá nhân của Đỗ Hoàng Việt phải là 85.000đ');
  assert.strictEqual(vietData.commission_team, 0, 'Hoa hồng đội nhóm của Đỗ Hoàng Việt phải là 0đ');
  assert.strictEqual(vietData.base, 0, 'Lương cứng của Đỗ Hoàng Việt phải là 0đ theo đúng dữ liệu DB');
  assert.strictEqual(vietData.net, 85000, 'Lương thực lĩnh của Đỗ Hoàng Việt phải là 85.000đ (0đ lương cứng + 85.000đ hoa hồng)');

  console.log(`  ✓ Doanh số cá nhân: 850.000 đ`);
  console.log(`  ✓ Lương cứng (DB thật): ${vietData.base.toLocaleString('vi-VN')} đ (CHÍNH XÁC 0 đ)`);
  console.log(`  ✓ Hoa hồng cá nhân (10% sl1): ${vietData.commission_personal.toLocaleString('vi-VN')} đ (CHÍNH XÁC 85.000 đ)`);
  console.log(`  ✓ Hoa hồng đội nhóm: ${vietData.commission_team.toLocaleString('vi-VN')} đ (CHÍNH XÁC 0 đ, không bị tính sai)`);
  console.log(`  ✓ Lương thực nhận: ${vietData.net.toLocaleString('vi-VN')} đ (CHÍNH XÁC 85.000 đ)`);
  passedTests++;

  // SCENARIO (b): Duyệt 1 người (Đỗ Hoàng Việt - user_id: 25)
  console.log("\n[Kịch bản b] Duyệt 1 người: danh sách đủ (không mất ai), 1 người 'approved', còn lại 'draft', tổng thẻ không đổi");
  
  const mockApproveViet = createMockRes();
  await payrollCtrl.approveRecord({
    user: founderUser,
    params: { id: 25 },
    body: { period: periodMonth },
    headers: { 'x-forwarded-for': '127.0.0.1' },
    ip: '127.0.0.1',
  }, mockApproveViet.res, (err) => { if (err) throw err; });

  assert.strictEqual(mockApproveViet.getStatusCode(), 200);
  assert.strictEqual(recordsTable.length, 1);

  const mockB = createMockRes();
  await payrollCtrl.list({ user: founderUser, query: { period: periodMonth }, headers: {}, ip: '127.0.0.1' }, mockB.res, (err) => { if (err) throw err; });
  const listB = mockB.getData().data;

  assert.strictEqual(listB.length, 5, 'Danh sách nhân viên vẫn phải đủ 5 người, không ai bị biến mất!');

  const approvedB = listB.filter(x => x.status === 'approved');
  const draftB = listB.filter(x => x.status === 'draft');

  assert.strictEqual(approvedB.length, 1);
  assert.strictEqual(approvedB[0].user_id, 25);
  assert.strictEqual(approvedB[0].is_saved, true);
  assert.strictEqual(approvedB[0].commission_personal, 85000);

  assert.strictEqual(draftB.length, 4);

  const totalBaseB = listB.reduce((sum, e) => sum + (e.base || 0), 0);
  const totalCommB = listB.reduce((sum, e) => sum + (e.comm || 0), 0);
  assert.strictEqual(totalBaseB, totalBaseA);
  assert.strictEqual(totalCommB, totalCommA);

  console.log(`  ✓ Số lượng nhân viên hiển thị: ${listB.length}/5 (không ai bị mất!)`);
  console.log(`  ✓ 1 nhân sự 'approved' (Đỗ Hoàng Việt), 4 nhân sự còn lại 'draft'`);
  console.log(`  ✓ Tổng lương cứng (${totalBaseB.toLocaleString('vi-VN')} đ) và hoa hồng (${totalCommB.toLocaleString('vi-VN')} đ) giữ nguyên vẹn`);
  passedTests++;

  // SCENARIO (c): Duyệt tất cả
  console.log("\n[Kịch bản c] Duyệt tất cả: toàn bộ 'approved', thẻ 'Chờ duyệt' = 0");

  const mockApproveAll = createMockRes();
  await payrollCtrl.approveAll({
    user: founderUser,
    body: { period: periodMonth },
    headers: { 'x-forwarded-for': '127.0.0.1' },
    ip: '127.0.0.1',
  }, mockApproveAll.res, (err) => { if (err) throw err; });

  assert.strictEqual(mockApproveAll.getStatusCode(), 200);

  const mockC = createMockRes();
  await payrollCtrl.list({ user: founderUser, query: { period: periodMonth }, headers: {}, ip: '127.0.0.1' }, mockC.res, (err) => { if (err) throw err; });
  const listC = mockC.getData().data;

  assert.strictEqual(listC.length, 5);
  const approvedC = listC.filter(x => x.status === 'approved');
  const pendingC = listC.filter(x => x.status === 'draft' || x.status === 'pending');

  assert.strictEqual(approvedC.length, 5);
  assert.strictEqual(pendingC.length, 0);

  const totalBaseC = listC.reduce((sum, e) => sum + (e.base || 0), 0);
  const totalCommC = listC.reduce((sum, e) => sum + (e.comm || 0), 0);
  assert.strictEqual(totalBaseC, totalBaseA);
  assert.strictEqual(totalCommC, totalCommA);

  console.log(`  ✓ Toàn bộ 5/5 nhân sự đều có status = 'approved'`);
  console.log(`  ✓ Thẻ 'Chờ Founder phê duyệt': 0 người -> Nút 'Duyệt tất cả' disable/ẩn`);
  passedTests++;

  // SCENARIO (d): Bấm duyệt hai lần (Idempotency)
  console.log("\n[Kịch bản d] Bấm duyệt hai lần: kết quả không đổi, không nhân đôi bản ghi, không đổi số tiền");

  const recordCountBefore = recordsTable.length;
  assert.strictEqual(recordCountBefore, 5);

  const mockApproveAll2 = createMockRes();
  await payrollCtrl.approveAll({
    user: founderUser,
    body: { period: periodMonth },
    headers: { 'x-forwarded-for': '127.0.0.1' },
    ip: '127.0.0.1',
  }, mockApproveAll2.res, (err) => { if (err) throw err; });
  assert.strictEqual(mockApproveAll2.getStatusCode(), 200);

  const mockApproveViet2 = createMockRes();
  await payrollCtrl.approveRecord({
    user: founderUser,
    params: { id: 25 },
    body: { period: periodMonth },
    headers: { 'x-forwarded-for': '127.0.0.1' },
    ip: '127.0.0.1',
  }, mockApproveViet2.res, (err) => { if (err) throw err; });
  assert.strictEqual(mockApproveViet2.getStatusCode(), 200);

  assert.strictEqual(recordsTable.length, 5, 'Số bản ghi trong DB KHÔNG ĐƯỢC tăng lên');

  const mockD = createMockRes();
  await payrollCtrl.list({ user: founderUser, query: { period: periodMonth } }, mockD.res, (err) => { if (err) throw err; });
  const listD = mockD.getData().data;

  assert.strictEqual(listD.length, 5);
  const totalBaseD = listD.reduce((sum, e) => sum + (e.base || 0), 0);
  const totalCommD = listD.reduce((sum, e) => sum + (e.comm || 0), 0);

  assert.strictEqual(totalBaseD, totalBaseA);
  assert.strictEqual(totalCommD, totalCommA);

  console.log(`  ✓ Số bản ghi DB trước và sau khi click duyệt lại: ${recordCountBefore} -> ${recordsTable.length} (KHÔNG BỊ NHÂN ĐÔI)`);
  console.log(`  ✓ Số tiền lương cứng & hoa hồng hoàn toàn bất biến (Idempotent)`);
  passedTests++;

  // TEST BẢO LƯU NHÂN SỰ NGHỈ VIỆC / KHÓA TÀI KHOẢN
  console.log("\n[Test Bảo Lưu Lịch Sử] Nhân sự đã có bản ghi nhưng sau đó nghỉ việc/khóa tài khoản:");
  recordsTable.push({
    id: recordIdSeq++,
    period_id: 1,
    user_id: 99,
    base_salary: 0,
    commission_personal: 200000,
    commission_team: 0,
    tour_allowance: 0,
    bonus: 0,
    deductions: 0,
    net_salary: 200000,
    status: 'approved',
    approved_by: 1,
    approved_at: new Date()
  });

  const mockInactive = createMockRes();
  await payrollCtrl.list({ user: founderUser, query: { period: periodMonth } }, mockInactive.res, (err) => { if (err) throw err; });
  const listWithInactive = mockInactive.getData().data;

  const inactiveEmp = listWithInactive.find(e => e.user_id === 99);
  assert(inactiveEmp, 'Nhân viên đã nghỉ việc/khóa nhưng có bản ghi lương kỳ này PHẢI XUẤT HIỆN trong danh sách!');
  assert.strictEqual(inactiveEmp.name, 'Lê Văn Nghỉ');
  assert.strictEqual(inactiveEmp.net, 200000);
  assert.strictEqual(inactiveEmp.status, 'approved');

  console.log(`  ✓ Nhân viên nghỉ việc (Lê Văn Nghỉ) có bản ghi đã chốt vẫn hiển thị đúng số liệu đã lưu (${inactiveEmp.net.toLocaleString('vi-VN')} đ), không bị mất khỏi lịch sử.`);
  passedTests++;

  console.log("\n==================================================================");
  console.log(`   KẾT QUẢ KIỂM THỬ: TẤT CẢ ${passedTests}/6 BÀI TEST SMART MERGE ĐỀU ĐẠT 100%!  `);
  console.log("==================================================================");
}

runTests().then(() => {
  process.exit(0);
}).catch(err => {
  console.error('Test failed with error:', err);
  process.exit(1);
});
