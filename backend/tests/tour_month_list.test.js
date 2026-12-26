/**
 * TourOS - Tour List Month Filter & Schedule Enhancements Test Suite
 * Version: 2026.11.06-v1 (tour-month-list)
 */

const assert = require("assert");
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
  getTourScheduleInfo,
  calculateNextSlotNum,
  getDefaultSlotDate,
} = require("../src/utils/scheduleFilter.util");

console.log("==================================================================");
console.log("   TOUR OS - TOUR LIST MONTH FILTER & SCHEDULE NAMING TESTS       ");
console.log("==================================================================");

let totalPassed = 0;

// Test 1: Tour List Month Filtering & Label Formats
console.log("\n[Test 1] Tour list month filtering & slot count labels:");
{
  const mockTours = [
    {
      id: 1,
      name: "Hàm Lợn",
      slots: [
        { id: "s1", startDate: "17/10/2026", endDate: "18/10/2026", status: "completed" },
        { id: "s2", startDate: "01/11/2026", endDate: "02/11/2026", status: "completed" },
        { id: "s3", startDate: "14/11/2026", endDate: "15/11/2026", status: "upcoming" },
      ],
    },
    {
      id: 2,
      name: "Tà Xùa",
      slots: [
        { id: "s4", startDate: "24/10/2026", endDate: "25/10/2026", status: "completed" },
      ],
    },
    {
      id: 3,
      name: "Bình Liêu Mùa Cỏ Lau",
      slots: [
        { id: "s5", startDate: "20/12/2026", endDate: "22/12/2026", status: "upcoming" },
      ],
    },
    {
      id: 4,
      name: "Tour Mới Chưa Có Lịch",
      slots: [],
    },
  ];

  // 1.1 In November 2026 mode:
  const t11Tours = mockTours.filter((t) => getTourScheduleInfo(t, "2026-11").hasSlotsInMonth);
  assert.strictEqual(t11Tours.length, 1, "Only Hàm Lợn should be visible in T11");
  assert.strictEqual(t11Tours[0].name, "Hàm Lợn");
  const t11Info = getTourScheduleInfo(t11Tours[0], "2026-11");
  assert.strictEqual(t11Info.count, 2, "Hàm Lợn has 2 slots in November");
  assert.strictEqual(t11Info.countLabel, "2 đợt lịch T11");
  console.log(`  ✓ Tháng 11/2026: Hàm Lợn hiện với label "${t11Info.countLabel}", Tà Xùa & Bình Liêu bị ẩn.`);

  // 1.2 In October 2026 mode:
  const t10Tours = mockTours.filter((t) => getTourScheduleInfo(t, "2026-10").hasSlotsInMonth);
  assert.strictEqual(t10Tours.length, 2, "Hàm Lợn and Tà Xùa visible in T10");
  const hlT10Info = getTourScheduleInfo(mockTours[0], "2026-10");
  assert.strictEqual(hlT10Info.countLabel, "1 đợt lịch T10");
  const txT10Info = getTourScheduleInfo(mockTours[1], "2026-10");
  assert.strictEqual(txT10Info.countLabel, "1 đợt lịch T10");
  console.log(`  ✓ Tháng 10/2026: Hàm Lợn (${hlT10Info.countLabel}) và Tà Xùa (${txT10Info.countLabel}) hiển thị.`);

  // 1.3 In "tat-ca" mode:
  const allTours = mockTours.filter((t) => getTourScheduleInfo(t, "tat-ca").hasSlotsInMonth);
  assert.strictEqual(allTours.length, 4, "All 4 tours including new tour visible in tat-ca");
  const newTourInfo = getTourScheduleInfo(mockTours[3], "tat-ca");
  assert.strictEqual(newTourInfo.countLabel, "Chưa có lịch");
  const hlAllInfo = getTourScheduleInfo(mockTours[0], "tat-ca");
  assert.strictEqual(hlAllInfo.countLabel, "3 đợt lịch");
  console.log(`  ✓ Chế độ 'Tất cả': Tour mới hiện "${newTourInfo.countLabel}", Hàm Lợn hiện "${hlAllInfo.countLabel}".`);
  totalPassed++;
}

