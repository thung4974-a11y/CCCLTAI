const pool = require("../config/db");
const { logAudit } = require("../utils/audit.util");

/**
 * GET /api/v1/costs - Danh sách chi phí (Lọc theo trạng thái / tour / ngày)
 */
exports.list = async (req, res, next) => {
  try {
    const { status, tour_id } = req.query;
    let sql = `
      SELECT c.id, c.tour_schedule_id, c.category, c.amount,
             DATE_FORMAT(c.incurred_date, '%Y-%m-%d') as incurred_date,
             c.recorded_by, u.full_name as recorder_name,
             c.approved_by, ua.full_name as approver_name,
             c.note, c.receipt_url, c.status, c.created_at
      FROM costs c
      LEFT JOIN users u ON c.recorded_by = u.id
      LEFT JOIN users ua ON c.approved_by = ua.id
      WHERE 1=1
    `;
    const params = [];

    if (status) {
      sql += ` AND c.status = ?`;
      params.push(status);
    }
    if (tour_id) {
      sql += ` AND c.tour_schedule_id = ?`;
      params.push(tour_id);
    }

    sql += ` ORDER BY c.incurred_date DESC, c.id DESC`;
    const [rows] = await pool.query(sql, params);

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/costs - Ghi nhận chi phí phát sinh mới
 */
exports.create = async (req, res, next) => {
  try {
    const { tour_schedule_id, category, amount, incurred_date, note, description, receipt_url } = req.body;

    const parsedAmount = Number(amount);
    if (amount === undefined || amount === null || amount === '' || isNaN(parsedAmount) || !Number.isInteger(parsedAmount) || parsedAmount < 0 || parsedAmount > 999999999999) {
      return res.status(400).json({ success: false, message: "Số tiền chi phí phải là số nguyên không âm hợp lệ (tối đa 12 chữ số)." });
    }

    const recordedBy = req.user.id;
    const incurred = incurred_date || new Date().toISOString().split('T')[0];
    const cat = category || 'Chi phí phát sinh';
    const costNote = note || description || 'Chi phí phát sinh';
    const userRole = (req.user?.role || '').toLowerCase();
    const initialStatus = (userRole === 'founder' || userRole === 'admin' || userRole === 'operations') ? 'approved' : 'pending';

    const [result] = await pool.query(
      `INSERT INTO costs (tour_schedule_id, category, amount, incurred_date, recorded_by, note, receipt_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [tour_schedule_id || null, cat, Number(amount), incurred, recordedBy, costNote, receipt_url || null, initialStatus]
    );

    return res.status(201).json({
      success: true,
      message: initialStatus === 'approved' ? "Đã ghi nhận chi phí thành công." : "Đã gửi báo cáo chi phí thành công (chờ Founder phê duyệt).",
      data: { id: result.insertId, status: initialStatus, category: cat },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/costs/:id/approve - Phê duyệt chi phí (Chỉ Founder)
 */
exports.approve = async (req, res, next) => {
  try {
    const costId = req.params.id;
    const approverId = req.user.id;

    await pool.query(
      `UPDATE costs SET status = 'approved', approved_by = ? WHERE id = ?`,
      [approverId, costId]
    );

    return res.status(200).json({
      success: true,
      message: "Đã phê duyệt chi phí thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/costs/:id/reject - Từ chối chi phí (Chỉ Founder)
 */
exports.reject = async (req, res, next) => {
  try {
    const costId = req.params.id;
    const approverId = req.user.id;

    await pool.query(
      `UPDATE costs SET status = 'rejected', approved_by = ? WHERE id = ?`,
      [approverId, costId]
    );

    return res.status(200).json({
      success: true,
      message: "Đã từ chối chi phí.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/costs/:id - Xóa chi phí (Chỉ Founder)
 */
exports.remove = async (req, res, next) => {
  try {
    const costId = req.params.id;
    await pool.query(`DELETE FROM costs WHERE id = ?`, [costId]);

    return res.status(200).json({
      success: true,
      message: "Đã xóa chi phí thành công.",
    });
  } catch (error) {
    next(error);
  }
};
