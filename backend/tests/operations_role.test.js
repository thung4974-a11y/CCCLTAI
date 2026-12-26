const assert = require('assert');
const { ROLES, hasPermission } = require('../src/config/rbac');
const { can, ROLES: PERM_ROLES } = require('../src/config/permissions');

console.log("==================================================================");
console.log("       TOUR OS - AUTOMATED OPERATIONS ROLE TEST SUITE            ");
console.log("==================================================================");

let passedTests = 0;

// Test 1: Role Definitions
console.log("\n[Test 1] Kiểm tra định nghĩa role operations:");
assert.strictEqual(ROLES.OPERATIONS, 'operations', "ROLES.OPERATIONS phải là 'operations'");
assert.strictEqual(PERM_ROLES.OPERATIONS, 'operations', "PERM_ROLES.OPERATIONS phải là 'operations'");
console.log("  ✓ Role operations đã được định nghĩa chính xác trong cả 2 config RBAC");
passedTests++;

// Test 2: RBAC Matrix Permissions
console.log("\n[Test 2] Kiểm tra Permission Matrix cho role operations:");
const expectedAllowed = [
  'dashboard:view_global',
  'tour:read',
  'tour:create',
  'tour:update',
  'tour:delete',
  'tour:assign_guide',
  'customer:read',
  'customer:view_pii',
  'customer:create',
  'customer:update',
  'customer:delete',
  'booking:read',
  'booking:create',
  'booking:update',
  'booking:cancel',
  'finance:view_global',
  'cost:read',
  'cost:create',
  'cost:approve',
  'voucher:issue',
  'voucher:apply',
  'user:view_contacts',
];

for (const perm of expectedAllowed) {
  assert.strictEqual(hasPermission(ROLES.OPERATIONS, perm), true, `Operations phải có quyền: ${perm}`);
}
console.log(`  ✓ Đã kiểm tra ${expectedAllowed.length} quyền cho phép: Đều hợp lệ`);

const expectedDenied = [
  'salary:manage_global',
  'salary:view_team',
  'salary:view_own',
  'salary:read',
  'salary:approve',
  'user:manage',
  'audit:view',
];

for (const perm of expectedDenied) {
  assert.strictEqual(hasPermission(ROLES.OPERATIONS, perm), false, `Operations KHÔNG ĐƯỢC có quyền: ${perm}`);
}
console.log(`  ✓ Đã kiểm tra ${expectedDenied.length} quyền bị chặn (Lương, Quản lý Nhân sự, Audit): Đều bị từ chối chính xác`);
passedTests++;

// Test 3: Permissions Config (permissions.js)
console.log("\n[Test 3] Kiểm tra permissions.js cho role operations:");
const permAllowed = [
  'dashboard:view_all',
  'tours:read',
  'tours:create',
  'tours:update',
  'tours:delete',
  'tours:change_status',
  'tour_staff:read',
  'tour_staff:manage',
  'customers:read',
  'customers:create',
  'customers:update',
  'customers:delete',
  'costs:read',
  'costs:create',
  'costs:approve',
  'costs:delete',
  'notifications:read',
  'notifications:create',
];
for (const p of permAllowed) {
  assert.strictEqual(can(ROLES.OPERATIONS, p), true, `can(operations, ${p}) phải là true`);
}

const permDenied = [
  'employees:read',
  'employees:manage',
  'employees:delete',
  'payroll:view_all',
  'payroll:view_own',
  'payroll:manage',
];
for (const p of permDenied) {
  assert.strictEqual(can(ROLES.OPERATIONS, p), false, `can(operations, ${p}) phải là false`);
}
console.log("  ✓ Quyền hạn trong permissions.js phân tách rõ ràng giữa Vận hành và Lương/Nhân sự");
passedTests++;

// Test 4: Payroll Controller 403 Guard Check
console.log("\n[Test 4] Kiểm tra Controller Guard bảng lương (Payroll 403):");
const payrollCtrl = require('../src/controllers/payroll.controller');

