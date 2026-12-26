const assert = require('assert');
const {
  getDaysDiff,
  getGranularity,
  getQuickPeriodRange,
  generateBuckets,
  findBucketIndex,
  calculateDepartureAnalytics,
} = require('../src/utils/tourDepartureAnalytics.util');
const { requireRole } = require('../src/middleware/rbac.middleware');
const { ROLES } = require('../src/config/rbac');

console.log('================================================================================');
console.log('   RUNNING SUITE: Business Analytics & Departure Aggregations (2026.11.08-v1)   ');
console.log('================================================================================\n');

// -----------------------------------------------------------------------------
// [Test 1] Granularity and Time Interval Bucketing Thresholds
// -----------------------------------------------------------------------------
console.log('[Test 1] Kiểm tra phân bổ độ chia (granularity) và các mốc thời gian:');
{
  // 45 days -> 'ngay'
  assert.strictEqual(getDaysDiff('2026-11-01', '2026-12-15'), 45);
  assert.strictEqual(getGranularity('2026-11-01', '2026-12-15'), 'ngay');

  // 46 days -> 'tuan'
  assert.strictEqual(getDaysDiff('2026-11-01', '2026-12-16'), 46);
  assert.strictEqual(getGranularity('2026-11-01', '2026-12-16'), 'tuan');

  // 120 days -> 'tuan'
  assert.strictEqual(getDaysDiff('2026-08-01', '2026-11-28'), 120);
  assert.strictEqual(getGranularity('2026-08-01', '2026-11-28'), 'tuan');

  // 121 days -> 'thang'
  assert.strictEqual(getDaysDiff('2026-08-01', '2026-11-29'), 121);
  assert.strictEqual(getGranularity('2026-08-01', '2026-11-29'), 'thang');

  // Daily buckets
  const daily = generateBuckets('2026-11-01', '2026-11-30', 'ngay');
  assert.strictEqual(daily.length, 30);
  assert.strictEqual(daily[0].key, '2026-11-01');
  assert.strictEqual(daily[0].label, '01/11');
  assert.strictEqual(daily[29].key, '2026-11-30');
  assert.strictEqual(daily[29].label, '30/11');

  // Weekly buckets start on Monday
  const weekly = generateBuckets('2026-10-01', '2026-11-25', 'tuan');
  assert(weekly.length >= 8);
  for (const w of weekly) {
    const d = new Date(w.key + 'T00:00:00Z');
    assert.strictEqual(d.getUTCDay(), 1, `Tuần phải bắt đầu bằng Thứ Hai: ${w.key}`);
  }

  // Monthly buckets
  const monthly = generateBuckets('2026-01-01', '2026-12-31', 'thang');
  assert.strictEqual(monthly.length, 12);
  assert.strictEqual(monthly[0].label, 'T1/26');
  assert.strictEqual(monthly[10].label, 'T11/26');

  // Leap year February 2028 (29 days)
  const leap = generateBuckets('2028-02-01', '2028-02-29', 'ngay');
  assert.strictEqual(leap.length, 29);
  assert.strictEqual(leap[28].key, '2028-02-29');

  console.log('  ✓ Ranh giới 45/46 ngày (ngày -> tuần) và 120/121 ngày (tuần -> tháng) chính xác tuyệt đối');
  console.log('  ✓ Tuần bắt đầu Thứ Hai, ranh giới tháng, năm, năm nhuận đầy đủ mọi mốc');
}

