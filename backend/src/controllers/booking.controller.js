const pool = require('../config/db');
const { encryptPII, maskCitizenId } = require('../utils/crypto.util');
const { validateCapacity, validateEditCapacity } = require('../utils/scheduleFilter.util');
const { canManageBooking } = require('../utils/bookingAccess.util');
const { logAudit } = require('../utils/audit.util');
const realtimeBus = require('../utils/realtimeBus');
const {
  MAX_BILLS_PER_BOOKING,
  ensureBookingBillsTableReady,
  normalizeUploadPath,
  fetchBillsForBookings,
  getActiveBills,
  saveBookingBills,
  softDeleteBill,
  syncDepositProofUrl,
} = require('../utils/bookingBills.util');

/**
 * Validate that deposit_proof_url is safe and originates from the internal upload system.
 * Allows null, undefined, empty string, or internal paths like /uploads/bills/...
 * Rejects external arbitrary URLs (e.g. http://malicious.com) or suspicious paths with directory traversal.
 */
function isValidDepositProofUrl(url) {
  if (url === undefined || url === null) return true;
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed === '') return true;

  // Check legacy verified text
  if (trimmed === 'Chuyển khoản cọc' || trimmed === 'Chuyển khoản cọc 50%') return true;

  // Allow internal relative paths starting with /uploads/bills/
  if (trimmed.startsWith('/uploads/bills/')) {
    const filename = trimmed.slice('/uploads/bills/'.length);
    return /^[a-zA-Z0-9_\-\.]+$/.test(filename) && !filename.includes('..');
  }

  // Allow uploads/bills/
  if (trimmed.startsWith('uploads/bills/')) {
    const filename = trimmed.slice('uploads/bills/'.length);
    return /^[a-zA-Z0-9_\-\.]+$/.test(filename) && !filename.includes('..');
  }

  // Check full URL (http / https)
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.pathname.startsWith('/uploads/bills/')) {
      const filename = parsed.pathname.slice('/uploads/bills/'.length);
      return /^[a-zA-Z0-9_\-\.]+$/.test(filename) && !filename.includes('..');
    }
  } catch (e) {
    return false;
  }

  return false;
}

const parseDateToDb = (dateStr) => {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const parts = dateStr.split('/');
  if (parts.length === 3) {
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    const year = parts[2];
    return `${year}-${month}-${day}`;
  }
  return null;
};

const deriveRestoredStatus = (paidAmount, totalAmount) => {
  const paid = Math.max(0, Number(paidAmount) || 0);
  const total = Math.max(0, Number(totalAmount) || 0);
  if (paid >= total && total > 0) return 'paid';
  if (paid > 0) return 'deposited';
  return 'unpaid';
};

const updateSchedulePaxCounts = async (conn, scheduleId) => {
  if (!scheduleId) return;
  const [rows] = await conn.query(
    `SELECT pax, special_request FROM bookings WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')`,
    [scheduleId]
  );
  let totalPax = 0;
  let carPax = 0;
  for (const r of rows) {
    const p = Number(r.pax) || 1;
    totalPax += p;
    try {
      const sp = typeof r.special_request === 'string' ? JSON.parse(r.special_request) : (r.special_request || {});
      if (sp && sp.transport === 'Combo (Có xe đưa đón)') {
        carPax += p;
      }
    } catch (e) {}
  }
  try {
    await conn.query(
      `UPDATE tour_schedules SET booked_pax = ?, booked_car_pax = ? WHERE id = ?`,
      [totalPax, carPax, scheduleId]
    );
  } catch (e) {
    await conn.query(
      `UPDATE tour_schedules SET booked_pax = ? WHERE id = ?`,
      [totalPax, scheduleId]
    );
  }
};

/**
 * POST /api/v1/bookings - Thêm khách hàng và tạo đặt chỗ (Booking) vào tour
 */
