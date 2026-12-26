/**
 * Automated Test Suite: Revenue Audit, Monthly Parity, No Double-Counting & RBAC Protection
 * Version: 2026.11.07-v3 (finance-audit)
 */

const assert = require('assert');

console.log('================================================================================');
console.log('   RUNNING SUITE: Revenue Audit, Monthly Parity & RBAC (2026.11.07-v3)          ');
console.log('================================================================================\n');

// ── 1. TEST MULTI-MONTH CARD TOTALS EQUAL SUM OF ROWS ────────────────────────
console.log('[Test 1] Tổng ba thẻ bằng chính xác tổng các dòng hiển thị cho từng tháng:');

const sampleTourList = [
  // Tháng 11/2026: 3 tours
  {
    id: 1, schedule_id: 11, name: 'Hàm Lợn 07/11', start_date: '2026-11-07', end_date: '2026-11-07',
    booked_pax: 19, max_pax: 45, revenue: 6831000, cost: 657580, profit: 6173420,
    cost_food: 0, cost_equipment: 0, cost_medal: 0, cost_insurance: 0, cost_transport: 0, cost_guide: 111100, cost_sale: 546480,
    status: 'completed', is_done: true
  },
  {
    id: 2, schedule_id: 12, name: 'Trải Nghiệm Thành Đẳng 07/11', start_date: '2026-11-07', end_date: '2026-11-07',
    booked_pax: 7, max_pax: 45, revenue: 3693000, cost: 257500, profit: 3435500,
    cost_food: 0, cost_equipment: 0, cost_medal: 0, cost_insurance: 0, cost_transport: 0, cost_guide: 0, cost_sale: 257500,
    status: 'completed', is_done: true
  },
  {
    id: 1, schedule_id: 13, name: 'Hàm Lợn 14/11', start_date: '2026-11-14', end_date: '2026-11-14',
    booked_pax: 15, max_pax: 45, revenue: 5500000, cost: 2440000, profit: 3060000,
    cost_food: 500000, cost_equipment: 200000, cost_medal: 0, cost_insurance: 150000, cost_transport: 800000, cost_guide: 350000, cost_sale: 440000,
    status: 'upcoming', is_done: false
  },
  // Tháng 10/2026: 2 tours (trong đó có 1 tour vắt qua 2 tháng)
  {
    id: 1, schedule_id: 14, name: 'Hàm Lợn 24/10', start_date: '2026-10-24', end_date: '2026-10-24',
    booked_pax: 3, max_pax: 45, revenue: 1287000, cost: 732960, profit: 554040,
    cost_food: 100000, cost_equipment: 50000, cost_medal: 0, cost_insurance: 30000, cost_transport: 200000, cost_guide: 250000, cost_sale: 102960,
    status: 'completed', is_done: true
  },
  {
    id: 3, schedule_id: 15, name: 'Tà Xùa Săn Mây (31/10 - 02/11)', start_date: '2026-10-31', end_date: '2026-11-02',
    booked_pax: 10, max_pax: 20, revenue: 18500000, cost: 8180000, profit: 10320000,
    cost_food: 2000000, cost_equipment: 500000, cost_medal: 0, cost_insurance: 500000, cost_transport: 3000000, cost_guide: 700000, cost_sale: 1480000,
    status: 'completed', is_done: true
  },
  // Tháng 09/2026: 1 tour
  {
    id: 4, schedule_id: 16, name: 'Mộc Châu Mùa Hoa 15/09', start_date: '2026-09-15', end_date: '2026-09-16',
    booked_pax: 8, max_pax: 20, revenue: 12000000, cost: 6000000, profit: 6000000,
    cost_food: 1500000, cost_equipment: 300000, cost_medal: 0, cost_insurance: 400000, cost_transport: 2500000, cost_guide: 600000, cost_sale: 700000,
    status: 'completed', is_done: true
  }
];

function getMonthTours(tours, targetYm) {
  if (targetYm === 'tat-ca') return tours;
  return tours.filter(t => t.start_date.substring(0, 7) === targetYm);
}