// -----------------------------------------------------------------------------
// [Test 2] Quick Period Ranges
// -----------------------------------------------------------------------------
console.log('\n[Test 2] Nút chọn nhanh (Hôm nay, Tuần này, Tháng này, Quý này, Năm nay):');
{
  const refDate = '2026-11-08'; // Sunday
  const today = getQuickPeriodRange('hom-nay', refDate);
  assert.strictEqual(today.tu, '2026-11-08');
  assert.strictEqual(today.den, '2026-11-08');

  const week = getQuickPeriodRange('tuan-nay', refDate);
  assert.strictEqual(week.tu, '2026-11-02'); // Monday
  assert.strictEqual(week.den, '2026-11-08'); // Sunday

  const month = getQuickPeriodRange('thang-nay', refDate);
  assert.strictEqual(month.tu, '2026-11-01');
  assert.strictEqual(month.den, '2026-11-30');

  const quarter = getQuickPeriodRange('quy-nay', refDate);
  assert.strictEqual(quarter.tu, '2026-10-01');
  assert.strictEqual(quarter.den, '2026-12-31');

  const year = getQuickPeriodRange('nam-nay', refDate);
  assert.strictEqual(year.tu, '2026-01-01');
  assert.strictEqual(year.den, '2026-12-31');

  console.log('  ✓ Các khoảng nhanh phủ trọn kỳ (Thứ Hai - CN, 1 - cuối tháng, quý, năm)');
}

// -----------------------------------------------------------------------------
// [Test 3] Departure Calculation, Parity & Cancellations
// -----------------------------------------------------------------------------
console.log('\n[Test 3] Tính toán khởi hành, đối soát doanh thu, chi phí và loại bỏ booking hủy:');
{
  const mockSchedules = [
    {
      id: 11,
      tour_id: 16,
      tour_name: 'Hàm Lợn',
      start_date: '2026-11-07',
      end_date: '2026-11-07',
      cost_food: 0,
      cost_equipment: 0,
      cost_medal: 0,
      cost_insurance: 0,
      cost_transport: 0,
      cost_guide_custom: 111100,
    },
    {
      id: 12,
      tour_id: 17,
      tour_name: 'Trải Nghiệm Thành Đẳng',
      start_date: '2026-11-07',
      end_date: '2026-11-07',
      cost_food: 0,
      cost_equipment: 0,
      cost_medal: 0,
      cost_insurance: 0,
      cost_transport: 0,
      cost_guide_custom: 0,
    },
    {
      id: 13,
      tour_id: 16,
      tour_name: 'Hàm Lợn',
      start_date: '2026-11-14',
      end_date: '2026-11-14',
      cost_food: 500000,
      cost_equipment: 200000,
      cost_medal: 0,
      cost_insurance: 150000,
      cost_transport: 800000,
      cost_guide_custom: 350000,
    },
    // Tour kéo dài qua tháng: khởi hành 31/10 -> 02/11 (chỉ tính vào tháng 10, KHÔNG tính vào tháng 11)
    {
      id: 14,
      tour_id: 18,
      tour_name: 'Tà Xùa Săn Mây',
      start_date: '2026-10-31',
      end_date: '2026-11-02',
      cost_food: 2000000,
      cost_equipment: 500000,
      cost_medal: 0,
      cost_insurance: 500000,
      cost_transport: 3000000,
      cost_guide_custom: 700000,
    },
  ];

  const mockUsers = [
    { id: 25, full_name: 'Đỗ Hoàng Việt', role: 'lead_sale', level: 'Sale Leader 1 (sl1)' },
    { id: 28, full_name: 'Hùng Trần', role: 'nv_sale', level: 'Sale 1' },
    { id: 31, full_name: 'Nguyễn Danh Phong', role: 'nv_sale', level: 'Sale 3' },
  ];

  const mockTeams = [{ id: 1, name: 'Đội Đỗ Việt', leader_id: 25 }];
  const mockTeamMembers = [
    { team_id: 1, user_id: 28 },
    { team_id: 1, user_id: 31 },
  ];

  const mockBookings = [
    // Nov 07 Hàm Lợn: creator 28 (Sale 1: 8%), paid 6.831.000, pax 19
    { id: 1, tour_schedule_id: 11, creator_id: 28, pax: 19, paid_amount: 6831000, status: 'deposited' },
    // Nov 07 Thành Đẳng: creator 25 (sl1: 10%), paid 3.693.000, pax 7
    { id: 2, tour_schedule_id: 12, creator_id: 25, pax: 7, paid_amount: 3693000, status: 'deposited' },
    // Nov 14 Hàm Lợn: creator 28, paid 5.500.000, pax 15
    { id: 3, tour_schedule_id: 13, creator_id: 28, pax: 15, paid_amount: 5500000, status: 'paid' },
    // Cancelled booking: MUST be ignored
    { id: 4, tour_schedule_id: 11, creator_id: 28, pax: 8, paid_amount: 2500000, status: 'cancelled' },
    // Oct booking on Tà Xùa: MUST NOT appear in Nov
    { id: 5, tour_schedule_id: 14, creator_id: 25, pax: 10, paid_amount: 18500000, status: 'paid' },
  ];

  const novRes = calculateDepartureAnalytics({
    tu: '2026-11-01',
    den: '2026-11-30',
    schedules: mockSchedules,
    bookings: mockBookings,
    users: mockUsers,
    teams: mockTeams,
    teamMembers: mockTeamMembers,
  });

  // Check total revenue: 6.831.000 + 3.693.000 + 5.500.000 = 16.024.000
  assert.strictEqual(novRes.summary.totalRevenue, 16024000);
  assert.strictEqual(novRes.summary.totalPax, 19 + 7 + 15); // 41
  assert.strictEqual(novRes.summary.totalDeals, 3); // cancelled ignored

  // Tour Tà Xùa 31/10 không bị đếm trùng vào tháng 11
  assert.strictEqual(novRes.buckets.some(b => b.key === '2026-10-31'), false);

  // Đối chiếu parity: Tổng doanh thu bảng nhân sự bằng tổng doanh thu khối
  assert.strictEqual(novRes.staffSummary.revenue, novRes.summary.totalRevenue);
  assert.strictEqual(novRes.staffSummary.pax, novRes.summary.totalPax);
  assert.strictEqual(novRes.staffSummary.deals, novRes.summary.totalDeals);

  // Top tours: Hàm Lợn (12.331.000) đứng đầu, Thành Đẳng (3.693.000) đứng nhì
  assert.strictEqual(novRes.topTours[0].name, 'Hàm Lợn');
  assert.strictEqual(novRes.topTours[0].revenue, 12331000);
  assert.strictEqual(novRes.topTours[1].name, 'Trải Nghiệm Thành Đẳng');
  assert.strictEqual(novRes.topTours[1].revenue, 3693000);

  console.log('  ✓ Tổng doanh thu tháng 11/2026 = 16.024.000đ khớp 100% danh sách tour');
  console.log('  ✓ Đợt tour 31/10 -> 02/11 chỉ tính duy nhất trên ngày khởi hành, không bị đếm trùng');
  console.log('  ✓ Bảng nhân sự và dòng Tổng khớp hoàn toàn tổng doanh thu');
  console.log('  ✓ Top tour sắp xếp giảm dần theo doanh thu');
}

