/**
 * Single Source of Truth for Commission Policy in TourOS (Backend)
 * Bảng chuẩn 10 bậc Ban Sale:
 * - Sale 1 (s1): 8% cá nhân / 0% đội nhóm
 * - Sale 2 (s2): 9% cá nhân / 0% đội nhóm
 * - Sale 3 (s3): 10% cá nhân / 0% đội nhóm
 * - Sale 4 (s4): 9% cá nhân / 2% đội nhóm
 * - Sale 5 (s5): 9.5% cá nhân / 2.5% đội nhóm
 * - Sale Leader 1 (sl1): 10% cá nhân / 4% đội nhóm
 * - Sale Leader 2 (sl2): 10% cá nhân / 5% đội nhóm
 * - Sale Leader 3 (sl3): 10% cá nhân / 6% đội nhóm
 * - Sale Leader 4 (sl4): 10% cá nhân / 7% đội nhóm
 * - Sale Leader 5 (sl5): 10% cá nhân / 8% đội nhóm
 */

// Áp dụng đồng bộ cho cả 10 cấp bậc: Sale 1..5 và Sale Leader 1..5
const ENABLED_RANKS = ['s1', 's2', 's3', 's4', 's5', 'sl1', 'sl2', 'sl3', 'sl4', 'sl5'];

const SALE_COMMISSION_POLICY = [
  {
    code: 's1',
    position: 'Sale 1',
    tier: 'Cấp 1',
    personalRate: 0.08,
    teamRate: 0,
    commissionText: '8% (cá nhân)',
    isLeader: false,
    achieveCondition: 'Pass phỏng vấn đầu vào',
    failCondition: '< 500.000đ',
  },
  {
    code: 's2',
    position: 'Sale 2',
    tier: 'Cấp 1',
    personalRate: 0.09,
    teamRate: 0,
    commissionText: '9% (cá nhân)',
    isLeader: false,
    achieveCondition: '2,5tr doanh thu / tháng',
    failCondition: '< 700.000đ',
  },
  {
    code: 's3',
    position: 'Sale 3',
    tier: 'Cấp 1',
    personalRate: 0.10,
    teamRate: 0,
    commissionText: '10% (cá nhân)',
    isLeader: false,
    achieveCondition: '3tr doanh thu / tháng',
    failCondition: '< 1.000.000đ',
  },
  {
    code: 's4',
    position: 'Sale 4',
    tier: 'Cấp 1',
    personalRate: 0.09,
    teamRate: 0.02,
    commissionText: '9% (cá nhân) + 2% (đội nhóm)',
    isLeader: false,
    achieveCondition: '3tr doanh thu / tháng + kèm 2 Sale 1 (2s1)',
    failCondition: '< 1.700.000đ',
  },
  {
    code: 's5',
    position: 'Sale 5',
    tier: 'Cấp 1',
    personalRate: 0.095,
    teamRate: 0.025,
    commissionText: '9.5% (cá nhân) + 2.5% (đội nhóm)',
    isLeader: false,
    achieveCondition: '9tr doanh thu / tháng + kèm 2 Sale 3 (2s3)',
    failCondition: '< 5.000.000đ',
  },
  {
    code: 'sl1',
    position: 'Sale Leader 1',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.04,
    commissionText: '10% (cá nhân) + 4% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 2 Sale 4/5 (2s4,5) + đạt chỉ tiêu văn phòng',
    failCondition: '< 6tr DT',
  },
  {
    code: 'sl2',
    position: 'Sale Leader 2',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.05,
    commissionText: '10% (cá nhân) + 5% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Duy trì chỉ tiêu văn phòng',
    failCondition: '< 7tr DT',
  },
  {
    code: 'sl3',
    position: 'Sale Leader 3',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.06,
    commissionText: '10% (cá nhân) + 6% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 4 Sale 4/5 (4s4,5) + đạt chỉ tiêu mới',
    failCondition: '< 8tr DT',
  },
  {
    code: 'sl4',
    position: 'Sale Leader 4',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.07,
    commissionText: '10% (cá nhân) + 7% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 1 Sale Leader cấp dưới (1sl) + duy trì chỉ tiêu',
    failCondition: '< 8tr DT',
  },
  {
    code: 'sl5',
    position: 'Sale Leader 5',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.08,
    commissionText: '10% (cá nhân) + 8% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 2 Sale Leader cấp dưới (2sl) + duy trì chỉ tiêu',
    failCondition: '< 9tr DT',
  },
];