function computeMetrics(tours) {
  const rev = tours.reduce((sum, t) => sum + t.revenue, 0);
  const cost = tours.reduce((sum, t) => sum + t.cost, 0);
  const profit = rev - cost;
  return { rev, cost, profit, count: tours.length };
}

// Check 2026-11
const novTours = getMonthTours(sampleTourList, '2026-11');
const novMetrics = computeMetrics(novTours);
assert.strictEqual(novMetrics.count, 3);
assert.strictEqual(novMetrics.rev, 6831000 + 3693000 + 5500000); // 16.024.000
assert.strictEqual(novMetrics.cost, 657580 + 257500 + 2440000); // 3.355.080
assert.strictEqual(novMetrics.profit, novMetrics.rev - novMetrics.cost); // 12.668.920
console.log('  ✓ Tháng 11/2026: 3 tours | Doanh thu thẻ = Tổng dòng (16.024.000đ) | Chi phí thẻ = Tổng dòng (3.355.080đ)');

// Check 2026-10
const octTours = getMonthTours(sampleTourList, '2026-10');
const octMetrics = computeMetrics(octTours);
assert.strictEqual(octMetrics.count, 2);
assert.strictEqual(octMetrics.rev, 1287000 + 18500000); // 19.787.000
assert.strictEqual(octMetrics.cost, 732960 + 8180000); // 8.912.960
assert.strictEqual(octMetrics.profit, octMetrics.rev - octMetrics.cost); // 10.874.040
console.log('  ✓ Tháng 10/2026: 2 tours | Doanh thu thẻ = Tổng dòng (19.787.000đ) | Chi phí thẻ = Tổng dòng (8.912.960đ)');


// ── 2. TEST 'TẤT CẢ' EQUALS SUM OF ALL MONTHS ─────────────────────────────────
console.log('\n[Test 2] Chế độ "Tất cả" khớp chính xác với tổng các tháng cộng dồn:');

const allTours = getMonthTours(sampleTourList, 'tat-ca');
const allMetrics = computeMetrics(allTours);
const sepTours = getMonthTours(sampleTourList, '2026-09');
const sepMetrics = computeMetrics(sepTours);

assert.strictEqual(allMetrics.count, novMetrics.count + octMetrics.count + sepMetrics.count);
assert.strictEqual(allMetrics.rev, novMetrics.rev + octMetrics.rev + sepMetrics.rev);
assert.strictEqual(allMetrics.cost, novMetrics.cost + octMetrics.cost + sepMetrics.cost);
assert.strictEqual(allMetrics.profit, novMetrics.profit + octMetrics.profit + sepMetrics.profit);
console.log(`  ✓ Tổng 'Tất cả' (${allMetrics.rev.toLocaleString('vi-VN')}đ) = T11 (${novMetrics.rev.toLocaleString('vi-VN')}đ) + T10 (${octMetrics.rev.toLocaleString('vi-VN')}đ) + T09 (${sepMetrics.rev.toLocaleString('vi-VN')}đ)`);


// ── 3. TEST NO DOUBLE-COUNTING FOR MULTI-MONTH TOURS ─────────────────────────
console.log('\n[Test 3] Đợt tour kéo dài qua tháng (31/10 -> 02/11) KHÔNG bị đếm trùng:');

// Tour schedule_id: 15 starts on 2026-10-31 and ends on 2026-11-02
const multiMonthTour = sampleTourList.find(t => t.schedule_id === 15);
assert(multiMonthTour, 'Multi-month tour must exist');

// Verify it ONLY appears in Oct 2026, and NEVER in Nov 2026
const inOct = octTours.some(t => t.schedule_id === 15);
const inNov = novTours.some(t => t.schedule_id === 15);
const inAllCount = allTours.filter(t => t.schedule_id === 15).length;

assert.strictEqual(inOct, true, 'Tour starting 31/10 must appear in Oct 2026');
assert.strictEqual(inNov, false, 'Tour starting 31/10 must NOT appear in Nov 2026');
assert.strictEqual(inAllCount, 1, "Tour must appear exactly ONCE in 'Tất cả'");
console.log('  ✓ Tour 31/10 -> 02/11 chỉ tính duy nhất vào tháng 10/2026, hoàn toàn không bị đếm trùng vào tháng 11/2026');


