const pool = require("../config/db");
const { logAudit } = require("../utils/audit.util");
const crypto = require("crypto");
const { getUserCommissionRate, getCommissionPolicy } = require("../config/commissionPolicy");
const { calculateTourSaleCommissions } = require("../utils/tourCommission.util");
const { calculateScheduleCost } = require("../utils/tourDepartureAnalytics.util");
const { autoCompletePastTours } = require("../utils/tourStatus.util");
const { calculateNextSlotNum } = require("../utils/scheduleFilter.util");
const { getAllowedCreatorIds, filterScheduleCustomers, isSaleTeamLeader } = require("../utils/bookingAccess.util");
const { ensureBookingBillsTableReady, fetchBillsForBookings } = require("../utils/bookingBills.util");
const { calculateScheduleRevenue } = require("../utils/bookingPayment.util");
const { formatTourCode, normalizeCode, parseTourIdentifier, ensureEntityCodeColumns } = require("../utils/entityCode.util");
const realtimeBus = require("../utils/realtimeBus");
const { notifyTourEvent } = require("../utils/tourTelegramNotify");

/**
 * Helper to calculate fixed tour allowance/salary for HDV based on account level & custom overrides
 * - HDV Fresher: 150.000 VND / tour
 * - HDV Junior: 200.000 VND / tour
 * - HDV Senior: 250.000 VND / tour
 * - HDV Leader: 300.000 VND / tour
 */
const getHdvTourSalary = (user) => {
  if (!user) return 200000;
  if (user.custom_commission_rate) {
    const raw = String(user.custom_commission_rate).toLowerCase();
    const match = raw.match(/(\d+)\s*k/);
    if (match) return parseInt(match[1], 10) * 1000;
    const num = parseInt(raw.replace(/\D/g, ''), 10);
    if (!isNaN(num) && num > 0) return num;
  }
  const lvl = (user.level || '').toLowerCase();
  if (lvl.includes('leader')) return 300000;
  if (lvl.includes('senior')) return 250000;
  if (lvl.includes('junior')) return 200000;
  if (lvl.includes('fresher')) return 150000;
  return 200000;
};

/**
 * GET /api/v1/tours - Danh sách Tour
 */