// -----------------------------------------------------------------------------
// [Test 4] Staff Filtering & Cost Masking
// -----------------------------------------------------------------------------
console.log('\n[Test 4] Lọc theo nhân sự: Ẩn triệt để Chi phí & Lợi nhuận (chỉ hiện Doanh thu):');
{
  const mockSchedules = [
    { id: 11, tour_id: 16, tour_name: 'Hàm Lợn', start_date: '2026-11-07', cost_food: 500000 },
  ];
  const mockUsers = [
    { id: 28, full_name: 'Hùng Trần', role: 'nv_sale', level: 'Sale 1' },
    { id: 31, full_name: 'Nguyễn Danh Phong', role: 'nv_sale', level: 'Sale 3' },
  ];
  const mockBookings = [
    { id: 1, tour_schedule_id: 11, creator_id: 28, pax: 2, paid_amount: 1000000, status: 'paid' },
    { id: 2, tour_schedule_id: 11, creator_id: 31, pax: 3, paid_amount: 1500000, status: 'paid' },
  ];

  const filtered = calculateDepartureAnalytics({
    tu: '2026-11-01',
    den: '2026-11-30',
    nvId: 28,
    schedules: mockSchedules,
    bookings: mockBookings,
    users: mockUsers,
  });

  assert.strictEqual(filtered.hasCost, false);
  assert.strictEqual(filtered.summary.totalCost, null);
  assert.strictEqual(filtered.summary.totalProfit, null);
  assert.strictEqual(filtered.summary.totalRevenue, 1000000);
  assert.strictEqual(filtered.staffTable.length, 1);
  assert.strictEqual(filtered.staffTable[0].user_name, 'Hùng Trần');

  for (const b of filtered.buckets) {
    assert.strictEqual(b.cost, undefined);
    assert.strictEqual(b.profit, undefined);
  }

  console.log('  ✓ Khi lọc theo nhân sự: hasCost = false, cost và profit = null/undefined (ẩn hoàn toàn)');
  console.log('  ✓ Dữ liệu giới hạn chính xác cho nhân sự được chọn');
}

