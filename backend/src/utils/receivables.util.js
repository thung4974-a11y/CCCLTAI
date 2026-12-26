/**
 * TourOS - Receivables, Expected Revenue & Cash Collected Utility
 * Single Source of Truth for:
 *   - Doanh thu dự kiến (Expected Revenue)
 *   - Đã thu (Paid Amount)
 *   - Dư nợ phát sinh, Nợ kỳ trước, Dư nợ cuối kỳ (Receivables / Debt)
 *
 * NOTE (Hiện trạng thanh toán): Hệ thống chưa lưu lịch sử ngày của từng lần thanh toán,
 * nên "Đã thu" và "Dư nợ" phản ánh hiện trạng thanh toán tại thời điểm truy vấn
 * theo các đợt tour có ngày khởi hành (ts.start_date) nằm trong kỳ hoặc trước kỳ.
 */

const { calculateBookingPayment } = require('./bookingPayment.util');

function getVietnamCurrentYm() {
  try {
    const str = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    return str.slice(0, 7);
  } catch (_) {
    const now = new Date(Date.now() + 7 * 3600 * 1000);
    return now.toISOString().slice(0, 7);
  }
}

/**
 * Normalizes a tour start_date into YYYY-MM-DD in Asia/Ho_Chi_Minh timezone.
 */
function normalizeDepartureDateVn(dateVal) {
  if (!dateVal) return '';
  if (dateVal instanceof Date) {
    if (isNaN(dateVal.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dateVal);
  }
  const str = String(dateVal).trim();
  // If string contains explicit time + timezone offset (Z or +hh:mm / -hh:mm), convert in Asia/Ho_Chi_Minh
  if (/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
    }
  }
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  }
  return '';
}

/**
 * Resolves inclusive [periodStart, periodEnd] boundaries in Asia/Ho_Chi_Minh.
 * - month ('YYYY-MM'): YYYY-MM-01 .. YYYY-MM-lastDay
 * - year ('YYYY'): YYYY-01-01 .. YYYY-12-31
 * - all ('tat-ca'): null .. null (all departures counted in period, previous debt = 0)
 */
function getPeriodBoundaries(options = {}) {
  const rawMode = String(options.mode || '').toLowerCase();
  const rawThang = String(options.thang || options.period || options.ym || '').trim().toLowerCase();

  if (
    rawMode === 'all' ||
    rawMode === 'tat-ca' ||
    rawThang === 'tat-ca' ||
    rawThang === 'all'
  ) {
    return { mode: 'all', ym: 'tat-ca', year: null, periodStart: null, periodEnd: null };
  }

  if (rawMode === 'year' || rawThang === 'ca-nam') {
    const fallbackYear = Number(getVietnamCurrentYm().slice(0, 4));
    const targetYear = Number(options.year) || (/^\d{4}$/.test(rawThang) ? Number(rawThang) : fallbackYear);
    return {
      mode: 'year',
      ym: String(targetYear),
      year: targetYear,
      periodStart: `${targetYear}-01-01`,
      periodEnd: `${targetYear}-12-31`,
    };
  }

  const ymSource = /^\d{4}-\d{2}$/.test(options.ym || '')
    ? options.ym
    : (/^\d{4}-\d{2}$/.test(options.period || '')
      ? options.period
      : (/^\d{4}-\d{2}$/.test(options.thang || '') ? options.thang : getVietnamCurrentYm()));

  const [y, m] = ymSource.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');

  return {
    mode: 'month',
    ym: `${y}-${mm}`,
    year: y,
    periodStart: `${y}-${mm}-01`,
    periodEnd: `${y}-${mm}-${dd}`,
  };
}

function normalizeDeptKey(user) {
  if (!user) return 'Khác';
  const dept = String(user.department || user.dept || '');
  const role = String(user.role || '').toLowerCase();
  if (dept.includes('Sale') || role.includes('sale')) return 'Sale';
  if (dept.includes('HDV') || role.includes('hdv')) return 'HDV';
  if (dept.includes('Media') || role.includes('media')) return 'Media';
  if (dept.includes('Vận hành') || dept.includes('Vận Hành') || role === 'operations') return 'Vận hành';
  if (role === 'founder' || role === 'admin' || dept.includes('Điều Hành')) return 'Điều Hành';
  return dept || 'Sale';
}

