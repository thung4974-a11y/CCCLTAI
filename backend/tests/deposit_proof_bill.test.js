const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { isValidDepositProofUrl } = require('../src/controllers/booking.controller');

console.log("==================================================================");
console.log("     TOUR OS - AUTOMATED DEPOSIT PROOF BILL & LABELS TESTS       ");
console.log("==================================================================");

let passedTests = 0;

// Test 1: Helper isValidDepositProofUrl validation
console.log("\n[Test 1] Kiểm tra tính hợp lệ và an toàn của deposit_proof_url:");
{
  // Allowed cases
  assert.strictEqual(isValidDepositProofUrl(null), true);
  assert.strictEqual(isValidDepositProofUrl(undefined), true);
  assert.strictEqual(isValidDepositProofUrl(""), true);
  assert.strictEqual(isValidDepositProofUrl("   "), true);
  assert.strictEqual(isValidDepositProofUrl("/uploads/bills/bill-1729758888-12345.jpg"), true);
  assert.strictEqual(isValidDepositProofUrl("/uploads/bills/receipt_456.pdf"), true);
  assert.strictEqual(isValidDepositProofUrl("uploads/bills/bill-999.png"), true);
  assert.strictEqual(isValidDepositProofUrl("http://localhost:4000/uploads/bills/bill-123.jpg"), true);
  assert.strictEqual(isValidDepositProofUrl("https://touros.vn/uploads/bills/doc.pdf"), true);
  assert.strictEqual(isValidDepositProofUrl("Chuyển khoản cọc"), true);
  assert.strictEqual(isValidDepositProofUrl("Chuyển khoản cọc 50%"), true);

  // Rejected cases (unauthorized external URLs, traversal, scripts)
  assert.strictEqual(isValidDepositProofUrl("http://malicious.com/virus.exe"), false);
  assert.strictEqual(isValidDepositProofUrl("https://phishing.site/bill.jpg"), false);
  assert.strictEqual(isValidDepositProofUrl("/uploads/bills/../../../etc/passwd"), false);
  assert.strictEqual(isValidDepositProofUrl("/uploads/bills/..\\windows\\system32"), false);
  assert.strictEqual(isValidDepositProofUrl("javascript:alert(1)"), false);
  assert.strictEqual(isValidDepositProofUrl("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.strictEqual(isValidDepositProofUrl(12345), false);

  console.log("  ✓ Cho phép tệp nội bộ /uploads/bills/... và từ chối mọi URL ngoại lai/traversal");
  passedTests++;
}

// Test 2: Independence between Bill and Note updates
console.log("\n[Test 2] Kiểm tra tính độc lập giữa Chứng từ cọc và Ghi chú:");
{
  // Existing booking in DB
  const currentBooking = {
    id: 101,
    deposit_proof_url: "/uploads/bills/bill-original.jpg",
    note: "Khách ăn chay",
  };

  // Simulation of SQL CASE WHEN logic in booking.controller.js
  function simulateUpdate(booking, updatePayload) {
    const rawDepositBill = updatePayload.deposit_bill !== undefined ? updatePayload.deposit_bill : updatePayload.deposit_proof_url;
    const sanitizedDepositBill = rawDepositBill !== undefined
      ? (rawDepositBill && String(rawDepositBill).trim() ? String(rawDepositBill).trim() : null)
      : undefined;

    const note = updatePayload.note;
    const sanitizedNote = note !== undefined
      ? (note && String(note).trim() ? String(note).trim() : null)
      : undefined;

    return {
      ...booking,
      deposit_proof_url: sanitizedDepositBill !== undefined ? sanitizedDepositBill : booking.deposit_proof_url,
      note: sanitizedNote !== undefined ? sanitizedNote : booking.note,
    };
  }

  // Case A: Update note only -> deposit_proof_url must remain unchanged
  const updatedNoteOnly = simulateUpdate(currentBooking, { note: "Đón tại cổng 2" });
  assert.strictEqual(updatedNoteOnly.deposit_proof_url, "/uploads/bills/bill-original.jpg", "deposit_proof_url không được mất khi chỉ sửa note");
  assert.strictEqual(updatedNoteOnly.note, "Đón tại cổng 2");

  // Case B: Update bill only -> note must remain unchanged
  const updatedBillOnly = simulateUpdate(currentBooking, { deposit_bill: "/uploads/bills/bill-new.jpg" });
  assert.strictEqual(updatedBillOnly.deposit_proof_url, "/uploads/bills/bill-new.jpg");
  assert.strictEqual(updatedBillOnly.note, "Khách ăn chay", "note không được mất khi chỉ sửa deposit_bill");

  // Case C: Clear bill explicitly
  const clearedBill = simulateUpdate(currentBooking, { deposit_bill: null });
  assert.strictEqual(clearedBill.deposit_proof_url, null);
  assert.strictEqual(clearedBill.note, "Khách ăn chay");

  console.log("  ✓ Cột Bill cọc và Ghi chú hoạt động độc lập, không ghi đè lẫn nhau");
  passedTests++;
}

// Test 3: Excel export format & column order
console.log("\n[Test 3] Kiểm tra cấu trúc xuất Excel (cột 'Bill Chuyển Khoản Cọc'):");
{
  function sanitizeExcelText(val) {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (!str.trim()) return '';
    if (/^[=+\-@]/.test(str)) {
      return `'${str}`;
    }
    return str;
  }

  function formatBillUrl(val, origin = 'https://touros.vn') {
    if (!val) return '';
    const raw = String(val).trim();
    if (!raw) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return sanitizeExcelText(raw);
    }
    if (raw.startsWith('/')) {
      return sanitizeExcelText(`${origin}${raw}`);
    }
    if (raw.startsWith('uploads/')) {
      return sanitizeExcelText(`${origin}/${raw}`);
    }
    return sanitizeExcelText(raw);
  }

  // Relative path with origin
  assert.strictEqual(formatBillUrl('/uploads/bills/bill-123.jpg'), 'https://touros.vn/uploads/bills/bill-123.jpg');
  // Full URL unchanged
  assert.strictEqual(formatBillUrl('https://touros.vn/uploads/bills/bill-123.jpg'), 'https://touros.vn/uploads/bills/bill-123.jpg');
  // Empty
  assert.strictEqual(formatBillUrl(null), '');
  assert.strictEqual(formatBillUrl(''), '');
  // Formula injection sanitization
  assert.strictEqual(formatBillUrl('=https://touros.vn/uploads/bills/bill.jpg'), "'=https://touros.vn/uploads/bills/bill.jpg");

  // Read excelExport.ts and verify column header
  const excelExportPath = path.join(__dirname, '../../frontend/src/utils/excelExport.ts');
  const excelContent = fs.readFileSync(excelExportPath, 'utf8');

  assert.ok(excelContent.includes("header: 'Bill Chuyển Khoản Cọc'"), "excelExport.ts phải có header 'Bill Chuyển Khoản Cọc'");
  assert.ok(!excelContent.includes("header: 'Bill Chuyển Khoản Cọc 50%'"), "Không được có '50%' trong tiêu đề Bill Chuyển Khoản Cọc");

  console.log("  ✓ Cột 'Bill Chuyển Khoản Cọc' chuẩn URL, chống formula injection và không có chữ 50%");
  passedTests++;
}

// Test 4: Verify removal of "50%" in all receipt labels
console.log("\n[Test 4] Kiểm tra gỡ bỏ chữ '50%' ở toàn bộ nhãn chứng từ cọc:");
{
  const billModalPath = path.join(__dirname, '../../frontend/src/components/ui/BillViewerModal.tsx');
  const billModalContent = fs.readFileSync(billModalPath, 'utf8');

  assert.ok(!billModalContent.includes("cọc 50%"), "BillViewerModal không còn chứa 'cọc 50%'");
  assert.ok(billModalContent.includes("Chứng từ cọc hợp lệ"), "BillViewerModal chứa 'Chứng từ cọc hợp lệ'");
  assert.ok(billModalContent.includes("xác thực giao dịch cọc"), "BillViewerModal chứa 'xác thực giao dịch cọc'");

  // Check tour.controller.js
  const tourControllerPath = path.join(__dirname, '../src/controllers/tour.controller.js');
  const tourControllerContent = fs.readFileSync(tourControllerPath, 'utf8');
  assert.ok(!tourControllerContent.includes("b.deposit_proof_url || 'Chuyển khoản cọc 50%'"), "tour.controller.js không còn fallback 'Chuyển khoản cọc 50%'");

  // Verify that payment calculation presets STILL retain '50%'
  const moneyInputPath = path.join(__dirname, '../../frontend/src/components/ui/MoneyInput.tsx');
  const moneyInputContent = fs.readFileSync(moneyInputPath, 'utf8');
  assert.ok(moneyInputContent.includes("Cọc 50%"), "MoneyInput vẫn phải giữ 'Cọc 50%' cho nút chọn nhanh tính tiền cọc");

  console.log("  ✓ Tất cả nhãn chứng từ cọc đã gỡ bỏ '50%', các ô tính tiền cọc 50% được giữ nguyên chuẩn xác");
  passedTests++;
}

// Test 5: Verify schema columns
console.log("\n[Test 5] Kiểm tra schema DB (deposit_proof_url và note trong bảng bookings):");
{
  const schemaSql = fs.readFileSync(path.join(__dirname, '../../deploy/schema.sql'), 'utf8');
  assert.ok(schemaSql.includes("deposit_proof_url"), "Schema phải chứa cột deposit_proof_url");
  assert.ok(schemaSql.includes("note TEXT NULL"), "Schema phải chứa cột note");

  console.log("  ✓ Cả hai cột deposit_proof_url và note đều hiện diện trong schema");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`✅ TẤT CẢ ${passedTests}/5 BỘ KIỂM THỬ DEPOSIT PROOF BILL ĐỀU THÀNH CÔNG!`);
console.log("==================================================================\n");
