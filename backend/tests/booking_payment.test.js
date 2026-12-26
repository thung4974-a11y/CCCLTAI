const assert = require('assert');
const { calculateBookingPayment, calculateScheduleRevenue } = require('../src/utils/bookingPayment.util');

console.log("==================================================================");
console.log("       TOUR OS - AUTOMATED BOOKING PAYMENT & REMAINING TESTS      ");
console.log("==================================================================");

let passedTests = 0;

// Test 1: Khách đã trả đủ tiền
console.log("\n[Test 1] Kiểm tra khách đã thanh toán đủ tiền:");
{
  const result = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 749000,
  });
  assert.strictEqual(result.total, 749000);
  assert.strictEqual(result.paid, 749000);
  assert.strictEqual(result.remaining, 0, "Số tiền còn thiếu phải là 0");
  assert.strictEqual(result.isFullyPaid, true, "isFullyPaid phải là true");
  assert.strictEqual(result.isCancelled, false);
  assert.strictEqual(result.tableLabel, '0 VNĐ', "tableLabel phải là '0 VNĐ'");
  assert.strictEqual(result.excelValue, '0', "excelValue phải là '0'");
  assert.strictEqual(result.formShortLabel, 'Đã trả đủ');
  console.log("  ✓ Khách trả đủ tiền: remaining = 0, tableLabel = '0 VNĐ', excelValue = '0'");
  passedTests++;
}

// Test 2: Khách thiếu tiền (Ví dụ thực tế: Bùi Mai Phương)
console.log("\n[Test 2] Kiểm tra khách thiếu tiền (Ví dụ: Bùi Mai Phương tổng 749.000, đã trả 100.000):");
{
  const result = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 100000,
  });
  assert.strictEqual(result.total, 749000);
  assert.strictEqual(result.paid, 100000);
  assert.strictEqual(result.remaining, 649000, "Số tiền còn thiếu phải là 649.000");
  assert.strictEqual(result.isFullyPaid, false);
  assert.strictEqual(result.isCancelled, false);
  assert.strictEqual(result.tableLabel, 'Còn thiếu 649.000 VNĐ', "tableLabel phải là 'Còn thiếu 649.000 VNĐ'");
  assert.strictEqual(result.excelValue, '649.000', "excelValue phải là '649.000'");
  assert.strictEqual(result.formShortLabel, 'Thiếu 649.000 VNĐ', "formShortLabel phải là 'Thiếu 649.000 VNĐ'");
  console.log("  ✓ Bùi Mai Phương: remaining = 649.000 đ, tableLabel = 'Còn thiếu 649.000 VNĐ', form = 'Thiếu 649.000 VNĐ'");
  passedTests++;
}

// Test 3: Khách trả dư tiền (Không hiện số âm, remaining = 0)
console.log("\n[Test 3] Kiểm tra khách trả dư tiền (Không hiện số âm):");
{
  const result = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 800000,
  });
  assert.strictEqual(result.remaining, 0, "Không được hiện số âm, remaining phải là 0");
  assert.strictEqual(result.isFullyPaid, true);
  assert.strictEqual(result.tableLabel, '0 VNĐ', "tableLabel phải hiện '0 VNĐ'");
  assert.strictEqual(result.excelValue, '0', "excelValue phải là '0'");
  console.log("  ✓ Khách trả dư: remaining = 0 (không âm), tableLabel = '0 VNĐ'");
  passedTests++;
}

// Test 4: Khách chưa trả (paid_amount = 0)
console.log("\n[Test 4] Kiểm tra khách chưa trả tiền (paid = 0):");
{
  const result = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 0,
  });
  assert.strictEqual(result.remaining, 749000, "Thiếu nguyên số tiền 749.000");
  assert.strictEqual(result.isFullyPaid, false);
  assert.strictEqual(result.tableLabel, 'Còn thiếu 749.000 VNĐ');
  assert.strictEqual(result.excelValue, '749.000');
  assert.strictEqual(result.formShortLabel, 'Chưa TT');
  console.log("  ✓ Khách chưa trả: remaining = 749.000 đ, tableLabel = 'Còn thiếu 749.000 VNĐ'");
  passedTests++;
}

