const pool = require("../config/db");
const { ROLES } = require("../config/rbac");
const {
  getCommissionPolicy,
  getUserCommissionRate,
  getLeaderTeamCommissionRate,
  calcPersonalCommission,
  calcTeamCommission,
  queryTeamRevenueExcludingLeader,
  resolveSaleTeamRevenue,
} = require("../config/commissionPolicy");
const { autoCompletePastTours } = require("../utils/tourStatus.util");
const { calculateScheduleRevenue } = require("../utils/bookingPayment.util");
const { extractVietnamDateOnly } = require("../utils/dateFilter.util");
const {
  getDaysDiff,
  getGranularity,
  getQuickPeriodRange,
  calculateDepartureAnalytics,
  calculateScheduleCost,
  queryDepartureTotalCost,
} = require("../utils/tourDepartureAnalytics.util");
const { getAllowedCreatorIds, filterScheduleCustomers } = require("../utils/bookingAccess.util");
const { queryReceivablesSnapshot } = require("../utils/receivables.util");
const { ensureBookingBillsTableReady, fetchBillsForBookings } = require("../utils/bookingBills.util");

/**
 * Helper: Attach customer bookings and compute revenue for tour schedules
 */
async function attachCustomersAndRevenue(tourRows, isOps = false, userContext = null) {
  const allowedCreatorIds = userContext ? await getAllowedCreatorIds(pool, userContext) : null;
  const [users] = await pool.query(`SELECT id, full_name, role, level FROM users`);
  const userMap = {};
  for (const u of users) userMap[u.id] = u;
  const [teams] = await pool.query(`SELECT id, leader_id FROM teams`);
  const [teamMembers] = await pool.query(`SELECT team_id, user_id FROM team_members`);

  return await Promise.all(
    tourRows.map(async (t) => {
      let customers = [];
      if (t.schedule_id) {
        const [custRows] = await pool.query(
          `SELECT c.id as cid, c.full_name as name, c.phone, c.email, c.citizen_id_masked as citizen_id, c.dob,
                  b.id as booking_id, b.pax as seats, b.total_amount, b.paid_amount, b.status, b.special_request,
                  b.note, b.deposit_proof_url, b.creator_id,
                  u.full_name as creator_name,
                  CASE
                    WHEN b.status = 'forfeited' THEN 'Bỏ cọc'
                    WHEN b.status = 'paid' THEN 'Đã đủ'
                    WHEN b.status = 'deposited' THEN 'Đã cọc'
                    ELSE 'Chưa TT'
                  END as pay
           FROM bookings b
           JOIN customers c ON b.customer_id = c.id
           LEFT JOIN users u ON b.creator_id = u.id
           WHERE b.tour_schedule_id = ? AND b.status != 'cancelled'`,
          [t.schedule_id]
        );

        await ensureBookingBillsTableReady(pool);
        const bookingIds = custRows.map(r => r.booking_id);
        const billsMap = await fetchBillsForBookings(pool, bookingIds);

        customers = custRows.map((r) => {
          let special = {};
          try {
            if (r.special_request) {
              special = typeof r.special_request === 'object' ? r.special_request : JSON.parse(r.special_request);
            }
          } catch (e) {}

          const activeBills = billsMap[r.booking_id] || [];
          let depositBillUrl = (r.deposit_proof_url === 'Chuyển khoản cọc 50%' ? 'Chuyển khoản cọc' : r.deposit_proof_url) || null;
          let billsList = [];
          let depositBillsUrls = [];

          if (activeBills.length > 0) {
            billsList = activeBills;
            depositBillsUrls = activeBills.map(ab => ab.file_path);
            depositBillUrl = depositBillsUrls[0] || depositBillUrl;
          } else if (depositBillUrl) {
            billsList = [{
              file_path: depositBillUrl,
              original_name: depositBillUrl.split('/').pop() || 'bill',
              sort_order: 0,
            }];
            depositBillsUrls = [depositBillUrl];
          }

          return {
            cid: r.cid,
            booking_id: r.booking_id,
            name: r.name,
            phone: r.phone,
            email: r.email,
            citizen_id: r.citizen_id || '',
            dob: r.dob || '',
            seats: Number(r.seats) || 1,
            total_amount: isOps ? 0 : (Number(r.total_amount) || 0),
            paid_amount: isOps ? 0 : (Number(r.paid_amount) || 0),
            status: r.status,
            transport: special.transport || 'Combo (Có xe đưa đón)',
            has_medal: Boolean(special.has_medal),
            medal_quantity: special.medal_quantity !== undefined ? Number(special.medal_quantity) : (special.has_medal ? 1 : 0),
            medal_engraving: special.medal_engraving || '',
            deposit_bill: depositBillUrl,
            deposit_proof_url: depositBillUrl,
            deposit_bills: depositBillsUrls,
            bills: billsList,
            note: r.note || '',
            creator_id: r.creator_id,
            creator_name: r.creator_name || '',
            pay: r.pay,
          };
        });

        if (userContext) {
          customers = filterScheduleCustomers(userContext, customers, t, allowedCreatorIds);
        }
      }

      const revSummary = calculateScheduleRevenue(customers, {
        base_price: t.price,
        combo_price: t.combo_price,
        medal_price: t.medal_price,
      });
      const paidRevenue = isOps ? 0 : revSummary.paidRevenue;
      const remainingRevenue = isOps ? 0 : revSummary.remainingRevenue;
      const totalContractRevenue = isOps ? 0 : revSummary.totalRevenue;

      const scheduleCostObj = calculateScheduleCost({
        schedule: t,
        bookings: customers,
        userMap,
        teams,
        teamMembers,
      });
      const tourCost = isOps ? 0 : scheduleCostObj.totalCost;
      const tourProfit = isOps ? 0 : (paidRevenue - tourCost);

      return {
        ...t,
        paidRevenue,
        remainingRevenue,
        revenue: paidRevenue,
        totalContractRevenue,
        cost: tourCost,
        profit: tourProfit,
        image: t.cover_image || null,
        customers,
      };
    })
  );
}

/**
 * Helper: Fetch upcoming tours (future / ongoing only, excluding completed/cancelled)
 */