exports.list = async (req, res, next) => {
  try {
    // 1. Auto-complete tour schedules whose date has passed & ensure entity code columns
    await autoCompletePastTours(pool);
    await ensureEntityCodeColumns(pool);

    const { status, search } = req.query;
    let sql = `
      SELECT t.id, t.code, t.name, t.type, t.location, t.description, t.icon, t.cover_image, t.status as tour_status,
             COALESCE(t.base_price, 2500000) as tour_base_price,
             COALESCE(t.combo_price, 0) as tour_combo_price,
             COALESCE(t.medal_price, 0) as tour_medal_price,
             COALESCE(t.max_pax, 20) as tour_max_pax,
             ts.id as schedule_id, ts.slot_code, ts.label as schedule_label,
             DATE_FORMAT(ts.start_date, '%Y-%m-%d') as start_date,
             DATE_FORMAT(ts.end_date, '%Y-%m-%d') as end_date,
             COALESCE(ts.max_pax, t.max_pax, 20) as max_pax,
             COALESCE(ts.booked_pax, 0) as booked_pax,
             COALESCE(ts.car_slots, 16) as car_slots,
             COALESCE(ts.car_type, '16 chỗ') as car_type,
             COALESCE(ts.booked_car_pax, 0) as booked_car_pax,
             COALESCE(ts.base_price, t.base_price, 2500000) as base_price,
             COALESCE(ts.combo_price, t.combo_price, 0) as combo_price,
             COALESCE(ts.medal_price, t.medal_price, 0) as medal_price,
             ts.status as schedule_status,
             COALESCE(ts.cost_food, 0) as cost_food,
             COALESCE(ts.cost_equipment, 0) as cost_equipment,
             COALESCE(ts.cost_medal, 0) as cost_medal,
             COALESCE(ts.cost_insurance, 0) as cost_insurance,
             COALESCE(ts.cost_transport, 0) as cost_transport,
             ts.cost_guide_custom,
             ts.costs_saved_at,
             ts.guide_ids,
             u.full_name as guide_name, ts.guide_id
      FROM tours t
      LEFT JOIN tour_schedules ts ON t.id = ts.tour_id
      LEFT JOIN users u ON ts.guide_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (status) {
      sql += ` AND (t.status = ? OR ts.status = ?)`;
      params.push(status, status);
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      const parsed = parseTourIdentifier(q);
      sql += ` AND (t.name LIKE ? OR t.location LIKE ? OR UPPER(COALESCE(t.code, '')) LIKE ? OR t.id = ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${normalizeCode(q)}%`, parsed.numericId || -1);
    }

    sql += ` ORDER BY t.id DESC, ts.start_date ASC`;
    const [rows] = await pool.query(sql, params);

    // Fetch user commission overrides for calculating sale commissions & HDV salaries
    const [userRows] = await pool.query(`
      SELECT u.id, u.role, u.level, u.department, u.full_name, uso.note as custom_commission_rate
      FROM users u
      LEFT JOIN user_salary_overrides uso ON u.id = uso.user_id
    `);
    const userMap = {};
    for (const u of userRows) {
      userMap[u.id] = u;
    }

    // Fetch teams and team members for calculating comprehensive tour sale commissions
    let teams = [];
    let teamMembers = [];
    try {
      const [tRows] = await pool.query(`SELECT id, name, leader_id, dept FROM teams`);
      teams = tRows;
      const [tmRows] = await pool.query(`SELECT team_id, user_id FROM team_members`);
      teamMembers = tmRows;
    } catch (e) {
      console.warn("Teams/members query warning:", e.message);
    }

    // Resolve allowed creator IDs and view permissions for this user
    const allowedCreatorIds = await getAllowedCreatorIds(pool, req.user);
    const userRole = (req.user?.role || '').toLowerCase();
    const isAdminOrOps = userRole === 'founder' || userRole === 'operations';
    const isLeader = await isSaleTeamLeader(pool, req.user);
    const canViewCreatorName = isAdminOrOps || isLeader;

    // Fetch all bookings with customer details
    const [bookings] = await pool.query(`
      SELECT b.id, b.customer_id, b.tour_schedule_id, b.pax as seats, b.total_amount, b.paid_amount, b.deposit_amount,
             b.deposit_proof_url, b.note, b.status as booking_status, b.special_request, b.creator_id,
             c.full_name as name, c.phone, c.email, c.citizen_id_masked as citizen_id,
             DATE_FORMAT(c.dob, '%d/%m/%Y') as dob,
             u.full_name as creator_name
      FROM bookings b
      JOIN customers c ON b.customer_id = c.id
      LEFT JOIN users u ON b.creator_id = u.id
      WHERE b.status != 'cancelled'
      ORDER BY b.id ASC
    `);

    // Fetch multiple bills map for all bookings
    await ensureBookingBillsTableReady(pool);
    const bookingIds = bookings.map(b => b.id);
    const billsMap = await fetchBillsForBookings(pool, bookingIds);

    // Map bookings to schedules
    const bookingsBySchedule = {};
    for (const b of bookings) {
      if (!bookingsBySchedule[b.tour_schedule_id]) {
        bookingsBySchedule[b.tour_schedule_id] = [];
      }
      let special = {};
      try {
        if (b.special_request) special = JSON.parse(b.special_request);
      } catch (e) {}

      const activeBills = billsMap[b.id] || [];
      let depositBillUrl = (b.deposit_proof_url === 'Chuyển khoản cọc 50%' ? 'Chuyển khoản cọc' : b.deposit_proof_url) || null;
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

      const bookingItem = {
        cid: b.id,
        booking_id: b.id,
        customer_id: b.customer_id,
        name: b.name,
        citizen_id: b.citizen_id || '',
        dob: b.dob || '01/01/1990',
        phone: b.phone,
        email: b.email || '',
        transport: special.transport || 'Combo (Có xe đưa đón)',
        has_medal: Boolean(special.has_medal),
        medal_quantity: special.medal_quantity !== undefined ? Number(special.medal_quantity) : (special.has_medal ? 1 : 0),
        medal_engraving: special.medal_engraving || '',
        deposit_bill: depositBillUrl,
        deposit_proof_url: depositBillUrl,
        deposit_bills: depositBillsUrls,
        bills: billsList,
        note: b.note || '',
        seats: b.seats || 1,
        pay: b.booking_status === 'forfeited'
          ? 'Bỏ cọc'
          : (b.booking_status === 'paid'
            ? 'Đã đủ'
            : ((b.booking_status === 'pending' || b.booking_status === 'unpaid') ? 'Chưa TT' : 'Đã cọc')),
        status: b.booking_status,
        booking_status: b.booking_status,
        creator_id: b.creator_id,
        total_price: Number(b.total_amount) || 0,
        paid_amount: Number(b.paid_amount) || 0,
      };

      if (canViewCreatorName) {
        bookingItem.creator_name = b.creator_name || '';
      }

      bookingsBySchedule[b.tour_schedule_id].push(bookingItem);
    }

    const todayStr = new Date().toISOString().split('T')[0];

    const enrichedRows = rows.map(r => {
      const scheduleCusts = r.schedule_id ? (bookingsBySchedule[r.schedule_id] || []) : [];
      const userCusts = filterScheduleCustomers(req.user, scheduleCusts, r, allowedCreatorIds);
      const basePrice = Number(r.base_price) || 2500000;
      const comboPrice = Number(r.combo_price) || 0;
      const medalPrice = Number(r.medal_price) || 0;

      // 1. Calculate tour revenue & active pax via Single Source of Truth (Option A: revenue = paid_amount)
      const revSummary = calculateScheduleRevenue(scheduleCusts, {
        base_price: basePrice,
        combo_price: comboPrice,
        medal_price: medalPrice,
      });

      const paidRevenue = revSummary.paidRevenue;
      const expectedRevenue = revSummary.totalRevenue;
      const remainingRevenue = revSummary.remainingRevenue;
      const totalRevenue = paidRevenue;

      const activeCusts = scheduleCusts.filter((c) => {
        const st = String(c.status || c.booking_status || '').toLowerCase();
        return st !== 'cancelled' && st !== 'forfeited';
      });

      const totalPax = activeCusts.reduce((sum, c) => sum + (Number(c.seats) || 1), 0);
      const totalCarPax = activeCusts
        .filter((c) => c.transport === 'Combo (Có xe đưa đón)')
        .reduce((sum, c) => sum + (Number(c.seats) || 1), 0);

      // Compute comprehensive sale commission strictly based on paid_amount (personal + leader team commissions)
      const saleCommResult = calculateTourSaleCommissions({
        bookings: scheduleCusts,
        userMap,
        teams,
        teamMembers,
        basePrice,
        comboPrice,
        medalPrice,
      });

      const totalSaleCommission = saleCommResult.totalSaleCommission;
      const saleBreakdown = saleCommResult.breakdown;

      // 2. Guide cost calculation based on assigned guides' fixed salary by rank
      let guideIdList = [];
      if (r.guide_ids) {
        try {
          const parsed = typeof r.guide_ids === 'string' ? JSON.parse(r.guide_ids) : r.guide_ids;
          if (Array.isArray(parsed)) {
            guideIdList = parsed.map(id => Number(id)).filter(id => !isNaN(id) && id > 0);
          }
        } catch (e) {
          guideIdList = String(r.guide_ids).split(',').map(s => parseInt(s.trim(), 10)).filter(id => !isNaN(id) && id > 0);
        }
      }
      if (guideIdList.length === 0 && r.guide_id) {
        guideIdList = [Number(r.guide_id)];
      }

      const assignedGuides = guideIdList.map(id => userMap[id]).filter(Boolean);
      const guideDetails = assignedGuides.map(g => ({
        id: g.id,
        name: g.full_name,
        level: g.level,
        salary: getHdvTourSalary(g),
      }));

      let calculatedGuideCost = guideDetails.reduce((sum, g) => sum + g.salary, 0);

      // If no matching guide found in userMap but schedule has guide_name or guide_id
      if (calculatedGuideCost === 0 && (r.guide_name || r.guide_id)) {
        calculatedGuideCost = 200000;
      }

      // Item 7 Guide cost: manual input, default to 0 if not entered, or saved value if already saved
      const guideCost = (r.cost_guide_custom !== null && r.cost_guide_custom !== undefined)
        ? Number(r.cost_guide_custom)
        : 0;

      const guideDisplayNames = guideDetails.length > 0
        ? guideDetails.map(g => g.name).join(', ')
        : (r.guide_name || 'Chưa phân công');

      // 3. Admin editable costs & total cost via single source of truth
      const scheduleCostRes = calculateScheduleCost({
        schedule: r,
        bookings: scheduleCusts,
        userMap,
        teams,
        teamMembers,
      });
      const costFood = scheduleCostRes.costFood;
      const costEquipment = scheduleCostRes.costEquipment;
      const costMedal = scheduleCostRes.costMedal;
      const costInsurance = scheduleCostRes.costInsurance;
      const costTransport = scheduleCostRes.costTransport;

      const totalCost = scheduleCostRes.totalCost;
      const profit = totalRevenue - totalCost;

      // Has costs been saved by user: check costs_saved_at or historical non-zero manual costs
      const hasCostsSavedAt = Boolean(r.costs_saved_at);
      const hasManualCostEntered = (costFood > 0 || costEquipment > 0 || costMedal > 0 || costInsurance > 0 || costTransport > 0 || (r.cost_guide_custom !== null && r.cost_guide_custom !== undefined && Number(r.cost_guide_custom) > 0));
      const isCostsSaved = hasCostsSavedAt || hasManualCostEntered;

      // 4. Status determination (auto completed if past date)
      const isPast = (r.end_date && r.end_date < todayStr) || (!r.end_date && r.start_date && r.start_date < todayStr);
      const isDone = r.schedule_status === 'completed' || r.schedule_status === 'done' || r.tour_status === 'completed' || isPast;
      const finalStatus = isDone ? 'completed' : (r.schedule_status || r.tour_status || 'scheduled');

      const isOps = (req.user?.role || '').toLowerCase() === 'operations';

      const rowData = {
        ...r,
        code: r.code || formatTourCode(r.id),
        guide_name: guideDisplayNames,
        guide_ids: guideIdList,
        guide_details: guideDetails,
        base_price: basePrice,
        combo_price: comboPrice,
        medal_price: medalPrice,
        booked_pax: scheduleCusts.length > 0 ? totalPax : (Number(r.booked_pax) || 0),
        car_slots: Number(r.car_slots) || 16,
        car_type: r.car_type || '16 chỗ',
        booked_car_pax: scheduleCusts.length > 0 ? totalCarPax : (Number(r.booked_car_pax) || 0),
        custs: userCusts,
        status: finalStatus,
        is_done: isDone,
        costs_saved: isCostsSaved,
        costs_saved_at: r.costs_saved_at || (isCostsSaved ? r.updated_at || r.created_at : null),
        cost_breakdown: {
          pax: scheduleCusts.length > 0 ? totalPax : (Number(r.booked_pax) || 0),
          food: costFood,
          equipment: costEquipment,
          medal: costMedal,
          insurance: costInsurance,
          transport: costTransport,
          guide: guideCost,
          guide_details: guideDetails,
          sale: totalSaleCommission,
          sale_personal: saleCommResult.totalPersonalCommission,
          sale_team: saleCommResult.totalTeamCommission,
          sale_breakdown: saleBreakdown,
          total_cost: totalCost,
          revenue: totalRevenue,
          paid_revenue: paidRevenue,
          expected_revenue: expectedRevenue,
          remaining_revenue: remainingRevenue,
          ...(isOps ? {} : { profit: profit }),
        },
        sale_breakdown: saleBreakdown,
        cost: totalCost,
        revenue: totalRevenue,
        paid_revenue: paidRevenue,
        expected_revenue: expectedRevenue,
        remaining_revenue: remainingRevenue,
        ...(isOps ? {} : { profit: profit }),
      };

      if (isOps) {
        delete rowData.profit;
        delete rowData.profit_manual_override;
      }

      return rowData;
    });

    return res.status(200).json({
      success: true,
      data: enrichedRows,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/tours/:id - Chi tiết Tour, bảng giá và các đợt lịch
 */
exports.get = async (req, res, next) => {
  try {
    await ensureEntityCodeColumns(pool);
    const parsed = parseTourIdentifier(req.params.id);

    const [[tour]] = await pool.query(
      `SELECT t.*, u.full_name as creator_name
       FROM tours t
       LEFT JOIN users u ON t.created_by = u.id
       WHERE t.id = ? OR UPPER(COALESCE(t.code, '')) = ? LIMIT 1`,
      [parsed.numericId || -1, parsed.code || '']
    );

    if (!tour) {
      return res.status(404).json({ success: false, message: "Không tìm thấy tour." });
    }
    const tourId = tour.id;
    tour.code = tour.code || formatTourCode(tour.id);

    // Schedules
    const [schedules] = await pool.query(
      `SELECT ts.*, u.full_name as guide_name
       FROM tour_schedules ts
       LEFT JOIN users u ON ts.guide_id = u.id
       WHERE ts.tour_id = ? ORDER BY ts.start_date ASC`,
      [tourId]
    );

    // Price tiers
    const [tiers] = await pool.query(
      `SELECT * FROM tour_price_tiers WHERE tour_id = ? ORDER BY is_default DESC, price ASC`,
      [tourId]
    );

    const isOps = (req.user?.role || '').toLowerCase() === 'operations';
    const tourData = {
      ...tour,
      schedules,
      tiers,
    };

    if (isOps) {
      delete tourData.profit;
      delete tourData.profit_manual_override;
      if (Array.isArray(tourData.schedules)) {
        tourData.schedules = tourData.schedules.map(s => {
          const sCopy = { ...s };
          delete sCopy.profit;
          delete sCopy.profit_manual_override;
          return sCopy;
        });
      }
    }

    return res.status(200).json({
      success: true,
      data: tourData,
    });
  } catch (error) {
    next(error);
  }
};

// Auto-migrate tables on startup if needed
(async () => {
  try {
    await pool.query(`ALTER TABLE tours MODIFY COLUMN type VARCHAR(100) DEFAULT 'Trekking'`);
    await pool.query(`ALTER TABLE tours MODIFY COLUMN icon VARCHAR(255) DEFAULT ''`);
    await pool.query(`ALTER TABLE tour_schedules MODIFY COLUMN slot_code VARCHAR(100) NOT NULL`);
    await pool.query(`ALTER TABLE tour_schedules MODIFY COLUMN label VARCHAR(255) NOT NULL`);
  } catch (e) {}

  try {
    await pool.query(`ALTER TABLE tours ADD COLUMN cover_image TEXT`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tours ADD COLUMN base_price BIGINT DEFAULT 2500000`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tours ADD COLUMN combo_price BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tours ADD COLUMN medal_price BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tours ADD COLUMN max_pax INT DEFAULT 20`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN combo_price BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN medal_price BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN car_slots INT DEFAULT 16`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN car_type VARCHAR(50) DEFAULT '16 chỗ'`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN booked_car_pax INT DEFAULT 0`);
  } catch (e) {}

  // Cost breakdown columns for schedule
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_food BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_equipment BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_medal BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_insurance BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_transport BIGINT DEFAULT 0`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN cost_guide_custom BIGINT DEFAULT NULL`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN guide_ids TEXT NULL`);
  } catch (e) {}
  try {
    await pool.query(`ALTER TABLE tour_schedules ADD COLUMN costs_saved_at DATETIME NULL`);
  } catch (e) {}
})();

/**
 * POST /api/v1/tours - Tạo Tour mới (Chỉ Founder)
 */
exports.create = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const {
      name,
      type,
      location,
      description,
      icon,
      cover_image,
      image,
      start_date,
      end_date,
      base_price,
      combo_price,
      medal_price,
      max_pax,
      car_slots,
      car_type,
      guide_id,
    } = req.body;

    if (!name || !location) {
      conn.release();
      return res.status(400).json({ success: false, message: "Tên tour và địa điểm là bắt buộc." });
    }

    const createdBy = req.user?.id || null;
    const tourType = type || 'Trekking';
    const tourIcon = icon || '';
    const tourCoverImage = cover_image || image || null;
    const cleanPrice = Number(base_price) || 2500000;
    const cleanComboPrice = Number(combo_price) || 0;
    const cleanMedalPrice = Number(medal_price) || 0;
    const maxCapacity = max_pax ? parseInt(max_pax, 10) : 20;
    const cleanCarSlots = car_slots !== undefined ? parseInt(car_slots, 10) : 16;
    const cleanCarType = car_type || '16 chỗ';
    const hasSchedule = Boolean(start_date && end_date);

    const formatShort = (dStr) => {
      if (!dStr) return '';
      const parts = dStr.split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
    };

    // Check if tour with this name already exists (case-insensitive)
    const [existingRows] = await conn.query(
      `SELECT id, name FROM tours WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND status != 'cancelled' LIMIT 1`,
      [name.trim()]
    );
    const existingTour = existingRows.length > 0 ? existingRows[0] : null;

    let tourId;
    let slotLabel = '';

    if (existingTour) {
      tourId = existingTour.id;
      // Update location, type, icon, cover_image, base_price, combo_price, medal_price, max_pax if provided
      try {
        await conn.query(
          `UPDATE tours SET type = COALESCE(?, type), location = COALESCE(?, location), icon = COALESCE(?, icon), cover_image = COALESCE(?, cover_image), base_price = COALESCE(?, base_price), combo_price = COALESCE(?, combo_price), medal_price = COALESCE(?, medal_price), max_pax = COALESCE(?, max_pax) WHERE id = ?`,
          [tourType, location, tourIcon, tourCoverImage, cleanPrice, cleanComboPrice, cleanMedalPrice, maxCapacity, tourId]
        );
      } catch (err) {
        await conn.query(
          `UPDATE tours SET location = COALESCE(?, location), icon = COALESCE(?, icon) WHERE id = ?`,
          [location, tourIcon, tourId]
        );
      }

      if (hasSchedule) {
        const [existingSchedules] = await conn.query(
          `SELECT label, slot_code FROM tour_schedules WHERE tour_id = ?`,
          [tourId]
        );
        const slotNum = calculateNextSlotNum(existingSchedules);
        slotLabel = `Lịch đợt ${slotNum} (${formatShort(start_date)} → ${formatShort(end_date)})`;
        const slotCode = `slot_${tourId}_${slotNum}_${Date.now().toString().slice(-6)}`;

        try {
          await conn.query(
            `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, car_slots, car_type, booked_car_pax, base_price, combo_price, medal_price, guide_id, status)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?, ?, 'scheduled')`,
            [tourId, slotCode, slotLabel, start_date, end_date, maxCapacity, cleanCarSlots, cleanCarType, cleanPrice, cleanComboPrice, cleanMedalPrice, guide_id || null]
          );
        } catch (e) {
          await conn.query(
            `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, base_price, guide_id, status)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'scheduled')`,
            [tourId, slotCode, slotLabel, start_date, end_date, maxCapacity, cleanPrice, guide_id || null]
          );
        }
      }
    } else {
      let tourResult;
      try {
        [tourResult] = await conn.query(
          `INSERT INTO tours (name, type, location, description, icon, cover_image, base_price, combo_price, medal_price, max_pax, created_by, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
          [name.trim(), tourType, location, description || null, tourIcon, tourCoverImage, cleanPrice, cleanComboPrice, cleanMedalPrice, maxCapacity, createdBy]
        );
      } catch (typeErr) {
        [tourResult] = await conn.query(
          `INSERT INTO tours (name, type, location, description, icon, created_by, status)
           VALUES (?, 'Trekking', ?, ?, ?, ?, 'scheduled')`,
          [name.trim(), location, description || null, tourIcon, createdBy]
        );
      }

      tourId = tourResult.insertId;

      if (hasSchedule) {
        slotLabel = `Lịch khởi hành (${formatShort(start_date)} → ${formatShort(end_date)})`;
        const slotCode = `slot_${tourId}_1_${Date.now().toString().slice(-6)}`;

        try {
          await conn.query(
            `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, car_slots, car_type, booked_car_pax, base_price, combo_price, medal_price, guide_id, status)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?, ?, 'scheduled')`,
            [tourId, slotCode, slotLabel, start_date, end_date, maxCapacity, cleanCarSlots, cleanCarType, cleanPrice, cleanComboPrice, cleanMedalPrice, guide_id || null]
          );
        } catch (e) {
          await conn.query(
            `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, base_price, guide_id, status)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'scheduled')`,
            [tourId, slotCode, slotLabel, start_date, end_date, maxCapacity, cleanPrice, guide_id || null]
          );
        }
      }

      // Create default price tier
      try {
        await conn.query(
          `INSERT INTO tour_price_tiers (tour_id, tier_name, price, is_default)
           VALUES (?, 'Giá gốc', ?, TRUE)`,
          [tourId, cleanPrice]
        );
      } catch (tierErr) {
        // ignore if exists
      }
    }

    const finalCode = req.body.code ? normalizeCode(req.body.code) : formatTourCode(tourId);
    try {
      await conn.query(
        `UPDATE tours SET code = ? WHERE id = ? AND (code IS NULL OR TRIM(code) = '' OR ? = 1)`,
        [finalCode, tourId, req.body.code ? 1 : 0]
      );
    } catch (_) {}

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("tours", existingTour ? "updated" : "created", { id: tourId, code: finalCode, name: name.trim() });

    let telegramNotification = null;
    if (!existingTour) {
      telegramNotification = await notifyTourEvent({
        action: "created",
        tourCode: finalCode,
        tourName: name.trim(),
        location,
        basePrice: cleanPrice,
        comboPrice: cleanComboPrice,
        actorName: req.user?.full_name || "Founder",
        actorRole: req.user?.role || "founder",
        userId: req.user?.id || 1,
      });
    }

    return res.status(201).json({
      success: true,
      message: existingTour
        ? (hasSchedule ? `Đã thêm lịch khởi hành mới [${slotLabel}] cho tuyến tour [${name.trim()}] (${finalCode}) thành công!` : `Đã cập nhật tuyến tour [${name.trim()}] (${finalCode}) thành công!`)
        : `Tạo tuyến tour mới [${name.trim()}] (${finalCode}) thành công!`,
      data: { id: tourId, code: finalCode, name: name.trim(), telegram_notification: telegramNotification },
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    console.error("Tour creation error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Lỗi khi tạo tour.",
    });
  }
};

