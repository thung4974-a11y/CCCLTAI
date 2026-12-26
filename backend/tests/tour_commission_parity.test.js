/**
 * Automated Test Suite: Tour Sale Commission Parity & Leader Team Commission Breakdown
 * Version: 2026.11.11-v1 (tour-commission-parity)
 */

const assert = require('assert');
const { calculateTourSaleCommissions } = require('../src/utils/tourCommission.util');
const {
  getCommissionPolicy,
  calcPersonalCommission,
  calcTeamCommission,
  getBookingCommissionRevenue,
} = require('../src/config/commissionPolicy');
const { deriveRestoredStatus } = require('../src/controllers/booking.controller');
const pool = require('../src/config/db');
const bookingController = require('../src/controllers/booking.controller');

console.log('================================================================================');
console.log('   RUNNING SUITE: Tour Commission Parity & Paid-Amount Audit (2026.11.12-v1)   ');
console.log('================================================================================\n');

let passedTests = 0;

// Setup mock users and teams
const mockUsers = {
  101: { id: 101, full_name: 'Minh (Leader)', role: 'lead_sale', level: 'Sale Leader 1' },
  102: { id: 102, full_name: 'Vy', role: 'nv_sale', level: 'Sale 3' },
  103: { id: 103, full_name: 'Huyền', role: 'nv_sale', level: 'Sale 1' },
  104: { id: 104, full_name: 'Hoàng (Leader 2)', role: 'lead_sale', level: 'Sale Leader 2' },
  105: { id: 105, full_name: 'Nam', role: 'nv_sale', level: 'Sale 2' },
  106: { id: 106, full_name: 'Lan (Sale 4 Own Team)', role: 'nv_sale', level: 'Sale 4' },
  107: { id: 107, full_name: 'Bình (Member of Lan)', role: 'nv_sale', level: 'Sale 1' },
  108: { id: 108, full_name: 'Tuấn (Freelance)', role: 'nv_sale', level: 'Sale 2' },
};

const mockTeams = [
  { id: 1, name: 'Đội 1', leader_id: 101, dept: 'Sale' },
  { id: 2, name: 'Đội 2', leader_id: 104, dept: 'Sale' },
  { id: 3, name: 'Đội Lan', leader_id: 106, dept: 'Sale' },
];

const mockTeamMembers = [
  { team_id: 1, user_id: 101 }, // Minh (Leader)
  { team_id: 1, user_id: 102 }, // Vy
  { team_id: 1, user_id: 103 }, // Huyền
  { team_id: 2, user_id: 104 }, // Hoàng (Leader)
  { team_id: 2, user_id: 105 }, // Nam
  { team_id: 3, user_id: 106 }, // Lan (Leader)
  { team_id: 3, user_id: 107 }, // Bình
];