function createEmptyBucket() {
  return {
    expectedRevenue: 0,
    paidRevenue: 0,
    debtPrevious: 0,
    debtInPeriod: 0,
    debtTotal: 0,
    bookingsCount: 0,
  };
}

function addToBucket(bucket, { isInPeriod, isPrevious, expected, paid, remaining }) {
  if (isInPeriod) {
    bucket.expectedRevenue += expected;
    bucket.paidRevenue += paid;
    bucket.debtInPeriod += remaining;
    bucket.debtTotal += remaining;
    bucket.bookingsCount += 1;
  } else if (isPrevious) {
    bucket.debtPrevious += remaining;
    bucket.debtTotal += remaining;
  }
}

function parseSpecialRequest(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
}

/**
 * Computes expected sale price, paid amount, and remaining balance for one booking
 * using calculateBookingPayment so "còn thiếu" matches the customer table identically.
 */
function computeBookingReceivable(booking, context = {}) {
  const status = String(booking?.status || booking?.booking_status || '').toLowerCase();
  if (status === 'cancelled') {
    return { expected: 0, paid: 0, remaining: 0, isCancelled: true, isForfeited: false };
  }

  const sp = parseSpecialRequest(booking.special_request);
  const basePrice = Number(context.base_price ?? booking.schedule_base_price ?? booking.tour_base_price ?? booking.base_price ?? 0);
  const comboPrice = Number(context.combo_price ?? booking.schedule_combo_price ?? booking.tour_combo_price ?? booking.combo_price ?? 0);
  const medalPrice = Number(context.medal_price ?? booking.schedule_medal_price ?? booking.tour_medal_price ?? booking.medal_price ?? 0);

  const calcInput = {
    ...booking,
    seats: booking.seats ?? booking.pax ?? 1,
    transport: booking.transport ?? sp.transport ?? 'Combo (Có xe đưa đón)',
    has_medal: booking.has_medal !== undefined ? booking.has_medal : Boolean(sp.has_medal),
    medal_quantity: booking.medal_quantity !== undefined
      ? booking.medal_quantity
      : (sp.medal_quantity !== undefined ? Number(sp.medal_quantity) : (sp.has_medal ? 1 : 0)),
  };

  const pay = calculateBookingPayment(calcInput, {
    base_price: basePrice,
    combo_price: comboPrice,
    medal_price: medalPrice,
  });

  if (pay.isCancelled) {
    return { expected: 0, paid: 0, remaining: 0, isCancelled: true, isForfeited: false };
  }

  // For forfeited ("Bỏ cọc") bookings, remaining is 0 and retained paid deposit is the effective value.
  const expected = pay.isForfeited ? pay.paid : pay.total;
  const paid = pay.paid;
  const remaining = pay.isForfeited ? 0 : Math.max(0, expected - paid);

  return {
    expected: Math.round(expected),
    paid: Math.round(paid),
    remaining: Math.round(remaining),
    isCancelled: false,
    isForfeited: Boolean(pay.isForfeited),
  };
}

/**
 * Pure aggregation engine for receivables, expected revenue, and collected revenue.
 * Safe for both production DB queries and standalone unit tests.
 */
