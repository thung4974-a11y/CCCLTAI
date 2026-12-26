const pool = require('../config/db');
const { comparePassword } = require('../utils/crypto.util');
const { generateTokens, verifyRefreshToken } = require('../utils/jwt.util');

/**
 * Login Controller: POST /api/v1/auth/login
 */
async function login(req, res) {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng cung cấp đầy đủ email và mật khẩu.',
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.citizen_id_masked, u.password_hash, u.role, u.level, u.department, u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name,
              CASE WHEN t_lead.id IS NOT NULL THEN 1 ELSE 0 END as is_team_leader
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       WHERE u.email = ?
       LIMIT 1`,
      [email.trim().toLowerCase()]
    );

    if (!rows.length) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác.',
      });
    }

    const user = rows[0];

    if (user.status === 'inactive') {
      return res.status(403).json({
        success: false,
        message: 'Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ Founder.',
      });
    }

    // Verify Password (supports bcrypt hash or demo plain hash fallback)
    const isPasswordValid = await comparePassword(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác.',
      });
    }

    // Generate JWT Access & Refresh Tokens
    const { accessToken, refreshToken } = generateTokens(user);

    // Set Refresh Token as HttpOnly Secure Cookie
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    const userProfile = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      citizen_id_masked: user.citizen_id_masked || null,
      role: user.role,
      level: user.level,
      department: user.department,
      status: user.status,
      avatar_initials: user.avatar_initials,
      avatar_color: user.avatar_color,
      joined_date: user.joined_date,
      team_id: user.team_id,
      team_name: user.team_name,
      is_team_leader: Boolean(user.is_team_leader),
    };

    return res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công.',
      token: accessToken,
      refreshToken: refreshToken,
      user: userProfile,
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi đăng nhập. Vui lòng thử lại.',
    });
  }
}

/**
 * Refresh Token Controller: POST /api/v1/auth/refresh-token
 */
async function refreshToken(req, res) {
  const token = req.cookies?.refreshToken || req.body?.refreshToken;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Không tìm thấy Refresh Token. Vui lòng đăng nhập lại.',
    });
  }

  const decoded = verifyRefreshToken(token);
  if (!decoded) {
    return res.status(401).json({
      success: false,
      message: 'Refresh Token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.citizen_id_masked, u.role, u.level, u.department, u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name,
              CASE WHEN t_lead.id IS NOT NULL THEN 1 ELSE 0 END as is_team_leader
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
        message: 'Người dùng không tồn tại.',
      });
    }

    const user = rows[0];
    const newTokens = generateTokens(user);

    // Rotate Cookie
    res.cookie('refreshToken', newTokens.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      success: true,
      token: newTokens.accessToken,
      refreshToken: newTokens.refreshToken,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        citizen_id_masked: user.citizen_id_masked || null,
        role: user.role,
        level: user.level,
        department: user.department,
        status: user.status,
        avatar_initials: user.avatar_initials,
        avatar_color: user.avatar_color,
        joined_date: user.joined_date,
        team_id: user.team_id,
        team_name: user.team_name,
        is_team_leader: Boolean(user.is_team_leader),
      },
    });
  } catch (error) {
    console.error('Refresh token error:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi làm mới token.',
    });
  }
}

/**
 * Logout Controller: POST /api/v1/auth/logout
 */
async function logout(req, res) {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  });

  return res.status(200).json({
    success: true,
    message: 'Đăng xuất thành công.',
  });
}

/**
 * Current User Profile Controller: GET /api/v1/auth/me
 */
async function me(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.citizen_id_masked, u.role, u.level, u.department, u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name,
              CASE WHEN t_lead.id IS NOT NULL THEN 1 ELSE 0 END as is_team_leader
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       WHERE u.id = ?
       LIMIT 1`,
      [req.user.id]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'Người dùng không tồn tại' });
    }

    const userData = { ...rows[0], is_team_leader: Boolean(rows[0].is_team_leader) };

    return res.status(200).json({
      success: true,
      user: userData,
    });
  } catch (error) {
    return res.status(200).json({
      success: true,
      user: req.user,
    });
  }
}

/**
 * Update Current User Profile: PUT /api/v1/auth/me
 */
async function updateProfile(req, res) {
  try {
    const userId = req.user.id;
    const { phone, email, full_name } = req.body;
    const updates = [];
    const params = [];

    if (phone !== undefined) {
      updates.push('phone = ?');
      params.push(phone);
    }
    if (email !== undefined) {
      updates.push('email = ?');
      params.push(email.trim().toLowerCase());
    }
    if (full_name !== undefined) {
      updates.push('full_name = ?');
      params.push(full_name.trim());
      const words = full_name.trim().split(' ').filter(Boolean);
      const initials = words.slice(-2).map((w) => w[0]).join('').toUpperCase() || 'NV';
      updates.push('avatar_initials = ?');
      params.push(initials);
    }

    if (updates.length > 0) {
      params.push(userId);
      await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department, u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name,
              CASE WHEN t_lead.id IS NOT NULL THEN 1 ELSE 0 END as is_team_leader
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       WHERE u.id = ?
       LIMIT 1`,
      [userId]
    );

    const updatedUser = rows[0] ? { ...rows[0], is_team_leader: Boolean(rows[0].is_team_leader) } : null;

    return res.status(200).json({
      success: true,
      message: 'Cập nhật thông tin thành công.',
      user: updatedUser,
    });
  } catch (error) {
    console.error('Update profile error:', error);
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ khi cập nhật thông tin.' });
  }
}

module.exports = {
  login,
  refreshToken,
  logout,
  me,
  updateProfile,
};
