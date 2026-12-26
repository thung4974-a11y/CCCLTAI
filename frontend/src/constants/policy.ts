export interface SaleCommissionRank {
  code: string;
  position: string;
  tier: 'Cấp 1' | 'Cấp 2';
  personalRate: number; // e.g. 0.08
  teamRate: number;     // e.g. 0.04
  personalComm: number; // e.g. 8 (for backward compatibility)
  teamComm: number;     // e.g. 4 (for backward compatibility)
  commission: string;   // e.g. '8% (cá nhân)'
  isLeader: boolean;
  achieveCondition: string;
  failCondition: string;
  notes?: string;
}

export type SaleCareerRule = SaleCommissionRank;

// Áp dụng đồng bộ cho cả 10 cấp bậc: Sale 1..5 và Sale Leader 1..5
export const ENABLED_RANKS = ['s1', 's2', 's3', 's4', 's5', 'sl1', 'sl2', 'sl3', 'sl4', 'sl5'];

export const SALE_COMMISSION_POLICY: SaleCommissionRank[] = [
  {
    code: 's1',
    position: 'Sale 1',
    tier: 'Cấp 1',
    personalRate: 0.08,
    teamRate: 0,
    personalComm: 8,
    teamComm: 0,
    commission: '8% (cá nhân)',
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
    personalComm: 9,
    teamComm: 0,
    commission: '9% (cá nhân)',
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
    personalComm: 10,
    teamComm: 0,
    commission: '10% (cá nhân)',
    isLeader: false,
    achieveCondition: '3tr doanh thu / tháng',
    failCondition: '< 1.000.000đ',
    notes: 'Xây dựng cộng tác viên (CTV)',
  },
  {
    code: 's4',
    position: 'Sale 4',
    tier: 'Cấp 1',
    personalRate: 0.09,
    teamRate: 0.02,
    personalComm: 9,
    teamComm: 2,
    commission: '9% (cá nhân) + 2% (đội nhóm)',
    isLeader: false,
    achieveCondition: '3tr doanh thu / tháng + kèm 2 Sale 1 (2s1)',
    failCondition: '< 1.700.000đ',
    notes: 'Bắt đầu quản lý kèm 2 Sale 1 & xây dựng đội',
  },
  {
    code: 's5',
    position: 'Sale 5',
    tier: 'Cấp 1',
    personalRate: 0.095,
    teamRate: 0.025,
    personalComm: 9.5,
    teamComm: 2.5,
    commission: '9.5% (cá nhân) + 2.5% (đội nhóm)',
    isLeader: false,
    achieveCondition: '9tr doanh thu / tháng + kèm 2 Sale 3 (2s3)',
    failCondition: '< 5.000.000đ',
    notes: 'Quản lý kèm 2 Sale 3 & xây dựng Page bán hàng',
  },
  {
    code: 'sl1',
    position: 'Sale Leader 1',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.04,
    personalComm: 10,
    teamComm: 4,
    commission: '10% (cá nhân) + 4% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 2 Sale 4/5 (2s4,5) + đạt chỉ tiêu văn phòng',
    failCondition: '< 6tr DT',
    notes: 'Thăng cấp Quản lý Cấp 2, hưởng 4% hoa hồng đội nhóm',
  },
  {
    code: 'sl2',
    position: 'Sale Leader 2',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.05,
    personalComm: 10,
    teamComm: 5,
    commission: '10% (cá nhân) + 5% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Duy trì chỉ tiêu văn phòng',
    failCondition: '< 7tr DT',
    notes: 'Hưởng 5% hoa hồng đội nhóm',
  },
  {
    code: 'sl3',
    position: 'Sale Leader 3',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.06,
    personalComm: 10,
    teamComm: 6,
    commission: '10% (cá nhân) + 6% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 4 Sale 4/5 (4s4,5) + đạt chỉ tiêu mới',
    failCondition: '< 8tr DT',
    notes: 'Hưởng 6% hoa hồng đội nhóm',
  },
  {
    code: 'sl4',
    position: 'Sale Leader 4',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.07,
    personalComm: 10,
    teamComm: 7,
    commission: '10% (cá nhân) + 7% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 1 Sale Leader cấp dưới (1sl) + duy trì chỉ tiêu',
    failCondition: '< 8tr DT',
    notes: 'Hưởng 7% hoa hồng đội nhóm',
  },
  {
    code: 'sl5',
    position: 'Sale Leader 5',
    tier: 'Cấp 2',
    personalRate: 0.10,
    teamRate: 0.08,
    personalComm: 10,
    teamComm: 8,
    commission: '10% (cá nhân) + 8% (đội nhóm)',
    isLeader: true,
    achieveCondition: 'Phát triển 2 Sale Leader cấp dưới (2sl) + duy trì chỉ tiêu',
    failCondition: '< 9tr DT',
    notes: 'Hưởng 8% hoa hồng đội nhóm (Mức cao nhất ban Sale)',
  },
];

export const SALE_CAREER_POLICY = SALE_COMMISSION_POLICY;

/**
 * Normalizes user rank / level string into standard code ('s1'..'s5', 'sl1'..'sl5')
 * Returns null if unrecognized (NO silent fallback to 8%).
 */