function calculateReceivablesSnapshot({
  bookings = [],
  users = [],
  teams = [],
  teamMembers = [],
  allowedCreatorIds = null,
  ...periodOptions
} = {}) {
  const periodInfo = getPeriodBoundaries(periodOptions);
  const { mode, periodStart, periodEnd } = periodInfo;

  const allowedSet = Array.isArray(allowedCreatorIds)
    ? new Set(allowedCreatorIds.map((id) => Number(id)))
    : null;

  const userMap = new Map();
  for (const u of users) {
    if (u && u.id !== undefined && u.id !== null) {
      userMap.set(Number(u.id), u);
    }
  }

  // Current team memberships per user from team_members (leader is included in their team_members)
  const userTeamsMap = new Map();
  const teamDeptMap = new Map();
  for (const t of teams) {
    if (t && t.id !== undefined) {
      teamDeptMap.set(Number(t.id), t.dept || 'Sale');
    }
  }
  for (const tm of teamMembers) {
    const uid = Number(tm?.user_id);
    const tid = Number(tm?.team_id);
    if (!uid || !tid) continue;
    if (!userTeamsMap.has(uid)) userTeamsMap.set(uid, new Set());
    userTeamsMap.get(uid).add(tid);
  }

  const totals = createEmptyBucket();
  const byDept = {
    Sale: createEmptyBucket(),
    Media: createEmptyBucket(),
    HDV: createEmptyBucket(),
  };
  const byTeam = {};
  for (const t of teams) {
    if (t && t.id !== undefined) {
      byTeam[Number(t.id)] = createEmptyBucket();
    }
  }
  const unassignedByDept = {
    Sale: createEmptyBucket(),
    Media: createEmptyBucket(),
    HDV: createEmptyBucket(),
  };
  const byUser = {};

  const ensureUserRecord = (creatorId, fallbackUser = null) => {
    const uid = Number(creatorId);
    if (!byUser[uid]) {
      const u = userMap.get(uid) || fallbackUser;
      const deptKey = normalizeDeptKey(u);
      const isSaleDept = deptKey === 'Sale';
      const status = String(u?.status || 'active').toLowerCase();
      const tIds = Array.from(userTeamsMap.get(uid) || []);
      byUser[uid] = {
        userId: uid,
        name: u?.full_name || u?.name || `Nhân sự #${uid}`,
        role: u?.role || '',
        level: u?.level || '',
        deptKey,
        status,
        isInactive: status !== 'active',
        isSaleDept,
        teamIds: tIds,
        ...createEmptyBucket(),
        unpaidBookings: [],
      };
    }
    return byUser[uid];
  };

  for (const b of bookings) {
    if (!b) continue;
    const status = String(b.status || b.booking_status || '').toLowerCase();
    if (status === 'cancelled') continue;

    const creatorId = b.creator_id !== undefined && b.creator_id !== null ? Number(b.creator_id) : null;
    if (allowedSet && (creatorId === null || !allowedSet.has(creatorId))) {
      continue;
    }

    const depDate = normalizeDepartureDateVn(b.start_date || b.departure_date);
    let isInPeriod = false;
    let isPrevious = false;

    if (mode === 'all') {
      isInPeriod = true;
    } else if (depDate) {
      if (depDate < periodStart) {
        isPrevious = true;
      } else if (depDate >= periodStart && depDate <= periodEnd) {
        isInPeriod = true;
      }
    }

    if (!isInPeriod && !isPrevious) continue;

    const val = computeBookingReceivable(b);
    if (val.isCancelled) continue;

    // 1. Grand total
    addToBucket(totals, { isInPeriod, isPrevious, ...val });

    // 2. Department bucket
    const creatorUser = creatorId !== null ? userMap.get(creatorId) : null;
    const deptKey = normalizeDeptKey(creatorUser);
    if (!byDept[deptKey]) byDept[deptKey] = createEmptyBucket();
    addToBucket(byDept[deptKey], { isInPeriod, isPrevious, ...val });

    // 3. Team bucket vs unassigned-in-dept bucket (team_members determines team membership)
    const userTeamIds = creatorId !== null ? Array.from(userTeamsMap.get(creatorId) || []) : [];
    const sameDeptTeamIds = userTeamIds.filter((tid) => {
      const tDept = teamDeptMap.get(tid) || deptKey;
      return !tDept || tDept === deptKey || deptKey === 'Sale' && tDept === 'Sale';
    });
    const effectiveTeamIds = sameDeptTeamIds.length > 0 ? sameDeptTeamIds : userTeamIds;

    if (effectiveTeamIds.length > 0) {
      for (const tid of effectiveTeamIds) {
        if (!byTeam[tid]) byTeam[tid] = createEmptyBucket();
        addToBucket(byTeam[tid], { isInPeriod, isPrevious, ...val });
      }
    } else {
      if (!unassignedByDept[deptKey]) unassignedByDept[deptKey] = createEmptyBucket();
      addToBucket(unassignedByDept[deptKey], { isInPeriod, isPrevious, ...val });
    }

    // 4. Creator / Staff bucket + Unpaid orders list (no PII: no CCCD / no phone)
    if (creatorId !== null) {
      const userRec = ensureUserRecord(creatorId);
      addToBucket(userRec, { isInPeriod, isPrevious, ...val });

      if (val.remaining > 0) {
        userRec.unpaidBookings.push({
          booking_id: Number(b.id || b.booking_id),
          booking_code: b.booking_code || `#${b.id || b.booking_id}`,
          customer_name: b.customer_name || b.full_name || b.name || 'Khách hàng',
          tour_name: b.tour_name || 'Tour',
          schedule_label: b.schedule_label || '',
          start_date: depDate,
          seats: Math.max(1, Number(b.pax ?? b.seats) || 1),
          sale_price: val.expected,
          paid_amount: val.paid,
          remaining: val.remaining,
          period_label: isPrevious ? 'Kỳ trước' : 'Phát sinh',
          creator_id: creatorId,
          creator_name: userRec.name,
        });
      }
    }
  }

  // Sort unpaid bookings descending by remaining balance
  for (const uid of Object.keys(byUser)) {
    byUser[uid].unpaidBookings.sort((a, b) => b.remaining - a.remaining || a.booking_id - b.booking_id);
  }

  return {
    ...periodInfo,
    totals,
    byDept,
    byTeam,
    unassignedByDept,
    byUser,
  };
}