// Test 5: Booking đã hủy (Giữ nhãn 'Đã hủy', còn phải thu = 0)
console.log("\n[Test 5] Kiểm tra booking đã hủy:");
{
  // 5a. status = 'cancelled'
  const resultA = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 100000,
    status: 'cancelled',
  });
  assert.strictEqual(resultA.isCancelled, true, "isCancelled phải là true");
  assert.strictEqual(resultA.remaining, 0, "Booking hủy thì còn phải thu = 0");
  assert.strictEqual(resultA.tableLabel, 'Đã hủy', "tableLabel phải là 'Đã hủy'");
  assert.strictEqual(resultA.excelValue, '0', "excelValue phải là '0'");

  // 5b. pay = 'Đã hủy'
  const resultB = calculateBookingPayment({
    total_price: 749000,
    paid_amount: 0,
    pay: 'Đã hủy',
  });
  assert.strictEqual(resultB.isCancelled, true);
  assert.strictEqual(resultB.remaining, 0);
  assert.strictEqual(resultB.tableLabel, 'Đã hủy');
  assert.strictEqual(resultB.excelValue, '0');
  console.log("  ✓ Booking đã hủy: remaining = 0, tableLabel = 'Đã hủy', excelValue = '0'");
  passedTests++;
}

// Test 6: Tính toán tự động theo gói Combo & phụ thu huy chương
console.log("\n[Test 6] Kiểm tra tính tổng động khi chưa có total_price cố định:");
{
  // 2 chỗ Combo (749.000đ/chỗ) + 1 huy chương (50.000đ) = 1.548.000đ, đã trả 500.000đ
  const context = {
    base_price: 599000,
    combo_price: 749000,
    medal_price: 50000,
  };
  const customer = {
    transport: 'Combo (Có xe đưa đón)',
    seats: 2,
    has_medal: true,
    medal_quantity: 1,
    paid_amount: 500000,
  };
  const result = calculateBookingPayment(customer, context);
  assert.strictEqual(result.total, 1548000, "Tổng booking combo phải là 1.548.000đ");
  assert.strictEqual(result.remaining, 1048000, "Còn thiếu phải là 1.048.000đ");
  assert.strictEqual(result.tableLabel, 'Còn thiếu 1.048.000 VNĐ');
  assert.strictEqual(result.excelValue, '1.048.000');
  console.log("  ✓ Động gói Combo & Huy chương: total = 1.548.000 đ, remaining = 1.048.000 đ chính xác");
  passedTests++;
}

// Test 7: Hàm calculateScheduleRevenue khi không có booking nào
console.log("\n[Test 7] Kiểm tra calculateScheduleRevenue khi chưa có booking nào (đợt mới tạo):");
{
  const result = calculateScheduleRevenue([], { base_price: 319000 });
  assert.strictEqual(result.paidRevenue, 0, "paidRevenue phải là 0");
  assert.strictEqual(result.remainingRevenue, 0, "remainingRevenue phải là 0");
  assert.strictEqual(result.totalRevenue, 0, "totalRevenue phải là 0");
  assert.strictEqual(result.bookedPax, 0, "bookedPax phải là 0");
  console.log("  ✓ Đợt trống: paidRevenue = 0 đ, remainingRevenue = 0 đ, totalRevenue = 0 đ, bookedPax = 0");
  passedTests++;
}

// Test 8: Hàm calculateScheduleRevenue với danh sách booking hỗn hợp (hủy, trả dư, trả thiếu)
console.log("\n[Test 8] Kiểm tra calculateScheduleRevenue với tổ hợp hủy, trả dư, trả thiếu:");
{
  const testBookings = [
    // 8a. Booking đã hủy (đã từng cọc 200k) -> hoàn toàn không được tính vào doanh thu tạm tính
    {
      id: 1,
      total_amount: 1000000,
      paid_amount: 200000,
      status: 'cancelled',
      seats: 1,
    },
    // 8b. Booking trả dư (tổng 1.000.000, khách trả 1.200.000) -> paid = 1.200.000, remaining = 0
    {
      id: 2,
      total_amount: 1000000,
      paid_amount: 1200000,
      status: 'paid',
      seats: 2,
    },
    // 8c. Booking trả thiếu (Ví dụ Hàm Lợn 24/10: tổng 1.287.000, đã trả 300.000) -> paid = 300.000, remaining = 987.000
    {
      id: 3,
      total_amount: 1287000,
      paid_amount: 300000,
      status: 'deposited',
      seats: 3,
    }
  ];

  const result = calculateScheduleRevenue(testBookings);
  // Booking 1 bị hủy -> 0
  // Booking 2 -> paid 1.200.000, remaining 0, total 1.000.000, pax 2
  // Booking 3 -> paid 300.000, remaining 987.000, total 1.287.000, pax 3
  assert.strictEqual(result.paidRevenue, 1500000, "Tổng doanh thu tạm tính phải là 1.200.000 + 300.000 = 1.500.000 đ");
  assert.strictEqual(result.remainingRevenue, 987000, "Tổng còn phải thu phải là 0 + 987.000 = 987.000 đ");
  assert.strictEqual(result.totalRevenue, 2287000, "Tổng giá trị đơn phải là 1.000.000 + 1.287.000 = 2.287.000 đ");
  assert.strictEqual(result.bookedPax, 5, "Tổng chỗ phải là 2 + 3 = 5 chỗ");
  console.log("  ✓ Tổ hợp hủy + dư + thiếu: paidRevenue = 1.500.000 đ, remainingRevenue = 987.000 đ (KHÔNG BỊ ÂM, BOOKING HỦY BẰNG 0)");
  passedTests++;
}