/**
 * Normalizes user rank / level string into standard code ('s1'..'s5', 'sl1'..'sl5')
 * Returns null if unrecognized (NO silent fallback to 8%).
 */
function normalizeRank(input, role) {
  if (!input && !role) return null;
  let str = '';
  if (typeof input === 'object' && input !== null) {
    str = String(input.level || input.role || '').trim().toLowerCase();
  } else {
    str = String(input || role || '').trim().toLowerCase();
  }

  // 1. Direct code matching
  if (/^sl5\b|^sale\s*leader\s*5/i.test(str)) return 'sl5';
  if (/^sl4\b|^sale\s*leader\s*4/i.test(str)) return 'sl4';
  if (/^sl3\b|^sale\s*leader\s*3/i.test(str)) return 'sl3';
  if (/^sl2\b|^sale\s*leader\s*2/i.test(str)) return 'sl2';
  if (/^sl1\b|^sale\s*leader\s*1/i.test(str)) return 'sl1';

  if (/^s5\b|^sale\s*5/i.test(str)) return 's5';
  if (/^s4\b|^sale\s*4/i.test(str)) return 's4';
  if (/^s3\b|^sale\s*3/i.test(str)) return 's3';
  if (/^s2\b|^sale\s*2/i.test(str)) return 's2';
  if (/^s1\b|^sale\s*1/i.test(str)) return 's1';

  return null;
}

/**
 * Gets the policy object for a user
 * Follows Rank-First Priority:
 * 1. If rank is in ENABLED_RANKS ('s1'..'s5'): Apply Phase 1 new policy, even if role === 'lead_sale'.
 * 2. If rank is 'sl1'..'sl5' or unmapped role is 'lead_*': Apply legacy pre-Part B formula (8% personal, 2% team), label "Chưa áp dụng quy chế mới", do not fall back to 0.
 * 3. If unrecognized rank for regular employee: Return valid: false, personalRate: 0, teamRate: 0, label "⚠️ Cấp bậc chưa hợp lệ".
 */
