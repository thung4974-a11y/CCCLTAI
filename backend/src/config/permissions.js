/**
 * Ma trận phân quyền TourOS
 *
 * founder    — Quản lý (toàn quyền)
 * lead_sale  — Leader Sale (quản lý tour/khách/chi phí sale, xem lương team)
 * lead_hdv   — Leader HDV (quản lý tour/nhân sự tour/chi phí vận hành)
 * nv_sale    — Nhân viên Sale (tour, khách, đề xuất chi phí)
 * nv_hdv     — Nhân viên HDV (xem tour được phân, đề xuất chi phí, lương cá nhân)
 */

const ROLES = {
  FOUNDER: "founder",
  LEAD_SALE: "lead_sale",
  LEAD_HDV: "lead_hdv",
  NV_SALE: "nv_sale",
  NV_HDV: "nv_hdv",
  OPERATIONS: "operations",
};

const PERMISSIONS = {
  // Dashboard
  "dashboard:view_all": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],
  "dashboard:view_own": [ROLES.NV_SALE, ROLES.NV_HDV],

  // Tours
  "tours:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  "tours:create": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],
  "tours:update": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],
  "tours:delete": [ROLES.FOUNDER, ROLES.OPERATIONS],
  "tours:change_status": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],

  // Tour staff
  "tour_staff:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  "tour_staff:manage": [ROLES.FOUNDER, ROLES.LEAD_HDV, ROLES.LEAD_SALE, ROLES.OPERATIONS],

  // Customers
  "customers:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.OPERATIONS],
  "customers:create": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  "customers:update": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  "customers:delete": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.OPERATIONS],

  // Costs
  "costs:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  "costs:create": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  "costs:approve": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],
  "costs:delete": [ROLES.FOUNDER, ROLES.OPERATIONS],

  // Employees (OPERATIONS KHÔNG ĐƯỢC QUẢN LÝ / XÓA / XEM TRANG NHÂN SỰ)
  "employees:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV],
  "employees:manage": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  "employees:delete": [ROLES.FOUNDER],

  // Payroll (OPERATIONS KHÔNG ĐƯỢC XEM BẢNG LƯƠNG)
  "payroll:view_all": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  "payroll:view_own": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV],
  "payroll:manage": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV],

  // Notifications
  "notifications:read": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  "notifications:create": [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.OPERATIONS],
};

function can(role, permission) {
  const normRole = (role === 'admin' || role === 'superadmin') ? ROLES.FOUNDER : role;
  const allowed = PERMISSIONS[permission];
  return Array.isArray(allowed) && allowed.includes(normRole);
}

function isLeader(role) {
  return [ROLES.LEAD_SALE, ROLES.LEAD_HDV].includes(role);
}

function isManager(role) {
  return role === ROLES.FOUNDER || role === 'admin' || role === 'superadmin';
}

function isSaleTeam(role) {
  return [ROLES.LEAD_SALE, ROLES.NV_SALE].includes(role);
}

function isHdvTeam(role) {
  return [ROLES.LEAD_HDV, ROLES.NV_HDV].includes(role);
}

module.exports = {
  ROLES,
  PERMISSIONS,
  can,
  isLeader,
  isManager,
  isSaleTeam,
  isHdvTeam,
};
