const { verifyAccessToken } = require('../utils/jwt.util');
const pool = require('../config/db');

/**
 * Authentication Middleware: Validates JWT Access Token from Authorization Header
 */
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Yêu cầu đăng nhập để truy cập tài nguyên này (Missing Bearer Token).',
    });
  }

  const decoded = verifyAccessToken(token);
  if (!decoded) {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_EXPIRED_OR_INVALID',
      message: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng làm mới token.',
    });
  }

  try {
    // Optionally fetch full user and team info from DB
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department, u.status, u.avatar_initials, u.avatar_color,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       WHERE u.id = ? AND u.status != 'inactive'
       LIMIT 1`,
      [decoded.id]
    );

    if (!rows.length) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.',
      });
    }

    req.user = rows[0];
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ trong quá trình xác thực.',
    });
  }
}

module.exports = {
  authenticateToken,
};