export function normalizeRank(rawLevel?: string, role?: string): string | null {
  if (!rawLevel && !role) return null;
  const str = String(rawLevel || '').trim().toLowerCase();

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

export interface CommissionPolicyResult {
  valid: boolean;
  error?: string;
  code?: string;
  position?: string;
  tier?: 'Cấp 1' | 'Cấp 2' | 'Cấp 3' | 'Tùy chỉnh' | '—';
  personalRate: number;
  teamRate: number;
  personalComm: number;
  teamComm: number;
  commission: string;
  commissionLabel: string;
  statusLabel?: string;
  isNewPolicy?: boolean;
  isPhase1?: boolean;
  isPendingPhase2?: boolean;
  isLeader?: boolean;
  isCustom?: boolean;
}

/**
 * Gets the policy object for a user or level string.
 * Follows Rank-First Priority:
 * 1. If rank is in ENABLED_RANKS ('s1'..'s5'): Apply Phase 1 new policy, even if role === 'lead_sale'.
 * 2. If rank is 'sl1'..'sl5' or unmapped role is 'lead_*': Apply legacy pre-Part B formula (8% personal, 2% team), label "Chưa áp dụng quy chế mới", do not fall back to 0.
 * 3. If unrecognized rank for regular employee: Return valid: false, personalRate: 0, teamRate: 0, label "⚠️ Cấp bậc chưa hợp lệ".
 */
export function getCommissionPolicy(user: string | {
  level?: string;
  role?: string;
  custom_commission_rate?: string;
  custom_commission?: string;
  id?: number;
  full_name?: string;
} | null | undefined): CommissionPolicyResult {
  if (!user) {
    return {
      valid: false,
      error: 'Không tìm thấy thông tin nhân sự',
      personalRate: 0,
      teamRate: 0,
      personalComm: 0,
      teamComm: 0,
      commission: 'Chưa xác định',
      commissionLabel: 'Chưa xác định',
      statusLabel: 'Chưa xác định',
      isLeader: false,
    };
  }

  const userObj = typeof user === 'string' ? { level: user } : user;
  const roleStr = String(userObj.role || '').trim().toLowerCase();
  const levelStr = String(userObj.level || '').trim().toLowerCase();

  // 0. FOUNDER / SUPER ADMIN: Tài khoản điều khiển hệ thống, không thuộc ban nào và không có hoa hồng
  if (roleStr === 'founder' || levelStr.includes('founder') || levelStr.includes('admin') || (userObj as any).id === 1) {
    return {
      valid: true,
      code: 'founder',
      position: userObj.level || 'Founder & Super Admin',
      tier: '—',
      personalRate: 0,
      teamRate: 0,
      personalComm: 0,
      teamComm: 0,
      commission: '—',
      commissionLabel: '—',
      statusLabel: 'Tài khoản điều khiển',
      isNewPolicy: false,
      isLeader: false,
    };
  }

  const code = normalizeRank(userObj.level, userObj.role);

  // 1. RANK-FIRST PRIORITY: If rank is in ENABLED_RANKS (s1..s5, sl1..sl5), use new policy
  if (code && ENABLED_RANKS.includes(code)) {
    const found = SALE_COMMISSION_POLICY.find((p) => p.code === code);
    if (found) {
      return {
        valid: true,
        ...found,
        isNewPolicy: true,
        statusLabel: 'Áp dụng quy chế mới',
        commissionLabel: found.commission,
      };
    }
  }

  // 2. Check if user has an unmapped Leader role (e.g. role is lead_sale without a standard rank)
  const isLeaderRank = code && code.startsWith('sl');
  const isLeaderRole = roleStr === 'lead_sale' || (roleStr.startsWith('lead_') && !roleStr.includes('hdv') && !roleStr.includes('media'));
  if (isLeaderRank || isLeaderRole) {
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
      personalComm: pRate * 100,
      teamComm: tRate * 100,
      commission: 'Chưa xác định cấp bậc leader',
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
        personalComm: parsed,
        teamComm: 0,
        commission: `${parsed}% (cá nhân tùy chỉnh)`,
        commissionLabel: `${parsed}% (cá nhân tùy chỉnh)`,
        statusLabel: 'Tùy chỉnh',
        isLeader: false,
        isCustom: true,
      };
    }
  }

  // 4. Unrecognized rank: safe warning, 0 rate, no crash
  console.warn(`[COMMISSION WARNING] Không nhận diện được cấp bậc của nhân sự ID ${(userObj as any).id || 'N/A'}: level="${userObj.level}", role="${userObj.role}". Tạm dừng tính hoa hồng.`);
  return {
    valid: false,
    error: `Cấp bậc "${userObj.level || userObj.role || 'Không xác định'}" không nằm trong bảng chuẩn 10 bậc`,
    personalRate: 0,
    teamRate: 0,
    personalComm: 0,
    teamComm: 0,
    commission: '⚠️ Chưa hợp lệ',
    commissionLabel: '⚠️ Cấp bậc chưa hợp lệ',
    statusLabel: '⚠️ Cấp bậc chưa hợp lệ',
    isLeader: false,
  };
}

/**
 * Calculates personal commission
 */
export function calcPersonalCommission(revenue: number, policyOrRank?: CommissionPolicyResult | string | null): number {
  if (!revenue || revenue <= 0) return 0;
  if (!policyOrRank) return 0;
  if (typeof policyOrRank === 'string') {
    const p = SALE_COMMISSION_POLICY.find((item) => item.code === policyOrRank);
    return p ? Math.round(revenue * p.personalRate) : 0;
  }
  return policyOrRank.valid ? Math.round(revenue * policyOrRank.personalRate) : 0;
}

/**
 * Calculates team commission
 */
export function calcTeamCommission(teamRevenueExcludingLeader: number, policyOrRank?: CommissionPolicyResult | string | null): number {
  if (!teamRevenueExcludingLeader || teamRevenueExcludingLeader <= 0) return 0;
  if (!policyOrRank) return 0;
  if (typeof policyOrRank === 'string') {
    const p = SALE_COMMISSION_POLICY.find((item) => item.code === policyOrRank);
    return p ? Math.round(teamRevenueExcludingLeader * p.teamRate) : 0;
  }
  return policyOrRank.valid ? Math.round(teamRevenueExcludingLeader * policyOrRank.teamRate) : 0;
}