/**
 * PUT /api/v1/tours/:id - Cập nhật Tour (Chỉ Founder)
 */
exports.update = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const {
      name,
      type,
      location,
      description,
      icon,
      cover_image,
      image,
      status,
      start_date,
      end_date,
      base_price,
      combo_price,
      medal_price,
      max_pax,
      guide_id,
      profit_manual_override,
    } = req.body;
    const tourId = req.params.id;
    const tourCoverImage = cover_image || image || null;

    try {
      await conn.query(
        `UPDATE tours
         SET name = COALESCE(?, name),
             type = COALESCE(?, type),
             location = COALESCE(?, location),
             description = COALESCE(?, description),
             icon = COALESCE(?, icon),
             cover_image = COALESCE(?, cover_image),
             base_price = COALESCE(?, base_price),
             combo_price = COALESCE(?, combo_price),
             medal_price = COALESCE(?, medal_price),
             max_pax = COALESCE(?, max_pax),
             status = COALESCE(?, status),
             profit_manual_override = COALESCE(?, profit_manual_override)
         WHERE id = ?`,
        [name || null, type || null, location || null, description || null, icon || null, tourCoverImage, base_price !== undefined ? Number(base_price) : null, combo_price !== undefined ? Number(combo_price) : null, medal_price !== undefined ? Number(medal_price) : null, max_pax !== undefined ? Number(max_pax) : null, status || null, profit_manual_override || null, tourId]
      );
    } catch (e) {
      await conn.query(
        `UPDATE tours
         SET name = COALESCE(?, name),
             type = COALESCE(?, type),
             location = COALESCE(?, location),
             description = COALESCE(?, description),
             icon = COALESCE(?, icon),
             status = COALESCE(?, status),
             profit_manual_override = COALESCE(?, profit_manual_override)
         WHERE id = ?`,
        [name || null, type || null, location || null, description || null, icon || null, status || null, profit_manual_override || null, tourId]
      );
    }

    if (start_date || end_date || base_price || combo_price !== undefined || medal_price !== undefined || max_pax || guide_id !== undefined) {
      try {
        await conn.query(
          `UPDATE tour_schedules
           SET start_date = COALESCE(?, start_date),
               end_date = COALESCE(?, end_date),
               base_price = COALESCE(?, base_price),
               combo_price = COALESCE(?, combo_price),
               medal_price = COALESCE(?, medal_price),
               max_pax = COALESCE(?, max_pax),
               guide_id = COALESCE(?, guide_id)
           WHERE tour_id = ?`,
          [start_date || null, end_date || null, base_price || null, combo_price !== undefined ? Number(combo_price) : null, medal_price !== undefined ? Number(medal_price) : null, max_pax || null, guide_id || null, tourId]
        );
      } catch (e) {
        await conn.query(
          `UPDATE tour_schedules
           SET start_date = COALESCE(?, start_date),
               end_date = COALESCE(?, end_date),
               base_price = COALESCE(?, base_price),
               max_pax = COALESCE(?, max_pax),
               guide_id = COALESCE(?, guide_id)
           WHERE tour_id = ?`,
          [start_date || null, end_date || null, base_price || null, max_pax || null, guide_id || null, tourId]
        );
      }
    }

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("tours", "updated", { id: Number(tourId) });
    return res.status(200).json({ success: true, message: "Cập nhật tour thành công." });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * DELETE /api/v1/tours/:id - Xóa Tour (Chỉ Founder)
 * Nếu tour đã có booking chưa hủy -> tự động chuyển sang trạng thái 'cancelled' (xóa mềm) để bảo toàn báo cáo tài chính.
 */