async function fetchUpcomingTours(customLimit = 25, userContext = null) {
  await autoCompletePastTours(pool);
  const isOps = (userContext?.role || '').toLowerCase() === 'operations';

  const [upcomingToursRaw] = await pool.query(`
    SELECT t.id, t.name, t.icon, t.cover_image, t.location as loc,
           ts.id as schedule_id,
           ts.label as schedule_label,
           DATE_FORMAT(ts.start_date, '%d/%m') as date,
           DATE_FORMAT(ts.end_date, '%d/%m') as endDate,
           DATE_FORMAT(ts.start_date, '%Y-%m-%d') as rawStartDate,
           DATE_FORMAT(ts.end_date, '%Y-%m-%d') as rawEndDate,
           COALESCE(ts.booked_pax, 0) as pax,
           COALESCE(ts.max_pax, 20) as maxPax,
           COALESCE(ts.base_price, 0) as price,
           COALESCE(ts.combo_price, t.combo_price, 0) as combo_price,
           COALESCE(ts.medal_price, t.medal_price, 0) as medal_price,
           COALESCE(ts.cost_food, 0) as cost_food,
           COALESCE(ts.cost_equipment, 0) as cost_equipment,
           COALESCE(ts.cost_medal, 0) as cost_medal,
           COALESCE(ts.cost_insurance, 0) as cost_insurance,
           COALESCE(ts.cost_transport, 0) as cost_transport,
           ts.cost_guide_custom,
           COALESCE(u.full_name, 'Chưa phân công') as guide,
           COALESCE(ts.status, t.status) as status
    FROM tours t
    JOIN tour_schedules ts ON t.id = ts.tour_id
    LEFT JOIN users u ON ts.guide_id = u.id
    WHERE t.status NOT IN ('cancelled', 'completed')
      AND ts.status NOT IN ('cancelled', 'completed')
      AND (
        (ts.end_date IS NOT NULL AND ts.end_date >= CURDATE())
        OR (ts.end_date IS NULL AND ts.start_date IS NOT NULL AND ts.start_date >= CURDATE())
      )
    ORDER BY ts.start_date ASC, t.name ASC, ts.id ASC
    LIMIT ?
  `, [customLimit]);

  return await attachCustomersAndRevenue(upcomingToursRaw, isOps, userContext);
}

/**
 * Helper: Fetch calendar tours for a given month & year
 * Includes completed, ongoing, and future tours. Excludes cancelled.
 */
async function fetchCalendarTours(poolConn, month, year, userContext = null) {
  await autoCompletePastTours(poolConn);

  const isOps = (userContext?.role || '').toLowerCase() === 'operations';

  const [calendarToursRaw] = await poolConn.query(`
    SELECT t.id, t.name, t.icon, t.cover_image, t.location as loc,
           ts.id as schedule_id,
           ts.label as schedule_label,
           DATE_FORMAT(ts.start_date, '%d/%m') as date,
           DATE_FORMAT(ts.end_date, '%d/%m') as endDate,
           DATE_FORMAT(ts.start_date, '%Y-%m-%d') as rawStartDate,
           DATE_FORMAT(ts.end_date, '%Y-%m-%d') as rawEndDate,
           COALESCE(ts.booked_pax, 0) as pax,
           COALESCE(ts.max_pax, 20) as maxPax,
           COALESCE(ts.base_price, 0) as price,
           COALESCE(ts.combo_price, t.combo_price, 0) as combo_price,
           COALESCE(ts.medal_price, t.medal_price, 0) as medal_price,
           COALESCE(ts.cost_food, 0) as cost_food,
           COALESCE(ts.cost_equipment, 0) as cost_equipment,
           COALESCE(ts.cost_medal, 0) as cost_medal,
           COALESCE(ts.cost_insurance, 0) as cost_insurance,
           COALESCE(ts.cost_transport, 0) as cost_transport,
           ts.cost_guide_custom,
           COALESCE(u.full_name, 'Chưa phân công') as guide,
           COALESCE(ts.status, t.status) as status
    FROM tours t
    JOIN tour_schedules ts ON t.id = ts.tour_id
    LEFT JOIN users u ON ts.guide_id = u.id
    WHERE t.status != 'cancelled'
      AND ts.status != 'cancelled'
      AND ts.start_date <= LAST_DAY(CONCAT(?, '-', LPAD(?, 2, '0'), '-01'))
      AND COALESCE(ts.end_date, ts.start_date) >= CONCAT(?, '-', LPAD(?, 2, '0'), '-01')
    ORDER BY ts.start_date ASC, t.name ASC, ts.id ASC
  `, [year, month, year, month]);

  const toursWithDetails = await attachCustomersAndRevenue(calendarToursRaw, isOps, userContext);

  return toursWithDetails.map((t) => {
    let day = 1;
    let m = month;
    let y = year;
    if (t.rawStartDate) {
      const parts = t.rawStartDate.split('-');
      if (parts.length === 3) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        day = parseInt(parts[2], 10);
      }
    } else if (t.date) {
      const parts = t.date.split('/');
      if (parts.length >= 2) {
        day = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
      }
    }
    return {
      id: t.id,
      schedule_id: t.schedule_id,
      name: t.name,
      loc: t.loc,
      date: t.date,
      endDate: t.endDate,
      rawStartDate: t.rawStartDate,
      rawEndDate: t.rawEndDate,
      pax: t.pax,
      maxPax: t.maxPax,
      price: isOps ? 0 : t.price,
      paidRevenue: isOps ? 0 : (t.paidRevenue || 0),
      remainingRevenue: isOps ? 0 : (t.remainingRevenue || 0),
      revenue: isOps ? 0 : (t.paidRevenue || 0),
      totalContractRevenue: isOps ? 0 : (t.totalContractRevenue || 0),
      cost: isOps ? 0 : (t.cost || 0),
      profit: isOps ? 0 : (t.profit || 0),
      guide: t.guide,
      status: t.status,
      icon: t.icon,
      image: t.cover_image || null,
      day: isNaN(day) ? 1 : day,
      month: isNaN(m) ? month : m,
      year: isNaN(y) ? year : y,
      customers: t.customers || [],
    };
  });
}

