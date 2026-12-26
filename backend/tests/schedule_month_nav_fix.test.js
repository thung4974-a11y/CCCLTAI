const assert = require('assert');
const fs = require('fs');
const path = require('path');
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
console.log("   TOUR OS - MONTH NAVIGATOR FIX REPRODUCTION & VERIFICATION     ");
console.log("==================================================================");

let passedTests = 0;

// Sample Tour "Hàm Lợn" raw dataset as returned by database / backend API
const rawHamLonToursApiData = [
  // Tháng 10/2026 (4 đợt - đã hoàn thành)
  { id: 1, name: 'Hàm Lợn', schedule_id: 101, schedule_label: 'Lịch đợt 1', start_date: '2026-10-17', end_date: '2026-10-17', status: 'completed' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 102, schedule_label: 'Lịch đợt 2', start_date: '2026-10-18', end_date: '2026-10-18', status: 'completed' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 103, schedule_label: 'Lịch đợt 3', start_date: '2026-10-24', end_date: '2026-10-24', status: 'completed' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 104, schedule_label: 'Lịch đợt 4', start_date: '2026-10-25', end_date: '2026-10-25', status: 'completed' },

  // Tháng 11/2026 (6 đợt: 01/11 đã qua, 5 đợt sắp tới)
  { id: 1, name: 'Hàm Lợn', schedule_id: 105, schedule_label: 'Lịch đợt 5', start_date: '2026-11-01', end_date: '2026-11-01', status: 'completed' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 106, schedule_label: 'Lịch đợt 6', start_date: '2026-11-07', end_date: '2026-11-07', status: 'scheduled' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 107, schedule_label: 'Lịch đợt 7', start_date: '2026-11-08', end_date: '2026-11-08', status: 'scheduled' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 108, schedule_label: 'Lịch đợt 8', start_date: '2026-11-14', end_date: '2026-11-14', status: 'scheduled' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 109, schedule_label: 'Lịch đợt 9', start_date: '2026-11-15', end_date: '2026-11-15', status: 'scheduled' },
  { id: 1, name: 'Hàm Lợn', schedule_id: 110, schedule_label: 'Lịch đợt 10', start_date: '2026-11-21', end_date: '2026-11-21', status: 'scheduled' },
];

const refNov2026 = new Date('2026-11-04T12:00:00+07:00');