async function testPayrollGuard() {
  let statusResult = null;
  let jsonResult = null;
  const mockRes = {
    status(code) {
      statusResult = code;
      return {
        json(data) {
          jsonResult = data;
          return data;
        }
      };
    }
  };

  // Test getMySalary for operations
  await payrollCtrl.getMySalary({ user: { role: 'operations', id: 99 } }, mockRes, () => {});
  assert.strictEqual(statusResult, 403, "getMySalary cho operations phải trả về 403 Forbidden");
  assert.strictEqual(jsonResult.success, false);
  console.log("  ✓ GET /api/v1/payroll/me trả về 403 Forbidden khi gọi bằng role operations");

  // Test list for operations
  statusResult = null;
  jsonResult = null;
  await payrollCtrl.list({ user: { role: 'operations', id: 99 }, query: {} }, mockRes, () => {});
  assert.strictEqual(statusResult, 403, "list payroll cho operations phải trả về 403 Forbidden");
  assert.strictEqual(jsonResult.success, false);
  console.log("  ✓ GET /api/v1/payroll trả về 403 Forbidden khi gọi bằng role operations");
}

testPayrollGuard().then(() => {
  passedTests++;

  // Test 5: Employee Controller 403 Guard Check
  console.log("\n[Test 5] Kiểm tra Controller Guard xem nhân sự chi tiết & PII:");
  const employeeCtrl = require('../src/controllers/employee.controller');

  async function testEmployeeGuard() {
    let statusResult = null;
    let jsonResult = null;
    const mockRes = {
      status(code) {
        statusResult = code;
        return {
          json(data) {
            jsonResult = data;
            return data;
          }
        };
      }
    };

    await employeeCtrl.get({ user: { role: 'operations', id: 99 }, params: { id: 2 } }, mockRes, () => {});
    assert.strictEqual(statusResult, 403, "GET /api/v1/employees/:id cho operations phải trả về 403 Forbidden");
    assert.strictEqual(jsonResult.success, false);
    console.log("  ✓ GET /api/v1/employees/:id trả về 403 Forbidden khi gọi bằng role operations");
  }

  return testEmployeeGuard();
}).then(() => {
  passedTests++;

  // Test 6: Employee Controller list data retrieval & salary sanitization
  console.log("\n[Test 6] Kiểm tra employeeCtrl.list (Dữ liệu trả về cho Founder & bảo mật cho Operations):");
  const employeeCtrl = require('../src/controllers/employee.controller');
  const pool = require('../src/config/db');

  const originalQuery = pool.query;
  const mockEmployeeRows = [
    {
      id: 1,
      full_name: 'Nguyễn Founder',
      role: 'founder',
      department: '—',
      custom_base_salary: 0,
      custom_commission_rate: '—'
    },
    {
      id: 2,
      full_name: 'Nguyễn Văn Sale',
      role: 'nv_sale',
      department: 'Ban Sale',
      custom_base_salary: 5000000,
      custom_commission_rate: '8%'
    }
  ];

  pool.query = async () => [mockEmployeeRows];

  async function testEmployeeList() {
    let founderStatus = null;
    let founderData = null;
    const founderRes = {
      status(code) {
        founderStatus = code;
        return {
          json(data) {
            founderData = data;
            return data;
          }
        };
      }
    };

    // 1. Founder call
    await employeeCtrl.list({ user: { role: 'founder', id: 1 }, query: {} }, founderRes, (err) => {
      if (err) throw err;
    });

    assert.strictEqual(founderStatus, 200, "Founder phải nhận HTTP 200");
    assert.strictEqual(founderData.success, true);
    assert.strictEqual(founderData.data.length, 2, "Founder phải nhận đủ danh sách nhân viên");
    assert.strictEqual(founderData.data[1].custom_base_salary, 5000000, "Founder phải thấy được lương cứng");
    assert.strictEqual(founderData.data[1].custom_commission_rate, '8%', "Founder phải thấy được hoa hồng");
    console.log("  ✓ Founder xem được đầy đủ danh sách nhân viên (kèm lương cứng và hoa hồng)");

    // 2. Operations call
    let opsStatus = null;
    let opsData = null;
    const opsRes = {
      status(code) {
        opsStatus = code;
        return {
          json(data) {
            opsData = data;
            return data;
          }
        };
      }
    };

    await employeeCtrl.list({ user: { role: 'operations', id: 99 }, query: {} }, opsRes, (err) => {
      if (err) throw err;
    });

    assert.strictEqual(opsStatus, 200, "Operations nhận HTTP 200 cho danh bạ");
    assert.strictEqual(opsData.success, true);
    assert.strictEqual(opsData.data.length, 2);
    assert.strictEqual(opsData.data[1].custom_base_salary, undefined, "Operations KHÔNG ĐƯỢC thấy custom_base_salary");
    assert.strictEqual(opsData.data[1].custom_commission_rate, undefined, "Operations KHÔNG ĐƯỢC thấy custom_commission_rate");
    console.log("  ✓ Operations bị ẩn hoàn toàn mức lương cứng và hoa hồng");

    // Restore original pool.query
    pool.query = originalQuery;
  }

  return testEmployeeList();
}).then(async () => {
  passedTests++;

  // Test 7: Operations can update tour schedule costs
  console.log("\n[Test 7] Kiểm tra Operations lưu chi phí thực tế qua tourCtrl.updateScheduleCosts:");
  const tourCtrl = require('../src/controllers/tour.controller');
  const pool = require('../src/config/db');
  const originalPoolQuery = pool.query;
  let updateParams = null;

  pool.query = async (sql, params) => {
    if (sql && typeof sql === 'string' && sql.includes('UPDATE tour_schedules') && !sql.includes('autoCompletePastTours')) {
      updateParams = params;
      return [{ affectedRows: 1 }];
    }
    // logAudit insert or other queries
    return [{ insertId: 1 }];
  };

  let opsUpdateStatus = null;
  let opsUpdateData = null;
  const mockOpsUpdateRes = {
    status(code) {
      opsUpdateStatus = code;
      return {
        json(data) {
          opsUpdateData = data;
          return data;
        }
      };
    }
  };

  await tourCtrl.updateScheduleCosts(
    {
      user: { role: 'operations', id: 99 },
      headers: {},
      ip: '127.0.0.1',
      connection: { remoteAddress: '127.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' },
      params: { scheduleId: 123 },
      body: {
        cost_food: 1500000,
        cost_equipment: 500000,
        cost_medal: 200000,
        cost_insurance: 300000,
        cost_transport: 2000000,
        cost_guide_custom: 800000,
      }
    },
    mockOpsUpdateRes,
    (err) => { if (err) throw err; }
  );

  assert.strictEqual(opsUpdateStatus, 200, "Operations phải lưu chi phí thành công (HTTP 200)");
  assert.strictEqual(opsUpdateData.success, true);
  assert.strictEqual(updateParams[0], 1500000, "cost_food đã được cập nhật đúng");
  assert.strictEqual(updateParams[1], 500000, "cost_equipment đã được cập nhật đúng");
  assert.strictEqual(updateParams[2], 200000, "cost_medal đã được cập nhật đúng");
  assert.strictEqual(updateParams[3], 300000, "cost_insurance đã được cập nhật đúng");
  assert.strictEqual(updateParams[4], 2000000, "cost_transport đã được cập nhật đúng");
  assert.strictEqual(updateParams[5], 800000, "cost_guide_custom đã được cập nhật đúng");
  console.log("  ✓ Operations cập nhật đầy đủ 6 hạng mục chi phí (Ăn uống, Vật dụng, Huy chương, Bảo hiểm, Đi lại, HDV)");
  passedTests++;

  // Test 8: RBAC check - Only Founder & Operations have tour:update permission
  console.log("\n[Test 8] Kiểm tra chặn các role khác lưu chi phí (tour:update):");
  assert.strictEqual(hasPermission(ROLES.FOUNDER, 'tour:update'), true, "Founder phải có quyền tour:update");
  assert.strictEqual(hasPermission(ROLES.OPERATIONS, 'tour:update'), true, "Operations phải có quyền tour:update");
  assert.strictEqual(hasPermission(ROLES.NV_SALE, 'tour:update'), false, "nv_sale KHÔNG ĐƯỢC có quyền tour:update");
  assert.strictEqual(hasPermission(ROLES.LEAD_SALE, 'tour:update'), false, "lead_sale KHÔNG ĐƯỢC có quyền tour:update");
  assert.strictEqual(hasPermission(ROLES.NV_HDV, 'tour:update'), false, "nv_hdv KHÔNG ĐƯỢC có quyền tour:update");
  assert.strictEqual(hasPermission(ROLES.LEAD_HDV, 'tour:update'), false, "lead_hdv KHÔNG ĐƯỢC có quyền tour:update");
  console.log("  ✓ nv_sale, lead_sale, nv_hdv, lead_hdv đều bị chặn lưu chi phí (không có quyền tour:update)");
  passedTests++;

  // Test 9: Tour controller list & get hides profit from Operations
  console.log("\n[Test 9] Kiểm tra API tours ẩn toàn bộ lợi nhuận khi gọi bằng role operations:");
  const mockTourRow = {
    id: 10,
    name: 'Tour Tà Năng Phan Dũng',
    schedule_id: 101,
    base_price: 3000000,
    cost_food: 1000000,
    cost_equipment: 200000,
    cost_medal: 100000,
    cost_insurance: 150000,
    cost_transport: 500000,
    cost_guide_custom: 500000,
    cost_sale: 300000,
    profit: 650000,
    profit_manual_override: 650000,
    schedule_status: 'completed',
    booked_pax: 5,
  };

  pool.query = async (sql) => {
    if (!sql || typeof sql !== 'string') return [[]];
    if (sql.includes('UPDATE tour_schedules')) {
      return [{ affectedRows: 0 }];
    }
    if (sql.includes('FROM tours t')) {
      return [[mockTourRow]];
    }
    if (sql.includes('FROM users u')) {
      return [[{ id: 1, role: 'founder', level: 'Founder', full_name: 'Nguyễn Founder' }]];
    }
    if (sql.includes('FROM bookings b')) {
      return [[]];
    }
    return [[]];
  };

  let opsTourListStatus = null;
  let opsTourListData = null;
  const mockOpsTourRes = {
    status(code) {
      opsTourListStatus = code;
      return {
        json(data) {
          opsTourListData = data;
          return data;
        }
      };
    }
  };

  await tourCtrl.list({ user: { role: 'operations', id: 99 }, query: {} }, mockOpsTourRes, (err) => { if (err) throw err; });
  assert.strictEqual(opsTourListStatus, 200);
  assert.strictEqual(opsTourListData.success, true);
  const opsTour = opsTourListData.data[0];
  assert.strictEqual(opsTour.profit, undefined, "Operations KHÔNG ĐƯỢC nhận top-level profit");
  assert.strictEqual(opsTour.profit_manual_override, undefined, "Operations KHÔNG ĐƯỢC nhận profit_manual_override");
  assert.strictEqual(opsTour.cost_breakdown.profit, undefined, "Operations KHÔNG ĐƯỢC nhận cost_breakdown.profit");
  assert.strictEqual(opsTour.cost, 2450000);
  console.log("  ✓ API GET /api/v1/tours loại bỏ hoàn toàn các trường profit đối với role operations");
  passedTests++;

  // Test 10: Founder retains full profit in API tours
  console.log("\n[Test 10] Kiểm tra API tours hiển thị đầy đủ lợi nhuận cho Founder:");
  let founderTourStatus = null;
  let founderTourData = null;
  const mockFounderTourRes = {
    status(code) {
      founderTourStatus = code;
      return {
        json(data) {
          founderTourData = data;
          return data;
        }
      };
    }
  };

  await tourCtrl.list({ user: { role: 'founder', id: 1 }, query: {} }, mockFounderTourRes, (err) => { if (err) throw err; });
  assert.strictEqual(founderTourStatus, 200);
  assert.strictEqual(founderTourData.success, true);
  const founderTour = founderTourData.data[0];
  assert.notStrictEqual(founderTour.profit, undefined, "Founder phải nhận được trường profit");
  assert.notStrictEqual(founderTour.cost_breakdown.profit, undefined, "Founder phải nhận được cost_breakdown.profit");
  console.log("  ✓ API GET /api/v1/tours vẫn trả đầy đủ lợi nhuận cho Founder (không bị ảnh hưởng)");
  passedTests++;

  // Restore pool.query
  pool.query = originalPoolQuery;

  console.log("\n==================================================================");
  console.log(`       KẾT QUẢ: TẤT CẢ ${passedTests}/10 BÀI TEST ĐÃ VƯỢT QUA 100%!       `);
  console.log("==================================================================");
  process.exit(0);
}).catch(err => {
  console.error("Test error:", err);
  process.exit(1);
});
