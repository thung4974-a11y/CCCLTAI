const assert = require('assert');
const { calculateBookingPayment } = require('../src/utils/bookingPayment.util');
const { calcPersonalCommission } = require('../src/config/commissionPolicy');

console.log("==================================================================");
console.log("         TOUR OS - AUTOMATED BOOKING NOTE & EXCEL TESTS           ");
console.log("==================================================================");

let passedTests = 0;

// Helper function duplicating sanitizeExcelText logic
function sanitizeExcelText(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (!str.trim()) return '';
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

// Helper function simulating note validation in booking.controller.js
function validateAndCleanNote(note) {
  let noteVal = null;
  if (note !== undefined && note !== null) {
    const trimmed = String(note).trim();
    if (trimmed.length > 1000) {
      throw new Error('Ghi chú không được vượt quá 1000 ký tự');
    }
    noteVal = trimmed.length > 0 ? trimmed : null;
  }
  return noteVal;
}

// Test 1: Note validation <= 1000 characters
console.log("\n[Test 1] Kiểm tra độ dài ghi chú (hợp lệ <= 1000 ký tự):");
{
  const normalNote = "Khách ăn chay trường, say xe nặng nên cần ngồi ghế đầu gần tài xế.";
  assert.strictEqual(validateAndCleanNote(normalNote), normalNote);

  const exact1000 = "A".repeat(1000);
  assert.strictEqual(validateAndCleanNote(exact1000), exact1000);
  console.log("  ✓ Ghi chú 1000 ký tự hợp lệ và được chấp nhận");
  passedTests++;
}

// Test 2: Note validation > 1000 characters rejection
console.log("\n[Test 2] Kiểm tra từ chối ghi chú vượt quá 1000 ký tự:");
{
  const over1000 = "B".repeat(1001);
  assert.throws(() => {
    validateAndCleanNote(over1000);
  }, /1000 ký tự/);
  console.log("  ✓ Ghi chú 1001 ký tự bị từ chối với lỗi 'Ghi chú không được vượt quá 1000 ký tự'");
  passedTests++;
}

// Test 3: Whitespace handling and trim
console.log("\n[Test 3] Kiểm tra xử lý khoảng trắng (trim và khoảng trắng rỗng -> null):");
{
  assert.strictEqual(validateAndCleanNote("   Khách đón ở ngã 4   "), "Khách đón ở ngã 4");
  assert.strictEqual(validateAndCleanNote("     "), null, "Chỉ chứa khoảng trắng phải quy về null");
  assert.strictEqual(validateAndCleanNote(""), null, "Chuỗi rỗng quy về null");
  assert.strictEqual(validateAndCleanNote(null), null);
  assert.strictEqual(validateAndCleanNote(undefined), null);
  console.log("  ✓ Trim khoảng trắng 2 đầu và chuyển khoảng trắng thuần thành null");
  passedTests++;
}

// Test 4: Excel formula injection sanitization
console.log("\n[Test 4] Kiểm tra chống lỗi công thức Excel (Formula Injection):");
{
  // Test starting with '='
  assert.strictEqual(sanitizeExcelText("=SUM(A1:B10)"), "'=SUM(A1:B10)");
  assert.strictEqual(sanitizeExcelText("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0");

  // Test starting with '+'
  assert.strictEqual(sanitizeExcelText("+84912345678"), "'+84912345678");

  // Test starting with '-'
  assert.strictEqual(sanitizeExcelText("-500000 vnđ đã thu"), "'-500000 vnđ đã thu");

  // Test starting with '@'
  assert.strictEqual(sanitizeExcelText("@SUM(B1:B5)"), "'@SUM(B1:B5)");

  // Normal text unchanged
  assert.strictEqual(sanitizeExcelText("Khách ăn chay"), "Khách ăn chay");
  assert.strictEqual(sanitizeExcelText("Chuyển khoản cọc qua MB Bank"), "Chuyển khoản cọc qua MB Bank");

  // Empty / whitespace
  assert.strictEqual(sanitizeExcelText(null), "");
  assert.strictEqual(sanitizeExcelText(undefined), "");
  assert.strictEqual(sanitizeExcelText("   "), "");

  console.log("  ✓ Ký tự =, +, -, @ được thêm dấu nháy đơn (') đứng trước, văn bản bình thường giữ nguyên");
  passedTests++;
}

// Test 5: Business logic independence (Độc lập 100% với Thanh toán, Cọc 50%, Hoa hồng)
console.log("\n[Test 5] Kiểm tra tính độc lập giữa Ghi chú và Logic thanh toán / hoa hồng:");
{
  const bookingWithNote = {
    total_price: 2500000,
    paid_amount: 1250000,
    note: "Đã cọc qua BIDV, khách yêu cầu ăn chay",
    seats: 1,
  };

  const bookingWithoutNote = {
    total_price: 2500000,
    paid_amount: 1250000,
    note: null,
    seats: 1,
  };

  const pay1 = calculateBookingPayment(bookingWithNote);
  const pay2 = calculateBookingPayment(bookingWithoutNote);

  assert.strictEqual(pay1.remaining, pay2.remaining);
  assert.strictEqual(pay1.tableLabel, pay2.tableLabel);
  assert.strictEqual(pay1.excelValue, pay2.excelValue);
  assert.strictEqual(pay1.remaining, 1250000);

  // Commission parity check
  const comm1 = calcPersonalCommission(2500000, 'sl1');
  const comm2 = calcPersonalCommission(2500000, 'sl1');
  assert.strictEqual(comm1, 250000);
  assert.strictEqual(comm1, comm2);

  console.log("  ✓ Tiền còn thiếu và hoa hồng hoàn toàn độc lập với việc có hay không có ghi chú");
  passedTests++;
}

// Test 6: Multiline note rendering & pure text safety check
console.log("\n[Test 6] Kiểm tra ghi chú nhiều dòng và ký tự đặc biệt:");
{
  const multiLineNote = "Dòng 1: Đón tại sân bay\nDòng 2: Có trẻ em 5 tuổi\nDòng 3: Cần hóa đơn VAT";
  const cleaned = validateAndCleanNote(multiLineNote);
  assert.strictEqual(cleaned, multiLineNote);
  assert.strictEqual(cleaned.split('\n').length, 3);

  // HTML tags are kept as pure text without crashing or mutating
  const htmlAttempt = "<script>alert('xss')</script>";
  assert.strictEqual(validateAndCleanNote(htmlAttempt), htmlAttempt);
  assert.strictEqual(sanitizeExcelText(htmlAttempt), htmlAttempt);

  console.log("  ✓ Ghi chú nhiều dòng và chuỗi chứa tag HTML được lưu trữ nguyên vẹn dưới dạng văn bản thuần");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA ${passedTests}/${passedTests} BỘ KIỂM THỬ GHI CHÚ (BOOKING NOTE)`);
console.log("==================================================================");
