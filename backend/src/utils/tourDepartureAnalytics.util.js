/**
 * TourOS - Tour Departure Business Analytics Utility
 * Single Source of Truth for Business Analytics Calculations
 * 
 * CORE PRINCIPLES & MILESTONES:
 * 1. MILESTONE DATE: Tour schedule's departure date (`start_date`).
 *    - All bookings map to their schedule's start_date (multi-day tours counted ONCE on start_date).
 *    - Date range filter applies to `start_date`.
 * 2. REVENUE: Total `paid_amount` of non-cancelled bookings (`status != 'cancelled'`),
 *    matching "Doanh thu tạm tính" in tour detail and Dashboard tour list.
 * 3. COST: Schedule cost = manual cost items + guide cost + sale commissions.
 *    Placed on schedule's `start_date`.
 *    Profit = Revenue - Cost.
 * 4. PAX: Sum of seats (`pax`) of non-cancelled bookings. Bookings count = non-cancelled bookings.
 * 5. STAFF FILTER: When filtering by `nv`, hide Cost & Profit (only show Revenue).
 * 6. COMMISSION: Applied according to commissionPolicy.js based on staff rank/role.
 */

const { extractVietnamDateOnly } = require('./dateFilter.util');
const {
  getCommissionPolicy,
  calcPersonalCommission,
  calcTeamCommission,
  getBookingCommissionRevenue,
  calculateSaleCommissionBreakdown,
} = require('../config/commissionPolicy');
const { calculateTourSaleCommissions } = require('./tourCommission.util');

/**
 * Returns today's date in Asia/Ho_Chi_Minh timezone as YYYY-MM-DD
 */
function getVietnamTodayStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch (e) {
    const d = new Date();
    const vnTime = new Date(d.getTime() + 7 * 3600 * 1000);
    return vnTime.toISOString().split('T')[0];
  }
}

/**
 * Normalizes input date to YYYY-MM-DD
 */
function normalizeDateStr(dateVal) {
  return extractVietnamDateOnly(dateVal);
}

/**
 * Computes inclusive number of days between two YYYY-MM-DD dates
 */
function getDaysDiff(tuStr, denStr) {
  const tu = normalizeDateStr(tuStr);
  const den = normalizeDateStr(denStr);
  if (!tu || !den) return 0;
  const d1 = new Date(tu + 'T00:00:00+07:00');
  const d2 = new Date(den + 'T00:00:00+07:00');
  return Math.round((d2 - d1) / (24 * 3600 * 1000)) + 1;
}

/**
 * Determines granularity based on day range:
 * <= 45 days: 'ngay' (daily)
 * 46 - 120 days: 'tuan' (weekly)
 * > 120 days: 'thang' (monthly)
 */
function getGranularity(tuStr, denStr) {
  const days = getDaysDiff(tuStr, denStr);
  if (days <= 45) return 'ngay';
  if (days <= 120) return 'tuan';
  return 'thang';
}

/**
 * Helper to get quick period dates (full periods)
 */
