/**
 * Automated Test Suite: Option A Paid-Revenue Parity (Tour Summary == Analytics == Tour Detail)
 * Verifies exact Hàm Lợn 15/11/2026 case and all booking status edge cases.
 */

const assert = require('assert');
const pool = require('../src/config/db');
const tourCtrl = require('../src/controllers/tour.controller');
const { calculateScheduleRevenue } = require('../src/utils/bookingPayment.util');
const { calculateDepartureAnalytics } = require('../src/utils/tourDepartureAnalytics.util');

async function runTests() {
  console.log('================================================================================');
  console.log('   RUNNING SUITE: Tour Revenue Option A Parity (Paid Basis)                     ');
  console.log('================================================================================\n');

  const originalQuery = pool.query.bind(pool);

  // Mock data reproducing Tour "Hàm Lợn" 15/11/2026
  const mockUsers = [
    { id: 1, full_name: 'Mắt Xanh Admin', role: 'founder', level: 'Founder & Super Admin', department: 'Ban Điều Hành', custom_commission_rate: null },
    { id: 25, full_name: 'Đỗ Hoàng Việt', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', custom_commission_rate: null },
    { id: 27, full_name: 'Phạm Đức Minh', role: 'lead_sale', level: 'Sale Leader 1', department: 'Ban Sale', custom_commission_rate: null },
    { id: 35, full_name: 'Tường Vy', role: 'nv_sale', level: 'Sale 4', department: 'Ban Sale', custom_commission_rate: null },
    { id: 36, full_name: 'Nguyễn Thị Quỳnh Anh', role: 'nv_sale', level: 'Sale 4', department: 'Ban Sale', custom_commission_rate: null },
  ];

  const mockTeams = [
    { id: 10, name: 'Đỗ Việt', leader_id: 25, dept: 'Sale' },
    { id: 11, name: 'Đức Minh', leader_id: 27, dept: 'Sale' },
  ];

  const mockTeamMembers = [
    { team_id: 10, user_id: 25 },
    { team_id: 10, user_id: 36 },
    { team_id: 11, user_id: 27 },
    { team_id: 11, user_id: 35 },
  ];

  const mockTourRow = {
    id: 17,
    name: 'Hàm Lợn',
    type: 'Trekking',
    location: 'Sóc Sơn',
    description: '',
    icon: '',
    cover_image: null,
    tour_status: 'scheduled',
    tour_base_price: 319000,
    tour_combo_price: 429000,
    tour_medal_price: 0,
    tour_max_pax: 45,
    schedule_id: 99,
    slot_code: 'hl_2026_11_15',
    schedule_label: '15/11',
    start_date: '2026-11-15',
    end_date: '2026-11-15',
    max_pax: 45,
    booked_pax: 11,
    car_slots: 16,
    car_type: '16 chỗ',
    booked_car_pax: 0,
    base_price: 319000,
    combo_price: 429000,
    medal_price: 0,
    schedule_status: 'completed',
    cost_food: 1364000,
    cost_equipment: 320000,
    cost_medal: 495000,
    cost_insurance: 0,
    cost_transport: 1250000,
    cost_guide_custom: 600000,
    costs_saved_at: '2026-11-16 10:00:00',
    guide_ids: null,
    guide_name: null,
    guide_id: null,
  };

  // Total expected = 2.783.000 + 319.000 + 1.177.000 = 4.279.000
  // Total paid     = 2.125.000 + 319.000 + 1.177.000 = 3.621.000
  // Remaining      = 658.000
  const mockBookings = [
    {
      id: 501, customer_id: 1001, tour_schedule_id: 99, seats: 6, pax: 6,
      total_amount: 2783000, paid_amount: 2125000, deposit_amount: 2125000,
      deposit_proof_url: null, note: '', booking_status: 'deposited', status: 'deposited',
      special_request: JSON.stringify({ transport: 'Combo (Có xe đưa đón)' }),
      creator_id: 35, name: 'Nhóm Khách Vy', phone: '0900000001', email: '', citizen_id: '', dob: '01/01/1995', creator_name: 'Tường Vy',
    },
    {
      id: 502, customer_id: 1002, tour_schedule_id: 99, seats: 1, pax: 1,
      total_amount: 319000, paid_amount: 319000, deposit_amount: 319000,
      deposit_proof_url: null, note: '', booking_status: 'paid', status: 'paid',
      special_request: JSON.stringify({ transport: 'Tự túc' }),
      creator_id: 36, name: 'Khách Quỳnh Anh', phone: '0900000002', email: '', citizen_id: '', dob: '01/01/1995', creator_name: 'Nguyễn Thị Quỳnh Anh',
    },
    {
      id: 503, customer_id: 1003, tour_schedule_id: 99, seats: 4, pax: 4,
      total_amount: 1177000, paid_amount: 1177000, deposit_amount: 1177000,
      deposit_proof_url: null, note: '', booking_status: 'paid', status: 'paid',
      special_request: JSON.stringify({ transport: 'Tự túc' }),
      creator_id: 1, name: 'Khách Admin', phone: '0900000003', email: '', citizen_id: '', dob: '01/01/1995', creator_name: 'Mắt Xanh Admin',
    },
  ];

  async function callTourListAs(role) {
    pool.query = async (sql) => {
      const s = String(sql);
      if (s.includes('UPDATE tour_schedules')) return [{ affectedRows: 0 }];
      if (s.includes('FROM tours t')) return [[mockTourRow]];
      if (s.includes('FROM users u')) return [mockUsers];
      if (s.includes('FROM teams')) return [mockTeams];
      if (s.includes('FROM team_members')) return [mockTeamMembers];
      if (s.includes('FROM bookings b')) return [mockBookings];
      if (s.includes('FROM booking_bills')) return [[]];
      return [[]];
    };

    let responseBody = null;
    const req = { query: {}, user: { id: 1, role } };
    const res = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      },
    };
    await tourCtrl.list(req, res, (err) => {
      throw err;
    });
    return responseBody;
  }

  try {
    // Test 1: Hàm Lợn 15/11 parity between tour.controller.js, tourDepartureAnalytics, and calculateScheduleRevenue
    console.log('[Test 1] Hàm Lợn 15/11/2026: Tổng kết tour == Phân tích kinh doanh == Chi tiết đoàn:');
    const founderRes = await callTourListAs('founder');
    assert.strictEqual(founderRes.success, true);
    const tourItem = founderRes.data[0];

    // Check Tour Controller (Option A: revenue = paid_amount)
    assert.strictEqual(tourItem.revenue, 3621000, 'revenue phải bằng tiền đã thu 3.621.000đ');
    assert.strictEqual(tourItem.paid_revenue, 3621000, 'paid_revenue phải là 3.621.000đ');
    assert.strictEqual(tourItem.expected_revenue, 4279000, 'expected_revenue phải là 4.279.000đ');
    assert.strictEqual(tourItem.remaining_revenue, 658000, 'remaining_revenue phải là 658.000đ');
    assert.strictEqual(tourItem.cost_breakdown.sale, 317720, 'Hoa hồng Sale phải là 317.720đ');
    assert.strictEqual(tourItem.cost, 4346720, 'Tổng chi phí phải là 4.346.720đ');
    assert.strictEqual(tourItem.profit, -725720, 'Lợi nhuận ròng thực thu phải là -725.720đ');

    // Check parity with Business Analytics
    const analytics = calculateDepartureAnalytics({
      tu: '2026-11-01',
      den: '2026-11-30',
      schedules: [{
        id: 99,
        tour_id: 17,
        tour_name: 'Hàm Lợn',
        start_date: '2026-11-15',
        end_date: '2026-11-15',
        cost_food: 1364000,
        cost_equipment: 320000,
        cost_medal: 495000,
        cost_insurance: 0,
        cost_transport: 1250000,
        cost_guide_custom: 600000,
      }],
      bookings: mockBookings,
      users: mockUsers,
      teams: mockTeams,
      teamMembers: mockTeamMembers,
    });

    assert.strictEqual(analytics.summary.totalRevenue, tourItem.revenue, 'Doanh thu Analytics phải khớp 100% Tổng kết tour');
    assert.strictEqual(analytics.summary.totalCost, tourItem.cost, 'Chi phí Analytics phải khớp 100% Tổng kết tour');
    assert.strictEqual(analytics.summary.totalProfit, tourItem.profit, 'Lợi nhuận Analytics phải khớp 100% Tổng kết tour');

    // Check parity with calculateScheduleRevenue (FounderTours)
    const detailSummary = calculateScheduleRevenue(mockBookings, {
      base_price: 319000,
      combo_price: 429000,
      medal_price: 0,
    });
    assert.strictEqual(detailSummary.paidRevenue, tourItem.revenue);
    assert.strictEqual(detailSummary.totalRevenue, tourItem.expected_revenue);
    assert.strictEqual(detailSummary.remainingRevenue, tourItem.remaining_revenue);

    console.log('  ✓ Doanh thu đã thu = 3.621.000đ | Tổng đơn = 4.279.000đ | Còn thu = 658.000đ');
    console.log('  ✓ Tổng chi phí = 4.346.720đ (vận hành 4.029.000đ + Sale 317.720đ)');
    console.log('  ✓ Lợi nhuận ròng = -725.720đ (khớp 100% Tổng kết tour == Analytics == Chi tiết đoàn)');

    // Test 2: Operations role still hides profit
    console.log('\n[Test 2] Vai trò Operations vẫn ẩn trường profit ở Tổng kết tour:');
    const opsRes = await callTourListAs('operations');
    const opsItem = opsRes.data[0];
    assert.strictEqual(opsItem.profit, undefined, 'Operations không được nhận profit');
    assert.strictEqual(opsItem.cost_breakdown.profit, undefined, 'Operations không được nhận cost_breakdown.profit');
    console.log('  ✓ Operations không thấy profit & cost_breakdown.profit');

    // Test 3: Edge cases (unpaid=0, forfeited, cancelled)
    console.log('\n[Test 3] Edge cases: unpaid (paid=0 không fallback), forfeited (giữ tiền cọc), cancelled (loại):');
    const edgeBookings = [
      { id: 1, seats: 2, total_amount: 1000000, paid_amount: 0, status: 'unpaid' },
      { id: 2, seats: 1, total_amount: 500000, paid_amount: 200000, status: 'forfeited' },
      { id: 3, seats: 3, total_amount: 1500000, paid_amount: 1500000, status: 'cancelled' },
    ];
    const edgeRes = calculateScheduleRevenue(edgeBookings, { base_price: 500000 });
    assert.strictEqual(edgeRes.paidRevenue, 200000, 'Chỉ tính 200.000đ tiền cọc bỏ của forfeited; unpaid=0 không fallback');
    assert.strictEqual(edgeRes.totalRevenue, 1200000, 'Tổng đơn = 1.000.000 (unpaid) + 200.000 (forfeited)');
    assert.strictEqual(edgeRes.remainingRevenue, 1000000, 'Còn phải thu = 1.000.000 (forfeited có remaining = 0)');
    assert.strictEqual(edgeRes.bookedPax, 2, 'Chỉ tính 2 ghế của unpaid (forfeited & cancelled nhả ghế)');
    console.log('  ✓ Unpaid (0đ), Forfeited (200k giữ cọc, nhả ghế), Cancelled (bỏ qua) đều chuẩn xác');

    console.log('\n================================================================================');
    console.log('   ALL OPTION A PARITY TESTS PASSED FLAWLESSLY!                                 ');
    console.log('================================================================================');
  } finally {
    pool.query = originalQuery;
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
