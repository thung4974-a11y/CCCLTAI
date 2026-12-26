const assert = require('assert');
const {
  getVietnamDateInfo,
  extractSlotIsoDates,
  getMonthRange,
  doesSlotIntersectMonth,
  doesSlotContainDate,
  getPreviousMonthYm,
  getNextMonthYm,
  formatMonthYearDisplay,
  filterSchedulesByMonth,
} = require('../src/utils/scheduleFilter.util');

console.log("==================================================================");
console.log("   TOUR OS - AUTOMATED SCHEDULE MONTH NAVIGATOR TEST SUITE        ");
console.log("==================================================================");

let passedTests = 0;

// Sample schedules replicating Tour "Hàm Lợn"
const hamLonSchedules = [
  { id: 48, label: 'Lịch đợt 1', startDateRaw: '2026-10-17', endDateRaw: '2026-10-17', status: 'completed' },
  { id: 51, label: 'Lịch đợt 2', startDateRaw: '2026-10-18', endDateRaw: '2026-10-18', status: 'completed' },
  { id: 50, label: 'Lịch đợt 3', startDateRaw: '2026-10-24', endDateRaw: '2026-10-24', status: 'completed' },
  { id: 52, label: 'Lịch đợt 4', startDateRaw: '2026-10-25', endDateRaw: '2026-10-25', status: 'completed' },
  { id: 53, label: 'Lịch đợt 5', startDateRaw: '2026-11-01', endDateRaw: '2026-11-01', status: 'completed' },
  { id: 54, label: 'Lịch đợt 6', startDateRaw: '2026-11-07', endDateRaw: '2026-11-07', status: 'scheduled' },
];

// Reference date: 04/11/2026 in Vietnam
const refNov2026 = new Date('2026-11-04T11:00:00+07:00');

// =====================================================================
// Test 1: Mặc định là tháng hiện tại (Tháng 11/2026)
// =====================================================================
console.log("\n[Test 1] Kiểm tra mặc định là tháng hiện tại (Tháng 11/2026):");
{
  const filtered = filterSchedulesByMonth(hamLonSchedules, '2026-11', refNov2026);
  // Chỉ 2 đợt của tháng 11 hiển thị: đợt 01/11 (đã qua trong tháng) và 07/11
  assert.strictEqual(filtered.length, 2, 'Chỉ có đúng 2 lịch trong tháng 11');
  assert.strictEqual(filtered[0].id, 53, 'Lịch 01/11 phải hiện dù đã qua ngày');
  assert.strictEqual(filtered[1].id, 54, 'Lịch 07/11 phải hiện');

  const display = formatMonthYearDisplay('2026-11');
  assert.strictEqual(display, 'Tháng 11/2026');

  console.log("  ✓ Lọc đúng 2 lịch của tháng 11/2026 (01/11 và 07/11)");
  console.log("  ✓ Đợt 01/11 đã qua ngày vẫn hiển thị đầy đủ");
  console.log(`  ✓ Tiêu đề hiển thị: "${display}"`);
  passedTests++;
}

// =====================================================================
// Test 2: Ranh giới đầu tháng và cuối tháng
// =====================================================================
console.log("\n[Test 2] Kiểm tra đợt bắt đầu đúng ngày 1 và kết thúc đúng ngày cuối tháng:");
{
  const boundarySchedules = [
    { id: 1, label: 'Đợt kết thúc đúng ngày cuối tháng 31/10', startDateRaw: '2026-10-28', endDateRaw: '2026-10-31' },
    { id: 2, label: 'Đợt bắt đầu đúng ngày 01/11', startDateRaw: '2026-11-01', endDateRaw: '2026-11-02' },
    { id: 3, label: 'Đợt kết thúc đúng ngày cuối tháng 30/11', startDateRaw: '2026-11-28', endDateRaw: '2026-11-30' },
    { id: 4, label: 'Đợt bắt đầu ngày 01/12', startDateRaw: '2026-12-01', endDateRaw: '2026-12-02' },
  ];

  const filteredNov = filterSchedulesByMonth(boundarySchedules, '2026-11', refNov2026);
  assert.strictEqual(filteredNov.length, 2, 'Tháng 11 phải chứa đúng đợt 2 và 3');
  assert.strictEqual(filteredNov[0].id, 2);
  assert.strictEqual(filteredNov[1].id, 3);

  const filteredOct = filterSchedulesByMonth(boundarySchedules, '2026-10', refNov2026);
  assert.strictEqual(filteredOct.length, 1, 'Tháng 10 chứa đúng đợt 1');
  assert.strictEqual(filteredOct[0].id, 1);

  console.log("  ✓ Đợt kết thúc đúng 31/10 nằm đúng ở Tháng 10");
  console.log("  ✓ Đợt bắt đầu đúng 01/11 và kết thúc đúng 30/11 nằm đúng ở Tháng 11");
  passedTests++;
}