function getCommissionPolicy(user) {
  if (!user) {
    return {
      valid: false,
      error: 'Không tìm thấy thông tin nhân sự',
      personalRate: 0,
      teamRate: 0,
      commissionText: 'Chưa xác định',
      commissionLabel: 'Chưa xác định',
      statusLabel: 'Chưa xác định',
      isLeader: false,
    };
  }

  const userObj = typeof user === 'string' ? { level: user } : user;
  const roleStr = String(userObj.role || '').trim().toLowerCase();
  const levelStr = String(userObj.level || '').trim().toLowerCase();

  // 0. FOUNDER / SUPER ADMIN: Tài khoản điều khiển hệ thống, không thuộc ban nào và không có hoa hồng
  if (roleStr === 'founder' || levelStr.includes('founder') || levelStr.includes('admin') || userObj.id === 1) {
    return {
      valid: true,
      code: 'founder',
      position: userObj.level || 'Founder & Super Admin',
      tier: '—',
      personalRate: 0,
      teamRate: 0,
      commissionText: '—',
      commissionLabel: '—',
      statusLabel: 'Tài khoản điều khiển',
      isNewPolicy: false,
      isLeader: false,
    };
  }

  const code = normalizeRank(userObj);

  // 1. RANK-FIRST PRIORITY: If rank is in ENABLED_RANKS (s1..s5, sl1..sl5), use new policy
  if (code && ENABLED_RANKS.includes(code)) {
    const policy = SALE_COMMISSION_POLICY.find((p) => p.code === code);
    return {
      valid: true,
      ...policy,
      isNewPolicy: true,
      statusLabel: 'Áp dụng quy chế mới',
      commissionLabel: policy.commissionText,
    };
  }

  // 2. Check if user has an unmapped Leader role (e.g. role is lead_sale without a standard rank)
  const isLeaderRank = code && code.startsWith('sl');
  const isLeaderRole = roleStr === 'lead_sale' || (roleStr.startsWith('lead_') && !roleStr.includes('hdv') && !roleStr.includes('media'));
  if (isLeaderRank || isLeaderRole) {
    // Check custom override note if any (e.g. from user_salary_overrides)
    let pRate = 0.08;
    let tRate = 0.02;
    const custom = userObj.custom_commission_rate || userObj.custom_commission;
    if (custom) {
      const parsed = parseFloat(String(custom).replace('%', '').trim());
      if (!isNaN(parsed) && parsed > 0) {
        pRate = parsed / 100;
      }
    }

    const pos = (code && SALE_COMMISSION_POLICY.find((p) => p.code === code)?.position)
      || userObj.level
      || (typeof user === 'string' ? user : 'Sale Leader');

    return {
      valid: true,
      code: code || 'lead_legacy',
      position: pos,
      tier: 'Cấp 2',
      personalRate: pRate,
      teamRate: tRate,
      commissionText: 'Chưa xác định cấp bậc leader',
      commissionLabel: 'Chưa xác định cấp bậc leader',
      statusLabel: 'Chưa xác định cấp bậc leader',
      isNewPolicy: false,
      isLeader: true,
    };
  }

  // 3. Check custom commission override for non-leader employees if defined
  const custom = userObj.custom_commission_rate || userObj.custom_commission;
  if (custom) {
    const parsed = parseFloat(String(custom).replace('%', '').trim());
    if (!isNaN(parsed) && parsed > 0) {
      return {
        valid: true,
        code: 'custom',
        position: userObj.level || 'Tùy chỉnh',
        tier: 'Tùy chỉnh',
        personalRate: parsed / 100,
        teamRate: 0,
        commissionText: `${parsed}% (cá nhân tùy chỉnh)`,
        commissionLabel: `${parsed}% (cá nhân tùy chỉnh)`,
        statusLabel: 'Tùy chỉnh',
        isLeader: false,
        isCustom: true,
      };
    }
  }

  // 4. Unrecognized rank: safe warning, 0 rate, no crash
  console.warn(`[COMMISSION WARNING] Không nhận diện được cấp bậc của nhân sự ID ${userObj.id || 'N/A'} (${userObj.full_name || 'N/A'}): level="${userObj.level}", role="${userObj.role}". Tạm dừng tính hoa hồng (0đ).`);
  return {
    valid: false,
    error: `Cấp bậc "${userObj.level || userObj.role || 'Không xác định'}" không nằm trong bảng chuẩn 10 bậc`,
    personalRate: 0,
    teamRate: 0,
    commissionText: '⚠️ Cấp bậc chưa hợp lệ',
    commissionLabel: '⚠️ Cấp bậc chưa hợp lệ',
    statusLabel: '⚠️ Cấp bậc chưa hợp lệ',
    isLeader: false,
  };
}

/**
 * Returns personal commission rate (number: 0.08, 0.10, etc.)
 * Strictly returns 0 if rank is not valid (no silent fallback).
 */
function getUserCommissionRate(user) {
  const policy = getCommissionPolicy(user);
  return policy.valid ? policy.personalRate : 0;
}

/**
 * Returns team commission rate (number: 0.04, 0.05, etc.)
 * Strictly returns 0 if rank is not valid (no silent fallback).
 */
function getLeaderTeamCommissionRate(user) {
  const policy = getCommissionPolicy(user);
  return policy.valid ? policy.teamRate : 0;
}

/**
 * Calculates personal commission
 */
function calcPersonalCommission(revenue, rankOrPolicy) {
  if (!revenue || revenue <= 0) return 0;
  const policy = typeof rankOrPolicy === 'string'
    ? getCommissionPolicy(rankOrPolicy)
    : (rankOrPolicy?.valid ? rankOrPolicy : getCommissionPolicy(rankOrPolicy));

  if (!policy || !policy.valid) return 0;
  return Math.round(revenue * (policy.personalRate || 0));
}