// Test 2: Multi-month spanning slots and boundary dates
console.log("\n[Test 2] Slots spanning across months and exact boundary days:");
{
  // Slot spanning from 25/10/2026 to 05/11/2026
  const spanningSlot = { startDateRaw: "2026-10-25", endDateRaw: "2026-11-05" };
  assert.strictEqual(doesSlotIntersectMonth(spanningSlot, "2026-10"), true, "Spanning slot appears in October");
  assert.strictEqual(doesSlotIntersectMonth(spanningSlot, "2026-11"), true, "Spanning slot appears in November");
  assert.strictEqual(doesSlotIntersectMonth(spanningSlot, "2026-09"), false, "Spanning slot does not appear in September");
  assert.strictEqual(doesSlotIntersectMonth(spanningSlot, "2026-12"), false, "Spanning slot does not appear in December");
  console.log("  ✓ Đợt xuyên tháng (25/10 -> 05/11) hiện diện ở CẢ HAI tháng (T10 và T11).");

  // Slot ending on the exact last day of October (31/10)
  const endOfOctSlot = { startDateRaw: "2026-10-30", endDateRaw: "2026-10-31" };
  assert.strictEqual(doesSlotIntersectMonth(endOfOctSlot, "2026-10"), true);
  assert.strictEqual(doesSlotIntersectMonth(endOfOctSlot, "2026-11"), false);
  console.log("  ✓ Đợt kết thúc đúng 31/10 thuộc T10, không rò rỉ sang T11.");

  // Slot starting on the exact first day of November (01/11)
  const startOfNovSlot = { startDateRaw: "2026-11-01", endDateRaw: "2026-11-02" };
  assert.strictEqual(doesSlotIntersectMonth(startOfNovSlot, "2026-10"), false);
  assert.strictEqual(doesSlotIntersectMonth(startOfNovSlot, "2026-11"), true);
  console.log("  ✓ Đợt bắt đầu đúng 01/11 thuộc T11, không rò rỉ sang T10.");

  // Year boundary (30/12/2026 to 02/01/2027)
  const yearCrossingSlot = { startDateRaw: "2026-12-30", endDateRaw: "2027-01-02" };
  assert.strictEqual(doesSlotIntersectMonth(yearCrossingSlot, "2026-12"), true);
  assert.strictEqual(doesSlotIntersectMonth(yearCrossingSlot, "2027-01"), true);
  console.log("  ✓ Đợt xuyên Tết Dương Lịch (30/12/2026 -> 02/01/2027) thuộc cả 12/2026 và 01/2027.");
  totalPassed++;
}

// Test 3: Default Slot Date Prefilling
console.log("\n[Test 3] Default date prefilling for new schedule slots:");
{
  const refNovDate = new Date("2026-11-06T10:00:00+07:00");
  const todayStr = getVietnamDateInfo(refNovDate).todayStr; // 2026-11-06

  // In current month (2026-11): should be today
  const curMonthPrefill = getDefaultSlotDate("2026-11", refNovDate);
  assert.strictEqual(curMonthPrefill, todayStr);
  console.log(`  ✓ Khi đang xem tháng hiện tại (T11): Điền sẵn ngày hôm nay (${curMonthPrefill}).`);

  // In "tat-ca" mode: should be today
  const allPrefill = getDefaultSlotDate("tat-ca", refNovDate);
  assert.strictEqual(allPrefill, todayStr);
  console.log(`  ✓ Khi đang ở chế độ 'tat-ca': Điền sẵn ngày hôm nay (${allPrefill}).`);

  // In another month (2026-12): should be 2026-12-01
  const decPrefill = getDefaultSlotDate("2026-12", refNovDate);
  assert.strictEqual(decPrefill, "2026-12-01");
  console.log(`  ✓ Khi đang xem tháng khác (T12/2026): Điền sẵn ngày 1 của tháng (${decPrefill}).`);

  // In another year (2027-02): should be 2027-02-01
  const feb27Prefill = getDefaultSlotDate("2027-02", refNovDate);
  assert.strictEqual(feb27Prefill, "2027-02-01");
  console.log(`  ✓ Khi đang xem tháng 02/2027: Điền sẵn ngày 1 của tháng (${feb27Prefill}).`);
  totalPassed++;
}

