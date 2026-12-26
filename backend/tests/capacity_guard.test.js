const assert = require('assert');
const { validateCapacity, validateEditCapacity } = require('../src/utils/scheduleFilter.util');

console.log('==================================================================');
console.log('   TOUR OS - CAPACITY GUARD & OVERBOOKING PREVENTION TESTS       ');
console.log('==================================================================\n');

// Test 1: validateCapacity unit test
console.log('[Test 1] validateCapacity logic tests:');

// 1.1: Sức chứa tối đa 10, hiện tại 10 -> Không cho thêm khách mới
const fullCheck = validateCapacity({ maxPax: 10, currentPax: 10, seatsToAdd: 1 });
assert.strictEqual(fullCheck.allowed, false, 'Phải chặn khi tour đã đủ 10/10 chỗ');
assert.strictEqual(
  fullCheck.message,
  'Tour đã đủ số lượng khách, không thể thêm khách mới!',
  'Thông báo khi đầy phải đúng chuẩn'
);
assert.strictEqual(fullCheck.remainingSpots, 0);
console.log('  ✓ Đầy chỗ (10/10): Chặn và báo "Tour đã đủ số lượng khách, không thể thêm khách mới!"');

// 1.2: Đã vượt sức chứa từ trước (11/10) -> Chặn tuyệt đối
const overCheck = validateCapacity({ maxPax: 10, currentPax: 11, seatsToAdd: 1 });
assert.strictEqual(overCheck.allowed, false, 'Phải chặn khi tour 11/10 chỗ');
assert.strictEqual(
  overCheck.message,
  'Tour đã đủ số lượng khách, không thể thêm khách mới!'
);
console.log('  ✓ Đã quá tải từ trước (11/10): Chặn và báo "Tour đã đủ số lượng khách, không thể thêm khách mới!"');

// 1.3: Sức chứa tối đa 10, hiện tại 9, thêm 2 -> Báo chỉ còn 1 chỗ trống
const exceedCheck = validateCapacity({ maxPax: 10, currentPax: 9, seatsToAdd: 2 });
assert.strictEqual(exceedCheck.allowed, false, 'Phải chặn khi thêm 2 vào tour còn 1 chỗ');
assert.strictEqual(exceedCheck.remainingSpots, 1);
assert.strictEqual(
  exceedCheck.message,
  'Tour chỉ còn 1 chỗ trống, vui lòng điều chỉnh số lượng khách!',
  'Thông báo khi vượt số chỗ trống còn lại phải đúng chuẩn'
);
console.log('  ✓ Vượt số chỗ còn lại (9/10, thêm 2): Chặn và báo "Tour chỉ còn 1 chỗ trống, vui lòng điều chỉnh số lượng khách!"');

// 1.4: Sức chứa 10, hiện tại 8, thêm 2 -> Cho phép (vừa đủ 10)
const fitCheck = validateCapacity({ maxPax: 10, currentPax: 8, seatsToAdd: 2 });
assert.strictEqual(fitCheck.allowed, true, 'Cho phép thêm 2 vào tour có 8/10');
assert.strictEqual(fitCheck.remainingSpots, 0);
console.log('  ✓ Đủ chỗ (8/10, thêm 2): Cho phép thêm bình thường');

// 1.5: Sức chứa 10, hiện tại 5, thêm 3 -> Cho phép (còn 2 chỗ)
const partialCheck = validateCapacity({ maxPax: 10, currentPax: 5, seatsToAdd: 3 });
assert.strictEqual(partialCheck.allowed, true);
assert.strictEqual(partialCheck.remainingSpots, 2);
console.log('  ✓ Còn dư chỗ (5/10, thêm 3): Cho phép thêm bình thường, còn 2 chỗ');

// Test 2: validateEditCapacity unit test (Chỉnh sửa số lượng khách)
console.log('\n[Test 2] validateEditCapacity logic tests:');

// 2.1: Giảm số lượng khách (3 -> 1) -> Luôn cho phép
const reduceCheck = validateEditCapacity({
  maxPax: 10,
  currentPaxTotal: 9,
  oldSeats: 3,
  newSeats: 1,
});
assert.strictEqual(reduceCheck.allowed, true, 'Giảm khách luôn được cho phép');
console.log('  ✓ Giảm số lượng khách (3 -> 1): Cho phép');

// 2.2: Tăng số lượng khách khi tour đã đầy (10/10) -> Báo "Tour đã đủ số lượng khách, không thể thêm khách mới!"
const editWhenFullCheck = validateEditCapacity({
  maxPax: 10,
  currentPaxTotal: 10,
  oldSeats: 2,
  newSeats: 3,
});
assert.strictEqual(editWhenFullCheck.allowed, false);
assert.strictEqual(
  editWhenFullCheck.message,
  'Tour đã đủ số lượng khách, không thể thêm khách mới!'
);
console.log('  ✓ Sửa tăng khách khi tour đã 10/10: Chặn và báo "Tour đã đủ số lượng khách, không thể thêm khách mới!"');

// 2.3: Tăng số lượng khách vượt quá số chỗ còn lại (max 10, hiện tại 9, booking cũ 2, muốn đổi thành 4 => tăng 2 khi chỉ còn 1)
const editExceedCheck = validateEditCapacity({
  maxPax: 10,
  currentPaxTotal: 9,
  oldSeats: 2,
  newSeats: 4,
});
assert.strictEqual(editExceedCheck.allowed, false);
assert.strictEqual(
  editExceedCheck.message,
  'Tour chỉ còn 1 chỗ trống, vui lòng điều chỉnh số lượng khách!'
);
console.log('  ✓ Sửa tăng khách vượt chỗ còn lại (9/10, sửa 2 -> 4): Chặn và báo "Tour chỉ còn 1 chỗ trống, vui lòng điều chỉnh số lượng khách!"');

// 2.4: Tăng số lượng khách vừa khít (max 10, hiện tại 9, booking cũ 2, đổi thành 3 => tăng 1 khi còn 1 chỗ)
const editFitCheck = validateEditCapacity({
  maxPax: 10,
  currentPaxTotal: 9,
  oldSeats: 2,
  newSeats: 3,
});
assert.strictEqual(editFitCheck.allowed, true);
console.log('  ✓ Sửa tăng khách vừa khớp sức chứa (9/10, sửa 2 -> 3): Cho phép');

console.log('\n==================================================================');
console.log('   ALL CAPACITY GUARD UNIT TESTS PASSED FLAWLESSLY!            ');
console.log('==================================================================\n');