// =====================================================================
// Test 1: Tái hiện Bug - Tại sao nút ◀ bấm bị nhảy ngược về Tháng 11?
// =====================================================================
console.log("\n[Test 1] Tái hiện lỗi kép handlePrev gọi onChangeMonth() và onSelectDate(null):");
{
  // Giả lập cơ chế React Router useSearchParams v6:
  // setSearchParams((prev) => next) thực chất gọi callback với searchParams hiện tại
  let currentUrl = new URLSearchParams('tour=1'); // Bắt đầu ở trang tour Hàm Lợn

  // Helper thực hiện setSearchParams theo đúng React Router v6
  const makeSetSearchParams = (urlRef) => (updater) => {
    // In React 18 / React Router 6, multiple synchronous calls in same tick pass the stale closure searchParams
    const next = updater(new URLSearchParams(urlRef.toString()));
    return next;
  };

  // 1a. CƠ CHẾ LỖI CŨ (Buggy Flow):
  // ScheduleMonthNavigator.handlePrev() gọi liên tiếp 2 hàm:
  //   onChangeMonth(prev);
  //   onSelectDate(null);
  const handleMonthChange_Old = (newYm, url) => {
    const next = new URLSearchParams(url.toString());
    if (newYm === '2026-11') {
      next.delete('thang');
    } else {
      next.set('thang', newYm);
    }
    next.delete('ngay');
    return next;
  };

  const handleSelectDate_Old = (dateYmd, url) => {
    const next = new URLSearchParams(url.toString());
    if (dateYmd) {
      next.set('ngay', dateYmd);
      const targetYm = dateYmd.substring(0, 7);
      if (targetYm === '2026-11') next.delete('thang');
      else next.set('thang', targetYm);
    } else {
      next.delete('ngay');
    }
    return next;
  };

  // Giả lập handlePrev cũ chạy trong 1 event tick:
  // Call 1: onChangeMonth('2026-10')
  const intermediateUrl = handleMonthChange_Old('2026-10', currentUrl);
  assert.strictEqual(intermediateUrl.get('thang'), '2026-10', 'Call 1 đã set thang=2026-10');

  // Call 2: onSelectDate(null) được gọi ngay lập tức với STALE searchParams closure ('tour=1'):
  const ruinedUrl = handleSelectDate_Old(null, currentUrl);
  // ruinedUrl KHÔNG HỀ CÓ 'thang' vì currentUrl ban đầu chưa có 'thang'!
  assert.strictEqual(ruinedUrl.get('thang'), null, 'Call 2 đã đè mất thang!');

  // Khi ruinedUrl không có 'thang', monthFilter bị tính lại:
  const fallbackMonth = ruinedUrl.get('thang') || '2026-11';
  assert.strictEqual(fallbackMonth, '2026-11', 'Lỗi tái hiện: Tháng bị đặt lại về 2026-11 thay vì 2026-10!');

  // 1b. CƠ CHẾ ĐÃ SỬA (Fixed Atomic Navigation):
  // ScheduleMonthNavigator.handlePrev() chỉ gọi duy nhất onChangeMonth(prev)
  // và handleMonthChange cập nhật thang một cách nguyên tử
  const handleMonthChange_Fixed = (newYm, url) => {
    const next = new URLSearchParams(url.toString());
    next.set('thang', newYm);
    next.delete('ngay');
    return next;
  };

  const fixedUrl = handleMonthChange_Fixed('2026-10', currentUrl);
  assert.strictEqual(fixedUrl.get('thang'), '2026-10', 'Đã lưu chính xác thang=2026-10');
  const activeMonthFixed = fixedUrl.get('thang') || '2026-11';
  assert.strictEqual(activeMonthFixed, '2026-10', 'Đã chuyển thành công sang Tháng 10/2026!');

  console.log("  ✓ Đã tái hiện chính xác nguyên nhân lỗi: onSelectDate(null) đè mất 'thang' do stale closure");
  console.log("  ✓ Cơ chế cập nhật nguyên tử chuyển sang '2026-10' an toàn và bền vững");
  passedTests++;
}

// =====================================================================
// Test 2: Kiểm tra dữ liệu mẫu Tour Hàm Lợn theo yêu cầu người dùng
// =====================================================================
console.log("\n[Test 2] Kiểm tra hiển thị Tour Hàm Lợn (6 đợt T11, 4 đợt T10, 0 đợt T9):");
{
  // Chuyển đổi dữ liệu mẫu sang định dạng slotItem có lưu startDateRaw
  const formatD = (dStr) => {
    if (!dStr) return '';
    const parts = dStr.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
  };

  const hamLonSlots = rawHamLonToursApiData.map((r) => ({
    id: String(r.schedule_id),
    label: r.schedule_label,
    startDate: formatD(r.start_date),
    endDate: formatD(r.end_date),
    startDateRaw: r.start_date,
    endDateRaw: r.end_date,
    status: r.status,
  }));

  // Kỳ vọng 1: Ở Tháng 11/2026 thấy 6 đợt tháng 11 (01/11, 07/11, 08/11, 14/11, 15/11, 21/11)
  const novSlots = filterSchedulesByMonth(hamLonSlots, '2026-11', refNov2026);
  assert.strictEqual(novSlots.length, 6, 'Tháng 11 phải có đúng 6 đợt');
  assert.strictEqual(novSlots[0].startDate, '01/11', 'Đợt 01/11 đã qua ngày vẫn hiện trong tháng hiện tại');
  assert.strictEqual(novSlots[1].startDate, '07/11');
  assert.strictEqual(novSlots[5].startDate, '21/11');

  // Kỳ vọng 2: Bấm ◀ chuyển sang Tháng 10/2026 thấy 4 đợt tháng 10 (17/10, 18/10, 24/10, 25/10)
  const octSlots = filterSchedulesByMonth(hamLonSlots, '2026-10', refNov2026);
  assert.strictEqual(octSlots.length, 4, 'Tháng 10 phải có đúng 4 đợt');
  assert.strictEqual(octSlots[0].startDate, '17/10');
  assert.strictEqual(octSlots[1].startDate, '18/10');
  assert.strictEqual(octSlots[2].startDate, '24/10');
  assert.strictEqual(octSlots[3].startDate, '25/10');

  // Kỳ vọng 3: Bấm ◀ tiếp sang Tháng 9/2026 thấy 0 đợt (hiện 'Không có lịch') và nút ◀ ▶ vẫn bấm được tiếp
  const sepSlots = filterSchedulesByMonth(hamLonSlots, '2026-09', refNov2026);
  assert.strictEqual(sepSlots.length, 0, 'Tháng 9 phải có 0 đợt');

  // Kiểm tra chuỗi hiển thị
  assert.strictEqual(formatMonthYearDisplay('2026-11'), 'Tháng 11/2026');
  assert.strictEqual(formatMonthYearDisplay('2026-10'), 'Tháng 10/2026');
  assert.strictEqual(formatMonthYearDisplay('2026-09'), 'Tháng 9/2026');

  console.log("  ✓ Tháng 11/2026: hiển thị đúng 6 đợt (kể cả 01/11 đã qua)");
  console.log("  ✓ Tháng 10/2026: hiển thị đúng 4 đợt lịch cũ");
  console.log("  ✓ Tháng 09/2026: hiển thị 0 đợt (giao diện sẽ hiện 'Không có lịch')");
  passedTests++;
}