/**
 * Calculates team commission
 * Only applies if user is leader (sl1..sl5) or (s4..s5 when having assigned team)
 */
function calcTeamCommission(teamRevenueExcludingLeader, rankOrPolicy, isLeaderOfTeam = true) {
  if (!teamRevenueExcludingLeader || teamRevenueExcludingLeader <= 0) return 0;
  const policy = typeof rankOrPolicy === 'string'
    ? getCommissionPolicy(rankOrPolicy)
    : (rankOrPolicy?.valid ? rankOrPolicy : getCommissionPolicy(rankOrPolicy));

  if (!policy || !policy.valid || !policy.teamRate) return 0;

  // Sale 4 & Sale 5 only get team commission if they are assigned as leader of a team
  if ((policy.code === 's4' || policy.code === 's5') && !isLeaderOfTeam) {
    return 0;
  }

  return Math.round(teamRevenueExcludingLeader * policy.teamRate);
}

/**
 * Single Source of Truth: Doanh thu dùng để tính hoa hồng của 1 booking = SỐ TIỀN KHÁCH ĐÃ THANH TOÁN (paid_amount).
 * - Booking đã hủy ('cancelled') -> 0.
 * - Các trạng thái còn lại (bao gồm 'forfeited' - Bỏ cọc, 'deposited', 'paid', 'completed', 'pending', 'unpaid')
 *   -> trả về paid_amount (>= 0). Tuyệt đối KHÔNG fallback sang total_amount / total_price.
 */
function getBookingCommissionRevenue(booking) {
  if (!booking) return 0;
  const status = String(booking.status || booking.booking_status || '').toLowerCase();
  if (status === 'cancelled' || booking.pay === 'Đã hủy') {
    return 0;
  }
  const rawPaid = booking.paid_amount;
  if (rawPaid === undefined || rawPaid === null || rawPaid === '') {
    return 0;
  }
  const num = Number(rawPaid);
  if (isNaN(num) || num <= 0) return 0;
  return Math.round(num);
}

/**
 * Shared helper to compute personal, team, and total commission from paid revenues.
 */
function calculateSaleCommissionBreakdown({
  personalRevenue = 0,
  teamRevenueEligible = 0,
  user,
  isLeaderOfTeam = false,
}) {
  const policy = getCommissionPolicy(user);
  if (!policy || !policy.valid) {
    return {
      valid: false,
      policy,
      personalCommission: 0,
      teamCommission: 0,
      totalCommission: 0,
    };
  }
  const personalCommission = calcPersonalCommission(personalRevenue, policy);
  const teamCommission = (policy.isLeader || ((policy.code === 's4' || policy.code === 's5') && isLeaderOfTeam))
    ? calcTeamCommission(teamRevenueEligible, policy, isLeaderOfTeam || policy.isLeader)
    : 0;

  return {
    valid: true,
    policy,
    personalCommission,
    teamCommission,
    totalCommission: personalCommission + teamCommission,
  };
}

/**
 * Shared SQL helper to query personal paid revenue & deals for a creator in periodMonth ('YYYY-MM' or null for all)
 */
async function queryPersonalPaidRevenue(pool, creatorId, periodMonth = null) {
  if (!pool || !creatorId) return { revenue: 0, deals: 0, pax: 0 };
  let sql = `
    SELECT COALESCE(SUM(COALESCE(paid_amount, 0)), 0) as revenue,
           COUNT(id) as deals,
           COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'forfeited') THEN pax ELSE 0 END), 0) as pax
    FROM bookings
    WHERE creator_id = ? AND status != 'cancelled'
  `;
  const params = [creatorId];
  if (periodMonth && /^\d{4}-\d{2}$/.test(periodMonth)) {
    sql += ` AND DATE_FORMAT(created_at, '%Y-%m') = ?`;
    params.push(periodMonth);
  } else if (periodMonth && /^\d{4}$/.test(String(periodMonth))) {
    sql += ` AND YEAR(created_at) = ?`;
    params.push(Number(periodMonth));
  }
  const [[row]] = await pool.query(sql, params);
  return {
    revenue: Number(row?.revenue) || 0,
    deals: Number(row?.deals) || 0,
    pax: Number(row?.pax) || 0,
  };
}

