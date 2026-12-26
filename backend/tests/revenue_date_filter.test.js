const assert = require('assert');
const {
  extractVietnamDateOnly,
  formatToVietnameseDate,
  formatVietnameseGroupHeader,
  isTourOnDate,
  sortToursByDateAndName,
  groupToursByDate,
  splitAndGroupRevenueTours,
} = require('../src/utils/dateFilter.util');

console.log("==================================================================");
console.log("      TOUR OS - AUTOMATED REVENUE DATE FILTER & GROUPING TESTS    ");
console.log("==================================================================");

let passedTests = 0;

// Test 1: Date string extraction and Vietnam timezone handling
console.log("\n[Test 1] Kiểm tra trích xuất ngày theo chuẩn Asia/Ho_Chi_Minh:");
{
  assert.strictEqual(extractVietnamDateOnly('2026-10-21'), '2026-10-21');
  assert.strictEqual(extractVietnamDateOnly('2026-10-21 00:00:00'), '2026-10-21');
  assert.strictEqual(extractVietnamDateOnly('21/10/2026'), '2026-10-21');
  assert.strictEqual(extractVietnamDateOnly(''), '');
  assert.strictEqual(extractVietnamDateOnly(null), '');

  // UTC evening date representing next morning in Vietnam (GMT+7)
  // e.g. 2026-10-20T17:30:00.000Z is 2026-10-21 00:30 in Vietnam (GMT+7)
  const dUtcEvening = new Date('2026-10-20T17:30:00.000Z');
  assert.strictEqual(extractVietnamDateOnly(dUtcEvening), '2026-10-21');
  console.log("  ✓ Trích xuất ngày chính xác theo múi giờ Việt Nam, không bị lệch ngày do UTC");
  passedTests++;
}

// Test 2: Formatting to Vietnamese date (dd/mm/yyyy)
console.log("\n[Test 2] Kiểm tra định dạng ngày tiếng Việt (dd/mm/yyyy):");
{
  assert.strictEqual(formatToVietnameseDate('2026-10-21'), '21/10/2026');
  assert.strictEqual(formatToVietnameseDate('2026-05-09'), '09/05/2026');
  console.log("  ✓ Định dạng ngày dd/mm/yyyy hiển thị đúng");
  passedTests++;
}

// Test 3: Vietnamese group header with weekday name
console.log("\n[Test 3] Kiểm tra tiêu đề nhóm theo ngày (Thứ, ngày/tháng/năm · n tour):");
{
  // 2026-10-21 is Wednesday (Thứ Tư)
  const headerWed = formatVietnameseGroupHeader('2026-10-21', 4);
  assert.strictEqual(headerWed, 'Thứ Tư, 21/10/2026 · 4 tour');

  // 2026-10-20 is Tuesday (Thứ Ba)
  const headerTue = formatVietnameseGroupHeader('2026-10-20', 2);
  assert.strictEqual(headerTue, 'Thứ Ba, 20/10/2026 · 2 tour');

  // 2026-10-18 is Sunday (Chủ Nhật)
  const headerSun = formatVietnameseGroupHeader('2026-10-18', 1);
  assert.strictEqual(headerSun, 'Chủ Nhật, 18/10/2026 · 1 tour');

  console.log("  ✓ Tiêu đề nhóm hiển thị đúng thứ tiếng Việt và số lượng tour");
  passedTests++;
}

// Test 4: Sorting chronologically (earliest first) and alphabetically by tour name
console.log("\n[Test 4] Sắp xếp theo ngày sớm đến muộn, cùng ngày xếp tên theo alphabet:");
{
  const testTours = [
    { name: 'Tà Xùa Mây Trắng', start_date: '2026-10-25' },
    { name: 'Phu Sa Phìn Khám Phá', start_date: '2026-10-14' },
    { name: 'Bạch Mộc Lương Tử', start_date: '2026-10-21' },
    { name: 'Fansipan Hùng Vĩ', start_date: '2026-10-21' },
    { name: 'Lảo Thẩn Đón Bình Minh', start_date: '2026-10-21' },
    { name: 'Chư Yang Sin', start_date: '2026-10-15' },
  ];

  const sorted = sortToursByDateAndName(testTours);
  assert.strictEqual(sorted[0].name, 'Phu Sa Phìn Khám Phá'); // 14/10
  assert.strictEqual(sorted[1].name, 'Chư Yang Sin');          // 15/10
  assert.strictEqual(sorted[2].name, 'Bạch Mộc Lương Tử');     // 21/10 (B)
  assert.strictEqual(sorted[3].name, 'Fansipan Hùng Vĩ');      // 21/10 (F)
  assert.strictEqual(sorted[4].name, 'Lảo Thẩn Đón Bình Minh');// 21/10 (L)
  assert.strictEqual(sorted[5].name, 'Tà Xùa Mây Trắng');      // 25/10

  console.log("  ✓ Sắp xếp chuẩn xác theo mốc thời gian và thứ tự bảng chữ cái");
  passedTests++;
}