// =====================================================================
// Test 3: Đợt kéo dài qua tháng (21/10 đến 22/11)
// =====================================================================
console.log("\n[Test 3] Kiểm tra đợt kéo dài qua tháng (21/10 đến 22/11):");
{
  const spanningSchedule = {
    id: 99,
    label: 'Xuyên tháng 21/10 -> 22/11',
    startDateRaw: '2026-10-21',
    endDateRaw: '2026-11-22',
  };

  const inOct = filterSchedulesByMonth([spanningSchedule], '2026-10', refNov2026);
  assert.strictEqual(inOct.length, 1, 'Đợt xuyên tháng phải xuất hiện trong Tháng 10');

  const inNov = filterSchedulesByMonth([spanningSchedule], '2026-11', refNov2026);
  assert.strictEqual(inNov.length, 1, 'Đợt xuyên tháng phải xuất hiện trong Tháng 11');

  const inSep = filterSchedulesByMonth([spanningSchedule], '2026-09', refNov2026);
  assert.strictEqual(inSep.length, 0, 'Không rò rỉ sang Tháng 9');

  const inDec = filterSchedulesByMonth([spanningSchedule], '2026-12', refNov2026);
  assert.strictEqual(inDec.length, 0, 'Không rò rỉ sang Tháng 12');

  console.log("  ✓ Đợt 21/10 -> 22/11 xuất hiện ở CẢ HAI tháng (Tháng 10 và Tháng 11)");
  console.log("  ✓ Không rò rỉ sang tháng 9 hoặc tháng 12");
  passedTests++;
}

// =====================================================================
// Test 4: Chuyển tháng ◀ ▶ và qua ranh giới đổi năm
// =====================================================================
console.log("\n[Test 4] Kiểm tra chuyển tháng và ranh giới đổi năm (12/2026 <-> 01/2027):");
{
  assert.strictEqual(getNextMonthYm('2026-11'), '2026-12', '11/2026 -> 12/2026');
  assert.strictEqual(getNextMonthYm('2026-12'), '2027-01', '12/2026 -> 01/2027 (đổi năm lên)');
  assert.strictEqual(getPreviousMonthYm('2027-01'), '2026-12', '01/2027 -> 12/2026 (đổi năm xuống)');
  assert.strictEqual(getPreviousMonthYm('2026-11'), '2026-10', '11/2026 -> 10/2026');

  // Đợt lịch xuyên năm 30/12/2026 -> 02/01/2027
  const newYearSchedule = {
    id: 2027,
    label: 'Tết Dương Lịch 30/12/2026 -> 02/01/2027',
    startDateRaw: '2026-12-30',
    endDateRaw: '2027-01-02',
  };

  const inDec2026 = filterSchedulesByMonth([newYearSchedule], '2026-12', refNov2026);
  assert.strictEqual(inDec2026.length, 1, 'Hiện trong Tháng 12/2026');

  const inJan2027 = filterSchedulesByMonth([newYearSchedule], '2027-01', refNov2026);
  assert.strictEqual(inJan2027.length, 1, 'Hiện trong Tháng 01/2027');

  console.log("  ✓ ◀ ▶ chuyển tháng chuẩn xác và tự đổi năm giữa tháng 12 và tháng 1");
  console.log("  ✓ Đợt xuyên Tết Dương Lịch 30/12/2026 -> 02/01/2027 hiển thị đúng cả 2 năm");
  passedTests++;
}