/**
 * Helper: Fetch all tours for a given year (used in "Cả năm" mode)
 */
async function fetchYearTours(poolConn, year, userContext = null) {
  await autoCompletePastTours(poolConn);
  const isOps = (userContext?.role || '').toLowerCase() === 'operations';

  const [toursRaw] = await poolConn.query(`
    SELECT t.id, t.name, t.icon, t.cover_image, t.location as loc,
           ts.id as schedule_id,
           ts.label as schedule_label,
           DATE_FORMAT(ts.start_date, '%d/%m') as date,
           DATE_FORMAT(ts.end_date, '%d/%m') as endDate,
           DATE_FORMAT(ts.start_date, '%Y-%m-%d') as rawStartDate,
           DATE_FORMAT(ts.end_date, '%Y-%m-%d') as rawEndDate,
           COALESCE(ts.booked_pax, 0) as pax,
           COALESCE(ts.max_pax, 20) as maxPax,
           COALESCE(ts.base_price, 0) as price,
           COALESCE(ts.combo_price, t.combo_price, 0) as combo_price,
           COALESCE(ts.medal_price, t.medal_price, 0) as medal_price,
           COALESCE(ts.cost_food, 0) as cost_food,
           COALESCE(ts.cost_equipment, 0) as cost_equipment,
           COALESCE(ts.cost_medal, 0) as cost_medal,
           COALESCE(ts.cost_insurance, 0) as cost_insurance,
           COALESCE(ts.cost_transport, 0) as cost_transport,
           ts.cost_guide_custom,
           COALESCE(u.full_name, 'Chưa phân công') as guide,
           COALESCE(ts.status, t.status) as status
    FROM tours t
    JOIN tour_schedules ts ON t.id = ts.tour_id
    LEFT JOIN users u ON ts.guide_id = u.id
    WHERE t.status != 'cancelled'
      AND ts.status != 'cancelled'
      AND (YEAR(ts.start_date) = ? OR YEAR(COALESCE(ts.end_date, ts.start_date)) = ?)
    ORDER BY ts.start_date ASC, t.name ASC, ts.id ASC
  `, [year, year]);

  const toursWithDetails = await attachCustomersAndRevenue(toursRaw, isOps, userContext);

  return toursWithDetails.map((t) => {
    let day = 1;
    let m = 1;
    let y = year;
    if (t.rawStartDate) {
      const parts = t.rawStartDate.split('-');
      if (parts.length === 3) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        day = parseInt(parts[2], 10);
      }
    }
    return {
      id: t.id,
      schedule_id: t.schedule_id,
      name: t.name,
      loc: t.loc,
      date: t.date,
      endDate: t.endDate,
      rawStartDate: t.rawStartDate,
      rawEndDate: t.rawEndDate,
      pax: t.pax,
      maxPax: t.maxPax,
      price: isOps ? 0 : t.price,
      paidRevenue: isOps ? 0 : (t.paidRevenue || 0),
      remainingRevenue: isOps ? 0 : (t.remainingRevenue || 0),
      revenue: isOps ? 0 : (t.paidRevenue || 0),
      totalContractRevenue: isOps ? 0 : (t.totalContractRevenue || 0),
      cost: isOps ? 0 : (t.cost || 0),
      profit: isOps ? 0 : (t.profit || 0),
      guide: t.guide,
      status: t.status,
      icon: t.icon,
      image: t.cover_image || null,
      day: isNaN(day) ? 1 : day,
      month: isNaN(m) ? 1 : m,
      year: isNaN(y) ? year : y,
      customers: t.customers || [],
    };
  });
}

/**
 * Helper: Fetch upcoming and calendar tours with full schedule details & customers
 */
async function fetchCompanyUpcomingAndCalendarTours(customLimit = 25, targetMonth = null, targetYear = null, user = null, isYearMode = false) {
  const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const m = targetMonth || (vnNow.getMonth() + 1);
  const y = targetYear || vnNow.getFullYear();

  if (isYearMode) {
    const upcomingTours = await fetchYearTours(pool, y, user);
    const calendarTours = await fetchCalendarTours(pool, vnNow.getMonth() + 1, y, user);
    return { upcomingTours, calendarTours };
  }

  const calendarTours = await fetchCalendarTours(pool, m, y, user);
  const upcomingTours = calendarTours; // Tour tháng chứa tất cả các đợt của tháng đó

  return { upcomingTours, calendarTours };
}

/**
 * GET /api/v1/dashboard/founder - Dashboard tổng quan toàn công ty cho Founder
 */
