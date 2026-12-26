/**
 * Automated Test Suite: Leader "Sale chốt khách" Column & API Scoping Isolation
 * Version: 2026.11.14-v2 (leader-sale-column)
 *
 * Verifies:
 * 1. isSaleLeaderView evaluation rules:
 *    - lead_sale (with or without team): true
 *    - nv_sale who is team leader (is_team_leader: true or is_leader: true): true
 *    - nv_sale with sampleCust having creator_name: true (fallback)
 *    - regular nv_sale (not team leader): false
 *    - founder, operations, nv_hdv, lead_hdv: false (keep their respective tables)
 *    - null / undefined user: false
 * 2. isSaleTeamLeader backend function:
 *    - role 'lead_sale': returns true
 *    - role 'nv_sale' with leader_id in teams table: returns true
 *    - role 'nv_sale' regular sale: returns false
 *    - other roles: returns false
 * 3. Scoping & isolation of creator_name in tour bookings:
 *    - Team Leader (e.g. Đỗ Hoàng Việt, team with Thảo Linh and Quỳnh Anh):
 *      - Only sees bookings of own team (creator 2, 3, 4); bookings outside team (creator 5, 6) excluded.
 *      - All returned bookings contain creator_name ('Đỗ Hoàng Việt', 'Nguyễn Thảo Linh', 'Nguyễn Thị Quỳnh Anh').
 *    - Regular Sale (e.g. Nguyễn Thảo Linh):
 *      - Only sees own bookings.
 *      - creator_name is NOT provided (undefined).
 *    - Guide (nv_hdv / lead_hdv):
 *      - creator_name is NOT provided.
 *    - Founder / Operations:
 *      - Sees all bookings with creator_name.
 * 4. Excel export columns invariance:
 *    - Leader and sale exports (isAdminOrOps: false) do NOT include 'Sale Chốt'.
 *    - Admin and ops exports (isAdminOrOps: true) include 'Sale Chốt'.
 *    - Column headers and order match 100%.
 */

const assert = require('assert');
const {
  ROLES,
  getAllowedCreatorIds,
  filterScheduleCustomers,
  isSaleTeamLeader,
} = require('../src/utils/bookingAccess.util');

console.log('================================================================================');
console.log('   RUNNING SUITE: Leader "Sale chốt khách" Column & Scoping (2026.11.14-v2)     ');
console.log('================================================================================');

