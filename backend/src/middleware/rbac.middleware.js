const { hasPermission, ROLES } = require('../config/rbac');
const pool = require('../config/db');
const { getAllowedCreatorIds, canManageBooking } = require('../utils/bookingAccess.util');

/**
 * Middleware: Require specific role(s)
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Yêu cầu xác thực tài khoản.',
      });
    }

    const userRole = (req.user.role || '').toLowerCase();
    const isFounderAllowed = allowedRoles.some(r => r === 'founder' || r === ROLES.FOUNDER || r === 'admin');
    const isUserFounder = userRole === 'founder' || userRole === 'admin' || userRole === 'superadmin';

    if (isUserFounder && isFounderAllowed) {
      return next();
    }

    if (!allowedRoles.includes(req.user.role) && !allowedRoles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Bạn không có quyền thực hiện hành động này. Yêu cầu quyền: [${allowedRoles.join(', ')}].`,
      });
    }

    next();
  };
}

/**
 * Middleware: Require specific permission
 */
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Yêu cầu xác thực tài khoản.',
      });
    }

    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({
        success: false,
        message: `Bạn không có quyền: [${permission}].`,
      });
    }

    next();
  };
}

/**
 * Data Ownership & Scope Enforcer for Customer Entity (Anti-IDOR)
 */
async function enforceCustomerScope(req, res, next) {
  const customerId = req.params.id;
  const user = req.user;

  if (!customerId) return next();

  // Founder & Operations have global access
  if (user.role === ROLES.FOUNDER || user.role === ROLES.OPERATIONS) {
    return next();
  }

  try {
    let effectiveCustomerId = customerId;
    let [rows] = await pool.query(
      `SELECT c.id, c.creator_id, tm.team_id
       FROM customers c
       LEFT JOIN team_members tm ON c.creator_id = tm.user_id
       WHERE c.id = ? LIMIT 1`,
      [effectiveCustomerId]
    );

    if (!rows.length) {
      const [bookingRows] = await pool.query(
        `SELECT b.customer_id, c.creator_id, tm.team_id
         FROM bookings b
         JOIN customers c ON b.customer_id = c.id
         LEFT JOIN team_members tm ON c.creator_id = tm.user_id
         WHERE b.id = ? LIMIT 1`,
        [effectiveCustomerId]
      );
      if (bookingRows.length) {
        effectiveCustomerId = bookingRows[0].customer_id;
        rows = bookingRows;
      }
    }

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy khách hàng.',
      });
    }

    const customer = rows[0];

    // HDV & Leader HDV: Allowed to view customer PII on tours
    if (user.role === ROLES.LEAD_HDV || user.role === ROLES.NV_HDV) {
      if (req.path.includes('reveal-pii') || req.method === 'GET') {
        return next();
      }
      return res.status(403).json({
        success: false,
        message: 'Không có quyền.',
      });
    }

    // Role & Team scoping via bookingAccess module
    const allowedCreatorIds = await getAllowedCreatorIds(pool, user);
    if (allowedCreatorIds === null || (customer.creator_id && allowedCreatorIds.includes(Number(customer.creator_id)))) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: 'Không có quyền.',
    });
  } catch (error) {
    console.error('Customer scope check error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi kiểm tra quyền truy cập dữ liệu.',
    });
  }
}

/**
 * Data Ownership & Scope Enforcer for Booking Entity (Anti-IDOR)
 */
async function enforceBookingScope(req, res, next) {
  const bookingId = req.params.id;
  const user = req.user;

  if (!bookingId) return next();

  try {
    const action = req.method === 'GET' ? 'view' : (req.method === 'DELETE' ? 'delete' : 'edit');
    const access = await canManageBooking(pool, user, bookingId, action);

    if (!access.allowed) {
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || 'Không có quyền.',
      });
    }

    return next();
  } catch (error) {
    console.error('Booking scope check error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi kiểm tra quyền truy cập đơn booking.',
    });
  }
}

module.exports = {
  requireRole,
  requirePermission,
  enforceCustomerScope,
  enforceBookingScope,
};