// -----------------------------------------------------------------------------
// [Test 5] RBAC Security & Non-Founder Guard
// -----------------------------------------------------------------------------
console.log('\n[Test 5] Bảo vệ phân quyền RBAC: Chỉ Founder được truy cập, vai trò khác nhận 403:');
{
  const founderMiddleware = requireRole(ROLES.FOUNDER);

  const testRoles = [
    { role: 'operations', expectedStatus: 403 },
    { role: 'nv_sale', expectedStatus: 403 },
    { role: 'lead_sale', expectedStatus: 403 },
    { role: 'nv_hdv', expectedStatus: 403 },
    { role: 'lead_hdv', expectedStatus: 403 },
    { role: 'founder', expectedStatus: 200 },
    { role: 'admin', expectedStatus: 200 },
  ];

  for (const t of testRoles) {
    const req = { user: { role: t.role, id: 99 } };
    let respondedStatus = 200;
    const res = {
      status: (code) => {
        respondedStatus = code;
        return { json: () => {} };
      },
    };
    let nextCalled = false;
    const next = () => {
      nextCalled = true;
    };

    founderMiddleware(req, res, next);

    if (t.expectedStatus === 200) {
      assert.strictEqual(nextCalled, true, `Role ${t.role} phải được next()`);
      assert.strictEqual(respondedStatus, 200);
    } else {
      assert.strictEqual(nextCalled, false, `Role ${t.role} không được next()`);
      assert.strictEqual(respondedStatus, 403, `Role ${t.role} phải bị chặn 403 Forbidden`);
    }
  }

  console.log('  ✓ Founder & Admin: Được phép truy cập (200 OK)');
  console.log('  ✓ Operations, Sale, Lead Sale, HDV, Lead HDV: Bị chặn 403 Forbidden triệt để');
}

// -----------------------------------------------------------------------------
// [Test 6] Validation Bounds & Error Guards
// -----------------------------------------------------------------------------
console.log('\n[Test 6] Kiểm tra ràng buộc tham số (Từ > Đến, Tối đa 400 ngày):');
{
  // Từ > Đến
  assert.throws(
    () => {
      calculateDepartureAnalytics({
        tu: '2026-11-15',
        den: '2026-11-10',
      });
    },
    /Khoảng ngày không hợp lệ/,
    'Phải quăng lỗi Khoảng ngày không hợp lệ'
  );

  // Vượt 400 ngày
  assert.throws(
    () => {
      calculateDepartureAnalytics({
        tu: '2025-01-01',
        den: '2026-03-01', // 425 days
      });
    },
    /Tối đa 400 ngày/,
    'Phải quăng lỗi Tối đa 400 ngày'
  );

  console.log('  ✓ Bắt lỗi chính xác: "Khoảng ngày không hợp lệ" và "Tối đa 400 ngày"');
}

console.log('\n================================================================================');
console.log('   ALL 6 BUSINESS ANALYTICS TEST SUITES PASSED FLAWLESSLY!                      ');
console.log('================================================================================');