exports.create = async (req, res, next) => {
  await ensureBookingBillsTableReady(pool);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const {
      tour_schedule_id,
      full_name,
      phone,
      email,
      citizen_id,
      dob,
      transport,
      has_medal,
      medal_quantity,
      medal_engraving,
      deposit_bill,
      deposit_bills,
      note,
      seats,
      pay,
      unit_price,
      total_price,
    } = req.body;

    // Validate note length <= 1000
    let sanitizedNote = null;
    if (note !== undefined && note !== null) {
      if (typeof note === 'string') {
        const trimmed = note.trim();
        if (trimmed.length > 1000) {
          conn.release();
          return res.status(400).json({ success: false, message: "Ghi chú không được vượt quá 1000 ký tự." });
        }
        sanitizedNote = trimmed.length > 0 ? trimmed : null;
      }
    }

    // Process multiple deposit bills or legacy single bill
    let billsList = [];
    if (Array.isArray(deposit_bills)) {
      billsList = deposit_bills.filter(Boolean);
    } else if (deposit_bills !== undefined && deposit_bills !== null && String(deposit_bills).trim() !== '') {
      billsList = [deposit_bills];
    } else {
      const rawDepositBill = deposit_bill !== undefined ? deposit_bill : req.body.deposit_proof_url;
      if (rawDepositBill !== undefined && rawDepositBill !== null && String(rawDepositBill).trim() !== '') {
        billsList = [rawDepositBill];
      }
    }

    // Check maximum 20 bills limit per customer
    if (billsList.length > MAX_BILLS_PER_BOOKING) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: `Mỗi khách tối đa ${MAX_BILLS_PER_BOOKING} chứng từ cọc.`,
      });
    }

    // Validate each bill URL/path for safety
    for (const b of billsList) {
      const pathToCheck = typeof b === 'string' ? b : (b?.file_path || b?.url || b?.relativePath);
      if (pathToCheck && !isValidDepositProofUrl(pathToCheck)) {
        conn.release();
        return res.status(400).json({
          success: false,
          message: 'Đường dẫn chứng từ cọc không hợp lệ. Chỉ chấp nhận tệp tải lên từ hệ thống!',
        });
      }
    }

    // Extract first bill path for backward-compatible deposit_proof_url
    let sanitizedDepositBill = null;
    if (billsList.length > 0) {
      const first = billsList[0];
      const p = typeof first === 'string' ? first : (first?.file_path || first?.url || first?.relativePath);
      sanitizedDepositBill = p && String(p).trim() ? String(p).trim() : null;
    }

    if (!full_name || !phone) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Họ tên và Số điện thoại là bắt buộc." });
    }

    if (!tour_schedule_id) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Lịch khởi hành (tour_schedule_id) là bắt buộc." });
    }

    const creatorId = req.user.id;
    const paxCount = parseInt(seats, 10) || 1;
    if (paxCount <= 0) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Số lượng khách phải lớn hơn 0." });
    }

    // Fetch schedule and tour pricing to calculate accurately with FOR UPDATE lock
    const [[schedInfo]] = await conn.query(
      `SELECT ts.id, ts.max_pax, ts.base_price, ts.combo_price, ts.medal_price,
              t.max_pax as tour_max_pax,
              t.base_price as tour_base_price, t.combo_price as tour_combo_price, t.medal_price as tour_medal_price
       FROM tour_schedules ts
       JOIN tours t ON ts.tour_id = t.id
       WHERE ts.id = ? FOR UPDATE`,
      [tour_schedule_id]
    );

    if (!schedInfo) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy lịch khởi hành." });
    }

    const maxPax = Number(schedInfo.max_pax || schedInfo.tour_max_pax) || 20;

    // Check capacity against current active bookings in this schedule
    const [[paxRow]] = await conn.query(
      `SELECT COALESCE(SUM(pax), 0) AS current_pax
       FROM bookings
       WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')
       FOR UPDATE`,
      [tour_schedule_id]
    );

    const currentPax = Number(paxRow?.current_pax) || 0;
    const capCheck = validateCapacity({ maxPax, currentPax, seatsToAdd: paxCount });
    if (!capCheck.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({
        success: false,
        message: capCheck.message,
        remaining_spots: capCheck.remainingSpots,
      });
    }

    const basePrice = Number(schedInfo?.base_price || schedInfo?.tour_base_price) || 2500000;
    const comboPrice = Number(schedInfo?.combo_price || schedInfo?.tour_combo_price) || 0;
    const medalPrice = Number(schedInfo?.medal_price || schedInfo?.tour_medal_price) || 0;

    const isCombo = (transport === 'Combo (Có xe đưa đón)');
    const selectedPackagePrice = (isCombo && comboPrice > 0) ? comboPrice : basePrice;
    const medalQty = has_medal ? (parseInt(medal_quantity, 10) || 1) : 0;
    const calculatedTotal = (selectedPackagePrice * paxCount) + (medalQty * medalPrice);
    const totalAmount = total_price !== undefined ? Number(total_price) : calculatedTotal;
    const unitPriceToSave = unit_price !== undefined ? Number(unit_price) : Math.round(totalAmount / paxCount);

    let paidAmount;
    let depositAmount;
    let bookingStatus;

    if (req.body.paid_amount !== undefined && req.body.paid_amount !== null && req.body.paid_amount !== '') {
      const parsedPaid = Number(req.body.paid_amount);
      if (isNaN(parsedPaid) || !Number.isInteger(parsedPaid) || parsedPaid < 0 || parsedPaid > 999999999999) {
        conn.release();
        return res.status(400).json({
          success: false,
          message: 'Số tiền khách đã trả phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).',
        });
      }
      paidAmount = parsedPaid;
      depositAmount = paidAmount;
      if (paidAmount >= totalAmount && totalAmount > 0) {
        bookingStatus = 'paid';
      } else if (paidAmount > 0) {
        bookingStatus = 'deposited';
      } else {
        bookingStatus = 'pending';
      }
    } else {
      const isFullPaid = pay === 'Đã đủ' || pay === 'paid';
      const isUnpaid = pay === 'Chưa TT';
      paidAmount = isFullPaid ? totalAmount : (isUnpaid ? 0 : Math.round(totalAmount * 0.5));
      depositAmount = isFullPaid ? totalAmount : (isUnpaid ? 0 : Math.round(totalAmount * 0.5));
      bookingStatus = isFullPaid ? 'paid' : (isUnpaid ? 'pending' : 'deposited');
    }
    const parsedDob = parseDateToDb(dob);

    // 1. Find or create customer
    const [[existingCust]] = await conn.query(
      `SELECT id FROM customers WHERE phone = ? LIMIT 1`,
      [phone]
    );

    let customerId;
    if (existingCust) {
      customerId = existingCust.id;
      const encryptedCitizenId = citizen_id ? encryptPII(citizen_id) : null;
      const maskedCitizenId = citizen_id ? maskCitizenId(citizen_id) : null;

      // Update name / email / dob / citizen_id
      await conn.query(
        `UPDATE customers
         SET full_name = ?,
             email = COALESCE(?, email),
             dob = COALESCE(?, dob),
             citizen_id = COALESCE(?, citizen_id),
             citizen_id_masked = COALESCE(?, citizen_id_masked)
         WHERE id = ?`,
        [full_name, email || null, parsedDob, encryptedCitizenId, maskedCitizenId, customerId]
      );
    } else {
      const encryptedCitizenId = citizen_id ? encryptPII(citizen_id) : null;
      const maskedCitizenId = citizen_id ? maskCitizenId(citizen_id) : null;

      const [newCustRes] = await conn.query(
        `INSERT INTO customers (full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [full_name, phone, email || null, encryptedCitizenId, maskedCitizenId, parsedDob, creatorId]
      );
      customerId = newCustRes.insertId;
    }

    // 2. Insert booking
    const bookingCode = `BK-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    const specialRequest = JSON.stringify({
      transport: transport || 'Combo (Có xe đưa đón)',
      has_medal: Boolean(has_medal),
      medal_quantity: medalQty,
      medal_engraving: medal_engraving || '',
    });

    const [bookingRes] = await conn.query(
      `INSERT INTO bookings (
        booking_code, tour_schedule_id, customer_id, creator_id,
        pax, unit_price, total_amount, deposit_amount, deposit_proof_url,
        note, paid_amount, special_request, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bookingCode,
        tour_schedule_id,
        customerId,
        creatorId,
        paxCount,
        unitPriceToSave,
        totalAmount,
        depositAmount,
        sanitizedDepositBill,
        sanitizedNote,
        paidAmount,
        specialRequest,
        bookingStatus,
      ]
    );

    const bookingId = bookingRes.insertId;

    // 3. Save deposit bills to booking_bills table (with graceful fallback)
    if (billsList.length > 0) {
      await saveBookingBills(conn, bookingId, billsList, creatorId);
    }

    // 4. Update booked_pax & booked_car_pax in tour_schedules
    await updateSchedulePaxCounts(conn, tour_schedule_id);

    if (paidAmount > 0) {
      await logAudit({
        userId: creatorId,
        action: 'BOOKING_PAYMENT',
        targetEntity: 'bookings',
        targetId: bookingId,
        oldValues: null,
        newValues: { paid_amount: paidAmount, deposit_amount: depositAmount, delta: paidAmount },
        req,
      });
    }

    await conn.commit();
    conn.release();

    realtimeBus.emitChange("bookings", "created", { id: bookingId, booking_code: bookingCode });
    realtimeBus.emitChange("tours", "booking_changed", { booking_id: bookingId });
    return res.status(201).json({
      success: true,
      message: "Đã thêm khách hàng và tạo đặt chỗ thành công.",
      data: {
        id: bookingId,
        booking_code: bookingCode,
        customer_id: customerId,
        pax: paxCount,
        paid_amount: paidAmount,
      },
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/bookings/:id - Chỉnh sửa thông tin khách hàng & đặt chỗ (Chỉ người thêm hoặc Founder)
 */
exports.update = async (req, res, next) => {
  await ensureBookingBillsTableReady(pool);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const bookingId = req.params.id;

    const [[booking]] = await conn.query(
      `SELECT b.*, c.id as customer_id 
       FROM bookings b 
       JOIN customers c ON b.customer_id = c.id 
       WHERE b.id = ? LIMIT 1`,
      [bookingId]
    );

    if (!booking) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy đặt chỗ." });
    }

    // Permission check using centralized booking access module
    const access = await canManageBooking(conn, req.user, booking, 'edit');
    if (!access.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền.",
      });
    }

    if (booking.status === 'forfeited') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({
        success: false,
        message: "Khách hàng đang ở trạng thái Bỏ cọc. Vui lòng hoàn tác về trạng thái bình thường trước khi chỉnh sửa.",
      });
    }

    const {
      full_name,
      phone,
      email,
      citizen_id,
      dob,
      transport,
      has_medal,
      medal_quantity,
      medal_engraving,
      deposit_bill,
      deposit_bills,
      note,
      seats,
      pay,
      unit_price,
      total_price,
    } = req.body;

    // Validate note length <= 1000
    let sanitizedNote = undefined;
    if (note !== undefined) {
      if (note === null) {
        sanitizedNote = null;
      } else if (typeof note === 'string') {
        const trimmed = note.trim();
        if (trimmed.length > 1000) {
          conn.release();
          return res.status(400).json({ success: false, message: "Ghi chú không được vượt quá 1000 ký tự." });
        }
        sanitizedNote = trimmed.length > 0 ? trimmed : null;
      }
    }

    // Process new deposit bills to add in update
    let newBillsToInsert = [];
    if (Array.isArray(deposit_bills)) {
      newBillsToInsert = deposit_bills.filter(b => b && (typeof b === 'string' || !b.id));
    } else if (deposit_bills !== undefined && deposit_bills !== null && String(deposit_bills).trim() !== '') {
      if (typeof deposit_bills === 'string' || !deposit_bills.id) {
        newBillsToInsert = [deposit_bills];
      }
    } else if (deposit_bill !== undefined && deposit_bill !== null && String(deposit_bill).trim() !== '') {
      const bStr = String(deposit_bill).trim();
      if (bStr !== booking.deposit_proof_url) {
        newBillsToInsert = [bStr];
      }
    }

    if (newBillsToInsert.length > 0) {
      const existingActive = await getActiveBills(conn, bookingId);
      const existingPathSet = new Set(
        existingActive.map((eb) => normalizeUploadPath(eb.file_path)).filter(Boolean)
      );
      // Filter out any legacy bills without `id` whose normalized path is already active in DB
      newBillsToInsert = newBillsToInsert.filter((b) => {
        const rawPath = typeof b === 'string' ? b : (b?.file_path || b?.url || b?.relativePath);
        const normPath = normalizeUploadPath(rawPath);
        return normPath && !existingPathSet.has(normPath);
      });

      if (existingActive.length + newBillsToInsert.length > MAX_BILLS_PER_BOOKING) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({
          success: false,
          message: `Mỗi khách tối đa ${MAX_BILLS_PER_BOOKING} chứng từ cọc.`,
        });
      }

      for (const b of newBillsToInsert) {
        const pathToCheck = typeof b === 'string' ? b : (b?.file_path || b?.url || b?.relativePath);
        if (pathToCheck && !isValidDepositProofUrl(pathToCheck)) {
          await conn.rollback();
          conn.release();
          return res.status(400).json({
            success: false,
            message: 'Đường dẫn chứng từ cọc không hợp lệ. Chỉ chấp nhận tệp tải lên từ hệ thống!',
          });
        }
      }
    }

    // Validate deposit proof URL safety
    const rawDepositBill = req.body.deposit_bill !== undefined ? req.body.deposit_bill : req.body.deposit_proof_url;
    if (rawDepositBill !== undefined && !isValidDepositProofUrl(rawDepositBill)) {
      conn.release();
      return res.status(400).json({
        success: false,
        message: 'Đường dẫn chứng từ cọc không hợp lệ. Chỉ chấp nhận tệp tải lên từ hệ thống!',
      });
    }
    const sanitizedDepositBill = rawDepositBill !== undefined
      ? (rawDepositBill && String(rawDepositBill).trim() ? String(rawDepositBill).trim() : null)
      : undefined;

    const parsedDob = parseDateToDb(dob);

    // 1. Update customer info
    if (full_name || phone || email !== undefined || citizen_id !== undefined || dob !== undefined) {
      const encryptedCitizenId = citizen_id ? encryptPII(citizen_id) : null;
      const maskedCitizenId = citizen_id ? maskCitizenId(citizen_id) : null;

      await conn.query(
        `UPDATE customers
         SET full_name = COALESCE(?, full_name),
             phone = COALESCE(?, phone),
             email = COALESCE(?, email),
             citizen_id = COALESCE(?, citizen_id),
             citizen_id_masked = COALESCE(?, citizen_id_masked),
             dob = COALESCE(?, dob)
         WHERE id = ?`,
        [
          full_name || null,
          phone || null,
          email !== undefined ? email : null,
          encryptedCitizenId,
          maskedCitizenId,
          parsedDob,
          booking.customer_id,
        ]
      );
    }

    const paxCount = seats !== undefined ? (parseInt(seats, 10) || 1) : booking.pax;
    if (paxCount <= 0) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Số lượng khách phải lớn hơn 0." });
    }

    // 2. Update booking details with new formula & capacity check
    const [[schedInfo]] = await conn.query(
      `SELECT ts.id, ts.max_pax, ts.base_price, ts.combo_price, ts.medal_price,
              t.max_pax as tour_max_pax,
              t.base_price as tour_base_price, t.combo_price as tour_combo_price, t.medal_price as tour_medal_price
       FROM tour_schedules ts
       JOIN tours t ON ts.tour_id = t.id
       WHERE ts.id = ? FOR UPDATE`,
      [booking.tour_schedule_id]
    );

    const maxPax = Number(schedInfo?.max_pax || schedInfo?.tour_max_pax) || 20;
    const basePrice = Number(schedInfo?.base_price || schedInfo?.tour_base_price) || 2500000;
    const comboPrice = Number(schedInfo?.combo_price || schedInfo?.tour_combo_price) || 0;
    const medalPrice = Number(schedInfo?.medal_price || schedInfo?.tour_medal_price) || 0;

    // Check capacity if increasing seats
    if (paxCount > booking.pax) {
      const [[paxRow]] = await conn.query(
        `SELECT COALESCE(SUM(pax), 0) AS current_pax
         FROM bookings
         WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')
         FOR UPDATE`,
        [booking.tour_schedule_id]
      );
      const currentPaxTotal = Number(paxRow?.current_pax) || 0;
      const editCheck = validateEditCapacity({
        maxPax,
        currentPaxTotal,
        oldSeats: booking.pax,
        newSeats: paxCount,
      });

      if (!editCheck.allowed) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({
          success: false,
          message: editCheck.message,
          remaining_spots: editCheck.remainingSpots,
        });
      }
    }

    let specialRequestObj = {};
    try {
      if (booking.special_request) specialRequestObj = JSON.parse(booking.special_request);
    } catch (e) {}

    const resolvedTransport = transport !== undefined ? transport : (specialRequestObj.transport || 'Combo (Có xe đưa đón)');
    const resolvedHasMedal = has_medal !== undefined ? Boolean(has_medal) : Boolean(specialRequestObj.has_medal);
    const resolvedMedalQty = resolvedHasMedal ? (medal_quantity !== undefined ? (parseInt(medal_quantity, 10) || 1) : (Number(specialRequestObj.medal_quantity) || 1)) : 0;
    const resolvedMedalEngraving = medal_engraving !== undefined ? medal_engraving : (specialRequestObj.medal_engraving || '');

    specialRequestObj.transport = resolvedTransport;
    specialRequestObj.has_medal = resolvedHasMedal;
    specialRequestObj.medal_quantity = resolvedMedalQty;
    specialRequestObj.medal_engraving = resolvedMedalEngraving;

    const isCombo = (resolvedTransport === 'Combo (Có xe đưa đón)');
    const selectedPackagePrice = (isCombo && comboPrice > 0) ? comboPrice : basePrice;
    const calculatedTotal = (selectedPackagePrice * paxCount) + (resolvedMedalQty * medalPrice);
    const totalAmount = total_price !== undefined ? Number(total_price) : calculatedTotal;
    const unitPriceToSave = unit_price !== undefined ? Number(unit_price) : Math.round(totalAmount / paxCount);

    let paidAmount;
    let depositAmount;
    let bookingStatus;

    if (req.body.paid_amount !== undefined && req.body.paid_amount !== null && req.body.paid_amount !== '') {
      const parsedPaid = Number(req.body.paid_amount);
      if (isNaN(parsedPaid) || !Number.isInteger(parsedPaid) || parsedPaid < 0 || parsedPaid > 999999999999) {
        conn.release();
        return res.status(400).json({
          success: false,
          message: 'Số tiền khách đã trả phải là số nguyên không âm hợp lệ (tối đa 12 chữ số).',
        });
      }
      paidAmount = parsedPaid;
      // Preserve initial deposit_amount if it already exists and is <= paidAmount
      const existingDeposit = Number(booking.deposit_amount) || 0;
      if (existingDeposit > 0 && existingDeposit <= paidAmount) {
        depositAmount = existingDeposit;
      } else {
        depositAmount = paidAmount;
      }
      if (paidAmount >= totalAmount && totalAmount > 0) {
        bookingStatus = 'paid';
      } else if (paidAmount > 0) {
        bookingStatus = 'deposited';
      } else {
        bookingStatus = 'pending';
      }
    } else {
      const resolvedPay = pay !== undefined ? pay : (booking.status === 'paid' ? 'Đã đủ' : 'Đã cọc');
      const isFullPaid = resolvedPay === 'Đã đủ' || resolvedPay === 'paid';
      const isUnpaid = resolvedPay === 'Chưa TT';
      paidAmount = isFullPaid ? totalAmount : (isUnpaid ? 0 : Math.round(totalAmount * 0.5));
      const existingDeposit = Number(booking.deposit_amount) || 0;
      if (existingDeposit > 0 && existingDeposit <= paidAmount) {
        depositAmount = existingDeposit;
      } else {
        depositAmount = isFullPaid ? totalAmount : (isUnpaid ? 0 : Math.round(totalAmount * 0.5));
      }
      bookingStatus = isFullPaid ? 'paid' : (isUnpaid ? 'pending' : 'deposited');
    }

    const specialRequestStr = JSON.stringify(specialRequestObj);

    await conn.query(
      `UPDATE bookings
       SET pax = ?,
           unit_price = ?,
           total_amount = ?,
           deposit_amount = ?,
           deposit_proof_url = (CASE WHEN ? = 1 THEN ? ELSE deposit_proof_url END),
           note = (CASE WHEN ? = 1 THEN ? ELSE note END),
           paid_amount = ?,
           special_request = ?,
           status = ?
       WHERE id = ?`,
      [
        paxCount,
        unitPriceToSave,
        totalAmount,
        depositAmount,
        sanitizedDepositBill !== undefined ? 1 : 0,
        sanitizedDepositBill !== undefined ? sanitizedDepositBill : null,
        sanitizedNote !== undefined ? 1 : 0,
        sanitizedNote !== undefined ? sanitizedNote : null,
        paidAmount,
        specialRequestStr,
        bookingStatus,
        bookingId,
      ]
    );

    // 3. Save new deposit bills if any
    if (newBillsToInsert.length > 0) {
      await saveBookingBills(conn, bookingId, newBillsToInsert, req.user?.id);
    }

    // 4. Recalculate booked_pax & booked_car_pax in tour_schedules
    await updateSchedulePaxCounts(conn, booking.tour_schedule_id);

    const oldPaid = Number(booking.paid_amount) || 0;
    if (paidAmount !== oldPaid) {
      await logAudit({
        userId: req.user?.id,
        action: 'BOOKING_PAYMENT',
        targetEntity: 'bookings',
        targetId: bookingId,
        oldValues: { paid_amount: oldPaid, deposit_amount: booking.deposit_amount },
        newValues: { paid_amount: paidAmount, deposit_amount: depositAmount, delta: paidAmount - oldPaid },
        req,
      });
    }

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Cập nhật thông tin khách hàng thành công.",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * DELETE /api/v1/bookings/:id - Xóa / Hủy đặt chỗ khách hàng (Chỉ người thêm hoặc Founder)
 */
exports.remove = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const bookingId = req.params.id;

    const [[booking]] = await conn.query(
      `SELECT tour_schedule_id, pax, creator_id FROM bookings WHERE id = ? LIMIT 1`,
      [bookingId]
    );

    if (!booking) {
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy đặt chỗ." });
    }

    // Permission check using centralized booking access module
    const access = await canManageBooking(conn, req.user, booking, 'delete');
    if (!access.allowed) {
      conn.release();
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền.",
      });
    }

    try {
      await conn.query(`DELETE FROM booking_addons WHERE booking_id = ?`, [bookingId]);
    } catch (e) {
      // Ignore if booking_addons table was dropped
    }
    await conn.query(`DELETE FROM bookings WHERE id = ?`, [bookingId]);

    // Recalculate booked pax & booked car pax
    await updateSchedulePaxCounts(conn, booking.tour_schedule_id);

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã xóa khách hàng khỏi danh sách thành công.",
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/bookings/:id/forfeit - Đánh dấu khách hàng Bỏ cọc
 * - Giữ lại bản ghi và paid_amount (vẫn tính hoa hồng trên số tiền đã thu)
 * - Giải phóng chỗ khỏi tour_schedules.booked_pax / booked_car_pax
 */
exports.forfeit = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const bookingId = req.params.id;

    const [[booking]] = await conn.query(
      `SELECT b.id, b.tour_schedule_id, b.creator_id, b.status, b.paid_amount, b.total_amount, b.pax
       FROM bookings b
       WHERE b.id = ? LIMIT 1 FOR UPDATE`,
      [bookingId]
    );

    if (!booking) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy đặt chỗ." });
    }

    const access = await canManageBooking(conn, req.user, booking, 'edit');
    if (!access.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền.",
      });
    }

    if (booking.status === 'cancelled') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Đơn đặt chỗ đã hủy tour, không thể chuyển Bỏ cọc." });
    }

    if (booking.status === 'forfeited') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Khách hàng này đã ở trạng thái Bỏ cọc." });
    }

    const rawReason = req.body?.reason;
    const reason = (typeof rawReason === 'string' && rawReason.trim())
      ? rawReason.trim().slice(0, 500)
      : 'Khách bỏ cọc';

    await conn.query(
      `UPDATE bookings
       SET status = 'forfeited',
           cancel_reason = ?,
           cancelled_by = ?
       WHERE id = ?`,
      [reason, req.user.id, bookingId]
    );

    await updateSchedulePaxCounts(conn, booking.tour_schedule_id);

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã chuyển khách sang trạng thái Bỏ cọc và giải phóng chỗ thành công.",
      data: {
        id: Number(bookingId),
        status: 'forfeited',
        paid_amount: Number(booking.paid_amount) || 0,
      },
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * PUT /api/v1/bookings/:id/restore - Hoàn tác khách từ trạng thái Bỏ cọc về trạng thái bình thường
 * - Kiểm tra sức chứa tour trước khi chiếm lại chỗ (chống overbooking)
 */
exports.restore = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const bookingId = req.params.id;

    const [[booking]] = await conn.query(
      `SELECT b.id, b.tour_schedule_id, b.creator_id, b.status, b.paid_amount, b.total_amount, b.pax
       FROM bookings b
       WHERE b.id = ? LIMIT 1 FOR UPDATE`,
      [bookingId]
    );

    if (!booking) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy đặt chỗ." });
    }

    const access = await canManageBooking(conn, req.user, booking, 'edit');
    if (!access.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền.",
      });
    }

    if (booking.status !== 'forfeited') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ success: false, message: "Chỉ có thể hoàn tác khách hàng đang ở trạng thái Bỏ cọc." });
    }

    const [[schedInfo]] = await conn.query(
      `SELECT ts.id, ts.max_pax, t.max_pax as tour_max_pax
       FROM tour_schedules ts
       JOIN tours t ON ts.tour_id = t.id
       WHERE ts.id = ? FOR UPDATE`,
      [booking.tour_schedule_id]
    );

    if (!schedInfo) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy lịch khởi hành của đặt chỗ này." });
    }

    const maxPax = Number(schedInfo.max_pax || schedInfo.tour_max_pax) || 20;
    const [[paxRow]] = await conn.query(
      `SELECT COALESCE(SUM(pax), 0) AS current_pax
       FROM bookings
       WHERE tour_schedule_id = ? AND status NOT IN ('cancelled', 'forfeited')
       FOR UPDATE`,
      [booking.tour_schedule_id]
    );
    const currentPax = Number(paxRow?.current_pax) || 0;
    const seatsToRestore = Math.max(1, Number(booking.pax) || 1);

    const capCheck = validateCapacity({ maxPax, currentPax, seatsToAdd: seatsToRestore });
    if (!capCheck.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({
        success: false,
        message: capCheck.message,
        remaining_spots: capCheck.remainingSpots,
      });
    }

    const restoredStatus = deriveRestoredStatus(booking.paid_amount, booking.total_amount);

    await conn.query(
      `UPDATE bookings
       SET status = ?,
           cancel_reason = NULL,
           cancelled_by = NULL
       WHERE id = ?`,
      [restoredStatus, bookingId]
    );

    await updateSchedulePaxCounts(conn, booking.tour_schedule_id);

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã hoàn tác khách hàng về trạng thái bình thường.",
      data: {
        id: Number(bookingId),
        status: restoredStatus,
        paid_amount: Number(booking.paid_amount) || 0,
      },
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * DELETE /api/v1/bookings/:id/bills/:billId - Xóa mềm một chứng từ cọc
 */
exports.removeBill = async (req, res, next) => {
  await ensureBookingBillsTableReady(pool);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { id: bookingId, billId } = req.params;

    const [[booking]] = await conn.query(
      `SELECT b.*, c.id as customer_id 
       FROM bookings b 
       JOIN customers c ON b.customer_id = c.id 
       WHERE b.id = ? LIMIT 1`,
      [bookingId]
    );

    if (!booking) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Không tìm thấy đặt chỗ." });
    }

    // Permission check: anyone who can edit this booking can remove its bills
    const access = await canManageBooking(conn, req.user, booking, 'edit');
    if (!access.allowed) {
      await conn.rollback();
      conn.release();
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền xóa chứng từ này.",
      });
    }

    const delResult = await softDeleteBill(conn, bookingId, billId, req.user?.id);
    if (!delResult.success) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy chứng từ cọc hoặc chứng từ đã bị xóa trước đó.",
      });
    }

    await logAudit({
      userId: req.user?.id,
      action: 'BOOKING_BILL_REMOVED',
      targetEntity: 'booking_bills',
      targetId: billId,
      oldValues: null,
      newValues: { booking_id: bookingId, bill_id: billId, removed_by: req.user?.id },
      req,
    });

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: "Đã xóa chứng từ cọc thành công.",
      data: {
        remainingBills: delResult.remaining || [],
        countRemaining: delResult.countRemaining || 0,
      },
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    next(error);
  }
};

/**
 * GET /api/v1/bookings/:id/bills - Lấy danh sách chứng từ cọc của đơn đặt chỗ
 */
exports.getBills = async (req, res, next) => {
  try {
    const bookingId = req.params.id;
    const access = await canManageBooking(pool, req.user, bookingId, 'view');
    if (!access.allowed) {
      return res.status(access.notFound ? 404 : 403).json({
        success: false,
        message: access.message || "Không có quyền xem chứng từ của đơn này.",
      });
    }

    await ensureBookingBillsTableReady(pool);
    const bills = await getActiveBills(pool, bookingId);
    return res.status(200).json({
      success: true,
      data: bills,
    });
  } catch (error) {
    next(error);
  }
};

exports.deriveRestoredStatus = deriveRestoredStatus;
exports.isValidDepositProofUrl = isValidDepositProofUrl;