exports.remove = async (req, res, next) => {
  try {
    await ensureEntityCodeColumns(pool);
    const parsed = parseTourIdentifier(req.params.id);
    const [[tour]] = await pool.query(
      `SELECT id, code, name FROM tours WHERE id = ? OR UPPER(COALESCE(code, '')) = ? LIMIT 1`,
      [parsed.numericId || -1, parsed.code || ""]
    );
    if (!tour) {
      return res.status(404).json({ success: false, message: "Không tìm thấy tour cần xóa." });
    }
    const [[bookingCount]] = await pool.query(
      `SELECT COUNT(*) as cnt
       FROM bookings b
       JOIN tour_schedules ts ON b.tour_schedule_id = ts.id
       WHERE ts.tour_id = ? AND b.status != 'cancelled'`,
      [tour.id]
    );
    const tourCode = tour.code || formatTourCode(tour.id);
    if (Number(bookingCount?.cnt || 0) > 0) {
      await pool.query(`UPDATE tours SET status = 'cancelled' WHERE id = ?`, [tour.id]);
      await pool.query(`UPDATE tour_schedules SET status = 'cancelled' WHERE tour_id = ?`, [tour.id]);
      realtimeBus.emitChange("tours", "deleted", { id: tour.id, code: tourCode, soft_deleted: true });
      const telegramNotification = await notifyTourEvent({
        action: "deleted",
        tourCode,
        tourName: tour.name,
        softDeleted: true,
        actorName: req.user?.full_name || "Founder",
        actorRole: req.user?.role || "founder",
        userId: req.user?.id || 1,
      });
      return res.status(200).json({
        success: true,
        soft_deleted: true,
        telegram_notification: telegramNotification,
        message: `Tour ${tour.name} (${tourCode}) đã có ${bookingCount.cnt} đơn đặt chỗ nên đã chuyển sang trạng thái lưu trữ/đã hủy để bảo toàn báo cáo tài chính.`,
      });
    }
    await pool.query(`DELETE FROM tour_schedules WHERE tour_id = ?`, [tour.id]);
    await pool.query(`DELETE FROM tours WHERE id = ?`, [tour.id]);
    realtimeBus.emitChange("tours", "deleted", { id: tour.id, code: tourCode, soft_deleted: false });
    const telegramNotification = await notifyTourEvent({
      action: "deleted",
      tourCode,
      tourName: tour.name,
      softDeleted: false,
      actorName: req.user?.full_name || "Founder",
      actorRole: req.user?.role || "founder",
      userId: req.user?.id || 1,
    });
    return res.status(200).json({
      success: true,
      telegram_notification: telegramNotification,
      message: `Đã xóa tour ${tour.name} (${tourCode}).`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/tours/:id/schedules - Thêm đợt lịch khởi hành mới cho Tour
 */
exports.createSchedule = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const tourId = req.params.id || req.params.tourId;
    const {
      start_date,
      end_date,
      base_price,
      combo_price,
      medal_price,
      max_pax,
      car_slots,
      car_type,
      guide_name,
      guide_id,
      guide_ids,
      schedule_label,
      label,
    } = req.body;

    if (!start_date || !end_date) {
      conn.release();
      return res.status(400).json({ success: false, message: "Ngày bắt đầu và ngày kết thúc là bắt buộc." });
    }

    const [[tour]] = await conn.query(`SELECT id, name, base_price, combo_price, medal_price FROM tours WHERE id = ?`, [tourId]);
    if (!tour) {
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy tour." });
    }

    const formatShort = (dStr) => {
      if (!dStr) return '';
      const parts = dStr.split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;
    };

    const [existingSchedules] = await conn.query(
      `SELECT label, slot_code FROM tour_schedules WHERE tour_id = ?`,
      [tourId]
    );
    const slotNum = calculateNextSlotNum(existingSchedules);
    const cleanLabel = schedule_label || label || `Lịch đợt ${slotNum} (${formatShort(start_date)} → ${formatShort(end_date)})`;
    const slotCode = `slot_${tourId}_${slotNum}_${Date.now().toString().slice(-6)}`;
    const price = (base_price !== undefined && base_price !== null && base_price !== '') ? Number(base_price) : (Number(tour.base_price) || 2500000);
    const cleanComboPrice = (combo_price !== undefined && combo_price !== null && combo_price !== '') ? Number(combo_price) : (Number(tour.combo_price) || 0);
    const cleanMedalPrice = (medal_price !== undefined && medal_price !== null && medal_price !== '') ? Number(medal_price) : (Number(tour.medal_price) || 0);
    const maxCap = Number(max_pax) || 20;
    const cleanCarSlots = car_slots !== undefined ? parseInt(car_slots, 10) : 16;
    const cleanCarType = car_type || '16 chỗ';

    let cleanGuideIdsJson = null;
    let resolvedGuideId = null;

    // Parse raw guide_id if positive integer
    if (guide_id !== undefined && guide_id !== null && guide_id !== '' && Number(guide_id) > 0) {
      resolvedGuideId = parseInt(guide_id, 10);
    }

    if (Array.isArray(guide_ids) && guide_ids.length > 0) {
      const validIds = guide_ids.map(Number).filter(n => Number.isInteger(n) && n > 0);
      if (validIds.length > 0) {
        cleanGuideIdsJson = JSON.stringify(validIds);
        if (!resolvedGuideId) resolvedGuideId = validIds[0];
      }
    } else if (typeof guide_ids === 'string' && guide_ids.trim()) {
      cleanGuideIdsJson = guide_ids.trim();
    }

    if (!resolvedGuideId && guide_name && typeof guide_name === 'string' && guide_name.trim()) {
      const [[guideUser]] = await conn.query(`SELECT id, status FROM users WHERE full_name = ? LIMIT 1`, [guide_name.trim()]);
      if (guideUser) resolvedGuideId = guideUser.id;
    }

    // Verify resolvedGuideId exists in users table and is active
    if (resolvedGuideId) {
      const [[userRow]] = await conn.query(`SELECT id, status FROM users WHERE id = ? LIMIT 1`, [resolvedGuideId]);
      if (!userRow) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({
          success: false,
          message: `Không tìm thấy hướng dẫn viên với ID #${resolvedGuideId}. Vui lòng chọn HDV hợp lệ.`
        });
      }
      if (userRow.status === 'inactive' || userRow.status === 'suspended') {
        await conn.rollback();
        conn.release();
        return res.status(400).json({
          success: false,
          message: 'Hướng dẫn viên được chọn đã bị vô hiệu hóa hoặc ngừng hoạt động.'
        });
      }
    }

    let result;
    try {
      [result] = await conn.query(
        `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, car_slots, car_type, booked_car_pax, base_price, combo_price, medal_price, guide_id, guide_ids, status)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?, ?, ?, 'scheduled')`,
        [tourId, slotCode, cleanLabel, start_date, end_date, maxCap, cleanCarSlots, cleanCarType, price, cleanComboPrice, cleanMedalPrice, resolvedGuideId || null, cleanGuideIdsJson]
      );
    } catch (e) {
      [result] = await conn.query(
        `INSERT INTO tour_schedules (tour_id, slot_code, label, start_date, end_date, max_pax, booked_pax, base_price, guide_id, status)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'scheduled')`,
        [tourId, slotCode, cleanLabel, start_date, end_date, maxCap, price, resolvedGuideId || null]
      );
    }

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("tours", "schedule_created", { tour_id: Number(tourId), schedule_id: result.insertId });
    return res.status(201).json({
      success: true,
      message: `Đã thêm lịch khởi hành [${cleanLabel}] thành công!`,
      data: {
        id: result.insertId,
        tour_id: Number(tourId),
        slot_code: slotCode,
        label: cleanLabel,
        start_date,
        end_date,
        max_pax: maxCap,
        booked_pax: 0,
        car_slots: cleanCarSlots,
        car_type: cleanCarType,
        booked_car_pax: 0,
        base_price: price,
        combo_price: cleanComboPrice,
        medal_price: cleanMedalPrice,
      }
    });
  } catch (error) {
    if (conn) {
      await conn.rollback();
      conn.release();
    }
    console.error("Create schedule error:", error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2' || (error.message && error.message.includes('tour_schedules_ibfk_2'))) {
      return res.status(400).json({
        success: false,
        message: 'Hướng dẫn viên được gán không tồn tại trong hệ thống người dùng (users).'
      });
    }
    next(error);
  }
};

/**
 * PUT /api/v1/tours/schedules/:scheduleId - Chỉnh sửa đợt lịch khởi hành
 */
exports.updateSchedule = async (req, res, next) => {
  try {
    const scheduleId = req.params.scheduleId || req.params.id;
    const {
      start_date,
      end_date,
      base_price,
      combo_price,
      medal_price,
      max_pax,
      car_slots,
      car_type,
      guide_name,
      guide_id,
      guide_ids,
      label,
      schedule_label,
      status,
    } = req.body;

    let cleanGuideIdsJson = null;
    let resolvedGuideId = null;
    const isClearingGuide = (guide_id === null || guide_id === 0 || guide_id === '0' || guide_id === '') &&
      (!guide_ids || (Array.isArray(guide_ids) && guide_ids.length === 0)) &&
      (!guide_name || !guide_name.trim());

    if (!isClearingGuide) {
      if (guide_id !== undefined && guide_id !== null && guide_id !== '' && Number(guide_id) > 0) {
        resolvedGuideId = parseInt(guide_id, 10);
      }

      if (Array.isArray(guide_ids) && guide_ids.length > 0) {
        const validIds = guide_ids.map(Number).filter(n => Number.isInteger(n) && n > 0);
        if (validIds.length > 0) {
          cleanGuideIdsJson = JSON.stringify(validIds);
          if (!resolvedGuideId) resolvedGuideId = validIds[0];
        }
      } else if (typeof guide_ids === 'string' && guide_ids.trim()) {
        cleanGuideIdsJson = guide_ids.trim();
      }

      if (!resolvedGuideId && guide_name && typeof guide_name === 'string' && guide_name.trim()) {
        const [[guideUser]] = await pool.query(`SELECT id, status FROM users WHERE full_name = ? LIMIT 1`, [guide_name.trim()]);
        if (guideUser) resolvedGuideId = guideUser.id;
      }
    }

    // Verify resolvedGuideId exists in users table and is active
    if (resolvedGuideId) {
      const [[userRow]] = await pool.query(`SELECT id, status FROM users WHERE id = ? LIMIT 1`, [resolvedGuideId]);
      if (!userRow) {
        return res.status(400).json({
          success: false,
          message: `Không tìm thấy hướng dẫn viên với ID #${resolvedGuideId}. Vui lòng chọn HDV hợp lệ.`
        });
      }
      if (userRow.status === 'inactive' || userRow.status === 'suspended') {
        return res.status(400).json({
          success: false,
          message: 'Hướng dẫn viên được chọn đã bị vô hiệu hóa hoặc ngừng hoạt động.'
        });
      }
    }

    const cleanLabel = label || schedule_label || null;
    const scheduleStatus = status === 'done' || status === 'completed' ? 'completed' : status === 'upcoming' || status === 'scheduled' ? 'scheduled' : null;

    try {
      await pool.query(
        `UPDATE tour_schedules
         SET start_date = COALESCE(?, start_date),
             end_date = COALESCE(?, end_date),
             base_price = COALESCE(?, base_price),
             combo_price = COALESCE(?, combo_price),
             medal_price = COALESCE(?, medal_price),
             max_pax = COALESCE(?, max_pax),
             car_slots = COALESCE(?, car_slots),
             car_type = COALESCE(?, car_type),
             label = COALESCE(?, label),
             status = COALESCE(?, status),
             guide_id = CASE
               WHEN ? = 1 THEN NULL
               WHEN ? IS NOT NULL THEN ?
               ELSE guide_id
             END,
             guide_ids = CASE
               WHEN ? = 1 THEN NULL
               WHEN ? IS NOT NULL THEN ?
               ELSE guide_ids
             END
         WHERE id = ?`,
        [
          start_date || null,
          end_date || null,
          base_price || null,
          combo_price !== undefined ? Number(combo_price) : null,
          medal_price !== undefined ? Number(medal_price) : null,
          max_pax || null,
          car_slots !== undefined ? Number(car_slots) : null,
          car_type || null,
          cleanLabel,
          scheduleStatus,
          isClearingGuide ? 1 : 0,
          resolvedGuideId,
          resolvedGuideId,
          isClearingGuide ? 1 : 0,
          cleanGuideIdsJson,
          cleanGuideIdsJson,
          scheduleId,
        ]
      );
    } catch (e) {
      if (e.code === 'ER_NO_REFERENCED_ROW_2' || (e.message && e.message.includes('tour_schedules_ibfk_2'))) {
        return res.status(400).json({
          success: false,
          message: 'Hướng dẫn viên được gán không tồn tại trong hệ thống người dùng (users).'
        });
      }
      await pool.query(
        `UPDATE tour_schedules
         SET start_date = COALESCE(?, start_date),
             end_date = COALESCE(?, end_date),
             base_price = COALESCE(?, base_price),
             max_pax = COALESCE(?, max_pax),
             label = COALESCE(?, label),
             status = COALESCE(?, status),
             guide_id = CASE
               WHEN ? = 1 THEN NULL
               WHEN ? IS NOT NULL THEN ?
               ELSE guide_id
             END
         WHERE id = ?`,
        [
          start_date || null,
          end_date || null,
          base_price || null,
          max_pax || null,
          cleanLabel,
          scheduleStatus,
          isClearingGuide ? 1 : 0,
          resolvedGuideId,
          resolvedGuideId,
          scheduleId
        ]
      );
    }

    realtimeBus.emitChange("tours", "schedule_updated", { schedule_id: Number(scheduleId) });
    return res.status(200).json({ success: true, message: "Đã cập nhật đợt lịch khởi hành thành công!" });
  } catch (error) {
    console.error("Update schedule error:", error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2' || (error.message && error.message.includes('tour_schedules_ibfk_2'))) {
      return res.status(400).json({
        success: false,
        message: 'Hướng dẫn viên được gán không tồn tại trong hệ thống người dùng (users).'
      });
    }
    next(error);
  }
};

/**
 * DELETE /api/v1/tours/schedules/:scheduleId - Xóa đợt lịch khởi hành
 */
exports.deleteSchedule = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const scheduleId = req.params.scheduleId || req.params.id;

    // Delete bookings in this schedule
    await conn.query(`DELETE FROM bookings WHERE tour_schedule_id = ?`, [scheduleId]);
    // Delete schedule
    await conn.query(`DELETE FROM tour_schedules WHERE id = ?`, [scheduleId]);

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("tours", "schedule_deleted", { schedule_id: Number(scheduleId) });
    return res.status(200).json({ success: true, message: "Đã xóa đợt lịch khởi hành thành công!" });
  } catch (error) {
    await conn.rollback();
    conn.release();
    console.error("Delete schedule error:", error);
    next(error);
  }
};