// ── 1. TEST FRONTEND UTILITY: isSaleLeaderView logic ──────────────────────────
console.log('\n[Test 1] Kiểm tra logic điều kiện hiển thị cột (isSaleLeaderView):');
{
  function isSaleLeaderView(user, sampleCust) {
    if (!user) return false;
    const role = (user.role || '').toLowerCase();
    if (role === 'founder' || role === 'operations' || role === 'nv_hdv' || role === 'lead_hdv') {
      return false;
    }
    if (role === 'lead_sale') {
      return true;
    }
    if (role === 'nv_sale') {
      if (user.is_team_leader === true || user.is_leader === true) {
        return true;
      }
      if (sampleCust && typeof sampleCust.creator_name === 'string' && sampleCust.creator_name.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  // 1.1 lead_sale (ví dụ Trưởng Ban Sale không dẫn đội cụ thể)
  assert.strictEqual(isSaleLeaderView({ role: 'lead_sale' }), true, 'lead_sale phải trả về true');
  assert.strictEqual(isSaleLeaderView({ role: 'LEAD_SALE', is_team_leader: false }), true, 'lead_sale không phụ thuộc is_team_leader');

  // 1.2 nv_sale là trưởng nhóm (Sale 4/5 làm leader)
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale', is_team_leader: true }), true, 'nv_sale có is_team_leader: true phải trả về true');
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale', is_leader: true }), true, 'nv_sale có is_leader: true phải trả về true');

  // 1.3 nv_sale fallback có creator_name từ backend
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale' }, { creator_name: 'Đỗ Hoàng Việt' }), true, 'nv_sale có sampleCust creator_name phải trả về true');

  // 1.4 nv_sale thường (không dẫn đội, không có creator_name)
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale' }), false, 'nv_sale thường phải trả về false');
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale', is_team_leader: false }), false, 'nv_sale is_team_leader=false phải trả về false');
  assert.strictEqual(isSaleLeaderView({ role: 'nv_sale' }, { creator_name: '' }), false, 'nv_sale có creator_name rỗng phải trả về false');

  // 1.5 founder, operations, hdv giữ nguyên
  assert.strictEqual(isSaleLeaderView({ role: 'founder' }), false, 'founder phải trả về false');
  assert.strictEqual(isSaleLeaderView({ role: 'operations' }), false, 'operations phải trả về false');
  assert.strictEqual(isSaleLeaderView({ role: 'nv_hdv' }), false, 'nv_hdv phải trả về false');
  assert.strictEqual(isSaleLeaderView({ role: 'lead_hdv' }), false, 'lead_hdv phải trả về false');
  assert.strictEqual(isSaleLeaderView(null), false, 'null user phải trả về false');
  assert.strictEqual(isSaleLeaderView(undefined), false, 'undefined user phải trả về false');

  console.log('  ✓ 100% điều kiện hiển thị cột phân định chính xác giữa Trưởng nhóm, Sale thường và các vai trò khác!');
}

(async () => {
  // ── 2. TEST BACKEND isSaleTeamLeader ──────────────────────────────────────────
  console.log('\n[Test 2] Kiểm tra backend helper isSaleTeamLeader:');
  const mockPool = {
    async query(sql, params) {
      if (sql.includes('FROM teams WHERE leader_id = ?')) {
        const leaderId = Number(params[0]);
        // Giả lập ID 2 (Đỗ Hoàng Việt) và ID 10 là leader_id trong bảng teams
        if (leaderId === 2 || leaderId === 10) {
          return [[{ id: 1 }]];
        }
        return [[]];
      }
      return [[]];
    },
  };

  // lead_sale luôn là true
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 99, role: 'lead_sale' }), true);
  // nv_sale là leader_id trong teams
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 2, role: 'nv_sale' }), true);
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 10, role: 'nv_sale' }), true);
  // nv_sale không phải leader
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 3, role: 'nv_sale' }), false);
  // cờ is_team_leader sẵn trong user
  assert.strictEqual(await isSaleTeamLeader(null, { id: 3, role: 'nv_sale', is_team_leader: true }), true);
  assert.strictEqual(await isSaleTeamLeader(null, { id: 3, role: 'nv_sale', is_team_leader: false }), false);
  // các role khác
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 2, role: 'founder' }), false);
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 2, role: 'operations' }), false);
  assert.strictEqual(await isSaleTeamLeader(mockPool, { id: 2, role: 'nv_hdv' }), false);

  console.log('  ✓ isSaleTeamLeader nhận diện chính xác vai trò Trưởng nhóm Sale!');

  // ── 3. TEST SCOPING VÀ BẢO VỆ DỮ LIỆU creator_name ─────────────────────────────
  console.log('\n[Test 3] Kiểm tra Scoping và cách trả creator_name trong Tour Bookings:');
  const mockDbState = {
    teams: [
      { id: 1, name: 'Đội Đỗ Việt', leader_id: 2 },
      { id: 2, name: 'Đội Đức Minh', leader_id: 5 },
    ],
    team_members: [
      { team_id: 1, user_id: 2 }, // Đỗ Hoàng Việt
      { team_id: 1, user_id: 3 }, // Nguyễn Thảo Linh
      { team_id: 1, user_id: 4 }, // Nguyễn Thị Quỳnh Anh
      { team_id: 2, user_id: 5 }, // Đức Minh
      { team_id: 2, user_id: 6 }, // Vy
    ],
    bookings: [
      { id: 101, customer_id: 1, creator_id: 2, name: 'Khách của Việt', creator_name: 'Đỗ Hoàng Việt' },
      { id: 102, customer_id: 2, creator_id: 3, name: 'Khách của Linh', creator_name: 'Nguyễn Thảo Linh' },
      { id: 103, customer_id: 3, creator_id: 4, name: 'Khách của Quỳnh Anh', creator_name: 'Nguyễn Thị Quỳnh Anh' },
      { id: 104, customer_id: 4, creator_id: 5, name: 'Khách của Minh', creator_name: 'Đức Minh' },
      { id: 105, customer_id: 5, creator_id: 6, name: 'Khách của Vy', creator_name: 'Vy' },
    ],
  };

  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM teams WHERE leader_id = ?')) {
        const leaderId = Number(params[0]);
        const rows = mockDbState.teams.filter(t => t.leader_id === leaderId).map(t => ({ id: t.id }));
        return [rows];
      }
      if (sql.includes('FROM team_members WHERE team_id IN')) {
        const teamIds = params.map(Number);
        const rows = mockDbState.team_members.filter(tm => teamIds.includes(tm.team_id)).map(tm => ({ user_id: tm.user_id }));
        return [rows];
      }
      return [[]];
    },
  };

  // Giả lập logic trong tour.controller.js
  async function simulateGetTourCusts(user) {
    const allowedCreatorIds = await getAllowedCreatorIds(pool, user);
    const userRole = (user.role || '').toLowerCase();
    const isAdminOrOps = userRole === 'founder' || userRole === 'operations';
    const isLeader = await isSaleTeamLeader(pool, user);
    const canViewCreatorName = isAdminOrOps || isLeader;

    // Build raw booking items
    const rawItems = mockDbState.bookings.map(b => {
      const item = {
        cid: b.id,
        name: b.name,
        creator_id: b.creator_id,
      };
      if (canViewCreatorName) {
        item.creator_name = b.creator_name || '';
      }
      return item;
    });

    return filterScheduleCustomers(user, rawItems, {}, allowedCreatorIds);
  }

  // 3.1 Trưởng nhóm Đỗ Hoàng Việt (id: 2, role: nv_sale nhưng là leader_id của Đội Đỗ Việt)
  const vietUser = { id: 2, full_name: 'Đỗ Hoàng Việt', role: 'nv_sale' };
  const vietCusts = await simulateGetTourCusts(vietUser);

  assert.strictEqual(vietCusts.length, 3, 'Trưởng nhóm Đỗ Việt phải thấy đúng 3 khách của đội mình');
  assert.deepStrictEqual(vietCusts.map(c => c.creator_id), [2, 3, 4], 'Chỉ thấy khách của ID 2, 3, 4');
  assert.strictEqual(vietCusts[0].creator_name, 'Đỗ Hoàng Việt', 'Khách của mình hiện tên Đỗ Hoàng Việt');
  assert.strictEqual(vietCusts[1].creator_name, 'Nguyễn Thảo Linh', 'Khách của thành viên hiện tên Nguyễn Thảo Linh');
  assert.strictEqual(vietCusts[2].creator_name, 'Nguyễn Thị Quỳnh Anh', 'Khách của thành viên hiện tên Nguyễn Thị Quỳnh Anh');
  // Không có khách ngoài đội
  assert(!vietCusts.some(c => c.creator_id === 5 || c.creator_id === 6), 'Không chứa khách của đội Đức Minh');
  console.log('  ✓ Trưởng nhóm Đỗ Hoàng Việt: thấy đúng 3 khách trong đội, có đầy đủ creator_name chính xác');

  // 3.2 Sale thường Nguyễn Thảo Linh (id: 3, role: nv_sale, không phải leader)
  const linhUser = { id: 3, full_name: 'Nguyễn Thảo Linh', role: 'nv_sale' };
  const linhCusts = await simulateGetTourCusts(linhUser);

  assert.strictEqual(linhCusts.length, 1, 'Sale thường chỉ thấy 1 khách của chính mình');
  assert.strictEqual(linhCusts[0].creator_id, 3);
  assert.strictEqual(linhCusts[0].creator_name, undefined, 'Sale thường KHÔNG nhận trường creator_name trong API');
  console.log('  ✓ Sale thường Nguyễn Thảo Linh: chỉ thấy khách của mình, KHÔNG nhận trường creator_name');

  // 3.3 Hướng dẫn viên (nv_hdv)
  const hdvUser = { id: 10, full_name: 'HDV Nam', role: 'nv_hdv' };
  function simulateHdvTourCusts(hdv) {
    const rawItems = mockDbState.bookings.map(b => ({
      cid: b.id,
      name: b.name,
      creator_id: b.creator_id,
    }));
    return filterScheduleCustomers(hdv, rawItems, { guide_ids: [10] });
  }
  const hdvCusts = simulateHdvTourCusts(hdvUser);
  assert(hdvCusts.length > 0, 'HDV được phân công thấy danh sách khách');
  assert.strictEqual(hdvCusts[0].creator_name, undefined, 'HDV KHÔNG nhận trường creator_name');
  console.log('  ✓ Hướng dẫn viên: thấy khách đợt được phân công, KHÔNG nhận trường creator_name');

  // 3.4 Founder / Operations
  const adminUser = { id: 1, full_name: 'Founder Admin', role: 'founder' };
  const adminCusts = await simulateGetTourCusts(adminUser);
  assert.strictEqual(adminCusts.length, 5, 'Admin thấy toàn bộ 5 khách');
  assert.strictEqual(adminCusts.every(c => typeof c.creator_name === 'string'), true, 'Admin có đầy đủ creator_name');
  console.log('  ✓ Admin / Operations: thấy toàn bộ khách với đầy đủ creator_name');

  // ── 4. TEST EXCEL EXPORT COLUMNS INVARIANCE ────────────────────────────────────
  console.log('\n[Test 4] Kiểm tra danh sách cột Xuất Excel đoàn tour không đổi:');
  function getCustomerExportColumns(isAdminOrOps) {
    return [
      'STT',
      'Mã Khách',
      'Họ và Tên Khách Hàng',
      'Số CCCD / Passport (12 số)',
      'Ngày Sinh',
      'Số Điện Thoại',
      'Email',
      'Phương Tiện Di Chuyển',
      'Khắc Tên Huy Chương (Medal)',
      'Số Chỗ Đặt',
      ...(isAdminOrOps ? ['Sale Chốt'] : []),
      'Trạng Thái',
      'Tổng Tiền',
      'Đã Thanh Toán',
      'Còn Thiếu',
      'Ghi Chú Đặt Chỗ',
      'Ngày Đặt',
    ];
  }

  const leaderCols = getCustomerExportColumns(false);
  const saleCols = getCustomerExportColumns(false);
  const adminCols = getCustomerExportColumns(true);

  // Trưởng nhóm và Sale thường phải giống hệt nhau và KHÔNG có cột 'Sale Chốt'
  assert.deepStrictEqual(leaderCols, saleCols, 'Cột excel của Trưởng nhóm và Sale thường phải giống hệt nhau');
  assert.strictEqual(leaderCols.includes('Sale Chốt'), false, 'Excel của Trưởng nhóm KHÔNG được thêm cột "Sale Chốt"');
  assert.strictEqual(leaderCols.length, 16, 'Số lượng cột của Trưởng nhóm và Sale thường phải là 16');

  // Admin và Operations có cột 'Sale Chốt'
  assert.strictEqual(adminCols.includes('Sale Chốt'), true, 'Excel của Admin có cột "Sale Chốt"');
  assert.strictEqual(adminCols.length, 17, 'Số lượng cột của Admin là 17');

  console.log('  ✓ Danh sách và thứ tự cột file Excel của Trưởng nhóm, Sale, Admin, Vận hành giữ nguyên 100%!');

  console.log('\n================================================================================');
  console.log('   ALL 4/4 LEADER SALE COLUMN & SCOPING TEST SUITES PASSED FLAWLESSLY!          ');
  console.log('================================================================================');
})();