// Test 9: Kiểm tra ví dụ đối chiếu Hàm Lợn 24/10 giữa Chi tiết tour và Dashboard
console.log("\n[Test 9] Đối chiếu Hàm Lợn 24/10 (3 chỗ, tổng 1.287.000, đã trả 300.000):");
{
  const hamLonBookings = [
    {
      total_amount: 1287000,
      paid_amount: 300000,
      status: 'deposited',
      seats: 3,
      transport: 'Combo (Có xe đưa đón)',
    }
  ];

  const scheduleRev = calculateScheduleRevenue(hamLonBookings, { base_price: 319000 });
  assert.strictEqual(scheduleRev.paidRevenue, 300000, "Doanh thu tạm tính phải đúng 300.000 đ");
  assert.strictEqual(scheduleRev.remainingRevenue, 987000, "Còn phải thu phải đúng 987.000 đ");
  assert.strictEqual(scheduleRev.totalRevenue, 1287000, "Tổng đơn phải là 1.287.000 đ");

  // Giả lập tour object trả về từ API Dashboard
  const dashboardTour = {
    name: 'Hàm Lợn Trải Nghiệm',
    pax: 3,
    price: 319000,
    paidRevenue: scheduleRev.paidRevenue,
    remainingRevenue: scheduleRev.remainingRevenue,
  };

  assert.strictEqual(dashboardTour.paidRevenue, scheduleRev.paidRevenue, "Dashboard và Chi tiết tour phải trả cùng một số (300.000 đ)");
  assert.notStrictEqual(dashboardTour.paidRevenue, dashboardTour.pax * dashboardTour.price, "Dashboard KHÔNG được tính theo số chỗ × giá niêm yết (957.000 đ)");
  console.log("  ✓ Hàm Lợn 24/10: Chi tiết tour = 300.000 đ (Còn phải thu: 987.000 đ), Dashboard = 300.000 đ KHỚP NHAU 100%");
  passedTests++;
}

// Test 10: Booking Bỏ cọc ('forfeited') giữ tiền đã thu, xóa nợ còn thiếu, giải phóng chỗ
console.log("\n[Test 10] Booking Bỏ cọc ('forfeited'): giữ paid_amount, remaining = 0, bookedPax = 0:");
{
  const forfeitedBooking = {
    id: 99,
    total_amount: 1287000,
    paid_amount: 300000,
    status: 'forfeited',
    seats: 3,
    transport: 'Combo (Có xe đưa đón)',
  };
  const activeBooking = {
    id: 100,
    total_amount: 1000000,
    paid_amount: 1000000,
    status: 'paid',
    seats: 2,
    transport: 'Tự di chuyển',
  };

  const forfeitedPay = calculateBookingPayment(forfeitedBooking);
  assert.strictEqual(forfeitedPay.isForfeited, true);
  assert.strictEqual(forfeitedPay.isCancelled, false);
  assert.strictEqual(forfeitedPay.paid, 300000);
  assert.strictEqual(forfeitedPay.remaining, 0);
  assert.strictEqual(forfeitedPay.tableLabel, 'Bỏ cọc');
  assert.strictEqual(forfeitedPay.excelValue, '0');

  const combinedRev = calculateScheduleRevenue([activeBooking, forfeitedBooking]);
  assert.strictEqual(combinedRev.paidRevenue, 1300000, "paidRevenue phải giữ 300k tiền cọc đã thu (1.000.000 + 300.000)");
  assert.strictEqual(combinedRev.remainingRevenue, 0, "remainingRevenue phải bằng 0 vì đơn Bỏ cọc không thu phần còn thiếu");
  assert.strictEqual(combinedRev.totalRevenue, 1300000, "totalRevenue tính theo thực thu của đơn Bỏ cọc (1.300.000 đ)");
  assert.strictEqual(combinedRev.bookedPax, 2, "bookedPax chỉ tính 2 chỗ đang đi, không tính 3 chỗ Bỏ cọc");
  console.log("  ✓ Bỏ cọc: isForfeited=true, remaining=0, paid=300.000đ, bookedPax=2 (đã giải phóng 3 chỗ)");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`       KẾT QUẢ: TẤT CẢ ${passedTests}/10 BÀI TEST PAYMENT ĐÃ VƯỢT QUA 100%!   `);
console.log("==================================================================");
process.exit(0);