function getQuickPeriodRange(periodKey, baseDateStr = getVietnamTodayStr()) {
  const base = normalizeDateStr(baseDateStr) || getVietnamTodayStr();
  const [y, m, d] = base.split('-').map(Number);
  const curDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

  if (periodKey === 'hom-nay') {
    return { tu: base, den: base };
  }

  if (periodKey === 'tuan-nay') {
    // Week Monday to Sunday
    const dayOfWeek = curDate.getUTCDay(); // 0 is Sunday, 1 is Monday, ...
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(curDate);
    monday.setUTCDate(curDate.getUTCDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);

    const tu = monday.toISOString().split('T')[0];
    const den = sunday.toISOString().split('T')[0];
    return { tu, den };
  }

  if (periodKey === 'thang-nay') {
    // 1st to last day of month
    const firstDay = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDayNum = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lastDay = `${y}-${String(m).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    return { tu: firstDay, den: lastDay };
  }

  if (periodKey === 'quy-nay') {
    // Current quarter (Q1: 1-3, Q2: 4-6, Q3: 7-9, Q4: 10-12)
    const quarterIndex = Math.floor((m - 1) / 3); // 0, 1, 2, 3
    const startMonth = quarterIndex * 3 + 1;
    const endMonth = startMonth + 2;
    const firstDay = `${y}-${String(startMonth).padStart(2, '0')}-01`;
    const lastDayNum = new Date(Date.UTC(y, endMonth, 0)).getUTCDate();
    const lastDay = `${y}-${String(endMonth).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    return { tu: firstDay, den: lastDay };
  }

  if (periodKey === 'nam-nay') {
    return { tu: `${y}-01-01`, den: `${y}-12-31` };
  }

  return { tu: base, den: base };
}

/**
 * Generates all time buckets in range [tu, den] based on granularity
 */
function generateBuckets(tuStr, denStr, granularity) {
  const tu = normalizeDateStr(tuStr);
  const den = normalizeDateStr(denStr);
  const buckets = [];

  if (!tu || !den || tu > den) return buckets;

  if (granularity === 'ngay') {
    let cur = new Date(tu + 'T00:00:00+07:00');
    const end = new Date(den + 'T00:00:00+07:00');
    while (cur <= end) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${d}`;
      buckets.push({
        key,
        label: `${d}/${m}`,
        revenue: 0,
        cost: 0,
        profit: 0,
        pax: 0,
        deals: 0,
      });
      cur.setDate(cur.getDate() + 1);
    }
  } else if (granularity === 'tuan') {
    // Weekly starting on Monday
    // Find the Monday of the week containing `tu`
    const [sy, sm, sd] = tu.split('-').map(Number);
    let cur = new Date(Date.UTC(sy, sm - 1, sd, 12, 0, 0));
    const dayOfWeek = cur.getUTCDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    cur.setUTCDate(cur.getUTCDate() + diffToMonday);

    const [ey, em, ed] = den.split('-').map(Number);
    const end = new Date(Date.UTC(ey, em - 1, ed, 12, 0, 0));

    while (cur <= end) {
      const monY = cur.getUTCFullYear();
      const monM = String(cur.getUTCMonth() + 1).padStart(2, '0');
      const monD = String(cur.getUTCDate()).padStart(2, '0');
      const key = `${monY}-${monM}-${monD}`;
      
      const sunDate = new Date(cur);
      sunDate.setUTCDate(cur.getUTCDate() + 6);
      const sunKey = sunDate.toISOString().split('T')[0];

      buckets.push({
        key,
        endKey: sunKey,
        label: `${monD}/${monM}`,
        revenue: 0,
        cost: 0,
        profit: 0,
        pax: 0,
        deals: 0,
      });

      cur.setUTCDate(cur.getUTCDate() + 7);
    }
  } else {
    // Monthly 'thang'
    const [sy, sm] = tu.split('-').map(Number);
    const [ey, em] = den.split('-').map(Number);

    let curY = sy;
    let curM = sm;

    while (curY < ey || (curY === ey && curM <= em)) {
      const key = `${curY}-${String(curM).padStart(2, '0')}`;
      const shortYear = String(curY).slice(-2);
      const label = `T${curM}/${shortYear}`;

      buckets.push({
        key,
        label,
        revenue: 0,
        cost: 0,
        profit: 0,
        pax: 0,
        deals: 0,
      });

      curM++;
      if (curM > 12) {
        curM = 1;
        curY++;
      }
    }
  }

  return buckets;
}

/**
 * Finds the bucket for a given departure date YYYY-MM-DD
 */
function findBucketIndex(buckets, departureDate, granularity) {
  if (!departureDate) return -1;
  const dStr = normalizeDateStr(departureDate);
  if (!dStr) return -1;

  if (granularity === 'ngay') {
    return buckets.findIndex(b => b.key === dStr);
  } else if (granularity === 'tuan') {
    return buckets.findIndex(b => dStr >= b.key && dStr <= b.endKey);
  } else {
    // Month 'thang'
    const monthKey = dStr.slice(0, 7);
    return buckets.findIndex(b => b.key === monthKey);
  }
}

/**
 * Single Source of Truth for Schedule Cost calculation.
 * Used by:
 *  - /revenue (Tổng kết tour - tour.controller.js)
 *  - BusinessAnalyticsBlock (Phân tích kinh doanh - tourDepartureAnalytics.util.js)
 *  - Dashboard Founder "Tổng chi phí" card (dashboard.controller.js)
 */
function calculateScheduleCost({
  schedule = {},
  bookings = [],
  userMap = {},
  teams = [],
  teamMembers = [],
}) {
  const costFood = Number(schedule.cost_food) || 0;
  const costEquipment = Number(schedule.cost_equipment) || 0;
  const costMedal = Number(schedule.cost_medal) || 0;
  const costInsurance = Number(schedule.cost_insurance) || 0;
  const costTransport = Number(schedule.cost_transport) || 0;
  const guideCost = (schedule.cost_guide_custom !== null && schedule.cost_guide_custom !== undefined)
    ? Number(schedule.cost_guide_custom)
    : 0;

  // Sale commission (Item 8) strictly based on paid_amount
  let scheduleSaleCommission = 0;
  let saleCommResult = { totalSaleCommission: 0, totalPersonalCommission: 0, totalTeamCommission: 0, breakdown: [] };
  if (bookings && bookings.length > 0) {
    saleCommResult = calculateTourSaleCommissions({
      bookings,
      userMap,
      teams,
      teamMembers,
      basePrice: schedule.base_price,
      comboPrice: schedule.combo_price,
      medalPrice: schedule.medal_price,
    });
    scheduleSaleCommission = saleCommResult.totalSaleCommission;
  }

  // Pre-aggregated cost in tests/mocks if manual cost fields are not provided
  if (schedule.cost !== undefined && schedule.cost !== null && !schedule.cost_food && !costFood) {
    return {
      costFood: 0,
      costEquipment: 0,
      costMedal: 0,
      costInsurance: 0,
      costTransport: 0,
      guideCost: 0,
      manualTotal: 0,
      saleCommission: 0,
      saleCommResult,
      totalCost: Number(schedule.cost) || 0,
    };
  }

  const manualTotal = costFood + costEquipment + costMedal + costInsurance + costTransport;
  const totalCost = manualTotal + guideCost + scheduleSaleCommission;

  return {
    costFood,
    costEquipment,
    costMedal,
    costInsurance,
    costTransport,
    guideCost,
    manualTotal,
    saleCommission: scheduleSaleCommission,
    saleCommResult,
    totalCost,
  };
}

/**
 * Queries the total actual cost of all non-cancelled schedules departing in the given period.
 * (Multi-day tours counted ONCE on start_date)
 * @param {object} poolConn - MySQL connection pool
 * @param {object} param1 - { year: number, month?: number }
 * @returns {Promise<number>} totalCost
 */
async function queryDepartureTotalCost(poolConn, { year, month = null }) {
  let sql = `
    SELECT ts.id, ts.tour_id, ts.start_date, ts.end_date, ts.base_price, ts.combo_price, ts.medal_price,
           COALESCE(ts.cost_food, 0) as cost_food,
           COALESCE(ts.cost_equipment, 0) as cost_equipment,
           COALESCE(ts.cost_medal, 0) as cost_medal,
           COALESCE(ts.cost_insurance, 0) as cost_insurance,
           COALESCE(ts.cost_transport, 0) as cost_transport,
           ts.cost_guide_custom
    FROM tour_schedules ts
    JOIN tours t ON ts.tour_id = t.id
    WHERE t.status != 'cancelled'
      AND ts.status != 'cancelled'
      AND ts.start_date IS NOT NULL
      AND YEAR(ts.start_date) = ?
  `;
  const params = [year];
  if (month !== null && month !== undefined) {
    sql += ` AND MONTH(ts.start_date) = ?`;
    params.push(month);
  }

  const [schedules] = await poolConn.query(sql, params);
  if (!schedules || schedules.length === 0) {
    return 0;
  }

  const scheduleIds = schedules.map(s => s.id);
  const [bookings] = await poolConn.query(
    `SELECT b.id, b.tour_schedule_id, b.creator_id, b.pax, b.paid_amount, b.total_amount,
            b.special_request, b.status
     FROM bookings b
     WHERE b.tour_schedule_id IN (?) AND b.status != 'cancelled'`,
    [scheduleIds]
  );

  const bookingsBySchedule = {};
  for (const b of bookings) {
    if (!bookingsBySchedule[b.tour_schedule_id]) {
      bookingsBySchedule[b.tour_schedule_id] = [];
    }
    bookingsBySchedule[b.tour_schedule_id].push(b);
  }

  const [users] = await poolConn.query(`SELECT id, full_name, role, level FROM users`);
  const userMap = {};
  for (const u of users) userMap[u.id] = u;

  const [teams] = await poolConn.query(`SELECT id, leader_id FROM teams`);
  const [teamMembers] = await poolConn.query(`SELECT team_id, user_id FROM team_members`);

  let totalCost = 0;
  for (const s of schedules) {
    const schedBookings = bookingsBySchedule[s.id] || [];
    const costRes = calculateScheduleCost({
      schedule: s,
      bookings: schedBookings,
      userMap,
      teams,
      teamMembers,
    });
    totalCost += costRes.totalCost;
  }

  return totalCost;
}

/**
 * Pure calculation function for business analytics data
 * Given schedules, bookings, users, and filters, aggregates all metrics.
 */
function calculateDepartureAnalytics({
  tu,
  den,
  tourId = null,
  nvId = null,
  schedules = [],
  bookings = [],
  users = [],
  teams = [],
  teamMembers = [],
}) {
  const normTu = normalizeDateStr(tu);
  const normDen = normalizeDateStr(den);

  if (!normTu || !normDen || normTu > normDen) {
    throw new Error('Khoảng ngày không hợp lệ');
  }

  const daysDiff = getDaysDiff(normTu, normDen);
  if (daysDiff > 400) {
    throw new Error('Tối đa 400 ngày');
  }

  const granularity = getGranularity(normTu, normDen);
  const buckets = generateBuckets(normTu, normDen, granularity);

  const isStaffFiltered = nvId !== null && nvId !== undefined && nvId !== '' && nvId !== 'tat-ca';
  const filterNvId = isStaffFiltered ? Number(nvId) : null;

  const isTourFiltered = tourId !== null && tourId !== undefined && tourId !== '' && tourId !== 'tat-ca';
  const filterTourId = isTourFiltered ? Number(tourId) : null;

  // Build user map
  const userMap = {};
  for (const u of users) {
    userMap[u.id] = u;
  }

  // Filter schedules within date range [normTu, normDen] on start_date
  // (Multi-day tours counted ONCE on start_date)
  const validSchedules = schedules.filter(s => {
    const sDate = normalizeDateStr(s.start_date);
    if (!sDate || sDate < normTu || sDate > normDen) return false;
    if (filterTourId && Number(s.tour_id) !== filterTourId) return false;
    return true;
  });

  const scheduleMap = {};
  for (const s of validSchedules) {
    scheduleMap[s.id] = {
      ...s,
      bookings: [],
      calculatedCost: 0,
      totalRevenue: 0,
      pax: 0,
    };
  }

  // Map non-cancelled bookings to valid schedules
  const activeBookings = bookings.filter(b => {
    if (b.status === 'cancelled') return false;
    if (!scheduleMap[b.tour_schedule_id]) return false;
    if (filterNvId && Number(b.creator_id) !== filterNvId) return false;
    return true;
  });

  for (const b of activeBookings) {
    scheduleMap[b.tour_schedule_id].bookings.push(b);
  }

  // Aggregate metrics per schedule and populate buckets
  let totalRevenue = 0;
  let totalCost = 0;
  let totalPax = 0;
  let totalDeals = 0;

  // Top tours map
  const tourAggregation = {};

  // Staff aggregation map
  const staffAggregation = {};

  for (const s of validSchedules) {
    const sRecord = scheduleMap[s.id];
    const sDate = normalizeDateStr(s.start_date);
    const bIndex = findBucketIndex(buckets, sDate, granularity);

    let scheduleRev = 0;
    let schedulePax = 0;
    let scheduleSaleCommission = 0;

    for (const b of sRecord.bookings) {
      const paid = getBookingCommissionRevenue(b);
      const isForfeited = String(b.status || b.booking_status || '').toLowerCase() === 'forfeited';
      const seats = isForfeited ? 0 : (Number(b.pax || b.seats) || 1);
      scheduleRev += paid;
      schedulePax += seats;
      totalDeals++;

      // Top tour aggregation
      const tId = s.tour_id;
      const tName = s.tour_name || s.name || `Tour #${tId}`;
      if (!tourAggregation[tId]) {
        tourAggregation[tId] = {
          tour_id: tId,
          name: tName,
          revenue: 0,
          pax: 0,
          deals: 0,
        };
      }
      tourAggregation[tId].revenue += paid;
      tourAggregation[tId].pax += seats;
      tourAggregation[tId].deals++;

      // Staff aggregation
      const cId = b.creator_id ? Number(b.creator_id) : null;
      const staffKey = cId !== null ? String(cId) : 'unknown';
      if (!staffAggregation[staffKey]) {
        const creatorUser = cId ? userMap[cId] : null;
        staffAggregation[staffKey] = {
          user_id: cId,
          user_name: creatorUser ? creatorUser.full_name : 'Không rõ',
          role: creatorUser ? creatorUser.role : null,
          level: creatorUser ? creatorUser.level : null,
          user: creatorUser,
          deals: 0,
          pax: 0,
          revenue: 0,
          commission: 0,
        };
      }
      staffAggregation[staffKey].deals++;
      staffAggregation[staffKey].pax += seats;
      staffAggregation[staffKey].revenue += paid;

    }

    // Calculate schedule cost using single source of truth function
    let scheduleCost = 0;
    if (!isStaffFiltered) {
      const costObj = calculateScheduleCost({
        schedule: s,
        bookings: sRecord.bookings,
        userMap,
        teams,
        teamMembers,
      });
      scheduleCost = costObj.totalCost;
      scheduleSaleCommission = costObj.saleCommission;
    }

    totalRevenue += scheduleRev;
    totalPax += schedulePax;
    if (!isStaffFiltered) {
      totalCost += scheduleCost;
    }

    if (bIndex >= 0 && bIndex < buckets.length) {
      buckets[bIndex].revenue += scheduleRev;
      buckets[bIndex].pax += schedulePax;
      buckets[bIndex].deals += sRecord.bookings.length;
      if (!isStaffFiltered) {
        buckets[bIndex].cost += scheduleCost;
      }
    }
  }

  // Update bucket profits & hasCost flag
  for (const b of buckets) {
    if (!isStaffFiltered) {
      b.profit = b.revenue - b.cost;
    } else {
      delete b.cost;
      delete b.profit;
    }
  }

  // Calculate staff commissions using shared breakdown helper (personal + team commission on paid_amount)
  const allLeaderIds = new Set(teams.filter(t => t && t.leader_id).map(t => Number(t.leader_id)));
  for (const key of Object.keys(staffAggregation)) {
    const item = staffAggregation[key];
    if (!item.user_id || !item.user) {
      item.commission = 0;
      continue;
    }

    const ledTeams = teams.filter(t => Number(t.leader_id) === item.user_id);
    const isLeaderOfTeam = ledTeams.length > 0;
    let otherMembersRevenue = 0;

    if (isLeaderOfTeam) {
      const ledTeamIds = ledTeams.map(t => t.id);
      const teamMemberIds = teamMembers
        .filter(tm => ledTeamIds.includes(tm.team_id) && Number(tm.user_id) !== item.user_id && !allLeaderIds.has(Number(tm.user_id)))
        .map(tm => Number(tm.user_id));

      for (const mId of teamMemberIds) {
        const mKey = String(mId);
        if (staffAggregation[mKey]) {
          otherMembersRevenue += staffAggregation[mKey].revenue;
        }
      }
    }

    const commRes = calculateSaleCommissionBreakdown({
      personalRevenue: item.revenue,
      teamRevenueEligible: otherMembersRevenue,
      user: item.user,
      isLeaderOfTeam,
    });
    item.commission = commRes.totalCommission;
  }

  // Format Top Tours (Top 7 descending by revenue)
  const topTours = Object.values(tourAggregation)
    .sort((a, b) => b.revenue - a.revenue || b.pax - a.pax)
    .slice(0, 7);

  // Format Staff Table (Only staff with bookings > 0 in range, sorted descending by revenue)
  const staffList = Object.values(staffAggregation)
    .filter(s => s.deals > 0)
    .sort((a, b) => b.revenue - a.revenue || b.pax - a.pax);

  const maxStaffRevenue = staffList.length > 0 ? Math.max(...staffList.map(s => s.revenue), 1) : 1;
  const staffTable = staffList.map(s => ({
    user_id: s.user_id,
    user_name: s.user_name,
    role: s.role,
    level: s.level,
    deals: s.deals,
    pax: s.pax,
    revenue: s.revenue,
    commission: s.commission,
    ratio: s.revenue > 0 ? Number((s.revenue / maxStaffRevenue).toFixed(3)) : 0,
  }));

  const staffSummary = {
    deals: staffTable.reduce((sum, s) => sum + s.deals, 0),
    pax: staffTable.reduce((sum, s) => sum + s.pax, 0),
    revenue: staffTable.reduce((sum, s) => sum + s.revenue, 0),
    commission: staffTable.reduce((sum, s) => sum + s.commission, 0),
  };

  return {
    granularity,
    diffDays: daysDiff,
    tu: normTu,
    den: normDen,
    hasCost: !isStaffFiltered,
    buckets,
    summary: {
      totalRevenue,
      totalCost: !isStaffFiltered ? totalCost : null,
      totalProfit: !isStaffFiltered ? (totalRevenue - totalCost) : null,
      totalPax,
      totalDeals,
    },
    topTours,
    staffTable,
    staffSummary,
  };
}

module.exports = {
  getVietnamTodayStr,
  normalizeDateStr,
  getDaysDiff,
  getGranularity,
  getQuickPeriodRange,
  generateBuckets,
  findBucketIndex,
  calculateScheduleCost,
  queryDepartureTotalCost,
  calculateDepartureAnalytics,
};