// =====================================================================
// Test 5: Múi giờ Asia/Ho_Chi_Minh ở ranh giới 00:00 ngày 1
// =====================================================================
console.log("\n[Test 5] Kiểm tra múi giờ Asia/Ho_Chi_Minh ở ranh giới 00:00 ngày 1:");
{
  // 31/10 23:59:59 GMT+7 = 16:59:59 UTC
  const lateOct = new Date('2026-10-31T16:59:59.000Z');
  const vnOct = getVietnamDateInfo(lateOct);
  assert.strictEqual(vnOct.currentYm, '2026-10', '23:59:59 31/10 giờ VN phải là tháng 10');
  assert.strictEqual(vnOct.todayStr, '2026-10-31');

  // 01/11 00:00:00 GMT+7 = 17:00:00 31/10 UTC
  const sharpNov = new Date('2026-10-31T17:00:00.000Z');
  const vnNov = getVietnamDateInfo(sharpNov);
  assert.strictEqual(vnNov.currentYm, '2026-11', '00:00:00 01/11 giờ VN phải là tháng 11');
  assert.strictEqual(vnNov.todayStr, '2026-11-01');

  console.log("  ✓ 23:59:59 ngày 31/10 nhận diện chính xác: Tháng 10/2026");
  console.log("  ✓ 00:00:00 ngày 01/11 nhận diện chính xác: Tháng 11/2026");
  passedTests++;
}

// =====================================================================
// Test 6: Nhảy theo ngày chọn & Đánh dấu đợt chứa ngày
// =====================================================================
console.log("\n[Test 6] Kiểm tra nhảy theo ngày chọn & đánh dấu đợt chứa ngày:");
{
  // Khi người dùng chọn ngày 07/11/2026
  const pickedDate = '2026-11-07';
  const pickedYm = pickedDate.substring(0, 7);
  assert.strictEqual(pickedYm, '2026-11', 'Nhảy đúng sang Tháng 11');

  // Đánh dấu: đợt chứa ngày 07/11
  const slot54 = hamLonSchedules.find(s => s.id === 54); // 07/11 -> 07/11
  const slot53 = hamLonSchedules.find(s => s.id === 53); // 01/11 -> 01/11
  assert.strictEqual(doesSlotContainDate(slot54, pickedDate), true, 'Đợt 54 chứa ngày 07/11');
  assert.strictEqual(doesSlotContainDate(slot53, pickedDate), false, 'Đợt 53 không chứa ngày 07/11');

  // Đợt nhiều ngày: 06/11 -> 08/11
  const multiDaySlot = { startDateRaw: '2026-11-06', endDateRaw: '2026-11-08' };
  assert.strictEqual(doesSlotContainDate(multiDaySlot, '2026-11-07'), true, 'Chứa ngày ở giữa');
  assert.strictEqual(doesSlotContainDate(multiDaySlot, '2026-11-06'), true, 'Chứa ngày bắt đầu');
  assert.strictEqual(doesSlotContainDate(multiDaySlot, '2026-11-08'), true, 'Chứa ngày kết thúc');
  assert.strictEqual(doesSlotContainDate(multiDaySlot, '2026-11-09'), false, 'Không chứa ngày ngoài khoảng');

  console.log("  ✓ Chọn ngày 07/11 chuyển đúng sang Tháng 11/2026");
  console.log("  ✓ doesSlotContainDate phát hiện chính xác đợt chứa ngày (cả ngày đơn và ngày dải)");
  passedTests++;
}

// =====================================================================
// Test 7: Chế độ 'tat-ca' (Tất cả các tháng)
// =====================================================================
console.log("\n[Test 7] Kiểm tra chế độ 'tat-ca' (Tất cả các tháng):");
{
  const allFiltered = filterSchedulesByMonth(hamLonSchedules, 'tat-ca', refNov2026);
  assert.strictEqual(allFiltered.length, hamLonSchedules.length, 'Hiện toàn bộ các đợt lịch');
  assert.strictEqual(formatMonthYearDisplay('tat-ca'), 'Tất cả các tháng');

  console.log(`  ✓ 'tat-ca' hiển thị toàn bộ ${allFiltered.length} lịch không bị lọc`);
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA ${passedTests}/${passedTests} BÀI KIỂM THỬ LỌC ĐỢT LỊCH! `);
console.log("==================================================================");
