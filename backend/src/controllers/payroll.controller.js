const pool = require("../config/db");

function getVietnamCurrentPeriod() {
  const vnStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  return vnStr.substring(0, 7); // 'YYYY-MM'
}
const { logAudit } = require("../utils/audit.util");
const { ROLES } = require("../config/rbac");
const {
  getCommissionPolicy,
  getUserCommissionRate,
  getLeaderTeamCommissionRate,
  calcPersonalCommission,
  calcTeamCommission,
  queryPersonalPaidRevenue,
  queryTeamRevenueExcludingLeader,
  resolveSaleTeamRevenue,
} = require("../config/commissionPolicy");
const { queryReceivablesSnapshot, normalizeDeptKey } = require("../utils/receivables.util");

/**
 * Helper to compute default base salary based on role and level
 */
function getDefaultBaseSalary(role, level) {
  return 0;
}

/**
 * Shared helper to compute live dynamic salary & commissions for an employee in a given period (YYYY-MM)
 */
async function calculateUserSalary(pool, u, periodMonth) {
  let base = (u.custom_base_salary !== null && u.custom_base_salary !== undefined)
    ? Number(u.custom_base_salary)
    : getDefaultBaseSalary(u.role, u.level);

  let commPersonal = 0;
  let commTeam = 0;
  let tour_allowance = 0;
  let teamRevenueTotal = 0;
  let teamRevenueEligible = 0;
  let revenue = 0;
  let dealCount = 0;
  let toursCount = 0;

  let teamNote = null;
  let hasOwnTeam = false;
  let conflictWarning = null;

  let policy = null;

  if (u.role === 'nv_sale' || u.role === 'lead_sale') {
    const paidStats = await queryPersonalPaidRevenue(pool, u.id, periodMonth);
    revenue = paidStats.revenue;
    dealCount = paidStats.deals;
    policy = getCommissionPolicy(u);

    if (!policy.valid) {
      console.warn(`[PAYROLL CALC] Không thể tính hoa hồng cho User ID ${u.id} (${u.full_name}) do cấp bậc chưa hợp lệ: ${policy.error}`);
      commPersonal = 0;
      commTeam = 0;
    } else {
      commPersonal = calcPersonalCommission(revenue, policy);

      if (policy.code === 's4' || policy.code === 's5') {
        const teamRes = await resolveSaleTeamRevenue(pool, u.id, policy, revenue, periodMonth);
        teamRevenueTotal = teamRes.teamRevenueTotal;
        teamRevenueEligible = teamRes.teamRevenueMembers;
        commTeam = teamRes.teamCommission;
        teamNote = teamRes.teamNote;
        hasOwnTeam = teamRes.hasOwnTeam;
        conflictWarning = teamRes.conflictWarning;
      } else if (policy.isLeader) {
        const [ledTeams] = await pool.query(
          `SELECT id FROM teams WHERE leader_id = ?`,
          [u.id]
        );
        const ledTeamIds = ledTeams.map(t => t.id);
        const teamIdsToQuery = ledTeamIds.length > 0 ? ledTeamIds : (u.team_id ? [u.team_id] : []);
        const teamStats = await queryTeamRevenueExcludingLeader(
          pool,
          teamIdsToQuery,
          u.id,
          periodMonth
        );
        teamRevenueTotal = teamStats.teamRevenueTotal;
        teamRevenueEligible = teamStats.teamRevenueEligible;
        commTeam = calcTeamCommission(teamRevenueEligible, policy, true);
        hasOwnTeam = ledTeamIds.length > 0;
      }
    }
  } else if (u.role === 'nv_hdv' || u.role === 'lead_hdv') {
    const [tourRows] = await pool.query(
      `SELECT COUNT(*) as tours
       FROM tour_schedules
       WHERE (guide_id = ? OR guide_ids LIKE ?) AND DATE_FORMAT(start_date, '%Y-%m') = ? AND status != 'cancelled'`,
      [u.id, `%"${u.id}"%`, periodMonth]
    );
    toursCount = Number(tourRows[0]?.tours) || 0;
    const perTour = u.role === 'lead_hdv' ? 350000 : (u.level && u.level.includes('Senior')) ? 300000 : 250000;
    tour_allowance = toursCount * perTour;
  }

  const totalComm = commPersonal + commTeam + tour_allowance;
  const net = base + totalComm;

  let commissionRateText = u.custom_commission_rate;
  if (u.role === 'nv_sale' || u.role === 'lead_sale') {
    commissionRateText = policy?.commissionText || u.custom_commission_rate;
  } else if (u.role === 'nv_hdv' || u.role === 'lead_hdv') {
    commissionRateText = u.role === 'lead_hdv' ? '350k/tour + phụ cấp lead' : '250k/tour';
  } else if (u.role === 'operations') {
    commissionRateText = 'Theo quy chế vận hành';
  }

  return {
    base,
    comm: totalComm,
    commission_personal: commPersonal,
    commission_team: commTeam,
    tour_allowance,
    revenue,
    dealCount,
    tours: toursCount,
    team_revenue_total: teamRevenueTotal,
    team_revenue_eligible: teamRevenueEligible,
    team_note: teamNote,
    has_team: hasOwnTeam,
    conflict_warning: conflictWarning,
    bonus: 0,
    deductions: 0,
    net,
    policy,
    commission_rate: commissionRateText,
  };
}