// Test 4: Default Slot Naming (N = max + 1) to prevent duplicate names like "Lịch đợt 6"
console.log("\n[Test 4] Schedule naming N = max(existing) + 1 (prevents duplicate slot labels):");
{
  // Case A: 6 slots exist (1, 2, 3, 4, 5, 6). Next is 7.
  const slotsA = [
    { label: "Lịch đợt 1 (10/10 -> 11/10)" },
    { label: "Lịch đợt 2 (17/10 -> 18/10)" },
    { label: "Lịch đợt 3 (24/10 -> 25/10)" },
    { label: "Lịch đợt 4 (31/10 -> 01/11)" },
    { label: "Lịch đợt 5 (07/11 -> 08/11)" },
    { label: "Lịch đợt 6 (14/11 -> 15/11)" },
  ];
  assert.strictEqual(calculateNextSlotNum(slotsA), 7, "Next slot after 6 must be 7");
  console.log("  ✓ Có các đợt 1..6 -> Đợt tiếp theo là Lịch đợt 7.");

  // Case B: Slot 3 was deleted! Array length is 5, but max slot number is 6!
  // The old logic (COUNT(*) + 1 = 5 + 1 = 6) caused duplicate "Lịch đợt 6".
  // The new logic finds max=6, so next is 7!
  const slotsB = [
    { label: "Lịch đợt 1 (10/10 -> 11/10)" },
    { label: "Lịch đợt 2 (17/10 -> 18/10)" },
    // Slot 3 was deleted
    { label: "Lịch đợt 4 (31/10 -> 01/11)" },
    { label: "Lịch đợt 5 (07/11 -> 08/11)" },
    { label: "Lịch đợt 6 (14/11 -> 15/11)" },
  ];
  assert.strictEqual(slotsB.length, 5, "Array length is 5 after deletion");
  const nextNumB = calculateNextSlotNum(slotsB);
  assert.strictEqual(nextNumB, 7, `Expected next slot to be 7, but got ${nextNumB}`);
  console.log("  ✓ Sau khi xóa đợt 3 (còn 5 đợt, lớn nhất là 6) -> Đợt mới là Lịch đợt 7 (KHÔNG bị trùng đợt 6!).");

  // Case C: Empty slots list -> Next is 1
  assert.strictEqual(calculateNextSlotNum([]), 1);
  console.log("  ✓ Khi chưa có đợt nào -> Đợt đầu tiên là Lịch đợt 1.");
  totalPassed++;
}

// Test 5: Month Navigation & Year Switching
console.log("\n[Test 5] Month navigation and boundary year switching:");
{
  assert.strictEqual(getPreviousMonthYm("2026-11"), "2026-10");
  assert.strictEqual(getNextMonthYm("2026-11"), "2026-12");
  assert.strictEqual(getNextMonthYm("2026-12"), "2027-01");
  assert.strictEqual(getPreviousMonthYm("2027-01"), "2026-12");
  assert.strictEqual(formatMonthYearDisplay("2026-11"), "Tháng 11/2026");
  assert.strictEqual(formatMonthYearDisplay("tat-ca"), "Tất cả các tháng");
  console.log("  ✓ Điều hướng tháng và tự động đổi năm qua tháng 12 <-> tháng 1 chuẩn xác.");
  totalPassed++;
}

console.log("\n==================================================================");
console.log(`   ALL ${totalPassed} TEST SUITES PASSED FLAWLESSLY!            `);
console.log("==================================================================");
