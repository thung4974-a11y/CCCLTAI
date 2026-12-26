/**
 * TourOS - RBAC Matrix & Role Definitions
 * Bám sát 100% Business Context v3 & Permission Matrix mục 10
 */

const ROLES = {
  FOUNDER: 'founder',
  LEAD_SALE: 'lead_sale',
  LEAD_HDV: 'lead_hdv',
  NV_SALE: 'nv_sale',
  NV_HDV: 'nv_hdv',
  OPERATIONS: 'operations',
};

// Scope levels
const SCOPES = {
  GLOBAL: 'GLOBAL', // Toàn hệ thống (Founder)
  TEAM: 'TEAM',     // Trong phạm vi Team (Leader)
  OWN: 'OWN',       // Dữ liệu của chính mình (Sale/HDV)
};

/**
 * PERMISSIONS DEFINITIONS:
 * Mapping Permission -> Object of Allowed Roles with their permitted Scopes
 */
const PERMISSION_MATRIX = {
  // --- DASHBOARD ---
  'dashboard:view_global': [ROLES.FOUNDER, ROLES.OPERATIONS],
  'dashboard:view_team': [ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  'dashboard:view_own': [ROLES.NV_SALE, ROLES.NV_HDV],

  // --- TOURS ---
  // Founder & Operations: Toàn quyền Tạo/Sửa/Xóa Tour
  // Leader Sale: Chỉ xem Tour để bán
  // Leader HDV: Xem lịch trình, phân công HDV
  // Sale: Xem tour có khách
  // HDV: Xem tour được phân công
  'tour:read': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  'tour:create': [ROLES.FOUNDER, ROLES.OPERATIONS],
  'tour:update': [ROLES.FOUNDER, ROLES.OPERATIONS],
  'tour:delete': [ROLES.FOUNDER, ROLES.OPERATIONS],
  'tour:assign_guide': [ROLES.FOUNDER, ROLES.LEAD_HDV, ROLES.OPERATIONS],

  // --- CUSTOMERS ---
  // Founder & Operations: Toàn quyền
  // Leader Sale: Toàn quyền trong Team mình
  // Sale: Chỉ xem/sửa khách do mình nhập
  'customer:read': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  'customer:view_pii': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS], // Xem CCCD giải mã
  'customer:create': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  'customer:update': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  'customer:delete': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],

  // --- BOOKINGS ---
  'booking:read': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  'booking:create': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  'booking:update': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],
  'booking:cancel': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],

  // --- FINANCE, REVENUE & SALARY ---
  'finance:view_global': [ROLES.FOUNDER, ROLES.OPERATIONS],
  'finance:view_team': [ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  'finance:view_own': [ROLES.NV_SALE, ROLES.NV_HDV],
  'salary:manage_global': [ROLES.FOUNDER], // Duyệt lương, sửa override (KHÔNG CHO OPERATIONS)
  'salary:view_team': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  'salary:view_own': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV],
  'salary:read': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV],
  'salary:approve': [ROLES.FOUNDER],

  // --- COSTS ---
  'cost:read': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  'cost:create': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],
  'cost:approve': [ROLES.FOUNDER, ROLES.OPERATIONS], // Founder & Operations duyệt chi phí

  // --- VOUCHERS ---
  'voucher:issue': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.OPERATIONS],
  'voucher:apply': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE, ROLES.OPERATIONS],

  // --- USERS & TEAMS ---
  'user:manage': [ROLES.FOUNDER], // Tạo, sửa, xóa, phân nhóm, thăng/giáng chức (KHÔNG CHO OPERATIONS)
  'user:view_team': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV],
  'user:view_contacts': [ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE, ROLES.NV_HDV, ROLES.OPERATIONS],

  // --- AUDIT LOGS ---
  'audit:view': [ROLES.FOUNDER],
};

/**
 * Check if a role has a permission
 */
function hasPermission(role, permission) {
  const normalizedRole = (role === 'admin' || role === 'superadmin') ? ROLES.FOUNDER : role;
  const allowedRoles = PERMISSION_MATRIX[permission];
  return Array.isArray(allowedRoles) && allowedRoles.includes(normalizedRole);
}

module.exports = {
  ROLES,
  SCOPES,
  PERMISSION_MATRIX,
  hasPermission,
};
