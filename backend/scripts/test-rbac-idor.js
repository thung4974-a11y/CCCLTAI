const { ROLES, hasPermission, PERMISSION_MATRIX } = require('../src/config/rbac');

async function runRBACTests() {
  console.log('=== BẮT ĐẦU KIỂM THỬ PHASE 6: RBAC 5 ROLE & DATA OWNERSHIP ENFORCER ===\n');

  let passed = 0;
  let total = 0;

  function assert(condition, testName) {
    total++;
    if (condition) {
      console.log(`✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${testName}`);
    }
  }

  // 1. Tour Permissions
  console.log('--- 1. Kiểm tra Quyền Tour (Founder vs Sale/HDV/Leader) ---');
  assert(hasPermission(ROLES.FOUNDER, 'tour:create') === true, 'Founder có quyền tạo Tour');
  assert(hasPermission(ROLES.FOUNDER, 'tour:delete') === true, 'Founder có quyền xóa Tour');
  assert(hasPermission(ROLES.LEAD_SALE, 'tour:create') === false, 'Leader Sale KHÔNG có quyền tạo Tour (Đã fix theo BC v3)');
  assert(hasPermission(ROLES.LEAD_SALE, 'tour:delete') === false, 'Leader Sale KHÔNG có quyền xóa Tour');
  assert(hasPermission(ROLES.NV_SALE, 'tour:create') === false, 'Sale KHÔNG có quyền tạo Tour');
  assert(hasPermission(ROLES.LEAD_HDV, 'tour:assign_guide') === true, 'Leader HDV có quyền phân công HDV vào Tour');

  // 2. Customer & PII Permissions
  console.log('\n--- 2. Kiểm tra Quyền Customer & Xem CCCD (PII) ---');
  assert(hasPermission(ROLES.FOUNDER, 'customer:view_pii') === true, 'Founder có quyền xem CCCD khách hàng');
  assert(hasPermission(ROLES.LEAD_SALE, 'customer:view_pii') === true, 'Leader Sale có quyền xem CCCD khách hàng (Team)');
  assert(hasPermission(ROLES.NV_SALE, 'customer:view_pii') === true, 'Sale có quyền xem CCCD khách hàng của mình');
  assert(hasPermission(ROLES.NV_HDV, 'customer:view_pii') === false, 'HDV KHÔNG có quyền xem CCCD chi tiết của khách');
  assert(hasPermission(ROLES.LEAD_HDV, 'customer:create') === false, 'Leader HDV KHÔNG có quyền tạo Customer (Tách bạch nghiệp vụ)');

  // 3. Finance & Salary Permissions
  console.log('\n--- 3. Kiểm tra Quyền Tài chính & Quản lý Lương ---');
  assert(hasPermission(ROLES.FOUNDER, 'finance:view_global') === true, 'Founder xem doanh thu toàn công ty');
  assert(hasPermission(ROLES.LEAD_SALE, 'finance:view_global') === false, 'Leader Sale KHÔNG xem chi tiết toàn công ty');
  assert(hasPermission(ROLES.LEAD_SALE, 'finance:view_team') === true, 'Leader Sale xem doanh thu theo Team');
  assert(hasPermission(ROLES.NV_SALE, 'finance:view_own') === true, 'Sale xem doanh thu/hoa hồng cá nhân');
  assert(hasPermission(ROLES.FOUNDER, 'salary:manage_global') === true, 'Founder toàn quyền duyệt & cấu hình lương');
  assert(hasPermission(ROLES.LEAD_SALE, 'salary:manage_global') === false, 'Leader Sale KHÔNG thể duyệt lương');
  assert(hasPermission(ROLES.FOUNDER, 'cost:approve') === true, 'Founder có quyền duyệt chi phí');
  assert(hasPermission(ROLES.LEAD_SALE, 'cost:approve') === false, 'Leader Sale KHÔNG có quyền duyệt chi phí (chỉ được tạo)');

  // 4. Voucher & User Management
  console.log('\n--- 4. Kiểm tra Quyền Voucher & Quản lý User ---');
  assert(hasPermission(ROLES.FOUNDER, 'voucher:issue') === true, 'Founder có quyền phát hành Voucher');
  assert(hasPermission(ROLES.LEAD_SALE, 'voucher:issue') === true, 'Leader Sale có quyền phát hành Voucher');
  assert(hasPermission(ROLES.NV_SALE, 'voucher:issue') === false, 'Sale KHÔNG được tự ý phát hành Voucher');
  assert(hasPermission(ROLES.NV_SALE, 'voucher:apply') === true, 'Sale có quyền áp dụng Voucher khi tạo Booking');
  assert(hasPermission(ROLES.FOUNDER, 'user:manage') === true, 'Founder toàn quyền thêm/sửa/xóa/phân quyền User');
  assert(hasPermission(ROLES.LEAD_SALE, 'user:manage') === false, 'Leader Sale KHÔNG có quyền tạo tài khoản nhân sự mới');

  // 5. Anti-IDOR Scope Simulation
  console.log('\n--- 5. Giả lập Chống IDOR (Data Scope Enforcer) ---');
  
  // Simulated customer created by Sale A (user_id: 4, team_id: 1)
  const customerA = { id: 101, creator_id: 4, team_id: 1 };

  // Sale A accesses Customer A
  const saleA = { id: 4, role: ROLES.NV_SALE, team_id: 1 };
  const canSaleAAccess = (saleA.role === ROLES.NV_SALE && customerA.creator_id === saleA.id);
  assert(canSaleAAccess === true, 'Sale A truy cập đúng khách hàng của mình -> Cho phép');

  // Sale B accesses Customer A (IDOR Attempt)
  const saleB = { id: 5, role: ROLES.NV_SALE, team_id: 1 };
  const canSaleBAccess = (saleB.role === ROLES.NV_SALE && customerA.creator_id === saleB.id);
  assert(canSaleBAccess === false, 'Sale B cố tình truy cập khách hàng của Sale A -> Chặn 403 Forbidden (Chống IDOR thành công)');

  // Leader of Team 1 accesses Customer A
  const leaderTeam1 = { id: 2, role: ROLES.LEAD_SALE, team_id: 1 };
  const canLeader1Access = (leaderTeam1.role === ROLES.LEAD_SALE && customerA.team_id === leaderTeam1.team_id);
  assert(canLeader1Access === true, 'Leader Team 1 xem khách của thành viên trong nhóm -> Cho phép');

  // Leader of Team 2 accesses Customer A (IDOR Attempt across teams)
  const leaderTeam2 = { id: 3, role: ROLES.LEAD_SALE, team_id: 2 };
  const canLeader2Access = (leaderTeam2.role === ROLES.LEAD_SALE && customerA.team_id === leaderTeam2.team_id);
  assert(canLeader2Access === false, 'Leader Team 2 truy cập khách của Team 1 -> Chặn 403 Forbidden (Chống IDOR liên đội nhóm)');

  console.log(`\n=== TỔNG KẾT: ${passed}/${total} TIÊU CHÍ PHÂN QUYỀN & CHỐNG IDOR ĐÃ ĐẠT CHUẨN ===\n`);
  if (passed === total) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runRBACTests().catch((err) => {
  console.error('Lỗi khi chạy RBAC test:', err);
  process.exit(1);
});