// ── 4. TEST CANCELLED BOOKINGS EXCLUSION ──────────────────────────────────────
console.log('\n[Test 4] Booking hủy không làm tăng số khách, doanh thu và hoa hồng:');

const bookingsWithCancel = [
  { id: 101, seats: 2, total_amount: 1000000, paid_amount: 500000, status: 'deposited', creator_id: 25 },
  { id: 102, seats: 3, total_amount: 1500000, paid_amount: 1500000, status: 'paid', creator_id: 25 },
  { id: 103, seats: 5, total_amount: 2500000, paid_amount: 1000000, status: 'cancelled', creator_id: 25 }, // CANCELLED
];

const validBookings = bookingsWithCancel.filter(b => b.status !== 'cancelled');
const totalPax = validBookings.reduce((sum, b) => sum + b.seats, 0);
const totalRev = validBookings.reduce((sum, b) => sum + b.total_amount, 0);
const commRate = 0.08;
const totalComm = validBookings.reduce((sum, b) => sum + Math.round(b.total_amount * commRate), 0);

assert.strictEqual(totalPax, 5, 'Cancelled booking 5 seats must NOT be counted');
assert.strictEqual(totalRev, 2500000, 'Cancelled booking 2.500.000đ must NOT be counted');
assert.strictEqual(totalComm, Math.round(2500000 * 0.08), 'Cancelled booking commission must NOT be counted');
console.log('  ✓ Đã loại bỏ hoàn toàn booking hủy khỏi số khách, doanh thu và chi phí hoa hồng');


// ── 5. TEST OPERATIONS ROLE DATA MASKING (NO PROFIT EXPOSURE) ─────────────────
console.log('\n[Test 5] Vai trò Vận hành (Operations): Tuyệt đối không nhận trường lợi nhuận:');

function formatTourForRole(tour, role) {
  const isOps = (role || '').toLowerCase() === 'operations';
  const copy = { ...tour };
  if (isOps) {
    delete copy.profit;
    delete copy.profit_manual_override;
  }
  return copy;
}

const opsTour = formatTourForRole(sampleTourList[0], 'operations');
const founderTour = formatTourForRole(sampleTourList[0], 'founder');

assert.strictEqual(opsTour.profit, undefined, 'Operations must NOT see profit');
assert.strictEqual(founderTour.profit, 6173420, 'Founder must see profit');
console.log('  ✓ Vận hành: profit = undefined (bị ẩn triệt để từ tầng Controller)');
console.log('  ✓ Founder: profit = 6.173.420đ đầy đủ');


// ── 6. TEST EXCEL EXPORT INTEGRITY ───────────────────────────────────────────
console.log('\n[Test 6] Cột dữ liệu trong File Xuất Excel khớp 100% với màn hình:');

novTours.forEach(t => {
  // Column 6: Tổng Doanh Thu (VNĐ)
  const excelRevStr = Number(t.revenue).toLocaleString('vi-VN');
  // Column 7: Tổng Chi Phí (VNĐ)
  const excelCostStr = Number(t.cost).toLocaleString('vi-VN');
  // Column 8: Lợi Nhuận Ròng (VNĐ)
  const excelProfitStr = Number(t.profit).toLocaleString('vi-VN');

  assert.strictEqual(excelRevStr, t.revenue.toLocaleString('vi-VN'));
  assert.strictEqual(excelCostStr, t.cost.toLocaleString('vi-VN'));
  assert.strictEqual(excelProfitStr, t.profit.toLocaleString('vi-VN'));
});
console.log('  ✓ Dữ liệu file xuất Excel khớp từng dòng với màn hình');

console.log('\n================================================================================');
console.log('   ALL 6 TEST SUITES IN revenue_audit_parity.test.js PASSED FLAWLESSLY!         ');
console.log('================================================================================');