exports.getFounderOverview = async (req, res, next) => {
  try {
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;
    const isYearMode = req.query.mode === 'year' || req.query.month === 'all' || req.query.month === 'ca-nam';
    const targetYear = Number(req.query.year) || curYear;
    const targetMonth = isYearMode ? null : (Number(req.query.month) || curMonth);

    // Option C: Revenue recognized strictly by actual payment / entry date
    // Payment 1 (deposit / initial payment): recognized on created_at
    // Payment 2 (remainder payment): recognized on updated_at
    const [monthlyRows] = await pool.query(`
      SELECT month_num, SUM(amount) as monthly_rev
      FROM (
        -- Khoản 1: Cọc / thanh toán ban đầu theo ngày tạo (created_at)
        SELECT
          MONTH(created_at) as month_num,
          (CASE
            WHEN COALESCE(deposit_amount, 0) > 0 THEN LEAST(COALESCE(deposit_amount, 0), COALESCE(paid_amount, 0))
            ELSE COALESCE(paid_amount, 0)
          END) as amount
        FROM bookings
        WHERE status IN ('deposited', 'paid', 'completed', 'forfeited')
          AND YEAR(created_at) = ?
          AND COALESCE(paid_amount, 0) > 0

        UNION ALL

        -- Khoản 2: Thanh toán phần còn lại theo ngày cập nhật (updated_at)
        SELECT
          MONTH(updated_at) as month_num,
          (COALESCE(paid_amount, 0) - (CASE
            WHEN COALESCE(deposit_amount, 0) > 0 THEN LEAST(COALESCE(deposit_amount, 0), COALESCE(paid_amount, 0))
            ELSE COALESCE(paid_amount, 0)
          END)) as amount
        FROM bookings
        WHERE status IN ('deposited', 'paid', 'completed', 'forfeited')
          AND YEAR(updated_at) = ?
          AND updated_at IS NOT NULL
          AND COALESCE(paid_amount, 0) > (CASE
            WHEN COALESCE(deposit_amount, 0) > 0 THEN LEAST(COALESCE(deposit_amount, 0), COALESCE(paid_amount, 0))
            ELSE COALESCE(paid_amount, 0)
          END)
      ) as payments
      GROUP BY month_num
      ORDER BY month_num ASC
    `, [targetYear, targetYear]);

    const monthRevMap = {};
    for (const r of monthlyRows) {
      monthRevMap[Number(r.month_num)] = Number(r.monthly_rev) || 0;
    }

    const monthRevData = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const rev = monthRevMap[m] || 0;
      const revInM = Math.round(rev / 100000) / 10;
      return {
        label: `T${m}`,
        monthNum: m,
        value: revInM,
        rawValue: rev,
        displayValue: revInM > 0 ? `${revInM}M` : (rev > 0 ? `${(rev / 1000000).toFixed(2)}M` : ''),
        isCurrent: targetYear === curYear && m === curMonth,
        isSelected: !isYearMode && m === targetMonth,
      };
    });

    const sumMonthlyRevenue = Object.values(monthRevMap).reduce((a, b) => a + b, 0);

    // Fetch tours according to month or year mode
    const { upcomingTours, calendarTours } = await fetchCompanyUpcomingAndCalendarTours(25, targetMonth, targetYear, req.user, isYearMode);

    // Compute Metrics by month or year mode
    let revenue = 0;
    let cost = 0;
    let totalCustomers = 0;
    let totalPax = 0;
    let totalTours = 0;
    let activeTours = 0;

    if (isYearMode) {
      revenue = sumMonthlyRevenue;
      // Single Source of Truth: Total departure cost of all schedules departing in targetYear
      cost = await queryDepartureTotalCost(pool, { year: targetYear });

      const [[custRow]] = await pool.query(`
        SELECT COUNT(DISTINCT customer_id) as cust_count,
               COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'forfeited') THEN pax ELSE 0 END), 0) as pax_count
        FROM bookings
        WHERE status != 'cancelled' AND YEAR(created_at) = ?
      `, [targetYear]);
      totalCustomers = Number(custRow?.cust_count) || 0;
      totalPax = Number(custRow?.pax_count) || 0;

      totalTours = upcomingTours.length;
      activeTours = upcomingTours.filter(t => t.status !== 'done' && t.status !== 'completed').length;
    } else {
      revenue = monthRevMap[targetMonth] || 0;
      // Single Source of Truth: Total departure cost of all schedules departing in targetMonth of targetYear
      cost = await queryDepartureTotalCost(pool, { year: targetYear, month: targetMonth });

      const [[custRow]] = await pool.query(`
        SELECT COUNT(DISTINCT customer_id) as cust_count,
               COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'forfeited') THEN pax ELSE 0 END), 0) as pax_count
        FROM bookings
        WHERE status != 'cancelled' AND YEAR(created_at) = ? AND MONTH(created_at) = ?
      `, [targetYear, targetMonth]);
      totalCustomers = Number(custRow?.cust_count) || 0;
      totalPax = Number(custRow?.pax_count) || 0;

      totalTours = calendarTours.length;
      activeTours = calendarTours.filter(t => t.status !== 'done' && t.status !== 'completed').length;
    }

    const [[empRow]] = await pool.query(`
      SELECT COUNT(*) as total_employees, COALESCE(AVG(kpi_target), 100) as avg_kpi
      FROM users WHERE status != 'inactive'
    `);
    const totalEmployees = Number(empRow?.total_employees) || 1;
    const avgKpi = Math.round(Number(empRow?.avg_kpi)) || 100;

    const profit = revenue - cost;
    const profitMargin = revenue > 0 ? ((profit / revenue) * 100).toFixed(1) : "—";
    const revolvingFund = Math.round(revenue * 0.2);

    const prevMonthRevenue = (!isYearMode && targetMonth > 1) ? (monthRevMap[targetMonth - 1] || 0) : 0;

    const isOps = (req.user?.role || '').toLowerCase() === 'operations';
    const receivablesPeriod = isYearMode
      ? { mode: 'year', year: targetYear }
      : { mode: 'month', ym: `${targetYear}-${String(targetMonth).padStart(2, '0')}` };
    const receivablesSnapshot = !isOps
      ? await queryReceivablesSnapshot(pool, receivablesPeriod)
      : null;

    const respMetrics = isOps
      ? {
          revenue: 0,
          cost: 0,
          profit: 0,
          profitMargin: "0.0",
          totalCustomers: 0,
          totalPax: 0,
          totalTours,
          activeTours,
          revolvingFund: 0,
          totalEmployees: 0,
          avgKpi: 0,
          prevMonthRevenue: 0,
          yearRevenue: sumMonthlyRevenue,
        }
      : {
          revenue,
          cost,
          profit,
          profitMargin,
          totalCustomers,
          totalPax,
          totalTours,
          activeTours,
          revolvingFund,
          totalEmployees,
          avgKpi,
          prevMonthRevenue,
          yearRevenue: sumMonthlyRevenue,
          expectedRevenue: receivablesSnapshot.totals.expectedRevenue,
          paidRevenue: receivablesSnapshot.totals.paidRevenue,
          debtPrevious: receivablesSnapshot.totals.debtPrevious,
          debtInPeriod: receivablesSnapshot.totals.debtInPeriod,
          debtTotal: receivablesSnapshot.totals.debtTotal,
        };

    return res.status(200).json({
      success: true,
      data: {
        metrics: respMetrics,
        monthRevData: isOps ? [] : monthRevData,
        deptPerformance: isOps ? [] : [
          { name: 'Ban Sale', percent: 100, kpi: 100, badge: 'green' },
          { name: 'Ban Media', percent: 100, kpi: 100, badge: 'blue' },
          { name: 'Ban HDV', percent: 100, kpi: 100, badge: 'amber' },
        ],
        costBreakdown: isOps ? [] : [
          { name: 'Lương nhân viên', amount: 0, amountFormatted: '0 VNĐ', percent: 0 },
          { name: 'Chi phí tour vận hành', amount: 0, amountFormatted: '0 VNĐ', percent: 0 },
          { name: 'Marketing', amount: 0, amountFormatted: '0 VNĐ', percent: 0 },
          { name: 'Văn phòng & khác', amount: 0, amountFormatted: '0 VNĐ', percent: 0 },
        ],
        upcomingTours,
        calendarTours,
        targetMonth,
        targetYear,
        isYearMode,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/leader-sale - Dashboard cho Leader Sale
 */
exports.getLeaderSaleOverview = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;
    const thangParam = req.query.thang || req.query.month;
    let isYearMode = req.query.mode === 'year' || req.query.month === 'all' || req.query.month === 'ca-nam' || thangParam === 'tat-ca' || thangParam === 'ca-nam';
    let targetYear = Number(req.query.year) || curYear;
    let targetMonth = isYearMode ? null : (Number(req.query.month) || curMonth);
    if (thangParam && /^\d{4}-\d{2}$/.test(thangParam)) {
      const [y, m] = thangParam.split('-').map(Number);
      targetYear = y;
      targetMonth = m;
      isYearMode = false;
    }
    const periodMonth = isYearMode ? null : `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    // 1. Personal Stats (strictly paid_amount for revenue & commission)
    let personalStatsSql = `
      SELECT COALESCE(SUM(COALESCE(paid_amount, 0)), 0) as my_rev,
             COUNT(id) as my_deals,
             COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'forfeited') THEN pax ELSE 0 END), 0) as my_pax
      FROM bookings
      WHERE creator_id = ? AND status != 'cancelled'
    `;
    const personalParams = [userId];
    if (periodMonth) {
      personalStatsSql += ` AND DATE_FORMAT(created_at, '%Y-%m') = ?`;
      personalParams.push(periodMonth);
    } else {
      personalStatsSql += ` AND YEAR(created_at) = ?`;
      personalParams.push(targetYear);
    }
    const [[personalStats]] = await pool.query(personalStatsSql, personalParams);

    // 2. Team Stats: query only teams led by this user as leader_id in teams table (Rule 2)
    const [ledTeams] = await pool.query(
      `SELECT id, name FROM teams WHERE leader_id = ?`,
      [userId]
    );
    const isLeaderOfTeam = ledTeams.length > 0;
    const teamIds = ledTeams.map(t => t.id);

    const { teamRevenueTotal, teamRevenueEligible, otherMemberCount } = isLeaderOfTeam
      ? await queryTeamRevenueExcludingLeader(
          pool,
          teamIds,
          userId,
          periodMonth
        )
      : { teamRevenueTotal: 0, teamRevenueEligible: 0, otherMemberCount: 0 };

    const [[userSalary]] = await pool.query(
      `SELECT uso.custom_base_salary, uso.note as custom_commission
       FROM users u
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ? LIMIT 1`,
      [userId]
    );

    const myRev = Number(personalStats.my_rev) || 0;
    const policy = getCommissionPolicy({
      id: userId,
      full_name: req.user.full_name,
      level: req.user.level,
      role: req.user.role,
      custom_commission_rate: userSalary?.custom_commission,
    });

    const myCommission = calcPersonalCommission(myRev, policy);
    const teamCommission = isLeaderOfTeam ? calcTeamCommission(teamRevenueEligible, policy, true) : 0;
    const teamRev = isLeaderOfTeam
      ? (teamRevenueTotal > 0 ? teamRevenueTotal : (myRev + teamRevenueEligible))
      : myRev;
    const baseSalary = (userSalary?.custom_base_salary !== null && userSalary?.custom_base_salary !== undefined)
      ? Number(userSalary.custom_base_salary)
      : 0;
    const totalIncome = baseSalary + myCommission + teamCommission;

    // 3. Tour Revenue breakdown for this leader (strictly paid_amount)
    let tourRevSql = `
      SELECT t.name as label,
             COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) as amount
      FROM tours t
      LEFT JOIN tour_schedules ts ON t.id = ts.tour_id
      LEFT JOIN bookings b ON ts.id = b.tour_schedule_id AND b.creator_id = ? AND b.status != 'cancelled'
      WHERE 1=1
    `;
    const tourRevParams = [userId];
    if (periodMonth) {
      tourRevSql += ` AND (b.created_at IS NULL OR DATE_FORMAT(b.created_at, '%Y-%m') = ?)`;
      tourRevParams.push(periodMonth);
    } else {
      tourRevSql += ` AND (b.created_at IS NULL OR YEAR(b.created_at) = ?)`;
      tourRevParams.push(targetYear);
    }
    tourRevSql += ` GROUP BY t.id, t.name HAVING amount > 0`;
    const [tourRevRows] = await pool.query(tourRevSql, tourRevParams);

    const barData = tourRevRows.map(r => ({
      label: r.label,
      value: Number((r.amount / 1000000).toFixed(1)),
      displayValue: `${(r.amount / 1000000).toFixed(1)}M`,
    }));

    // 4. Upcoming and Calendar Tours with complete date ranges and details
    const { upcomingTours, calendarTours } = await fetchCompanyUpcomingAndCalendarTours(25, targetMonth, targetYear, req.user, isYearMode);

    // 5. Leaderboard
    let rankSql = `
      SELECT u.id, u.full_name as name, u.role, u.level, u.department as team,
             uso.note as custom_commission,
             COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) as total_rev,
             COUNT(b.id) as deals
      FROM users u
      LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
      LEFT JOIN bookings b ON u.id = b.creator_id AND b.status != 'cancelled'
    `;
    const rankParams = [];
    if (periodMonth) {
      rankSql += ` AND DATE_FORMAT(b.created_at, '%Y-%m') = ?`;
      rankParams.push(periodMonth);
    } else {
      rankSql += ` AND YEAR(b.created_at) = ?`;
      rankParams.push(targetYear);
    }
    rankSql += `
      WHERE (u.department LIKE '%Sale%' OR u.role LIKE '%sale%') AND u.status != 'inactive'
      GROUP BY u.id, u.full_name, u.role, u.level, u.department, uso.note
      ORDER BY total_rev DESC
      LIMIT 15
    `;
    const [saleRanks] = await pool.query(rankSql, rankParams);

    const individualLeaderboard = saleRanks.map((s, idx) => {
      const policy = getCommissionPolicy({ id: s.id, full_name: s.name, level: s.level, role: s.role, custom_commission_rate: s.custom_commission });
      const commRate = policy.valid ? policy.personalRate : 0;
      const revNum = Number(s.total_rev) || 0;
      const commNum = calcPersonalCommission(revNum, policy);
      const commRatePercent = policy.valid ? `${(commRate * 100).toFixed(commRate * 100 % 1 === 0 ? 0 : 1)}%` : '⚠️ Chưa chuẩn';
      const safeName = s.name || 'Nhân viên Sale';
      return {
        id: s.id,
        rank: idx + 1,
        name: safeName + (s.id === userId ? ' (Bạn)' : ''),
        role: s.level || 'Chuyên viên Sale',
        team: s.team || 'Ban Sale',
        rev: `${(revNum / 1000000).toFixed(1)}M VNĐ`,
        revenue: revNum,
        deals: Number(s.deals) || 0,
        commRate: commRate,
        commRatePercent: commRatePercent,
        commission: commNum,
        badge: idx === 0 ? 'green' : idx === 1 ? 'blue' : idx === 2 ? 'amber' : 'gray',
        av: safeName.substring(0, 2).toUpperCase(),
        color: idx === 0 ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#F3F4F6] text-[#4B5563]',
        titleBadge: `Top ${idx + 1}`,
        isMe: s.id === userId,
      };
    });

    const allowedCreatorIds = await getAllowedCreatorIds(pool, req.user);
    const receivablesPeriod = isYearMode
      ? (thangParam === 'tat-ca' || thangParam === 'all' ? { mode: 'all' } : { mode: 'year', year: targetYear })
      : { mode: 'month', ym: periodMonth };
    const receivablesSnapshot = await queryReceivablesSnapshot(pool, {
      allowedCreatorIds,
      ...receivablesPeriod,
    });

    return res.status(200).json({
      success: true,
      data: {
        userName: req.user.full_name,
        userRole: req.user.level || 'Trưởng ban Sale',
        userTeam: req.user.department || 'Ban Sale',
        metrics: {
          myRev,
          myCommission,
          teamRev,
          teamCommission,
          totalIncome,
          deals: Number(personalStats.my_deals) || 0,
          totalPax: Number(personalStats.my_pax) || 0,
          kpi: req.user.kpi_target || 100,
          teamSize: otherMemberCount > 0 ? (otherMemberCount + 1) : 1,
          expectedRevenue: receivablesSnapshot.totals.expectedRevenue,
          paidRevenue: receivablesSnapshot.totals.paidRevenue,
          debtPrevious: receivablesSnapshot.totals.debtPrevious,
          debtInPeriod: receivablesSnapshot.totals.debtInPeriod,
          debtTotal: receivablesSnapshot.totals.debtTotal,
        },
        barData,
        upcomingTours,
        calendarTours,
        individualLeaderboard,
        teamLeaderboard: [],
        targetMonth,
        targetYear,
        isYearMode,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/sale - Dashboard cho Sale cá nhân
 */
exports.getSaleOverview = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;
    const isYearMode = req.query.mode === 'year' || req.query.month === 'all' || req.query.month === 'ca-nam';
    const targetYear = Number(req.query.year) || curYear;
    const targetMonth = isYearMode ? null : (Number(req.query.month) || curMonth);
    const periodMonth = isYearMode ? null : `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    const [[userSalary]] = await pool.query(
      `SELECT uso.custom_base_salary, uso.note as custom_commission
       FROM users u
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ? LIMIT 1`,
      [userId]
    );

    let statsSql = `
      SELECT COALESCE(SUM(COALESCE(paid_amount, 0)), 0) as my_rev,
             COUNT(id) as my_deals,
             COALESCE(SUM(CASE WHEN status NOT IN ('cancelled', 'forfeited') THEN pax ELSE 0 END), 0) as my_pax
      FROM bookings
      WHERE creator_id = ? AND status != 'cancelled'
    `;
    const statsParams = [userId];
    if (periodMonth) {
      statsSql += ` AND DATE_FORMAT(created_at, '%Y-%m') = ?`;
      statsParams.push(periodMonth);
    } else {
      statsSql += ` AND YEAR(created_at) = ?`;
      statsParams.push(targetYear);
    }
    const [[stats]] = await pool.query(statsSql, statsParams);

    const myRev = Number(stats.my_rev) || 0;
    const policy = getCommissionPolicy({
      id: userId,
      full_name: req.user.full_name,
      level: req.user.level,
      role: req.user.role,
      custom_commission_rate: userSalary?.custom_commission,
    });
    const myCommission = calcPersonalCommission(myRev, policy);

    let teamCommission = 0;
    let teamRev = 0;
    let teamMembersRev = 0;
    let teamNote = null;
    let hasOwnTeam = false;
    let conflictWarning = null;

    if (policy.code === 's4' || policy.code === 's5') {
      const teamRes = await resolveSaleTeamRevenue(pool, userId, policy, myRev, periodMonth);
      teamCommission = teamRes.teamCommission;
      teamRev = teamRes.teamRevenueTotal;
      teamMembersRev = teamRes.teamRevenueMembers;
      teamNote = teamRes.teamNote;
      hasOwnTeam = teamRes.hasOwnTeam;
      conflictWarning = teamRes.conflictWarning;
    }
    
    const baseSalary = (userSalary?.custom_base_salary !== null && userSalary?.custom_base_salary !== undefined)
      ? Number(userSalary.custom_base_salary)
      : 0;
    const totalIncome = baseSalary + myCommission + teamCommission;

    const { upcomingTours, calendarTours } = await fetchCompanyUpcomingAndCalendarTours(25, targetMonth, targetYear, req.user, isYearMode);

    const allowedSaleIds = await getAllowedCreatorIds(pool, { id: userId, role: 'nv_sale' });
    const thangParam = String(req.query.thang || req.query.month || '').toLowerCase();
    const receivablesPeriod = isYearMode
      ? (thangParam === 'tat-ca' || thangParam === 'all' ? { mode: 'all' } : { mode: 'year', year: targetYear })
      : { mode: 'month', ym: periodMonth };
    const receivablesSnapshot = await queryReceivablesSnapshot(pool, {
      allowedCreatorIds: allowedSaleIds,
      ...receivablesPeriod,
    });

    return res.status(200).json({
      success: true,
      data: {
        userName: req.user.full_name,
        userRole: req.user.level || 'Chuyên viên Sale',
        metrics: {
          myRev,
          myCommission,
          teamCommission,
          teamRev,
          teamMembersRev,
          teamNote,
          hasOwnTeam,
          conflictWarning,
          baseSalary,
          totalIncome,
          deals: Number(stats.my_deals) || 0,
          totalPax: Number(stats.my_pax) || 0,
          kpi: req.user.kpi_target || 100,
          expectedRevenue: receivablesSnapshot.totals.expectedRevenue,
          paidRevenue: receivablesSnapshot.totals.paidRevenue,
          debtPrevious: receivablesSnapshot.totals.debtPrevious,
          debtInPeriod: receivablesSnapshot.totals.debtInPeriod,
          debtTotal: receivablesSnapshot.totals.debtTotal,
        },
        upcomingTours,
        calendarTours,
        targetMonth,
        targetYear,
        isYearMode,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/leader-hdv - Dashboard cho Leader HDV
 */
exports.getLeaderHDVOverview = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;
    const isYearMode = req.query.mode === 'year' || req.query.month === 'all' || req.query.month === 'ca-nam';
    const targetYear = Number(req.query.year) || curYear;
    const targetMonth = isYearMode ? null : (Number(req.query.month) || curMonth);
    const periodMonth = isYearMode ? null : `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    const [[userSalary]] = await pool.query(
      `SELECT uso.custom_base_salary, uso.note as custom_commission
       FROM users u
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ? LIMIT 1`,
      [userId]
    );

    let hdvStatsSql = `
      SELECT COUNT(DISTINCT ts.id) as my_tours_done
      FROM tour_schedules ts
      JOIN tours t ON ts.tour_id = t.id
      WHERE (ts.guide_id = ? OR ts.guide_ids LIKE ?)
        AND (ts.status IN ('completed', 'done') OR (ts.end_date IS NOT NULL AND ts.end_date < CURDATE()) OR (ts.end_date IS NULL AND ts.start_date IS NOT NULL AND ts.start_date < CURDATE()))
    `;
    const hdvParams = [userId, `%"${userId}"%`];
    if (periodMonth) {
      hdvStatsSql += ` AND DATE_FORMAT(ts.start_date, '%Y-%m') = ?`;
      hdvParams.push(periodMonth);
    } else {
      hdvStatsSql += ` AND YEAR(ts.start_date) = ?`;
      hdvParams.push(targetYear);
    }
    const [[hdvStats]] = await pool.query(hdvStatsSql, hdvParams);

    const [[teamCountRow]] = await pool.query(`
      SELECT COUNT(DISTINCT u.id) as team_hdvs_count
      FROM users u
      WHERE (u.department LIKE '%HDV%' OR u.role LIKE '%hdv%') AND u.status != 'inactive'
    `);

    const baseSalary = (userSalary?.custom_base_salary !== null && userSalary?.custom_base_salary !== undefined)
      ? Number(userSalary.custom_base_salary)
      : 0;
    const toursDone = Number(hdvStats?.my_tours_done) || 0;
    const tourBonus = toursDone * 350000;
    const totalIncome = baseSalary + tourBonus;

    const { upcomingTours, calendarTours } = await fetchCompanyUpcomingAndCalendarTours(25, targetMonth, targetYear, req.user, isYearMode);

    return res.status(200).json({
      success: true,
      data: {
        userName: req.user.full_name,
        metrics: {
          baseSalary,
          tourBonus,
          totalIncome,
          toursDone,
          teamSize: Number(teamCountRow?.team_hdvs_count) || 1,
          kpi: req.user.kpi_target || 100,
        },
        upcomingTours,
        calendarTours,
        targetMonth,
        targetYear,
        isYearMode,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/hdv - Dashboard cho HDV cá nhân
 */
exports.getHDVOverview = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;
    const isYearMode = req.query.mode === 'year' || req.query.month === 'all' || req.query.month === 'ca-nam';
    const targetYear = Number(req.query.year) || curYear;
    const targetMonth = isYearMode ? null : (Number(req.query.month) || curMonth);
    const periodMonth = isYearMode ? null : `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    const [[userSalary]] = await pool.query(
      `SELECT uso.custom_base_salary, uso.note as custom_commission
       FROM users u
       LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
       WHERE u.id = ? LIMIT 1`,
      [userId]
    );

    let statsSql = `
      SELECT COUNT(DISTINCT ts.id) as my_tours_done
      FROM tour_schedules ts
      JOIN tours t ON ts.tour_id = t.id
      WHERE (ts.guide_id = ? OR ts.guide_ids LIKE ?)
        AND (ts.status IN ('completed', 'done') OR (ts.end_date IS NOT NULL AND ts.end_date < CURDATE()) OR (ts.end_date IS NULL AND ts.start_date IS NOT NULL AND ts.start_date < CURDATE()))
    `;
    const params = [userId, `%"${userId}"%`];
    if (periodMonth) {
      statsSql += ` AND DATE_FORMAT(ts.start_date, '%Y-%m') = ?`;
      params.push(periodMonth);
    } else {
      statsSql += ` AND YEAR(ts.start_date) = ?`;
      params.push(targetYear);
    }
    const [[stats]] = await pool.query(statsSql, params);

    const toursDone = Number(stats?.my_tours_done) || 0;
    const baseSalary = (userSalary?.custom_base_salary !== null && userSalary?.custom_base_salary !== undefined)
      ? Number(userSalary.custom_base_salary)
      : 0;
    const perTour = req.user.role === 'lead_hdv' ? 350000 : (req.user.level && req.user.level.includes('Senior')) ? 300000 : 250000;
    const tourAllowance = toursDone * perTour;
    const totalIncome = baseSalary + tourAllowance;

    const { upcomingTours, calendarTours } = await fetchCompanyUpcomingAndCalendarTours(25, targetMonth, targetYear, req.user, isYearMode);

    return res.status(200).json({
      success: true,
      data: {
        userName: req.user.full_name,
        metrics: {
          toursDone,
          baseSalary,
          tourAllowance,
          totalIncome,
          kpi: req.user.kpi_target || 100,
        },
        upcomingTours,
        calendarTours,
        targetMonth,
        targetYear,
        isYearMode,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/leaderboard
 */
exports.getLeaderboard = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      data: [],
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/calendar-tours - Danh sách tour chạy theo tháng & năm cho widget lịch
 */
exports.getCalendarTours = async (req, res, next) => {
  try {
    const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const curYear = vnNow.getFullYear();
    const curMonth = vnNow.getMonth() + 1;

    const targetYear = parseInt(req.query.year, 10) || curYear;
    const targetMonth = parseInt(req.query.month, 10) || curMonth;

    const calendarTours = await fetchCalendarTours(pool, targetMonth, targetYear, req.user);

    return res.status(200).json({
      success: true,
      data: calendarTours,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/dashboard/analytics
 * Business analytics block for Admin (Founder role only)
 * Filters by start_date of tour schedules, supports quick periods, granularity (ngay/tuan/thang),
 * top 7 tours, and staff breakdown with commissions.
 */
exports.getAnalytics = async (req, res, next) => {
  try {
    const userRole = (req.user?.role || '').toLowerCase();
    const isFounder = userRole === 'founder' || userRole === 'admin' || userRole === 'superadmin';
    if (!isFounder) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền thực hiện hành động này. Yêu cầu quyền: [founder].',
      });
    }

    const curMonthRange = getQuickPeriodRange('thang-nay');
    const tu = extractVietnamDateOnly(req.query.tu) || curMonthRange.tu;
    const den = extractVietnamDateOnly(req.query.den) || curMonthRange.den;

    if (!tu || !den || tu > den) {
      return res.status(400).json({
        success: false,
        message: 'Khoảng ngày không hợp lệ',
      });
    }

    const diffDays = getDaysDiff(tu, den);
    if (diffDays > 400) {
      return res.status(400).json({
        success: false,
        message: 'Tối đa 400 ngày',
      });
    }

    const tourId = (req.query.tour && req.query.tour !== 'tat-ca') ? parseInt(req.query.tour, 10) : null;
    const nvId = (req.query.nv && req.query.nv !== 'tat-ca') ? parseInt(req.query.nv, 10) : null;

    // 1. Fetch schedules in range [tu, den]
    let scheduleSql = `
      SELECT ts.id, ts.tour_id, ts.start_date, ts.end_date,
             COALESCE(ts.cost_food, 0) as cost_food,
             COALESCE(ts.cost_equipment, 0) as cost_equipment,
             COALESCE(ts.cost_medal, 0) as cost_medal,
             COALESCE(ts.cost_insurance, 0) as cost_insurance,
             COALESCE(ts.cost_transport, 0) as cost_transport,
             ts.cost_guide_custom,
             t.name as tour_name
      FROM tour_schedules ts
      JOIN tours t ON ts.tour_id = t.id
      WHERE ts.start_date >= ? AND ts.start_date <= ?
    `;
    const scheduleParams = [tu, den];
    if (tourId && !isNaN(tourId)) {
      scheduleSql += ` AND ts.tour_id = ?`;
      scheduleParams.push(tourId);
    }
    const [schedules] = await pool.query(scheduleSql, scheduleParams);

    // 2. Fetch bookings for schedules in range [tu, den]
    let bookingSql = `
      SELECT b.id, b.tour_schedule_id, b.creator_id, b.pax, b.paid_amount, b.total_amount, b.status
      FROM bookings b
      JOIN tour_schedules ts ON b.tour_schedule_id = ts.id
      WHERE ts.start_date >= ? AND ts.start_date <= ?
        AND b.status != 'cancelled'
    `;
    const bookingParams = [tu, den];
    if (tourId && !isNaN(tourId)) {
      bookingSql += ` AND ts.tour_id = ?`;
      bookingParams.push(tourId);
    }
    if (nvId && !isNaN(nvId)) {
      bookingSql += ` AND b.creator_id = ?`;
      bookingParams.push(nvId);
    }
    const [bookings] = await pool.query(bookingSql, bookingParams);

    // 3. Fetch users, teams, and team_members for commission calculations
    const [users] = await pool.query(`
      SELECT id, full_name, role, level FROM users
    `);

    let teams = [];
    let teamMembers = [];
    try {
      const [tRows] = await pool.query(`SELECT id, name, leader_id FROM teams`);
      teams = tRows;
      const [tmRows] = await pool.query(`SELECT team_id, user_id FROM team_members`);
      teamMembers = tmRows;
    } catch (e) {}

    // 4. Fetch filter options
    const [tourOptions] = await pool.query(`
      SELECT id, name FROM tours ORDER BY name ASC
    `);

    const [staffOptions] = await pool.query(`
      SELECT DISTINCT u.id, u.full_name, u.role
      FROM users u
      WHERE u.role IN ('nv_sale', 'lead_sale')
         OR u.id IN (SELECT DISTINCT creator_id FROM bookings WHERE creator_id IS NOT NULL)
      ORDER BY u.full_name ASC
    `);

    const analyticsData = calculateDepartureAnalytics({
      tu,
      den,
      tourId,
      nvId,
      schedules,
      bookings,
      users,
      teams,
      teamMembers,
    });

    return res.status(200).json({
      success: true,
      data: {
        ...analyticsData,
        filterOptions: {
          tours: tourOptions.map(t => ({ id: t.id, name: t.name })),
          staff: staffOptions.map(s => ({ id: s.id, name: s.full_name, role: s.role })),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// Export helpers for unit tests and internal modules
exports.fetchCalendarTours = fetchCalendarTours;
exports.fetchUpcomingTours = fetchUpcomingTours;
exports.fetchCompanyUpcomingAndCalendarTours = fetchCompanyUpcomingAndCalendarTours;