// ── TEST 1: User Request Core Case (Tour Hàm Lợn on 07/11 - Full Paid) ──────────
console.log('[Test 1] Tour Hàm Lợn 07/11 (đã trả đủ): Minh (SL1: 3.311.000đ), Vy (S3: 2.244.000đ), Huyền (S1: 1.276.000đ):');
{
  const bookings = [
    { id: 1, creator_id: 101, total_price: 3311000, paid_amount: 3311000, seats: 9, status: 'paid' },
    { id: 2, creator_id: 102, total_price: 2244000, paid_amount: 2244000, seats: 6, status: 'paid' },
    { id: 3, creator_id: 103, total_price: 1276000, paid_amount: 1276000, seats: 4, status: 'paid' },
  ];

  const result = calculateTourSaleCommissions({
    bookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  // Verify personal commissions
  assert.strictEqual(result.totalPersonalCommission, 331100 + 224400 + 102080); // 657.580 VNĐ
  // Verify team commission for leader Minh: (2.244.000 + 1.276.000) * 4% = 140.800 VNĐ
  assert.strictEqual(result.totalTeamCommission, 140800);
  // Verify Total Item 8: 657.580 + 140.800 = 798.380 VNĐ
  assert.strictEqual(result.totalSaleCommission, 798380, 'Item 8 phải là chính xác 798.380 VNĐ');

  // Verify Breakdown
  assert.strictEqual(result.breakdown.length, 3, 'Phải có 3 nhân sự trong breakdown');

  const minh = result.breakdown.find(r => r.userId === 101);
  assert(minh, 'Minh phải có trong breakdown');
  assert.strictEqual(minh.isLeader, true);
  assert.strictEqual(minh.personalRevenue, 3311000);
  assert.strictEqual(minh.personalCommission, 331100);
  assert.strictEqual(minh.teamRevenueEligible, 3520000);
  assert.strictEqual(minh.teamCommission, 140800);
  assert.strictEqual(minh.totalCommission, 471900, 'Minh nhận tổng cộng 471.900 VNĐ');

  const vy = result.breakdown.find(r => r.userId === 102);
  assert(vy, 'Vy phải có trong breakdown');
  assert.strictEqual(vy.personalRevenue, 2244000);
  assert.strictEqual(vy.personalCommission, 224400);
  assert.strictEqual(vy.teamCommission, 0);
  assert.strictEqual(vy.totalCommission, 224400);

  const huyen = result.breakdown.find(r => r.userId === 103);
  assert(huyen, 'Huyền phải có trong breakdown');
  assert.strictEqual(huyen.personalRevenue, 1276000);
  assert.strictEqual(huyen.personalCommission, 102080);
  assert.strictEqual(huyen.teamCommission, 0);
  assert.strictEqual(huyen.totalCommission, 102080);

  // Full Tour Cost & Net Profit Verification with 8 Items:
  const costFood = 2100000;
  const costEquip = 300000;
  const costMedal = 815000;
  const costIns = 0;
  const costTrans = 1250000;
  const costGuide = 500000;
  const costSale = result.totalSaleCommission; // 798.380

  const totalCost = costFood + costEquip + costMedal + costIns + costTrans + costGuide + costSale;
  assert.strictEqual(totalCost, 5763380, 'Tổng chi phí thực tế phải là 5.763.380 VNĐ (thay vì 5.622.580 VNĐ)');

  const totalRevenue = 6831000;
  const netProfit = totalRevenue - totalCost;
  assert.strictEqual(netProfit, 1067620, 'Lợi nhuận ròng thực tế phải là 1.067.620 VNĐ (thay vì 1.208.420 VNĐ)');

  console.log('  ✓ Item 8 (Hoa hồng Sale): 798.380 VNĐ (Minh: 471.900đ, Vy: 224.400đ, Huyền: 102.080đ)');
  console.log('  ✓ Tổng chi phí tour: 5.763.380 VNĐ (Khớp chính xác)');
  console.log('  ✓ Lợi nhuận ròng: 1.067.620 VNĐ (Khớp chính xác)');
  passedTests++;
}

// ── TEST 2: Leader has 0 personal sales in tour ─────────────────────────────────
console.log('\n[Test 2] Trưởng nhóm không bán được khách nào trong tour nhưng thành viên có khách:');
{
  const bookings = [
    { id: 4, creator_id: 102, total_price: 2000000, paid_amount: 2000000, seats: 5, status: 'paid' }, // Vy
    { id: 5, creator_id: 103, total_price: 1000000, paid_amount: 1000000, seats: 2, status: 'paid' }, // Huyền
  ];

  const result = calculateTourSaleCommissions({
    bookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  const minh = result.breakdown.find(r => r.userId === 101);
  assert(minh, 'Trưởng nhóm Minh phải vẫn được ghi nhận trong breakdown');
  assert.strictEqual(minh.personalRevenue, 0, 'Doanh thu cá nhân của Minh = 0');
  assert.strictEqual(minh.personalCommission, 0, 'Hoa hồng cá nhân của Minh = 0');
  assert.strictEqual(minh.teamRevenueEligible, 3000000, 'Doanh thu nhóm được tính = 3.000.000 VNĐ');
  assert.strictEqual(minh.teamCommission, 120000, 'Hoa hồng nhóm = 3.000.000 * 4% = 120.000 VNĐ');
  assert.strictEqual(minh.totalCommission, 120000);

  // Total Item 8 = Vy (200.000) + Huyền (80.000) + Minh (120.000) = 400.000 VNĐ
  assert.strictEqual(result.totalSaleCommission, 400000);
  console.log('  ✓ Trưởng nhóm được tính đúng 120.000đ hoa hồng nhóm dù 0 doanh thu cá nhân');
  passedTests++;
}

// ── TEST 3: Multi-team Tour ───────────────────────────────────────────────────
console.log('\n[Test 3] Tour có thành viên từ nhiều đội nhóm khác nhau (Đội 1 & Đội 2):');
{
  const bookings = [
    { id: 6, creator_id: 102, total_price: 2000000, paid_amount: 2000000, status: 'paid' }, // Vy (Team 1, Leader Minh SL1: 4%)
    { id: 7, creator_id: 105, total_price: 4000000, paid_amount: 4000000, status: 'paid' }, // Nam (Team 2, Leader Hoàng SL2: 5%)
  ];

  const result = calculateTourSaleCommissions({
    bookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  const minh = result.breakdown.find(r => r.userId === 101);
  assert.strictEqual(minh.teamCommission, 2000000 * 0.04); // 80.000 VNĐ

  const hoang = result.breakdown.find(r => r.userId === 104);
  assert.strictEqual(hoang.teamCommission, 4000000 * 0.05); // 200.000 VNĐ

  // Vy: 2M * 10% = 200.000; Nam: 4M * 9% = 360.000
  // Total = 200.000 + 360.000 + 80.000 + 200.000 = 840.000 VNĐ
  assert.strictEqual(result.totalSaleCommission, 840000);
  console.log('  ✓ Đội 1 (Leader Minh SL1) và Đội 2 (Leader Hoàng SL2) được bóc tách độc lập và chính xác');
  passedTests++;
}

// ── TEST 4: Sale 4 with own team ───────────────────────────────────────────────
console.log('\n[Test 4] Sale 4 tách đội riêng (Lan S4 có Đội Lan và quản lý Bình S1):');
{
  const bookings = [
    { id: 8, creator_id: 106, total_price: 3000000, paid_amount: 3000000, status: 'paid' }, // Lan S4
    { id: 9, creator_id: 107, total_price: 2000000, paid_amount: 2000000, status: 'paid' }, // Bình S1
  ];

  const result = calculateTourSaleCommissions({
    bookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  const lan = result.breakdown.find(r => r.userId === 106);
  assert.strictEqual(lan.personalCommission, 3000000 * 0.09); // 270.000 VNĐ (9%)
  assert.strictEqual(lan.teamCommission, 2000000 * 0.02); // 40.000 VNĐ (2% của Bình)
  assert.strictEqual(lan.totalCommission, 310000);

  const binh = result.breakdown.find(r => r.userId === 107);
  assert.strictEqual(binh.personalCommission, 2000000 * 0.08); // 160.000 VNĐ (8%)

  assert.strictEqual(result.totalSaleCommission, 310000 + 160000); // 470.000 VNĐ
  console.log('  ✓ Lan (S4) được hưởng đúng 9% cá nhân + 2% đội nhóm (40.000đ)');
  passedTests++;
}

// ── TEST 5: Freelance Sale without team ────────────────────────────────────────
console.log('\n[Test 5] Nhân sự chưa phân đội / tự do (Tuấn):');
{
  const bookings = [
    { id: 10, creator_id: 108, total_price: 1000000, paid_amount: 1000000, status: 'paid' }, // Tuấn S2
  ];

  const result = calculateTourSaleCommissions({
    bookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  const tuan = result.breakdown.find(r => r.userId === 108);
  assert.strictEqual(tuan.teamName, 'Chưa phân đội');
  assert.strictEqual(tuan.personalCommission, 1000000 * 0.09); // 90.000 VNĐ
  assert.strictEqual(tuan.teamCommission, 0);
  assert.strictEqual(result.totalSaleCommission, 90000);
  console.log('  ✓ Nhân sự tự do không sinh hoa hồng đội nhóm cho bất kỳ ai');
  passedTests++;
}

// ── TEST 6: Mathematical Identity with Monthly Payroll ────────────────────────
console.log('\n[Test 6] Tính đồng nhất tuyệt đối giữa tổng từng tour và tổng kết tháng trên bảng lương:');
{
  // 3 tours in a month for Team 1:
  // Tour 1: Vy 2M, Huyền 1M -> members rev = 3M
  // Tour 2: Vy 3M, Huyền 2M -> members rev = 5M
  // Tour 3: Vy 1M, Huyền 1M -> members rev = 2M
  // Total members rev in month = 10M
  // Monthly team commission = 10M * 4% = 400.000 VNĐ

  const tour1Bookings = [
    { id: 11, creator_id: 102, total_price: 2000000, paid_amount: 2000000, status: 'paid' },
    { id: 12, creator_id: 103, total_price: 1000000, paid_amount: 1000000, status: 'paid' },
  ];
  const tour2Bookings = [
    { id: 13, creator_id: 102, total_price: 3000000, paid_amount: 3000000, status: 'paid' },
    { id: 14, creator_id: 103, total_price: 2000000, paid_amount: 2000000, status: 'paid' },
  ];
  const tour3Bookings = [
    { id: 15, creator_id: 102, total_price: 1000000, paid_amount: 1000000, status: 'paid' },
    { id: 16, creator_id: 103, total_price: 1000000, paid_amount: 1000000, status: 'paid' },
  ];

  const res1 = calculateTourSaleCommissions({ bookings: tour1Bookings, userMap: mockUsers, teams: mockTeams, teamMembers: mockTeamMembers });
  const res2 = calculateTourSaleCommissions({ bookings: tour2Bookings, userMap: mockUsers, teams: mockTeams, teamMembers: mockTeamMembers });
  const res3 = calculateTourSaleCommissions({ bookings: tour3Bookings, userMap: mockUsers, teams: mockTeams, teamMembers: mockTeamMembers });

  const sumTourTeamComm = res1.totalTeamCommission + res2.totalTeamCommission + res3.totalTeamCommission;
  const monthlyTeamComm = (3000000 + 5000000 + 2000000) * 0.04;

  assert.strictEqual(sumTourTeamComm, monthlyTeamComm, 'Tổng hoa hồng nhóm của các tour trong tháng phải bằng chính xác hoa hồng nhóm cả tháng trên bảng lương');
  console.log(`  ✓ Tổng hoa hồng nhóm các tour (${sumTourTeamComm.toLocaleString('vi-VN')}đ) = Bảng lương tháng (${monthlyTeamComm.toLocaleString('vi-VN')}đ)`);
  passedTests++;
}

// ── TEST 7: Paid-Amount Only Commission (Hàm Lợn đợt 10 - Cọc 300k / 1.287k & Unpaid = 0) ──
console.log('\n[Test 7] Hoa hồng chỉ tính trên paid_amount (Hàm Lợn đợt 10: cọc 300k/1.287k & đơn trả 0đ = 0đ):');
{
  // Case 7a: Booking cọc 300.000 trên tổng 1.287.000 (Sale 1 = 8%) -> hoa hồng 24.000đ, team Leader Minh 4% = 12.000đ
  const depositBookings = [
    { id: 17, creator_id: 103, total_price: 1287000, paid_amount: 300000, seats: 3, status: 'deposited' },
  ];
  const resDeposit = calculateTourSaleCommissions({
    bookings: depositBookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });
  const huyen = resDeposit.breakdown.find(r => r.userId === 103);
  const minh = resDeposit.breakdown.find(r => r.userId === 101);
  assert.strictEqual(huyen.personalRevenue, 300000, 'Doanh thu tính hoa hồng phải là 300.000đ đã thu');
  assert.strictEqual(huyen.personalCommission, 24000, 'Sale 1 hoa hồng phải là 24.000đ (8% x 300.000đ), không phải 102.960đ');
  assert.strictEqual(minh.teamRevenueEligible, 300000);
  assert.strictEqual(minh.teamCommission, 12000, 'Leader SL1 hoa hồng nhóm phải là 12.000đ (4% x 300.000đ)');

  // Case 7b: Booking chưa trả đồng nào (paid_amount = 0, total_price = 2.000.000) -> KHÔNG fallback total_price!
  assert.strictEqual(getBookingCommissionRevenue({ total_price: 2000000, paid_amount: 0, status: 'unpaid' }), 0);
  const unpaidBookings = [
    { id: 18, creator_id: 102, total_price: 2000000, paid_amount: 0, seats: 2, status: 'unpaid' },
  ];
  const resUnpaid = calculateTourSaleCommissions({
    bookings: unpaidBookings,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });
  assert.strictEqual(resUnpaid.totalPersonalCommission, 0, 'Khách chưa trả tiền -> hoa hồng cá nhân = 0đ');
  assert.strictEqual(resUnpaid.totalTeamCommission, 0, 'Khách chưa trả tiền -> hoa hồng nhóm = 0đ');
  assert.strictEqual(resUnpaid.totalSaleCommission, 0);

  // Case 7c: Tour kết hợp nhiều booking trả một phần trong đội
  const partialMixed = [
    { id: 19, creator_id: 101, total_price: 3000000, paid_amount: 1500000, status: 'deposited' }, // Minh SL1
    { id: 20, creator_id: 102, total_price: 5000000, paid_amount: 1000000, status: 'deposited' }, // Vy S3
  ];
  const resMixed = calculateTourSaleCommissions({
    bookings: partialMixed,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });
  const minhMix = resMixed.breakdown.find(r => r.userId === 101);
  const vyMix = resMixed.breakdown.find(r => r.userId === 102);
  assert.strictEqual(minhMix.personalCommission, 150000);
  assert.strictEqual(minhMix.teamCommission, 40000);
  assert.strictEqual(vyMix.personalCommission, 100000);
  console.log('  ✓ Cọc 300k/1.287k -> DT=300k, HH Sale 1=24k, HH nhóm SL1=12k; paid_amount=0 -> HH=0đ');
  passedTests++;
}

// ── TEST 8: Forfeited ('forfeited') Keeps Deposit Commission vs Cancelled ('cancelled') = 0 ──
console.log('\n[Test 8] Đơn Bỏ cọc ("forfeited") giữ hoa hồng trên tiền cọc vs Đơn Đã hủy ("cancelled") = 0:');
{
  assert.strictEqual(getBookingCommissionRevenue({ total_price: 1287000, paid_amount: 300000, status: 'forfeited' }), 300000);
  assert.strictEqual(getBookingCommissionRevenue({ total_price: 1287000, paid_amount: 500000, status: 'cancelled' }), 0);

  const mixedForfeitCancel = [
    { id: 21, creator_id: 103, total_price: 1287000, paid_amount: 300000, seats: 3, status: 'forfeited' }, // Huyền S1
    { id: 22, creator_id: 102, total_price: 2000000, paid_amount: 500000, seats: 2, status: 'cancelled' }, // Vy S3
  ];
  const res = calculateTourSaleCommissions({
    bookings: mixedForfeitCancel,
    userMap: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });
  const huyen = res.breakdown.find(r => r.userId === 103);
  const vy = res.breakdown.find(r => r.userId === 102);
  const minh = res.breakdown.find(r => r.userId === 101);
  assert.strictEqual(huyen.personalRevenue, 300000);
  assert.strictEqual(huyen.personalCommission, 24000, 'Đơn Bỏ cọc vẫn giữ hoa hồng 24.000đ trên 300.000đ tiền cọc');
  assert.strictEqual(minh.teamCommission, 12000, 'Leader vẫn nhận 4% hoa hồng nhóm trên tiền cọc Bỏ cọc (12.000đ)');
  assert.strictEqual(vy, undefined, 'Đơn Đã hủy (0đ tính hoa hồng) không sinh hoa hồng');
  assert.strictEqual(res.totalSaleCommission, 36000);
  console.log('  ✓ Bỏ cọc (300k): Sale giữ 24k, Leader giữ 12k; Đã hủy: 0đ');
  passedTests++;
}

// ── TEST 9: deriveRestoredStatus & forfeit/restore Controllers with Capacity Guard ────────
console.log('\n[Test 9] Kiểm tra deriveRestoredStatus & controller forfeit/restore + chặn quá chỗ:');
(async () => {
  assert.strictEqual(deriveRestoredStatus(300000, 1287000), 'deposited');
  assert.strictEqual(deriveRestoredStatus(1287000, 1287000), 'paid');
  assert.strictEqual(deriveRestoredStatus(0, 1287000), 'unpaid');

  // Helper to run controller with stubbed DB connection
  const makeRes = () => {
    const out = { statusCode: 200, body: null };
    return {
      out,
      status(code) { out.statusCode = code; return this; },
      json(payload) { out.body = payload; return this; },
    };
  };

  let state = {
    booking: { id: 501, tour_schedule_id: 99, creator_id: 103, status: 'deposited', paid_amount: 300000, total_amount: 1287000, pax: 3 },
    otherActivePax: 17,
    maxPax: 20,
    updatedPaxCounts: null,
  };

  const origGetConnection = pool.getConnection;
  pool.getConnection = async () => ({
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT b.id, b.tour_schedule_id, b.creator_id, b.status')) {
        return [[{ ...state.booking }]];
      }
      if (s.includes("SET status = 'forfeited'")) {
        state.booking.status = 'forfeited';
        return [{ affectedRows: 1 }];
      }
      if (s.includes('SELECT ts.id, ts.max_pax')) {
        return [[{ id: 99, max_pax: state.maxPax, tour_max_pax: state.maxPax }]];
      }
      if (s.includes('SELECT COALESCE(SUM(pax), 0) AS current_pax')) {
        const activeOwn = (state.booking.status !== 'cancelled' && state.booking.status !== 'forfeited') ? state.booking.pax : 0;
        return [[{ current_pax: state.otherActivePax + activeOwn }]];
      }
      if (s.includes('SET status = ?, cancel_reason = NULL')) {
        state.booking.status = params[0];
        return [{ affectedRows: 1 }];
      }
      if (s.includes("FROM bookings WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')")) {
        const activeOwn = (state.booking.status !== 'cancelled' && state.booking.status !== 'forfeited') ? state.booking.pax : 0;
        state.updatedPaxCounts = { total_pax: state.otherActivePax + activeOwn };
        return [[{ total_pax: state.otherActivePax + activeOwn, car_pax: 0 }]];
      }
      if (s.startsWith('UPDATE tour_schedules SET booked_pax')) {
        return [{ affectedRows: 1 }];
      }
      return [[]];
    },
  });

  try {
    const reqUser = { id: 103, role: 'nv_sale' };
    // 9a. Forfeit active deposited booking -> frees 3 seats
    const rForfeit = makeRes();
    await bookingController.forfeit({ params: { id: 501 }, body: {}, user: reqUser }, rForfeit, (e) => { throw e; });
    assert.strictEqual(rForfeit.out.statusCode, 200);
    assert.strictEqual(state.booking.status, 'forfeited');
    assert.strictEqual(rForfeit.out.body.data.paid_amount, 300000);
    assert.strictEqual(state.updatedPaxCounts.total_pax, 17, 'Sau khi Bỏ cọc, booked_pax giảm từ 20 xuống 17');

    // 9b. Restore fails if tour now has 18 active pax and needs +3 seats (> max 20)
    state.otherActivePax = 18;
    const rRestoreFail = makeRes();
    await bookingController.restore({ params: { id: 501 }, user: reqUser }, rRestoreFail, (e) => { throw e; });
    assert.strictEqual(rRestoreFail.out.statusCode, 400, 'Hoàn tác phải bị chặn 400 khi vượt max_pax');
    assert.strictEqual(state.booking.status, 'forfeited', 'Trạng thái vẫn phải là forfeited khi bị chặn');

    // 9c. Restore succeeds when another slot opens (17 + 3 <= 20) -> reverts to 'deposited'
    state.otherActivePax = 17;
    const rRestoreOk = makeRes();
    await bookingController.restore({ params: { id: 501 }, user: reqUser }, rRestoreOk, (e) => { throw e; });
    assert.strictEqual(rRestoreOk.out.statusCode, 200);
    assert.strictEqual(rRestoreOk.out.body.data.status, 'deposited', 'Phải hoàn tác về deposited vì paid 300k < total 1.287k');
    assert.strictEqual(state.updatedPaxCounts.total_pax, 20, 'Sau khi Hoàn tác, booked_pax tăng lại 20');
  } finally {
    pool.getConnection = origGetConnection;
  }

  console.log('  ✓ deriveRestoredStatus, forfeit (giải phóng chỗ, giữ 300k) & restore (chặn quá chỗ) hoạt động chính xác');
  passedTests++;

  console.log('\n--------------------------------------------------------------------------------');
  console.log(`ALL ${passedTests} TEST SUITES PASSED CLEANLY! (100% PAID-AMOUNT PARITY CONFIRMED)`);
  console.log('================================================================================');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