/**
 * Fetches active bookings, schedule pricing, users, teams, and team_members from MySQL pool
 * and returns a fully computed receivables snapshot.
 */
async function queryReceivablesSnapshot(pool, options = {}) {
  const { allowedCreatorIds = null, ...periodOptions } = options;

  let creatorSql = '';
  const bookingParams = [];
  if (Array.isArray(allowedCreatorIds)) {
    if (allowedCreatorIds.length === 0) {
      return calculateReceivablesSnapshot({
        bookings: [],
        users: [],
        teams: [],
        teamMembers: [],
        allowedCreatorIds,
        ...periodOptions,
      });
    }
    const placeholders = allowedCreatorIds.map(() => '?').join(', ');
    creatorSql = ` AND b.creator_id IN (${placeholders})`;
    bookingParams.push(...allowedCreatorIds.map(Number));
  }

  const [bookings] = await pool.query(
    `SELECT b.id, b.booking_code, b.tour_schedule_id, b.customer_id, b.creator_id,
            b.pax, b.total_amount, b.paid_amount, b.special_request, b.status,
            DATE_FORMAT(ts.start_date, '%Y-%m-%d') as start_date,
            ts.label as schedule_label,
            ts.base_price as schedule_base_price,
            ts.combo_price as schedule_combo_price,
            ts.medal_price as schedule_medal_price,
            t.name as tour_name,
            t.base_price as tour_base_price,
            t.combo_price as tour_combo_price,
            t.medal_price as tour_medal_price,
            c.full_name as customer_name
     FROM bookings b
     JOIN tour_schedules ts ON b.tour_schedule_id = ts.id
     JOIN tours t ON ts.tour_id = t.id
     LEFT JOIN customers c ON b.customer_id = c.id
     WHERE b.status != 'cancelled'${creatorSql}`,
    bookingParams
  );

  const [users] = await pool.query(
    `SELECT id, full_name, role, level, department, status FROM users`
  );

  let teams = [];
  let teamMembers = [];
  try {
    const [tRows] = await pool.query(`SELECT id, name, dept, leader_id FROM teams`);
    teams = tRows;
    const [tmRows] = await pool.query(`SELECT team_id, user_id FROM team_members`);
    teamMembers = tmRows;
  } catch (_) {}

  return calculateReceivablesSnapshot({
    bookings,
    users,
    teams,
    teamMembers,
    allowedCreatorIds,
    ...periodOptions,
  });
}

module.exports = {
  getVietnamCurrentYm,
  normalizeDepartureDateVn,
  getPeriodBoundaries,
  normalizeDeptKey,
  computeBookingReceivable,
  calculateReceivablesSnapshot,
  queryReceivablesSnapshot,
};