/**
 * Helper to compute team booking revenue from DB (strictly based on paid_amount)
 * Accepts teamIds array to support hierarchical expansion
 * Excludes leader's personal bookings
 */
async function queryTeamRevenueExcludingLeader(pool, teamIds, excludeLeaderId, periodMonth = null) {
  if (!teamIds || !pool) return { teamRevenueTotal: 0, teamRevenueEligible: 0, otherMemberCount: 0 };
  const ids = Array.isArray(teamIds) ? teamIds.filter(Boolean) : [teamIds].filter(Boolean);
  if (ids.length === 0) return { teamRevenueTotal: 0, teamRevenueEligible: 0, otherMemberCount: 0 };

  const placeholders = ids.map(() => '?').join(', ');

  // 1. Total team revenue (including everyone in team) - strictly paid_amount
  let totalSql = `
    SELECT COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) as total_rev
    FROM bookings b
    JOIN team_members tm ON b.creator_id = tm.user_id
    WHERE tm.team_id IN (${placeholders}) AND b.status != 'cancelled'
  `;
  const totalParams = [...ids];
  if (periodMonth) {
    totalSql += ` AND DATE_FORMAT(b.created_at, '%Y-%m') = ?`;
    totalParams.push(periodMonth);
  }
  const [[totalRow]] = await pool.query(totalSql, totalParams);

  // 2. Eligible team revenue (excluding leader's bookings) - strictly paid_amount
  let eligibleSql = `
    SELECT COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) as eligible_rev,
           COUNT(DISTINCT tm.user_id) as member_count
    FROM team_members tm
    LEFT JOIN bookings b ON tm.user_id = b.creator_id AND b.status != 'cancelled'
  `;
  if (periodMonth) {
    eligibleSql += ` AND DATE_FORMAT(b.created_at, '%Y-%m') = ?`;
  }
  eligibleSql += ` WHERE tm.team_id IN (${placeholders})`;
  const eligibleParams = [];
  if (periodMonth) eligibleParams.push(periodMonth);
  eligibleParams.push(...ids);

  if (excludeLeaderId) {
    eligibleSql += ` AND tm.user_id != ?`;
    eligibleParams.push(excludeLeaderId);
    // Exclude members who are leaders of another independent team (Sale 4/5 own teams do NOT roll into upper leaders)
    eligibleSql += ` AND tm.user_id NOT IN (SELECT DISTINCT leader_id FROM teams WHERE leader_id IS NOT NULL AND leader_id != ?)`;
    eligibleParams.push(excludeLeaderId);
  }

  const [[eligibleRow]] = await pool.query(eligibleSql, eligibleParams);

  return {
    teamRevenueTotal: Number(totalRow?.total_rev) || 0,
    teamRevenueEligible: Number(eligibleRow?.eligible_rev) || 0,
    otherMemberCount: Number(eligibleRow?.member_count) || 0,
  };
}

/**
 * Resolves Sale 4 / Sale 5 independent team revenue & commission
 * - Sale 4: 2% of other members' revenue
 * - Sale 5: 2.5% of other members' revenue
 * - If no own team (not leader of any team): team commission = 0, note "Chưa có đội riêng"
 * - Checks membership conflict (if leading own team but still in team_members of another team)
 */
