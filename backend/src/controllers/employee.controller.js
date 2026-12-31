const pool = require("../config/db");
const { logAudit } = require("../utils/audit.util");
const { encryptPII, decryptPII, maskCitizenId } = require("../utils/crypto.util");
const bcrypt = require("bcryptjs");
const { formatEmployeeCode, normalizeCode, parseEmployeeIdentifier, ensureEntityCodeColumns } = require("../utils/entityCode.util");
const realtimeBus = require("../utils/realtimeBus");

/**
 * GET /api/v1/employees - Danh sách nhân sự kèm thông tin ban/nhóm và KPI & Lương
 */
exports.list = async (req, res, next) => {
  try {
    await ensureEntityCodeColumns(pool);
    const { department, team_id, status, search } = req.query;
    let sql = `
      SELECT u.id, u.employee_code, u.full_name, u.email, u.phone, u.citizen_id_masked, u.role, u.level, u.department,
             u.kpi_target, u.status, u.avatar_initials, u.avatar_color,
             DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
             COALESCE(tm.team_id, t_lead.id) as team_id,
             COALESCE(t_member.name, t_lead.name) as team_name,
             uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate
      FROM users u
      LEFT JOIN team_members tm ON u.id = tm.user_id
      LEFT JOIN teams t_member ON tm.team_id = t_member.id
      LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
      LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
      WHERE 1=1
    `;
    const params = [];

    if (department) {
      sql += ` AND (u.department = ? OR u.department LIKE ? OR u.role LIKE ?)`;
      params.push(department, `%${department}%`, `%${department}%`);
    }
    if (team_id) {
      sql += ` AND (tm.team_id = ? OR t_lead.id = ?)`;
      params.push(team_id, team_id);
    }
    if (status) {
      sql += ` AND u.status = ?`;
      params.push(status);
    }
    if (search && String(search).trim()) {
      const q = String(search).trim();
      const parsed = parseEmployeeIdentifier(q);
      sql += ` AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR UPPER(COALESCE(u.employee_code, '')) LIKE ? OR u.id = ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${normalizeCode(q)}%`, parsed.numericId || -1);
    }

    sql += ` GROUP BY u.id, u.employee_code, u.full_name, u.email, u.phone, u.citizen_id_masked, u.role, u.level, u.department,
                      u.kpi_target, u.status, u.avatar_initials, u.avatar_color, u.created_at,
                      tm.team_id, t_lead.id, t_member.name, t_lead.name,
                      uso.custom_base_salary, uso.note
             ORDER BY u.id ASC`;
    const [rows] = await pool.query(sql, params);
    const isOps = (req.user?.role || '').toLowerCase() === 'operations';
    const cleanRows = rows.map(r => {
      const item = { ...r, employee_code: r.employee_code || formatEmployeeCode(r.id) };
      if (isOps) {
        delete item.custom_base_salary;
        delete item.custom_commission_rate;
      }
      return item;
    });

    return res.status(200).json({
      success: true,
      data: cleanRows,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/employees/:id - Chi tiết nhân sự
 */
exports.get = async (req, res, next) => {
  try {
    if ((req.user?.role || '').toLowerCase() === 'operations') {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền truy cập thông tin nhân viên.',
      });
    }

    await ensureEntityCodeColumns(pool);
    const parsed = parseEmployeeIdentifier(req.params.id);
    const [[user]] = await pool.query(
      `SELECT u.id, u.employee_code, u.full_name, u.email, u.phone, u.citizen_id_masked, u.role, u.level, u.department,
              u.kpi_target, u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name,
              uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ? OR UPPER(COALESCE(u.employee_code, '')) = ? LIMIT 1`,
      [parsed.numericId || -1, parsed.code || '']
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân viên." });
    }
    user.employee_code = user.employee_code || formatEmployeeCode(user.id);

    return res.status(200).json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/employees - Tạo nhân sự mới (Chỉ Founder)
 */
exports.create = async (req, res, next) => {
  try {
    const { full_name, email, password, phone, role, level, department, team_id, kpi_target } = req.body;

    if (!full_name || !email || !role) {
      return res.status(400).json({ success: false, message: "Họ tên, email và vai trò là bắt buộc." });
    }

    const defaultPass = password || '123456';
    const passwordHash = await bcrypt.hash(defaultPass, 10);
    const initials = full_name
      .split(' ')
      .map((w) => w[0])
      .slice(-2)
      .join('')
      .toUpperCase();

    const citizenInput = req.body.citizen_id || req.body.cccd;
    const encryptedCitizenId = citizenInput ? encryptPII(citizenInput.trim()) : null;
    const maskedCitizenId = citizenInput ? maskCitizenId(citizenInput.trim()) : null;

    const [resUser] = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, phone, role, level, department, kpi_target, avatar_initials, citizen_id, citizen_id_masked, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [full_name.trim(), email.trim().toLowerCase(), passwordHash, phone || null, role, level || 'Nhân viên', department || 'Ban Sale', kpi_target || 100, initials, encryptedCitizenId, maskedCitizenId]
    );

    const newUserId = resUser.insertId;
    const empCode = formatEmployeeCode(newUserId);
    try {
      await pool.query(`UPDATE users SET employee_code = ? WHERE id = ?`, [empCode, newUserId]);
    } catch (_) {}

    if (team_id) {
      await pool.query(
        `INSERT INTO team_members (team_id, user_id) VALUES (?, ?)`,
        [Number(team_id), newUserId]
      );
    }

    if (req.body.salary !== undefined && req.body.salary !== null && req.body.salary !== '') {
      const parsedSalary = Number(req.body.salary);
      if (isNaN(parsedSalary) || !Number.isInteger(parsedSalary) || parsedSalary < 0 || parsedSalary > 999999999999) {
        return res.status(400).json({
          success: false,
          message: 'Mức lương phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).',
        });
      }
      await pool.query(
        `INSERT INTO user_salary_overrides (user_id, custom_base_salary, note)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           custom_base_salary = VALUES(custom_base_salary),
           note = VALUES(note)`,
        [newUserId, parsedSalary, req.body.commission_rate || '']
      );
    }

    realtimeBus.emitChange("employees", "created", { id: newUserId, employee_code: empCode });
    return res.status(201).json({
      success: true,
      message: `Tạo tài khoản nhân sự mới (${empCode}) thành công.`,
      data: { id: newUserId, employee_code: empCode, full_name, email, role, citizen_id_masked: maskedCitizenId },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/employees/:id - Cập nhật toàn diện thông tin nhân sự (Chỉ Founder)
 */
exports.update = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const userId = Number(req.params.id);
    const { full_name, phone, role, level, department, team_id, kpi_target, salary, commission_rate, status } = req.body;

    const [[cur]] = await conn.query(`SELECT * FROM users WHERE id = ?`, [userId]);
    if (!cur) {
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân viên." });
    }

    if (userId === 1 || cur.role === 'founder' || (cur.level && cur.level.toLowerCase().includes('founder'))) {
      conn.release();
      return res.status(403).json({
        success: false,
        message: "Tài khoản Founder / Quản trị viên tối cao chỉ dùng để điều khiển hệ thống, không thể chỉnh sửa từ danh sách nhân sự.",
      });
    }

    let initials = cur.avatar_initials;
    if (full_name && full_name.trim() !== cur.full_name) {
      initials = full_name
        .trim()
        .split(/\s+/)
        .map((w) => w[0])
        .slice(-2)
        .join('')
        .toUpperCase();
    }

    const citizenInput = req.body.citizen_id !== undefined ? req.body.citizen_id : req.body.cccd;
    let encryptedCitizenId = undefined;
    let maskedCitizenId = undefined;
    if (citizenInput !== undefined && citizenInput !== null) {
      if (typeof citizenInput === 'string' && citizenInput.trim() !== '') {
        encryptedCitizenId = encryptPII(citizenInput.trim());
        maskedCitizenId = maskCitizenId(citizenInput.trim());
      } else {
        encryptedCitizenId = null;
        maskedCitizenId = null;
      }
    }

    await conn.query(
      `UPDATE users
       SET full_name = COALESCE(?, full_name),
           phone = COALESCE(?, phone),
           role = COALESCE(?, role),
           level = COALESCE(?, level),
           department = COALESCE(?, department),
           kpi_target = COALESCE(?, kpi_target),
           status = COALESCE(?, status),
           avatar_initials = COALESCE(?, avatar_initials),
           citizen_id = CASE WHEN ? = 1 THEN ? ELSE citizen_id END,
           citizen_id_masked = CASE WHEN ? = 1 THEN ? ELSE citizen_id_masked END
       WHERE id = ?`,
      [
        full_name ? full_name.trim() : null,
        phone !== undefined ? phone : null,
        role || null,
        level || null,
        department || null,
        kpi_target !== undefined ? Number(kpi_target) : null,
        status || null,
        initials || null,
        citizenInput !== undefined ? 1 : 0,
        encryptedCitizenId,
        citizenInput !== undefined ? 1 : 0,
        maskedCitizenId,
        userId,
      ]
    );

    // Update team assignment in team_members
    if (team_id !== undefined) {
      await conn.query(`DELETE FROM team_members WHERE user_id = ?`, [userId]);
      if (team_id && Number(team_id) > 0) {
        await conn.query(
          `INSERT INTO team_members (team_id, user_id) VALUES (?, ?)`,
          [Number(team_id), userId]
        );
      }
    }

    // Update salary & commission
    if (salary !== undefined && salary !== null && salary !== '') {
      const parsedSalary = Number(salary);
      if (isNaN(parsedSalary) || !Number.isInteger(parsedSalary) || parsedSalary < 0 || parsedSalary > 999999999999) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({
          success: false,
          message: 'Mức lương phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).',
        });
      }
      await conn.query(
        `INSERT INTO user_salary_overrides (user_id, custom_base_salary, note)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           custom_base_salary = VALUES(custom_base_salary),
           note = VALUES(note)`,
        [userId, parsedSalary, commission_rate || '']
      );
    }

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Cập nhật thông tin nhân sự thành công.",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/employees/:id/level - Cập nhật chức vụ / Thăng cấp (Chỉ Founder)
 */
exports.updateLevel = async (req, res, next) => {
  try {
    const userId = req.params.id;
    const { newLevel, newRole } = req.body;

    if (!newLevel) {
      return res.status(400).json({ success: false, message: "Chức vụ mới là bắt buộc." });
    }

    const [[cur]] = await pool.query(`SELECT full_name, level, role FROM users WHERE id = ?`, [userId]);
    if (!cur) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân sự." });
    }

    if (Number(userId) === 1 || cur.role === 'founder' || (cur.level && cur.level.toLowerCase().includes('founder'))) {
      return res.status(403).json({
        success: false,
        message: "Tài khoản Founder / Quản trị viên tối cao chỉ dùng để điều khiển hệ thống, không gán hay sửa cấp bậc.",
      });
    }

    await pool.query(
      `UPDATE users SET level = ?, role = COALESCE(?, role) WHERE id = ?`,
      [newLevel, newRole, userId]
    );

    return res.status(200).json({
      success: true,
      message: `Đã cập nhật cấp bậc của ${cur.full_name} thành ${newLevel}.`,
    });
  } catch (error) {
    next(error);
  }
};

exports.promote = exports.updateLevel;

/**
 * PUT /api/v1/employees/:id/salary - Cập nhật mức Lương cứng & Hoa hồng (Chỉ Founder)
 */
exports.updateSalary = async (req, res, next) => {
  try {
    const userId = req.params.id;
    const { level, role, salary, commission_rate } = req.body;

    const [[cur]] = await pool.query(`SELECT full_name, level, role FROM users WHERE id = ?`, [userId]);
    if (!cur) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân sự." });
    }

    if (Number(userId) === 1 || cur.role === 'founder' || (cur.level && cur.level.toLowerCase().includes('founder'))) {
      return res.status(403).json({
        success: false,
        message: "Tài khoản Founder / Quản trị viên tối cao chỉ dùng để điều khiển hệ thống, không áp dụng lương hay hoa hồng.",
      });
    }

    // Update user level and role if provided
    if (level || role) {
      await pool.query(
        `UPDATE users SET level = COALESCE(?, level), role = COALESCE(?, role) WHERE id = ?`,
        [level || null, role || null, userId]
      );
    }

    // Upsert into user_salary_overrides
    if (salary !== undefined && salary !== null && salary !== '') {
      const parsedSalary = Number(salary);
      if (isNaN(parsedSalary) || !Number.isInteger(parsedSalary) || parsedSalary < 0 || parsedSalary > 999999999999) {
        return res.status(400).json({
          success: false,
          message: 'Mức lương phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).',
        });
      }
      await pool.query(
        `INSERT INTO user_salary_overrides (user_id, custom_base_salary, note)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           custom_base_salary = VALUES(custom_base_salary),
           note = VALUES(note)`,
        [userId, parsedSalary, commission_rate || '']
      );
    }

    return res.status(200).json({
      success: true,
      message: "Đã cập nhật mức lương & hoa hồng thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/employees/:id/status - Đổi trạng thái làm việc (active / inactive)
 */
exports.updateStatus = async (req, res, next) => {
  try {
    const userId = req.params.id;
    const { status } = req.body;

    const [[cur]] = await pool.query(`SELECT full_name, level, role FROM users WHERE id = ?`, [userId]);
    if (!cur) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân sự." });
    }

    if (Number(userId) === 1 || cur.role === 'founder' || (cur.level && cur.level.toLowerCase().includes('founder'))) {
      return res.status(403).json({
        success: false,
        message: "Không thể khóa tài khoản Founder / Quản trị viên tối cao.",
      });
    }

    const newStatus = status === 'leave' || status === 'inactive' ? 'inactive' : 'active';
    await pool.query(`UPDATE users SET status = ? WHERE id = ?`, [newStatus, userId]);

    return res.status(200).json({
      success: true,
      message: "Đã cập nhật trạng thái làm việc.",
      status: newStatus,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/employees/:id - Xóa nhân viên (Chỉ Founder)
 */
exports.remove = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const userId = Number(req.params.id);

    const [[cur]] = await conn.query(`SELECT role, level FROM users WHERE id = ?`, [userId]);
    if (userId === 1 || cur?.role === 'founder' || (cur?.level && cur?.level.toLowerCase().includes('founder'))) {
      conn.release();
      return res.status(400).json({ success: false, message: "Không thể xóa tài khoản Quản trị viên Master." });
    }

    // 1. Unlink leader from teams
    await conn.query(`UPDATE teams SET leader_id = NULL WHERE leader_id = ?`, [userId]);

    // 2. Unlink guide from tour schedules
    await conn.query(`UPDATE tour_schedules SET guide_id = NULL WHERE guide_id = ?`, [userId]);

    // 3. Unlink creator from tours
    await conn.query(`UPDATE tours SET created_by = NULL WHERE created_by = ?`, [userId]);

    // 4. Unlink creator from customers
    await conn.query(`UPDATE customers SET creator_id = NULL WHERE creator_id = ?`, [userId]);

    // 5. Reassign bookings to master admin (id 1) to prevent RESTRICT foreign key constraint error
    await conn.query(`UPDATE bookings SET creator_id = 1 WHERE creator_id = ?`, [userId]);
    await conn.query(`UPDATE bookings SET cancelled_by = NULL WHERE cancelled_by = ?`, [userId]);

    // 6. Reassign costs recorded_by to 1, approved_by to NULL
    await conn.query(`UPDATE costs SET recorded_by = 1 WHERE recorded_by = ?`, [userId]);
    await conn.query(`UPDATE costs SET approved_by = NULL WHERE approved_by = ?`, [userId]);

    // 7. Delete team member requests if table exists
    try {
      await conn.query(`DELETE FROM team_member_requests WHERE user_id = ? OR requested_by = ? OR reviewed_by = ?`, [userId, userId, userId]);
    } catch (_) {}

    // 8. Delete user salary overrides & team members
    await conn.query(`DELETE FROM user_salary_overrides WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM team_members WHERE user_id = ?`, [userId]);

    // 9. Delete payroll records
    try {
      await conn.query(`DELETE FROM payroll_records WHERE user_id = ?`, [userId]);
    } catch (_) {}

    // 10. Delete user
    const [delResult] = await conn.query(`DELETE FROM users WHERE id = ?`, [userId]);
    if (delResult.affectedRows === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân viên cần xóa." });
    }

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã xóa nhân viên khỏi hệ thống thành công.",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * GET /api/v1/employees/:id/reveal-pii - Giải mã CCCD nhân sự (Bảo mật & Audit Log)
 */
exports.revealPII = async (req, res, next) => {
  try {
    const targetUserId = Number(req.params.id);
    const requester = req.user;

    // Permissions:
    // 1. Founder has global access
    // 2. User can view their own CCCD (requester.id === targetUserId)
    // 3. Leader can view their team members' CCCD
    let isAllowed = false;
    if (requester.role === 'founder' || requester.id === targetUserId) {
      isAllowed = true;
    } else if (requester.role === 'lead_sale' || requester.role === 'lead_hdv') {
      const [[isTeamMember]] = await pool.query(
        `SELECT tm.user_id FROM team_members tm
         JOIN teams t ON tm.team_id = t.id
         WHERE t.leader_id = ? AND tm.user_id = ? LIMIT 1`,
        [requester.id, targetUserId]
      );
      if (isTeamMember) {
        isAllowed = true;
      }
    }

    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem thông tin CCCD của nhân sự này.',
      });
    }

    const [[user]] = await pool.query(
      `SELECT id, full_name, citizen_id, citizen_id_masked FROM users WHERE id = ? LIMIT 1`,
      [targetUserId]
    );

    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân viên.' });
    }

    if (!user.citizen_id) {
      return res.status(404).json({ success: false, message: 'Nhân viên chưa cập nhật số CCCD.' });
    }

    const decryptedCitizenId = decryptPII(user.citizen_id);

    // Audit log
    await logAudit({
      userId: requester.id,
      action: 'VIEW_EMPLOYEE_PII',
      targetEntity: 'users',
      targetId: String(targetUserId),
      oldValues: { full_name: user.full_name, status: 'EMPLOYEE_PII_VIEWED' },
      req,
    });

    return res.status(200).json({
      success: true,
      citizen_id: decryptedCitizenId,
      message: 'Đã giải mã số CCCD nhân sự thành công.',
    });
  } catch (error) {
    next(error);
  }
};