// Test 5: Distinction between uncosted and costed tours (including auto sale commission)
console.log("\n[Test 5] Phân biệt tour chưa nhập chi phí và đã nhập chi phí (Hoa hồng sale không tính là đã nhập):");
{
  const toursList = [
    // Tour Phu Sa Phin has 339k auto sale commission, but NO saved manual costs -> UNCOSTED
    {
      id: 1,
      name: 'Phu Sa Phìn 14/10',
      start_date: '2026-10-14',
      cost_sale: 339000,
      cost_food: 0,
      cost_equipment: 0,
      cost: 339000,
      costs_saved: false,
    },
    // Tour Ta Xua has saved costs -> COSTED
    {
      id: 2,
      name: 'Tà Xùa 10/10',
      start_date: '2026-10-10',
      cost_sale: 500000,
      cost_food: 1200000,
      cost_equipment: 300000,
      cost: 2000000,
      costs_saved: true,
      costs_saved_at: '2026-10-12 10:00:00',
    },
    // Tour Fansipan upcoming -> UNCOSTED
    {
      id: 3,
      name: 'Fansipan 21/10',
      start_date: '2026-10-21',
      cost_sale: 0,
      costs_saved: false,
    },
    // Tour Bach Moc done & saved -> COSTED
    {
      id: 4,
      name: 'Bạch Mộc 15/10',
      start_date: '2026-10-15',
      cost_food: 800000,
      costs_saved: true,
      costs_saved_at: '2026-10-16 14:00:00',
    },
  ];

  const result = splitAndGroupRevenueTours(toursList, null);
  assert.strictEqual(result.uncostedCount, 2);
  assert.strictEqual(result.costedCount, 2);

  // Uncosted tours must be Phu Sa Phin (14/10) and Fansipan (21/10)
  assert.strictEqual(result.uncostedTours[0].name, 'Phu Sa Phìn 14/10');
  assert.strictEqual(result.uncostedTours[1].name, 'Fansipan 21/10');

  // Costed tours must be Ta Xua (10/10) and Bach Moc (15/10)
  assert.strictEqual(result.costedTours[0].name, 'Tà Xùa 10/10');
  assert.strictEqual(result.costedTours[1].name, 'Bạch Mộc 15/10');

  console.log("  ✓ Tour chỉ có hoa hồng sale tự tính (Phu Sa Phìn) nằm ở phần CHƯA nhập chi phí");
  console.log("  ✓ Phân nhóm đúng 2 phần: Chưa nhập chi phí ở trên, Đã nhập chi phí ở dưới");
  passedTests++;
}

// Test 6: Filtering by Departure Date
console.log("\n[Test 6] Lọc theo ngày khởi hành cụ thể:");
{
  const toursList = [
    { id: 1, name: 'Tour A', start_date: '2026-10-21', costs_saved: false },
    { id: 2, name: 'Tour B', start_date: '2026-10-21', costs_saved: true },
    { id: 3, name: 'Tour C', start_date: '2026-10-22', costs_saved: false },
  ];

  // Filter 2026-10-21
  const filter21 = splitAndGroupRevenueTours(toursList, '2026-10-21');
  assert.strictEqual(filter21.totalCount, 2);
  assert.strictEqual(filter21.uncostedCount, 1);
  assert.strictEqual(filter21.costedCount, 1);
  assert.strictEqual(filter21.uncostedGroups[0].dateKey, '2026-10-21');

  // Filter non-existent date 2026-10-30
  const filterEmpty = splitAndGroupRevenueTours(toursList, '2026-10-30');
  assert.strictEqual(filterEmpty.totalCount, 0);
  assert.strictEqual(filterEmpty.uncostedCount, 0);
  assert.strictEqual(filterEmpty.costedCount, 0);
  assert.strictEqual(filterEmpty.uncostedGroups.length, 0);
  assert.strictEqual(filterEmpty.costedGroups.length, 0);

  console.log("  ✓ Lọc đúng các tour trong ngày chọn, trả về 0 tour khi ngày không có tour nào");
  passedTests++;
}

// Test 7: Live transition when saving costs
console.log("\n[Test 7] Chuyển đổi trạng thái ngay lập tức khi người dùng lưu chi phí thực tế:");
{
  const tour = { id: 5, name: 'Lảo Thẩn 20/10', start_date: '2026-10-20', costs_saved: false };
  const beforeSave = splitAndGroupRevenueTours([tour], null);
  assert.strictEqual(beforeSave.uncostedCount, 1);
  assert.strictEqual(beforeSave.costedCount, 0);

  // User clicks "Lưu Chi Phí Thực Tế"
  const tourAfterSave = { ...tour, costs_saved: true, costs_saved_at: new Date().toISOString() };
  const afterSave = splitAndGroupRevenueTours([tourAfterSave], null);
  assert.strictEqual(afterSave.uncostedCount, 0);
  assert.strictEqual(afterSave.costedCount, 1);
  assert.strictEqual(afterSave.costedGroups[0].tours[0].name, 'Lảo Thẩn 20/10');

  console.log("  ✓ Tour chuyển ngay lập tức từ nhóm 'Chưa nhập chi phí' xuống nhóm 'Đã nhập chi phí'");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA TẤT CẢ ${passedTests}/${passedTests} BÀI KIỂM TRA ĐỒNG BỘ!`);
console.log("==================================================================");