async function resolveSaleTeamRevenue(pool, userId, policy, personalRev = 0, periodMonth = null) {
  if (!pool || !userId) {
    return {
      hasOwnTeam: false,
      ownTeamId: null,
      ownTeamName: null,
      teamRevenueTotal: personalRev,
      teamRevenueMembers: 0,
      teamCommission: 0,
      teamNote: 'Chưa có đội riêng',
      hasConflict: false,
      conflictWarning: null,
      otherMemberCount: 0,
    };
  }

  // 1. Check if user is leader_id of any team
  const [ledTeams] = await pool.query(
    `SELECT id, name FROM teams WHERE leader_id = ? LIMIT 1`,
    [userId]
  );

  const ownTeam = ledTeams.length > 0 ? ledTeams[0] : null;

  // 2. Check conflict: is user still in team_members of another team?
  let hasConflict = false;
  let conflictWarning = null;
  const conflictParams = [userId];
  let conflictSql = `
    SELECT tm.team_id, t.name as team_name, u_lead.full_name as leader_name
    FROM team_members tm
    JOIN teams t ON tm.team_id = t.id
    LEFT JOIN users u_lead ON t.leader_id = u_lead.id
    WHERE tm.user_id = ?
  `;
  if (ownTeam) {
    conflictSql += ` AND tm.team_id != ?`;
    conflictParams.push(ownTeam.id);
  }
  const [conflictRows] = await pool.query(conflictSql, conflictParams);
  if (ownTeam && conflictRows.length > 0) {
    hasConflict = true;
    const oldTeams = conflictRows.map((r) => r.team_name).join(', ');
    conflictWarning = `Cảnh báo: Bạn đang là Trưởng nhóm của đội [${ownTeam.name}] nhưng đồng thời vẫn nằm trong danh sách thành viên của đội [${oldTeams}]. Vui lòng liên hệ Founder/Admin để gỡ khỏi đội cũ.`;
  }

  // 3. If no own team
  if (!ownTeam) {
    return {
      hasOwnTeam: false,
      ownTeamId: null,
      ownTeamName: null,
      teamRevenueTotal: personalRev,
      teamRevenueMembers: 0,
      teamCommission: 0,
      teamNote: 'Chưa có đội riêng',
      hasConflict,
      conflictWarning,
      otherMemberCount: 0,
    };
  }

  // 4. Own team exists: calculate revenue of OTHER members (strictly based on paid_amount)
  let memberRevSql = `
    SELECT COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) as member_rev,
           COUNT(DISTINCT tm.user_id) as member_count
    FROM team_members tm
    LEFT JOIN bookings b ON tm.user_id = b.creator_id AND b.status != 'cancelled'
  `;
  const memberParams = [];
  if (periodMonth) {
    memberRevSql += ` AND DATE_FORMAT(b.created_at, '%Y-%m') = ?`;
    memberParams.push(periodMonth);
  }
  memberRevSql += ` WHERE tm.team_id = ? AND tm.user_id != ?`;
  memberParams.push(ownTeam.id, userId);

  const [[memberRow]] = await pool.query(memberRevSql, memberParams);
  const teamRevenueMembers = Number(memberRow?.member_rev) || 0;
  const otherMemberCount = Number(memberRow?.member_count) || 0;
  const teamRevenueTotal = personalRev + teamRevenueMembers;

  const ratePercent = (policy.teamRate * 100).toFixed(policy.teamRate * 100 % 1 === 0 ? 0 : 1);
  const teamCommission = Math.round(teamRevenueMembers * policy.teamRate);
  const formattedMemberRev = new Intl.NumberFormat('vi-VN').format(teamRevenueMembers);
  const teamNote = `${ratePercent}% × ${formattedMemberRev}đ (doanh thu thành viên khác)`;

  return {
    hasOwnTeam: true,
    ownTeamId: ownTeam.id,
    ownTeamName: ownTeam.name,
    teamRevenueTotal,
    teamRevenueMembers,
    teamCommission,
    teamNote,
    hasConflict,
    conflictWarning,
    otherMemberCount,
  };
}

module.exports = {
  ENABLED_RANKS,
  SALE_COMMISSION_POLICY,
  normalizeRank,
  getCommissionPolicy,
  getUserCommissionRate,
  getLeaderTeamCommissionRate,
  calcPersonalCommission,
  calcTeamCommission,
  getBookingCommissionRevenue,
  calculateSaleCommissionBreakdown,
  queryPersonalPaidRevenue,
  queryTeamRevenueExcludingLeader,
  resolveSaleTeamRevenue,
};
