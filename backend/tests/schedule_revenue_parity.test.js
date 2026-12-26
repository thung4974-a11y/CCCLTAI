const assert = require('assert');
const { calculateBookingPayment, calculateScheduleRevenue } = require('../src/utils/bookingPayment.util');

console.log("==================================================================");
console.log("    TOUR OS - AUTOMATED SCHEDULE REVENUE PARITY TESTS             ");
console.log("==================================================================");

let passedTests = 0;

// Test 1: Hàm Lợn 24/10 đối chiếu doanh thu tạm tính và còn phải thu
console.log("\n[Test 1] Kiểm tra Hàm Lợn 24/10 (3 chỗ, tổng giá trị đơn 1.287.000, đã trả 300.000):");
{
  const hamLonBookings = [
    {
      id: 1,
      customer_id: 1,
      pax: 3,
      seats: 3,
      unit_price: 429000,
      total_amount: 1287000,
      total_price: 1287000,
      deposit_amount: 300000,
      paid_amount: 300000,
      status: 'deposited',
      transport: 'Combo (Có xe đưa đón)',
    }
  ];

  const summary = calculateScheduleRevenue(hamLonBookings, { base_price: 319000, combo_price: 429000 });
  assert.strictEqual(summary.paidRevenue, 300000, "Doanh thu tạm tính phải là 300.000 VNĐ");
  assert.strictEqual(summary.remainingRevenue, 987000, "Còn phải thu phải là 987.000 VNĐ");
  assert.strictEqual(summary.totalRevenue, 1287000, "Tổng giá trị hợp đồng phải là 1.287.000 VNĐ");
  assert.strictEqual(summary.bookedPax, 3, "Số chỗ phải là 3");

  console.log("  ✓ Chi tiết tour: Doanh thu tạm tính = 300.000 VNĐ, Còn phải thu = 987.000 VNĐ");
  console.log("  ✓ Dashboard: paidRevenue = 300.000 VNĐ (Không dùng 3 chỗ x 319k = 957.000 VNĐ)");
  passedTests++;
}

// Test 2: Booking hủy không tính vào doanh thu tạm tính và còn phải thu
console.log("\n[Test 2] Kiểm tra booking hủy không làm tăng doanh thu hoặc số nợ:");
{
  const cancelledBookings = [
    {
      id: 2,
      total_amount: 2500000,
      paid_amount: 1000000,
      status: 'cancelled',
      seats: 1,
    },
    {
      id: 3,
      total_amount: 2500000,
      paid_amount: 2500000,
      status: 'paid',
      seats: 1,
    }
  ];

  const summary = calculateScheduleRevenue(cancelledBookings);
  assert.strictEqual(summary.paidRevenue, 2500000, "Doanh thu tạm tính chỉ tính đơn chưa hủy (2.500.000 VNĐ)");
  assert.strictEqual(summary.remainingRevenue, 0, "Còn phải thu = 0 VNĐ");
  assert.strictEqual(summary.totalRevenue, 2500000, "Tổng giá trị chỉ tính đơn chưa hủy");
  assert.strictEqual(summary.bookedPax, 1, "Số chỗ chỉ tính đơn chưa hủy");
  console.log("  ✓ Đơn hủy hoàn toàn bị loại bỏ khỏi tổng tiền đã trả và công nợ");
  passedTests++;
}

// Test 3: Khách trả dư tiền (Không bị âm công nợ)
console.log("\n[Test 3] Kiểm tra khách trả dư tiền:");
{
  const overpaidBookings = [
    {
      id: 4,
      total_amount: 500000,
      paid_amount: 600000,
      status: 'paid',
      seats: 1,
    }
  ];

  const summary = calculateScheduleRevenue(overpaidBookings);
  assert.strictEqual(summary.paidRevenue, 600000, "Tiền thực trả là 600.000 VNĐ");
  assert.strictEqual(summary.remainingRevenue, 0, "Còn phải thu không được âm, phải là 0 VNĐ");
  console.log("  ✓ Khách trả dư: paidRevenue = 600.000 VNĐ, remainingRevenue = 0 VNĐ (không âm)");
  passedTests++;
}

// Test 4: Đồng nhất tuyệt đối giữa Backend và Frontend
console.log("\n[Test 4] Kiểm tra tính đồng nhất công thức giữa Chi tiết tour và Dashboard:");
{
  const mixedBookings = [
    { id: 10, total_amount: 1000000, paid_amount: 400000, status: 'deposited', seats: 2 },
    { id: 11, total_amount: 2000000, paid_amount: 2000000, status: 'paid', seats: 4 },
    { id: 12, total_amount: 1500000, paid_amount: 500000, status: 'cancelled', seats: 3 },
  ];

  const backendCalc = calculateScheduleRevenue(mixedBookings);

  // Frontend calculation simulation
  const fePaid = mixedBookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + b.paid_amount, 0);
  const feRemaining = mixedBookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + Math.max(0, b.total_amount - b.paid_amount), 0);

  assert.strictEqual(backendCalc.paidRevenue, fePaid);
  assert.strictEqual(backendCalc.remainingRevenue, feRemaining);
  console.log(`  ✓ Khớp 100% giữa Backend và Frontend: Doanh thu = ${backendCalc.paidRevenue.toLocaleString('vi-VN')} đ, Còn thu = ${backendCalc.remainingRevenue.toLocaleString('vi-VN')} đ`);
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA ${passedTests}/4 BÀI KIỂM THỬ ĐỒNG BỘ DOANH THU TẠM TÍNH!`);
console.log("==================================================================");