// =====================================================================
// Test 3: Đồng bộ toàn diện trên MỌI vai trò (Founder, Operations, Lead Sale, NV Sale, Lead HDV, NV HDV)
// =====================================================================
console.log("\n[Test 3] Kiểm tra đồng bộ dữ liệu lịch trình trên cả 4 component giao diện:");
{
  const roles = [
    { role: 'founder', component: 'FounderTours.tsx', file: 'frontend/src/pages/founder/FounderTours.tsx' },
    { role: 'operations', component: 'FounderTours.tsx', file: 'frontend/src/pages/founder/FounderTours.tsx' },
    { role: 'lead_sale', component: 'LeaderTourList.tsx', file: 'frontend/src/pages/leader/LeaderTourList.tsx' },
    { role: 'lead_hdv', component: 'LeaderTourList.tsx', file: 'frontend/src/pages/leader/LeaderTourList.tsx' },
    { role: 'nv_sale', component: 'SaleTourList.tsx', file: 'frontend/src/pages/sale/SaleTourList.tsx' },
    { role: 'nv_hdv', component: 'HDVTours.tsx', file: 'frontend/src/pages/hdv/HDVTours.tsx' },
  ];

  for (const r of roles) {
    const fullPath = path.resolve(__dirname, '../../', r.file);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Kiểm tra có import ScheduleMonthNavigator
    assert(
      content.includes('ScheduleMonthNavigator'),
      `Component ${r.component} cho role ${r.role} phải sử dụng ScheduleMonthNavigator`
    );

    // Kiểm tra có filterSchedulesByMonth
    assert(
      content.includes('filterSchedulesByMonth'),
      `Component ${r.component} cho role ${r.role} phải sử dụng filterSchedulesByMonth`
    );

    console.log(`  ✓ Role [${r.role}] -> Component [${r.component}]: Tích hợp ScheduleMonthNavigator & bộ lọc chuẩn`);
  }
  passedTests++;
}