/**
 * POST /api/v1/tours/:id/cancel - Hủy Tour do lỗi công ty -> Kích hoạt Hoàn 100% cọc + Cấp Voucher 50% cọc (Hạn 12 tháng)
 */
exports.cancelTour = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const tourId = req.params.id;
    const { reason } = req.body;
    const cancelReason = reason || "Hủy tour từ phía công ty (Lỗi vận hành/thời tiết)";

    // Update tour status
    await conn.query(`UPDATE tours SET status = 'cancelled' WHERE id = ?`, [tourId]);
    await conn.query(`UPDATE tour_schedules SET status = 'cancelled' WHERE tour_id = ?`, [tourId]);

    // Find all active bookings in this tour
    const [bookings] = await conn.query(
      `SELECT b.id, b.customer_id, b.paid_amount, b.deposit_amount, b.booking_code
       FROM bookings b
       JOIN tour_schedules ts ON b.tour_schedule_id = ts.id
       WHERE ts.tour_id = ? AND b.status IN ('deposited', 'paid')`,
      [tourId]
    );

    const expiryDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000); // 12 months

    for (const booking of bookings) {
      const refundAmount = Number(booking.paid_amount) || Number(booking.deposit_amount);
      const voucherValue = Math.round(Number(booking.deposit_amount) * 0.5); // 50% tiền cọc
      const voucherCode = `VC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      // Update booking to cancelled with full refund
      await conn.query(
        `UPDATE bookings
         SET status = 'cancelled',
             refund_amount = ?,
             cancel_reason = ?,
             cancelled_by = ?
         WHERE id = ?`,
        [refundAmount, cancelReason, req.user.id, booking.id]
      );

      // Issue 50% deposit voucher
      await conn.query(
        `INSERT INTO vouchers (code, customer_id, value, issued_reason, source_tour_id, source_booking_id, status, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
        [
          voucherCode,
          booking.customer_id,
          voucherValue,
          `Đền bù hủy tour do lỗi công ty (Booking: ${booking.booking_code})`,
          tourId,
          booking.id,
          expiryDate,
        ]
      );
    }

    await logAudit({
      userId: req.user.id,
      action: 'CANCEL_TOUR_BATCH_VOUCHERS',
      targetEntity: 'tours',
      targetId: tourId,
      newValues: { totalBookingsCancelled: bookings.length, reason: cancelReason },
      req,
    });

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("tours", "cancelled", { id: Number(tourId) });
    return res.status(200).json({
      success: true,
      message: `Đã hủy tour, hoàn trả toàn bộ tiền cọc và phát hành ${bookings.length} Voucher (50% cọc) cho khách hàng thành công.`,
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/tours/schedules/:scheduleId/costs - Admin cập nhật chi phí thực tế cho tour hoàn thành
 */
exports.updateScheduleCosts = async (req, res, next) => {
  try {
    const scheduleId = req.params.scheduleId || req.params.id;
    const {
      cost_food,
      cost_equipment,
      cost_medal,
      cost_insurance,
      cost_transport,
      cost_guide_custom,
    } = req.body;

    const costFields = [
      { name: 'cost_food', label: 'Ăn uống' },
      { name: 'cost_equipment', label: 'Vật dụng' },
      { name: 'cost_medal', label: 'Huy chương' },
      { name: 'cost_insurance', label: 'Bảo hiểm' },
      { name: 'cost_transport', label: 'Đi lại' },
      { name: 'cost_guide_custom', label: 'Hướng dẫn viên' },
    ];

    for (const f of costFields) {
      const raw = req.body[f.name];
      if (raw !== undefined && raw !== null && raw !== '') {
        const parsed = Number(raw);
        if (isNaN(parsed) || !Number.isInteger(parsed) || parsed < 0 || parsed > 999999999999) {
          return res.status(400).json({
            success: false,
            message: `Chi phí ${f.label} phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).`,
          });
        }
      }
    }

    await pool.query(
      `UPDATE tour_schedules
       SET cost_food = COALESCE(?, cost_food),
           cost_equipment = COALESCE(?, cost_equipment),
           cost_medal = COALESCE(?, cost_medal),
           cost_insurance = COALESCE(?, cost_insurance),
           cost_transport = COALESCE(?, cost_transport),
           cost_guide_custom = COALESCE(?, cost_guide_custom),
           costs_saved_at = NOW()
       WHERE id = ?`,
      [
        cost_food !== undefined ? Number(cost_food) : null,
        cost_equipment !== undefined ? Number(cost_equipment) : null,
        cost_medal !== undefined ? Number(cost_medal) : null,
        cost_insurance !== undefined ? Number(cost_insurance) : null,
        cost_transport !== undefined ? Number(cost_transport) : null,
        cost_guide_custom !== undefined ? Number(cost_guide_custom) : null,
        scheduleId,
      ]
    );

    await logAudit({
      userId: req.user?.id || 1,
      action: 'UPDATE_TOUR_SCHEDULE_COSTS',
      targetEntity: 'tour_schedules',
      targetId: scheduleId,
      newValues: { cost_food, cost_equipment, cost_medal, cost_insurance, cost_transport, cost_guide_custom },
      req,
    });

    realtimeBus.emitChange("tours", "costs_updated", { schedule_id: Number(scheduleId) });
    return res.status(200).json({
      success: true,
      message: "Đã lưu cập nhật chi phí thực tế cho tour thành công.",
    });
  } catch (error) {
    console.error("Update schedule costs error:", error);
    next(error);
  }
};

