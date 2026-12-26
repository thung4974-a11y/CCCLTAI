const pool = require('../config/db');

// Ensure team_member_requests table exists
async function ensureRequestsTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS team_member_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        team_id INT NOT NULL,
        user_id INT NOT NULL,
        requested_by INT NOT NULL,
        status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
        note VARCHAR(255) NULL,
        reviewed_by INT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  } catch (e) {
    // ignore
  }
}
ensureRequestsTable();

const { getCommissionPolicy, calculateSaleCommissionBreakdown } = require('../config/commissionPolicy');
const { queryReceivablesSnapshot } = require('../utils/receivables.util');

const getCommissionRate = (level, role, dept, customNote) => {
  if (customNote && customNote.trim()) return customNote.trim();
  if (dept === 'HDV' || (role && role.includes('hdv'))) return '250k - 350k/tour';
  if (dept === 'Media' || (role && role.includes('media'))) return 'Theo chiến dịch';
  const policy = getCommissionPolicy({ level, role });
  if (policy.valid) return policy.commissionText;
  return '⚠️ Cấp bậc chưa hợp lệ';
};

/**
 * GET /api/v1/teams - Danh sách đội nhóm kèm số lượng thành viên, trưởng nhóm và doanh thu
 */
exports.list = async (req, res, next) => {
  try {
    const thang = req.query.thang || req.query.month;
    const isOps = (req.user?.role || '').toLowerCase() === 'operations';

    const [rows] = await pool.query(`
      SELECT t.id, t.name, t.dept, t.leader_id,
             u.full_name as leader_name,
             COUNT(DISTINCT tm.user_id) as members_count
      FROM teams t
      LEFT JOIN users u ON t.leader_id = u.id
      LEFT JOIN team_members tm ON t.id = tm.team_id
      GROUP BY t.id, t.name, t.dept, t.leader_id, u.full_name
      ORDER BY t.id ASC
    `);

    const receivables = !isOps
      ? await queryReceivablesSnapshot(pool, thang === 'tat-ca' ? { mode: 'tat-ca' } : { mode: 'month', ym: thang })
      : null;

    const data = rows.map(r => {
      const item = { ...r };
      if (isOps) {
        delete item.revenue;
        delete item.expected_revenue;
        delete item.paid_revenue;
        delete item.debt_previous;
        delete item.debt_in_period;
        delete item.debt_total;
      } else {
        const teamRec = receivables.byTeam[Number(r.id)] || {
          expectedRevenue: 0,
          paidRevenue: 0,
          debtPrevious: 0,
          debtInPeriod: 0,
          debtTotal: 0,
        };
        item.revenue = teamRec.expectedRevenue;
        item.expected_revenue = teamRec.expectedRevenue;
        item.paid_revenue = teamRec.paidRevenue;
        item.debt_previous = teamRec.debtPrevious;
        item.debt_in_period = teamRec.debtInPeriod;
        item.debt_total = teamRec.debtTotal;
      }
      return item;
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/teams/stats - Thống kê 3 ban chính (Sale, Media, HDV)
 */
exports.getDepartmentStats = async (req, res, next) => {
  try {
    const thang = req.query.thang || req.query.month;
    const isOps = (req.user?.role || '').toLowerCase() === 'operations';

    const [deptRows] = await pool.query(`
      SELECT
        CASE 
          WHEN u.department LIKE '%Sale%' THEN 'Sale'
          WHEN u.department LIKE '%Media%' THEN 'Media'
          WHEN u.department LIKE '%HDV%' THEN 'HDV'
          ELSE 'Sale'
        END as dept_key,
        COUNT(DISTINCT u.id) as total_members
      FROM users u
      WHERE u.status != 'inactive'
      GROUP BY 1
    `);

    const [teamRows] = await pool.query(`
      SELECT t.id, t.name, t.dept, COUNT(DISTINCT tm.user_id) as member_count
      FROM teams t
      LEFT JOIN team_members tm ON t.id = tm.team_id
      GROUP BY t.id, t.name, t.dept
    `);

    const [leadRows] = await pool.query(`
      SELECT id, full_name, role, department
      FROM users
      WHERE role IN ('lead_sale', 'lead_hdv', 'lead_media', 'founder', 'admin')
    `);

    const leadMap = {};
    for (const l of leadRows) {
      if (l.role === 'lead_sale') leadMap['Sale'] = l.full_name;
      if (l.role === 'lead_hdv') leadMap['HDV'] = l.full_name;
      if (l.role === 'lead_media') leadMap['Media'] = l.full_name;
    }

    const formatCurrency = (val) => new Intl.NumberFormat('vi-VN').format(val || 0);
    const receivables = !isOps
      ? await queryReceivablesSnapshot(pool, thang === 'tat-ca' ? { mode: 'tat-ca' } : { mode: 'month', ym: thang })
      : null;

    const buildDeptStats = (name, deptKey) => {
      const deptRec = (!isOps && receivables)
        ? (receivables.byDept[deptKey] || { expectedRevenue: 0, paidRevenue: 0, debtPrevious: 0, debtInPeriod: 0, debtTotal: 0 })
        : null;
      const unassignedRec = (!isOps && receivables)
        ? (receivables.unassignedByDept[deptKey] || { expectedRevenue: 0, paidRevenue: 0, debtPrevious: 0, debtInPeriod: 0, debtTotal: 0 })
        : null;

      const base = {
        name,
        dept: deptKey,
        lead: leadMap[deptKey] || 'Chưa phân công',
        count: deptRows.find(d => d.dept_key === deptKey)?.total_members || 0,
        groups: teamRows
          .filter(t => t.dept === deptKey)
          .map(t => {
            if (isOps) return `${t.name} (${t.member_count} người)`;
            const tRev = receivables.byTeam[Number(t.id)]?.expectedRevenue || 0;
            return `${t.name} (${t.member_count} người - ${formatCurrency(tRev)} VNĐ)`;
          }),
      };

      if (!isOps && deptRec) {
        base.revenue = deptRec.expectedRevenue;
        base.expected_revenue = deptRec.expectedRevenue;
        base.paid_revenue = deptRec.paidRevenue;
        base.debt_previous = deptRec.debtPrevious;
        base.debt_in_period = deptRec.debtInPeriod;
        base.debt_total = deptRec.debtTotal;
        base.unassigned = {
          expected_revenue: unassignedRec.expectedRevenue,
          paid_revenue: unassignedRec.paidRevenue,
          debt_total: unassignedRec.debtTotal,
        };
      }
      return base;
    };

    const depts = [
      buildDeptStats('Ban Sale', 'Sale'),
      buildDeptStats('Ban Media', 'Media'),
      buildDeptStats('Ban HDV', 'HDV'),
    ];

    return res.status(200).json({
      success: true,
      data: depts,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/teams - Tạo đội nhóm mới
 */
exports.create = async (req, res, next) => {
  try {
    const { name, dept, leader_id } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: "Tên đội nhóm là bắt buộc." });
    }

    const validDept = dept === 'HDV' ? 'HDV' : dept === 'Media' ? 'Media' : 'Sale';

    const [result] = await pool.query(
      `INSERT INTO teams (name, dept, leader_id) VALUES (?, ?, ?)`,
      [name.trim(), validDept, leader_id ? Number(leader_id) : null]
    );

    const newTeamId = result.insertId;

    if (leader_id) {
      await pool.query(
        `INSERT IGNORE INTO team_members (team_id, user_id) VALUES (?, ?)`,
        [newTeamId, Number(leader_id)]
      );
    }

    return res.status(201).json({
      success: true,
      message: "Tạo đội nhóm mới thành công.",
      data: { id: newTeamId, name: name.trim(), dept: validDept, leader_id: leader_id ? Number(leader_id) : null },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/teams/:id - Cập nhật đội nhóm
 */
exports.update = async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    const { name, dept, leader_id } = req.body;

    await pool.query(
      `UPDATE teams
       SET name = COALESCE(?, name),
           dept = COALESCE(?, dept),
           leader_id = ?
       WHERE id = ?`,
      [name ? name.trim() : null, dept || null, leader_id ? Number(leader_id) : null, teamId]
    );

    if (leader_id) {
      await pool.query(
        `INSERT IGNORE INTO team_members (team_id, user_id) VALUES (?, ?)`,
        [teamId, Number(leader_id)]
      );
    }

    return res.status(200).json({
      success: true,
      message: "Cập nhật đội nhóm thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/teams/:id - Xóa đội nhóm
 */
exports.remove = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const teamId = Number(req.params.id);

    await conn.query(`DELETE FROM team_members WHERE team_id = ?`, [teamId]);
    await conn.query(`DELETE FROM team_member_requests WHERE team_id = ?`, [teamId]);
    await conn.query(`DELETE FROM teams WHERE id = ?`, [teamId]);

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã xóa đội nhóm thành công.",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * GET /api/v1/teams/:id/members - Danh sách thành viên của 1 đội nhóm (kèm thành viên chờ duyệt, doanh thu và hoa hồng)
 */
exports.getMembers = async (req, res, next) => {
  try {
    await ensureRequestsTable();
    const teamId = Number(req.params.id);
    const thang = req.query.thang || req.query.month;
    let monthCondition = '';
    const activeParams = [];
    const pendingParams = [];

    if (thang && thang !== 'tat-ca' && /^\d{4}-\d{2}$/.test(thang)) {
      const [y, m] = thang.split('-').map(Number);
      monthCondition = ' AND YEAR(b.created_at) = ? AND MONTH(b.created_at) = ?';
      activeParams.push(y, m);
      pendingParams.push(y, m);
    }
    activeParams.push(teamId);
    pendingParams.push(teamId);

    // 1. Thành viên chính thức (kể cả nhân sự đã nghỉ nếu còn phát sinh công nợ/doanh thu trong đội để tổng khớp bảng ngoài)
    const [rawTeamMembers] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department,
              u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              'active' as membership_status,
              NULL as request_id,
              NULL as requested_by_name,
              uso.custom_base_salary,
              COALESCE(uso.note, '') as custom_commission,
              COALESCE((
                SELECT SUM(COALESCE(b.paid_amount, 0))
                FROM bookings b
                WHERE b.creator_id = u.id AND b.status IN ('deposited', 'paid', 'completed', 'forfeited')
                ${monthCondition}
              ), 0) as commission_rev
       FROM users u
       JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE tm.team_id = ?
       ORDER BY u.full_name ASC`,
      activeParams
    );

    const isOps = (req.user?.role || '').toLowerCase() === 'operations';
    const receivables = !isOps
      ? await queryReceivablesSnapshot(pool, thang === 'tat-ca' ? { mode: 'tat-ca' } : { mode: 'month', ym: thang })
      : null;

    const activeMembers = rawTeamMembers.filter((m) => {
      if (String(m.status || '').toLowerCase() !== 'inactive') return true;
      if (isOps || !receivables) return false;
      const uRec = receivables.byUser[Number(m.id)];
      return uRec && (uRec.expectedRevenue > 0 || uRec.paidRevenue > 0 || uRec.debtTotal > 0);
    });

    // 2. Yêu cầu đang chờ duyệt
    const [pendingMembers] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department,
              u.status, u.avatar_initials, u.avatar_color,
              DATE_FORMAT(u.created_at, '%d/%m/%Y') as joined_date,
              'pending' as membership_status,
              tmr.id as request_id,
              req_u.full_name as requested_by_name,
              uso.custom_base_salary,
              COALESCE(uso.note, '') as custom_commission,
              COALESCE((
                SELECT SUM(COALESCE(b.paid_amount, 0))
                FROM bookings b
                WHERE b.creator_id = u.id AND b.status IN ('deposited', 'paid', 'completed', 'forfeited')
                ${monthCondition}
              ), 0) as commission_rev
       FROM team_member_requests tmr
       JOIN users u ON tmr.user_id = u.id
       JOIN users req_u ON tmr.requested_by = req_u.id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE tmr.team_id = ? AND tmr.status = 'pending' AND u.status != 'inactive'
       ORDER BY tmr.id DESC`,
      pendingParams
    );

    let teamLeaderId = null;
    const allLeaderIds = new Set();
    if (!isOps) {
      const [[teamInfo]] = await pool.query(
        `SELECT id, leader_id FROM teams WHERE id = ? LIMIT 1`,
        [teamId]
      );
      teamLeaderId = teamInfo?.leader_id ? Number(teamInfo.leader_id) : null;
      const [leaderRows] = await pool.query(
        `SELECT DISTINCT leader_id FROM teams WHERE leader_id IS NOT NULL`
      );
      for (const lr of leaderRows) {
        if (lr.leader_id) allLeaderIds.add(Number(lr.leader_id));
      }
    }

    const computeMemberCommission = (m, isActiveMember = true) => {
      const rev = Number(m.commission_rev) || 0;
      const isSale = (m.role === 'nv_sale' || m.role === 'lead_sale') ||
        (!String(m.department || '').includes('HDV') && !String(m.department || '').includes('Media'));
      if (!isSale) {
        return { personalCommission: 0, teamCommission: 0, totalCommission: 0 };
      }

      const isLeaderOfTeam = isActiveMember && teamLeaderId !== null && Number(m.id) === teamLeaderId;
      let teamRevEligible = 0;
      if (isLeaderOfTeam) {
        teamRevEligible = activeMembers
          .filter((other) => {
            const otherId = Number(other.id);
            if (otherId === Number(m.id)) return false;
            if (allLeaderIds.has(otherId)) return false;
            return true;
          })
          .reduce((sum, other) => sum + (Number(other.commission_rev) || 0), 0);
      }

      return calculateSaleCommissionBreakdown({
        personalRevenue: rev,
        teamRevenueEligible: teamRevEligible,
        user: {
          id: m.id,
          full_name: m.full_name,
          level: m.level,
          role: m.role,
          custom_commission_rate: m.custom_commission,
        },
        isLeaderOfTeam,
      });
    };

    const formattedActive = activeMembers.map((m) => {
      const item = { ...m };
      delete item.commission_rev;
      if (isOps) {
        delete item.revenue;
        delete item.expected_revenue;
        delete item.paid_revenue;
        delete item.debt_previous;
        delete item.debt_in_period;
        delete item.debt_total;
        delete item.custom_base_salary;
        delete item.custom_commission;
        delete item.commission_personal;
        delete item.commission_team;
        delete item.commission_amount;
      } else {
        const uRec = receivables.byUser[Number(m.id)] || {
          expectedRevenue: 0,
          paidRevenue: 0,
          debtPrevious: 0,
          debtInPeriod: 0,
          debtTotal: 0,
        };
        item.revenue = uRec.expectedRevenue;
        item.expected_revenue = uRec.expectedRevenue;
        item.paid_revenue = uRec.paidRevenue;
        item.debt_previous = uRec.debtPrevious;
        item.debt_in_period = uRec.debtInPeriod;
        item.debt_total = uRec.debtTotal;
        item.commission_rate = getCommissionRate(m.level, m.role, m.department, m.custom_commission);
        const comm = computeMemberCommission(m, true);
        item.commission_personal = comm.personalCommission;
        item.commission_team = comm.teamCommission;
        item.commission_amount = comm.totalCommission;
      }
      return item;
    });

    const formattedPending = pendingMembers.map((m) => {
      const item = { ...m };
      delete item.commission_rev;
      if (isOps) {
        delete item.revenue;
        delete item.expected_revenue;
        delete item.paid_revenue;
        delete item.debt_previous;
        delete item.debt_in_period;
        delete item.debt_total;
        delete item.custom_base_salary;
        delete item.custom_commission;
        delete item.commission_personal;
        delete item.commission_team;
        delete item.commission_amount;
      } else {
        item.revenue = 0;
        item.expected_revenue = 0;
        item.paid_revenue = 0;
        item.debt_previous = 0;
        item.debt_in_period = 0;
        item.debt_total = 0;
        item.commission_rate = getCommissionRate(m.level, m.role, m.department, m.custom_commission);
        const comm = computeMemberCommission(m, false);
        item.commission_personal = comm.personalCommission;
        item.commission_team = 0;
        item.commission_amount = comm.personalCommission;
      }
      return item;
    });

    return res.status(200).json({
      success: true,
      data: [...formattedActive, ...formattedPending],
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/teams/:id/members - Thêm nhân sự vào đội nhóm (Founder & Operations: trực tiếp; Leader: cần duyệt)
 */
exports.addMember = async (req, res, next) => {
  try {
    await ensureRequestsTable();
    const teamId = Number(req.params.id);
    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ success: false, message: "ID nhân sự là bắt buộc." });
    }

    const userId = Number(user_id);
    const userRole = (req.user?.role || '').toLowerCase();
    const isFounder = userRole === 'founder' || userRole === 'admin' || userRole === 'superadmin' || userRole === 'operations';

    // 1. Kiểm tra nhân sự có tồn tại không
    const [[targetUser]] = await pool.query(`SELECT id, full_name, role, department FROM users WHERE id = ?`, [userId]);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân viên." });
    }

    if (isFounder) {
      // Founder có toàn quyền thêm trực tiếp
      await pool.query(`DELETE FROM team_members WHERE user_id = ?`, [userId]);
      await pool.query(
        `INSERT INTO team_members (team_id, user_id) VALUES (?, ?)`,
        [teamId, userId]
      );
      await pool.query(
        `UPDATE team_member_requests SET status = 'approved', reviewed_by = ? WHERE user_id = ? AND team_id = ?`,
        [req.user.id, userId, teamId]
      );

      return res.status(200).json({
        success: true,
        message: `Đã thêm nhân viên [${targetUser.full_name}] vào đội nhóm thành công!`,
        data: { approved: true, user_id: userId, team_id: teamId },
      });
    }

    // 2. Nếu là Trưởng nhóm (Leader): Cần kiểm tra nhân sự chưa vào đội nào và tạo yêu cầu chờ Admin duyệt
    const [[existingMember]] = await pool.query(
      `SELECT tm.team_id, t.name as team_name
       FROM team_members tm
       JOIN teams t ON tm.team_id = t.id
       WHERE tm.user_id = ? LIMIT 1`,
      [userId]
    );

    if (existingMember) {
      return res.status(400).json({
        success: false,
        message: `Nhân sự [${targetUser.full_name}] hiện đã thuộc đội [${existingMember.team_name}]. Vui lòng liên hệ Admin nếu muốn chuyển đội.`,
      });
    }

    // Kiểm tra xem đã có yêu cầu chờ duyệt chưa
    const [[existingPending]] = await pool.query(
      `SELECT id FROM team_member_requests WHERE user_id = ? AND team_id = ? AND status = 'pending' LIMIT 1`,
      [userId, teamId]
    );

    if (existingPending) {
      return res.status(400).json({
        success: false,
        message: `Nhân sự [${targetUser.full_name}] đang có yêu cầu chờ Admin duyệt vào đội này.`,
      });
    }

    // Tạo yêu cầu chờ duyệt
    const [reqResult] = await pool.query(
      `INSERT INTO team_member_requests (team_id, user_id, requested_by, status)
       VALUES (?, ?, ?, 'pending')`,
      [teamId, userId, req.user.id]
    );

    return res.status(200).json({
      success: true,
      message: `Đã gửi đề xuất thêm nhân sự [${targetUser.full_name}] vào đội nhóm. Yêu cầu đang chờ Founder / Admin phê duyệt!`,
      data: { approved: false, pending: true, request_id: reqResult.insertId },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/teams/:id/members/:userId - Gỡ nhân sự khỏi đội nhóm
 */
exports.removeMember = async (req, res, next) => {
  try {
    await ensureRequestsTable();
    const teamId = Number(req.params.id);
    const userId = Number(req.params.userId);

    await pool.query(
      `DELETE FROM team_members WHERE team_id = ? AND user_id = ?`,
      [teamId, userId]
    );

    await pool.query(
      `DELETE FROM team_member_requests WHERE team_id = ? AND user_id = ?`,
      [teamId, userId]
    );

    return res.status(200).json({
      success: true,
      message: "Đã xóa nhân viên khỏi đội nhóm.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/teams/requests - Lấy danh sách yêu cầu thêm thành viên đang chờ duyệt (Founder)
 */
exports.getRequests = async (req, res, next) => {
  try {
    await ensureRequestsTable();
    const [requests] = await pool.query(`
      SELECT tmr.id, tmr.team_id, t.name as team_name, t.dept as team_dept,
             tmr.user_id, u.full_name as user_name, u.email as user_email, u.level as user_level, u.role as user_role,
             tmr.requested_by, req_u.full_name as requested_by_name,
             tmr.status, DATE_FORMAT(tmr.created_at, '%d/%m/%Y %H:%i') as created_at
      FROM team_member_requests tmr
      JOIN teams t ON tmr.team_id = t.id
      JOIN users u ON tmr.user_id = u.id
      JOIN users req_u ON tmr.requested_by = req_u.id
      WHERE tmr.status = 'pending'
      ORDER BY tmr.id DESC
    `);

    return res.status(200).json({
      success: true,
      data: requests,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/teams/requests/:requestId/approve - Phê duyệt yêu cầu thêm thành viên vào đội
 */
exports.approveRequest = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await ensureRequestsTable();
    await conn.beginTransaction();

    const requestId = Number(req.params.requestId);
    const [[requestRow]] = await conn.query(
      `SELECT * FROM team_member_requests WHERE id = ? AND status = 'pending' LIMIT 1`,
      [requestId]
    );

    if (!requestRow) {
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy yêu cầu hoặc yêu cầu đã được xử lý." });
    }

    // Cập nhật trạng thái yêu cầu
    await conn.query(
      `UPDATE team_member_requests SET status = 'approved', reviewed_by = ? WHERE id = ?`,
      [req.user.id, requestId]
    );

    // Gỡ khỏi đội cũ (nếu có) và thêm vào đội mới
    await conn.query(`DELETE FROM team_members WHERE user_id = ?`, [requestRow.user_id]);
    await conn.query(
      `INSERT INTO team_members (team_id, user_id) VALUES (?, ?)`,
      [requestRow.team_id, requestRow.user_id]
    );

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã phê duyệt nhân viên vào đội nhóm thành công!",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/teams/requests/:requestId/reject - Từ chối yêu cầu thêm thành viên vào đội
 */
exports.rejectRequest = async (req, res, next) => {
  try {
    await ensureRequestsTable();
    const requestId = Number(req.params.requestId);

    const [result] = await pool.query(
      `UPDATE team_member_requests SET status = 'rejected', reviewed_by = ? WHERE id = ? AND status = 'pending'`,
      [req.user.id, requestId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Không tìm thấy yêu cầu hoặc yêu cầu đã được xử lý." });
    }

    return res.status(200).json({
      success: true,
      message: "Đã từ chối yêu cầu gia nhập đội nhóm.",
    });
  } catch (error) {
    next(error);
  }
};