/**
 * GET /api/v1/payroll/me - Chi tiết lương cá nhân tháng hiện tại và lịch sử lương
 */
exports.getMySalary = async (req, res, next) => {
  try {
    if ((req.user?.role || '').toLowerCase() === 'operations') {
      return res.status(403).json({
        success: false,
        message: 'Vai trò Vận hành không có quyền truy cập bảng lương.',
      });
    }

    const userId = req.user.id;
    const currentPeriodYm = getVietnamCurrentPeriod();
    const requestedPeriod = (req.query?.period && /^\d{4}-\d{2}$/.test(req.query.period))
      ? req.query.period
      : currentPeriodYm;
    const [curYear, curMonth] = requestedPeriod.split('-');
    const curPeriod = requestedPeriod;

    // 1. Get user details
    const [userRows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.level, u.department,
              u.avatar_initials, u.avatar_color,
              uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate,
              COALESCE(tm.team_id, t_lead.id) as team_id,
              COALESCE(t_member.name, t_lead.name) as team_name
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_member ON tm.team_id = t_member.id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ?
       LIMIT 1`,
      [userId]
    );

    if (!userRows.length) {
      return res.status(404).json({ success: false, message: 'Người dùng không tồn tại' });
    }
    const user = userRows[0];

    // 2. Check existing payroll record for current period
    const [existingRecord] = await pool.query(
      `SELECT pr.*, pp.period_name, pp.payment_date, pp.status as period_status
       FROM payroll_records pr
       JOIN payroll_periods pp ON pr.period_id = pp.id
       WHERE pr.user_id = ? AND pp.period_name = ?
       LIMIT 1`,
      [userId, curPeriod]
    );

    let currentMonthData = null;

    if (existingRecord.length > 0) {
      const rec = existingRecord[0];
      const paidStats = await queryPersonalPaidRevenue(pool, userId, curPeriod);
      currentMonthData = {
        period: rec.period_name,
        month: `Tháng ${parseInt(curMonth, 10)}/${curYear}`,
        base_salary: Number(rec.base_salary) || 0,
        commission_personal: Number(rec.commission_personal) || 0,
        commission_team: Number(rec.commission_team) || 0,
        tour_allowance: Number(rec.tour_allowance) || 0,
        bonus: Number(rec.bonus) || 0,
        deductions: Number(rec.deductions) || 0,
        net_salary: Number(rec.net_salary) || 0,
        status: rec.status,
        payment_date: rec.payment_date || `${curPeriod}-25`,
        revenue: paidStats.revenue,
        dealCount: paidStats.deals,
        tours: 0,
      };
    } else {
      const calc = await calculateUserSalary(pool, user, curPeriod);
      currentMonthData = {
        period: curPeriod,
        month: `Tháng ${parseInt(curMonth, 10)}/${curYear}`,
        base_salary: calc.base,
        commission_personal: calc.commission_personal,
        commission_team: calc.commission_team,
        tour_allowance: calc.tour_allowance,
        bonus: calc.bonus,
        deductions: calc.deductions,
        net_salary: calc.net,
        status: 'draft',
        payment_date: `${curPeriod}-25`,
        revenue: calc.revenue,
        dealCount: calc.dealCount,
        tours: calc.tours,
        team_revenue_total: calc.team_revenue_total,
        team_revenue_eligible: calc.team_revenue_eligible,
        team_note: calc.team_note,
        has_team: calc.has_team,
        conflict_warning: calc.conflict_warning,
        policy_status: calc.policy?.statusLabel || 'Chưa xác định',
      };
    }

    // 3. Query Past Salary History from payroll_records (excluding current period)
    const [historyRows] = await pool.query(
      `SELECT pr.*, pp.period_name, pp.payment_date, pp.status as period_status
       FROM payroll_records pr
       JOIN payroll_periods pp ON pr.period_id = pp.id
       WHERE pr.user_id = ? AND pp.period_name != ?
       ORDER BY pp.period_name DESC`,
      [userId, curPeriod]
    );

    const history = historyRows.map((r) => {
      const parts = r.period_name.split('-');
      const mStr = parts.length === 2 ? `Tháng ${parseInt(parts[1], 10)}/${parts[0]}` : r.period_name;
      return {
        id: r.id,
        period: r.period_name,
        month: mStr,
        base: Number(r.base_salary) || 0,
        comm: (Number(r.commission_personal) || 0) + (Number(r.commission_team) || 0),
        commission_personal: Number(r.commission_personal) || 0,
        commission_team: Number(r.commission_team) || 0,
        allowance: Number(r.tour_allowance) || 0,
        bonus: Number(r.bonus) || 0,
        deductions: Number(r.deductions) || 0,
        total: Number(r.net_salary) || 0,
        status: r.status === 'paid' ? 'Đã chi trả' : 'Chờ duyệt',
        payment_date: r.payment_date,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: user.id,
          name: user.full_name,
          role: user.role,
          level: user.level,
          department: user.department,
          phone: user.phone,
          email: user.email,
          team_id: user.team_id,
          team_name: user.team_name,
          custom_commission_rate: user.custom_commission_rate,
        },
        currentMonth: currentMonthData,
        history, // If no records in database, this is []
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/payroll - Danh sách bảng lương tháng (Founder & Ban Giám Đốc)
 */
exports.list = async (req, res, next) => {
  try {
    if ((req.user?.role || '').toLowerCase() === 'operations') {
      return res.status(403).json({
        success: false,
        message: 'Vai trò Vận hành không có quyền truy cập bảng lương.',
      });
    }

    const { period } = req.query;
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const periodMonth = period || `${curYear}-${curMonth}`;

    // 1. Query all saved payroll_records for this period
    const [savedRows] = await pool.query(
      `SELECT pr.id, pp.period_name as period, pr.user_id, u.full_name as name, u.role, u.department as dept,
              u.avatar_initials as av, u.status as user_status, u.level,
              pr.base_salary as base,
              (pr.commission_personal + pr.commission_team) as comm,
              pr.commission_personal, pr.commission_team, pr.tour_allowance,
              pr.bonus, pr.deductions, pr.net_salary as net, pr.status,
              pr.approved_by, pr.approved_at,
              COALESCE(uso.note, '') as custom_commission_rate,
              COALESCE(tm.team_id, t_lead.id) as team_id
       FROM payroll_records pr
       JOIN payroll_periods pp ON pr.period_id = pp.id
       JOIN users u ON pr.user_id = u.id
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE pp.period_name = ? AND u.role NOT IN ('founder', 'admin') AND u.id != 1
       ORDER BY pr.id ASC`,
      [periodMonth]
    );

    const savedMap = new Map();
    for (const r of savedRows) {
      savedMap.set(r.user_id, r);
    }

    // 2. Query all active users that belong to payroll (excluding founder, admin, u.id != 1)
    const [activeUsers] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.department, u.level, u.avatar_initials, u.status as user_status,
              uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate,
              COALESCE(tm.team_id, t_lead.id) as team_id
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.status = 'active' AND u.role NOT IN ('founder', 'admin') AND u.id != 1
       ORDER BY u.id ASC`
    );

    const activeMap = new Map(activeUsers.map(u => [u.id, u]));

    // 3. Smart Merge:
    // Any user with a saved record in this period (even if subsequently locked/leave) MUST remain in history!
    // Plus all active employees who do not have a saved record yet (calculated dynamically).
    const allUserIds = new Set([
      ...savedRows.map(r => r.user_id),
      ...activeUsers.map(u => u.id),
    ]);

    const mergedRows = await Promise.all(Array.from(allUserIds).map(async (userId) => {
      if (savedMap.has(userId)) {
        // User has a saved record in DB for this period: use saved numbers (LOCKED, DO NOT recalculate)
        const s = savedMap.get(userId);
        const policy = getCommissionPolicy({ level: s.level, role: s.role, custom_commission_rate: s.custom_commission_rate });
        let commRateText = s.custom_commission_rate;
        if (s.role === 'nv_sale' || s.role === 'lead_sale') {
          commRateText = policy?.commissionText || s.custom_commission_rate;
        } else if (s.role === 'nv_hdv' || s.role === 'lead_hdv') {
          commRateText = s.role === 'lead_hdv' ? '350k/tour + phụ cấp lead' : '250k/tour';
        } else if (s.role === 'operations') {
          commRateText = 'Theo quy chế vận hành';
        }

        const totalComm = (Number(s.commission_personal) || 0) + (Number(s.commission_team) || 0) + (Number(s.tour_allowance) || 0);

        return {
          id: s.id, // payroll_records.id
          record_id: s.id,
          user_id: s.user_id,
          name: s.name,
          role: s.role,
          level: s.level,
          dept: s.dept,
          av: s.av || (s.name?.split(' ').map(w => w[0]).slice(-2).join('').toUpperCase() || 'NV'),
          base: Number(s.base) || 0,
          comm: totalComm,
          commission_personal: Number(s.commission_personal) || 0,
          commission_team: Number(s.commission_team) || 0,
          tour_allowance: Number(s.tour_allowance) || 0,
          bonus: Number(s.bonus) || 0,
          deductions: Number(s.deductions) || 0,
          net: Number(s.net) || 0,
          status: s.status, // e.g. 'approved'
          is_saved: true,
          commission_rate: commRateText,
        };
      }

      // User does NOT have a saved record: must be active user, calculate dynamically
      const u = activeMap.get(userId);
      if (!u) return null;

      const calc = await calculateUserSalary(pool, u, periodMonth);
      return {
        id: u.id,
        record_id: null,
        user_id: u.id,
        name: u.full_name,
        role: u.role,
        level: u.level,
        dept: u.department,
        av: u.avatar_initials || (u.full_name?.split(' ').map(w => w[0]).slice(-2).join('').toUpperCase() || 'NV'),
        base: calc.base,
        comm: calc.comm,
        commission_personal: calc.commission_personal,
        commission_team: calc.commission_team,
        tour_allowance: calc.tour_allowance,
        team_revenue_total: calc.team_revenue_total,
        team_revenue_eligible: calc.team_revenue_eligible,
        team_note: calc.team_note,
        has_team: calc.has_team,
        conflict_warning: calc.conflict_warning,
        bonus: calc.bonus,
        deductions: calc.deductions,
        net: calc.net,
        status: 'draft',
        is_saved: false,
        commission_rate: calc.commission_rate,
      };
    }));

    const validRows = mergedRows.filter(Boolean).sort((a, b) => a.user_id - b.user_id);

    // Query receivables snapshot for period (by tour departure start_date)
    const receivables = await queryReceivablesSnapshot(pool, { mode: 'month', ym: periodMonth });
    const presentUserIds = new Set();

    const enrichedRows = validRows.map((row) => {
      const uid = Number(row.user_id);
      if (uid) presentUserIds.add(uid);
      const isSaleDept = normalizeDeptKey({ department: row.dept, role: row.role }) === 'Sale';
      const rec = uid ? receivables.byUser[uid] : null;
      return {
        ...row,
        is_sale_dept: isSaleDept,
        expected_revenue: isSaleDept ? (rec ? rec.expectedRevenue : 0) : null,
        paid_revenue: isSaleDept ? (rec ? rec.paidRevenue : 0) : null,
        debt_previous: isSaleDept ? (rec ? rec.debtPrevious : 0) : null,
        debt_in_period: isSaleDept ? (rec ? rec.debtInPeriod : 0) : null,
        debt_total: isSaleDept ? (rec ? rec.debtTotal : 0) : null,
      };
    });

    // Add "Nhân sự đã nghỉ" row if any inactive/locked/missing Ban Sale users have receivables in this period
    const inactiveSaleUsers = Object.values(receivables.byUser).filter((u) => {
      if (!u.isSaleDept) return false;
      if (presentUserIds.has(Number(u.userId))) return false;
      return u.expectedRevenue > 0 || u.paidRevenue > 0 || u.debtTotal > 0;
    });

    if (inactiveSaleUsers.length > 0) {
      const inactiveAgg = inactiveSaleUsers.reduce(
        (acc, u) => {
          acc.expectedRevenue += u.expectedRevenue;
          acc.paidRevenue += u.paidRevenue;
          acc.debtPrevious += u.debtPrevious;
          acc.debtInPeriod += u.debtInPeriod;
          acc.debtTotal += u.debtTotal;
          acc.userIds.push(u.userId);
          return acc;
        },
        { expectedRevenue: 0, paidRevenue: 0, debtPrevious: 0, debtInPeriod: 0, debtTotal: 0, userIds: [] }
      );
      enrichedRows.push({
        id: 'inactive-sale-summary',
        record_id: null,
        user_id: 'inactive-sale-summary',
        name: 'Nhân sự đã nghỉ',
        role: 'nv_sale',
        level: 'Đã nghỉ / Khóa',
        dept: 'Sale',
        av: 'NN',
        base: 0,
        comm: 0,
        commission_personal: 0,
        commission_team: 0,
        tour_allowance: 0,
        bonus: 0,
        deductions: 0,
        net: 0,
        status: 'inactive_summary',
        is_saved: true,
        is_inactive_summary: true,
        is_sale_dept: true,
        commission_rate: '—',
        expected_revenue: inactiveAgg.expectedRevenue,
        paid_revenue: inactiveAgg.paidRevenue,
        debt_previous: inactiveAgg.debtPrevious,
        debt_in_period: inactiveAgg.debtInPeriod,
        debt_total: inactiveAgg.debtTotal,
        inactive_user_ids: inactiveAgg.userIds,
      });
    }

    const saleDeptSummary = receivables.byDept?.Sale || {
      expectedRevenue: 0,
      paidRevenue: 0,
      debtPrevious: 0,
      debtInPeriod: 0,
      debtTotal: 0,
    };

    return res.status(200).json({
      success: true,
      data: enrichedRows,
      summary: {
        period: periodMonth,
        sale_expected_revenue: saleDeptSummary.expectedRevenue,
        sale_paid_revenue: saleDeptSummary.paidRevenue,
        sale_debt_previous: saleDeptSummary.debtPrevious,
        sale_debt_in_period: saleDeptSummary.debtInPeriod,
        sale_debt_total: saleDeptSummary.debtTotal,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/payroll/receivables/:userId - Danh sách booking còn dư nợ của nhân sự (Chỉ Founder)
 * Không trả về CCCD và số điện thoại.
 */
exports.getUserReceivableOrders = async (req, res, next) => {
  try {
    const role = (req.user?.role || '').toLowerCase();
    if (role !== 'founder' && role !== 'admin' && role !== 'superadmin') {
      return res.status(403).json({
        success: false,
        message: 'Chỉ Founder mới có quyền xem chi tiết đơn công nợ.',
      });
    }

    const rawUserId = String(req.params.userId || '').trim();
    const currentPeriodYm = getVietnamCurrentPeriod();
    const periodMonth = (req.query?.period && /^\d{4}-\d{2}$/.test(req.query.period))
      ? req.query.period
      : currentPeriodYm;

    const receivables = await queryReceivablesSnapshot(pool, { mode: 'month', ym: periodMonth });

    let orders = [];
    if (rawUserId === 'inactive-sale-summary') {
      const [activeUsers] = await pool.query(
        `SELECT id FROM users WHERE status = 'active' AND role NOT IN ('founder', 'admin') AND id != 1`
      );
      const activeSet = new Set(activeUsers.map((u) => Number(u.id)));
      const [savedRows] = await pool.query(
        `SELECT pr.user_id
         FROM payroll_records pr
         JOIN payroll_periods pp ON pr.period_id = pp.id
         WHERE pp.period_name = ?`,
        [periodMonth]
      );
      for (const s of savedRows) activeSet.add(Number(s.user_id));

      for (const u of Object.values(receivables.byUser)) {
        if (u.isSaleDept && !activeSet.has(Number(u.userId))) {
          orders.push(...(u.unpaidBookings || []));
        }
      }
      orders.sort((a, b) => b.remaining - a.remaining || a.booking_id - b.booking_id);
    } else {
      const targetUserId = Number(rawUserId);
      if (!targetUserId || isNaN(targetUserId)) {
        return res.status(400).json({ success: false, message: 'ID nhân sự không hợp lệ.' });
      }
      orders = receivables.byUser[targetUserId]?.unpaidBookings || [];
    }

    // Explicitly strip any PII (no CCCD, no phone)
    const sanitizedOrders = orders.map((o) => ({
      booking_id: o.booking_id,
      booking_code: o.booking_code,
      customer_name: o.customer_name,
      tour_name: o.tour_name,
      schedule_label: o.schedule_label,
      start_date: o.start_date,
      seats: o.seats,
      sale_price: o.sale_price,
      paid_amount: o.paid_amount,
      remaining: o.remaining,
      period_label: o.period_label,
      creator_id: o.creator_id,
      creator_name: o.creator_name,
    }));

    return res.status(200).json({
      success: true,
      data: {
        user_id: rawUserId,
        period: periodMonth,
        orders: sanitizedOrders,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/payroll/records/:id/approve - Duyệt lương từng nhân viên (Idempotent)
 * :id can be either user_id or payroll_records.id
 */
exports.approveRecord = async (req, res, next) => {
  try {
    if ((req.user?.role || '').toLowerCase() === 'operations') {
      return res.status(403).json({
        success: false,
        message: 'Vai trò Vận hành không có quyền duyệt bảng lương.',
      });
    }

    const targetId = Number(req.params.id);
    const periodMonth = req.body?.period || req.query?.period;
    if (!periodMonth || !/^\d{4}-\d{2}$/.test(periodMonth)) {
      return res.status(400).json({
        success: false,
        message: 'Kỳ lương (period) là bắt buộc và phải có định dạng YYYY-MM.',
      });
    }

    const currentPeriodYm = getVietnamCurrentPeriod();
    if (periodMonth > currentPeriodYm) {
      return res.status(400).json({
        success: false,
        message: 'Không thể phê duyệt bảng lương cho kỳ tương lai.',
      });
    }

    // 1. Ensure payroll_periods exists for periodMonth
    let [periods] = await pool.query('SELECT id, period_name FROM payroll_periods WHERE period_name = ? LIMIT 1', [periodMonth]);
    let periodId;
    if (periods.length > 0) {
      periodId = periods[0].id;
    } else {
      const [insertPeriod] = await pool.query('INSERT INTO payroll_periods (period_name, status) VALUES (?, "open")', [periodMonth]);
      periodId = insertPeriod.insertId;
    }

    // 2. Check if a record exists for this targetId either by pr.id = targetId OR (pr.period_id = periodId AND pr.user_id = targetId)
    const [existing] = await pool.query(
      `SELECT pr.* FROM payroll_records pr WHERE pr.id = ? OR (pr.period_id = ? AND pr.user_id = ?) LIMIT 1`,
      [targetId, periodId, targetId]
    );

    if (existing.length > 0) {
      const rec = existing[0];
      await pool.query(
        `UPDATE payroll_records SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?`,
        [req.user.id, rec.id]
      );
    } else {
      // It's a user_id without a saved record yet!
      const [userRows] = await pool.query(
        `SELECT u.id, u.full_name, u.role, u.department, u.level, u.avatar_initials,
                uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate,
                COALESCE(tm.team_id, t_lead.id) as team_id
         FROM users u
         LEFT JOIN team_members tm ON u.id = tm.user_id
         LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
         LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
         WHERE u.id = ? AND u.role NOT IN ('founder', 'admin') AND u.id != 1
         LIMIT 1`,
        [targetId]
      );

      if (!userRows.length) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự hợp lệ để duyệt lương.' });
      }

      const u = userRows[0];
      const calc = await calculateUserSalary(pool, u, periodMonth);

      await pool.query(
        `INSERT INTO payroll_records
         (period_id, user_id, base_salary, commission_personal, commission_team, tour_allowance, bonus, deductions, net_salary, status, approved_by, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, NOW())`,
        [
          periodId,
          u.id,
          calc.base,
          calc.commission_personal,
          calc.commission_team,
          calc.tour_allowance,
          calc.bonus,
          calc.deductions,
          calc.net,
          req.user.id,
        ]
      );
    }

    await logAudit({
      userId: req.user.id,
      action: 'APPROVE_PAYROLL_RECORD',
      targetEntity: 'payroll_records',
      targetId,
      newValues: { status: 'approved', period: periodMonth },
      req,
    });

    return res.status(200).json({
      success: true,
      message: "Đã duyệt bảng lương nhân sự thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/payroll/approve-all - Duyệt toàn bộ bảng lương trong kỳ (Idempotent)
 */
exports.approveAll = async (req, res, next) => {
  try {
    if ((req.user?.role || '').toLowerCase() === 'operations') {
      return res.status(403).json({
        success: false,
        message: 'Vai trò Vận hành không có quyền duyệt bảng lương.',
      });
    }

    const periodMonth = req.body?.period || req.query?.period;
    if (!periodMonth || !/^\d{4}-\d{2}$/.test(periodMonth)) {
      return res.status(400).json({
        success: false,
        message: 'Kỳ lương (period) là bắt buộc và phải có định dạng YYYY-MM.',
      });
    }

    const currentPeriodYm = getVietnamCurrentPeriod();
    if (periodMonth > currentPeriodYm) {
      return res.status(400).json({
        success: false,
        message: 'Không thể phê duyệt bảng lương cho kỳ tương lai.',
      });
    }

    // 1. Ensure payroll_periods exists
    let [periods] = await pool.query('SELECT id, period_name FROM payroll_periods WHERE period_name = ? LIMIT 1', [periodMonth]);
    let periodId;
    if (periods.length > 0) {
      periodId = periods[0].id;
    } else {
      const [insertPeriod] = await pool.query('INSERT INTO payroll_periods (period_name, status) VALUES (?, "open")', [periodMonth]);
      periodId = insertPeriod.insertId;
    }

    // 2. Query all active users that belong to payroll
    const [activeUsers] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.department, u.level, u.avatar_initials,
              uso.custom_base_salary, COALESCE(uso.note, '') as custom_commission_rate,
              COALESCE(tm.team_id, t_lead.id) as team_id
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       LEFT JOIN teams t_lead ON u.id = t_lead.leader_id
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.status = 'active' AND u.role NOT IN ('founder', 'admin') AND u.id != 1
       ORDER BY u.id ASC`
    );

    // 3. Query existing records for this period
    const [existingRecords] = await pool.query(
      'SELECT id, user_id, status FROM payroll_records WHERE period_id = ?',
      [periodId]
    );
    const existingMap = new Map(existingRecords.map(r => [r.user_id, r]));

    // 4. For each active user:
    for (const u of activeUsers) {
      if (existingMap.has(u.id)) {
        const rec = existingMap.get(u.id);
        if (rec.status !== 'approved') {
          await pool.query(
            `UPDATE payroll_records SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?`,
            [req.user.id, rec.id]
          );
        }
      } else {
        const calc = await calculateUserSalary(pool, u, periodMonth);
        await pool.query(
          `INSERT INTO payroll_records
           (period_id, user_id, base_salary, commission_personal, commission_team, tour_allowance, bonus, deductions, net_salary, status, approved_by, approved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, NOW())`,
          [
            periodId,
            u.id,
            calc.base,
            calc.commission_personal,
            calc.commission_team,
            calc.tour_allowance,
            calc.bonus,
            calc.deductions,
            calc.net,
            req.user.id,
          ]
        );
      }
    }

    // 5. Update period status to 'approved'
    await pool.query('UPDATE payroll_periods SET status = "approved" WHERE id = ?', [periodId]);

    await logAudit({
      userId: req.user.id,
      action: 'APPROVE_ALL_PAYROLL',
      targetEntity: 'payroll_records',
      targetId: null,
      newValues: { period: periodMonth, status: 'approved' },
      req,
    });

    return res.status(200).json({
      success: true,
      message: `Đã phê duyệt toàn bộ bảng lương kỳ ${periodMonth} thành công.`,
    });
  } catch (error) {
    next(error);
  }
};