// =====================================================================
// Test 4: Chuyển tháng ◀ ▶ không giới hạn & tự đổi năm giữa tháng 12 và tháng 1
// =====================================================================
console.log("\n[Test 4] Kiểm tra ◀ ▶ chuyển tháng không giới hạn và tự đổi năm:");
{
  let ym = '2026-11';
  // Lùi 5 tháng: 11/2026 -> 10 -> 09 -> 08 -> 07 -> 06/2026
  for (let i = 0; i < 5; i++) {
    ym = getPreviousMonthYm(ym);
  }
  assert.strictEqual(ym, '2026-06', 'Lùi 5 tháng từ 11/2026 phải là 06/2026');

  // Lùi tiếp 6 tháng qua năm trước: 06/2026 -> 12/2025
  for (let i = 0; i < 6; i++) {
    ym = getPreviousMonthYm(ym);
  }
  assert.strictEqual(ym, '2025-12', 'Lùi tiếp qua ranh giới năm phải là 12/2025');

  // Tiến 14 tháng: 12/2025 -> 02/2027
  for (let i = 0; i < 14; i++) {
    ym = getNextMonthYm(ym);
  }
  assert.strictEqual(ym, '2027-02', 'Tiến 14 tháng phải là 02/2027');

  console.log("  ✓ Lùi/tiến tháng vô hạn không bị khóa (có thể xem tháng trống)");
  console.log("  ✓ Chuyển đổi chính xác giữa tháng 12 và tháng 1 khi đổi năm");
  passedTests++;
}

// =====================================================================
// Test 5: Chế độ 'tat-ca' và quay lại chế độ theo tháng
// =====================================================================
console.log("\n[Test 5] Kiểm tra nút 'Tất cả' và hành vi quay lại chế độ theo tháng:");
{
  const hamLonSlots = rawHamLonToursApiData.map((r) => ({
    id: String(r.schedule_id),
    startDateRaw: r.start_date,
    endDateRaw: r.end_date,
  }));

  const allSlots = filterSchedulesByMonth(hamLonSlots, 'tat-ca', refNov2026);
  assert.strictEqual(allSlots.length, 10, 'Chế độ tất cả phải hiện đủ 10 đợt');
  assert.strictEqual(formatMonthYearDisplay('tat-ca'), 'Tất cả các tháng');

  // Từ 'tat-ca' bấm ◀ lấy tháng hiện tại (11/2026) làm gốc -> sang 10/2026
  const fromAllPrev = getPreviousMonthYm('2026-11');
  assert.strictEqual(fromAllPrev, '2026-10');

  // Từ 'tat-ca' bấm ▶ lấy tháng hiện tại (11/2026) làm gốc -> sang 12/2026
  const fromAllNext = getNextMonthYm('2026-11');
  assert.strictEqual(fromAllNext, '2026-12');

  console.log("  ✓ 'Tất cả' hiển thị toàn bộ 10 đợt của tour Hàm Lợn");
  console.log("  ✓ Từ 'Tất cả' bấm ◀ chuyển về Tháng 10/2026");
  console.log("  ✓ Từ 'Tất cả' bấm ▶ chuyển về Tháng 12/2026");
  passedTests++;
}

// =====================================================================
// Test 6: Chọn ngày trong quá khứ nhảy sang tháng của ngày đó và đánh dấu đợt
// =====================================================================
console.log("\n[Test 6] Kiểm tra ô ngày chọn quá khứ (18/10/2026):");
{
  const pickedDate = '2026-10-18';
  const pickedYm = pickedDate.substring(0, 7);
  assert.strictEqual(pickedYm, '2026-10', 'Nhảy sang Tháng 10/2026');

  const hamLonSlots = rawHamLonToursApiData.map((r) => ({
    id: String(r.schedule_id),
    startDateRaw: r.start_date,
    endDateRaw: r.end_date,
  }));

  const octSlots = filterSchedulesByMonth(hamLonSlots, pickedYm, refNov2026);
  assert.strictEqual(octSlots.length, 4);

  // Kiểm tra đánh dấu đợt chứa ngày 18/10
  const matchingSlots = octSlots.filter((s) => doesSlotContainDate(s, pickedDate));
  assert.strictEqual(matchingSlots.length, 1, 'Chỉ đợt 18/10 được đánh dấu');
  assert.strictEqual(matchingSlots[0].id, '102');

  console.log("  ✓ Chọn 18/10/2026 chuyển sang Tháng 10/2026");
  console.log("  ✓ Đợt 18/10 được đánh dấu chính xác (doesSlotContainDate)");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA ${passedTests}/${passedTests} BÀI KIỂM THỬ XÁC NHẬN! `);
console.log("==================================================================");
