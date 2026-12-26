const pool = require("../config/db");
const { encryptPII, decryptPII, maskCitizenId } = require("../utils/crypto.util");
const { logAudit } = require("../utils/audit.util");
const { ROLES } = require("../config/rbac");
const { getAllowedCreatorIds } = require("../utils/bookingAccess.util");

/**
 * GET /api/v1/customers - Danh sách khách hàng (Scoped theo Role & Team)
 */
exports.list = async (req, res, next) => {
  try {
    const user = req.user;
    let sql = `
      SELECT c.id, c.full_name, c.phone, c.email, c.citizen_id_masked, c.dob, c.creator_id,
             u.full_name as creator_name, c.created_at
      FROM customers c
      LEFT JOIN users u ON c.creator_id = u.id
    `;
    const params = [];

    // Role & Team scoping via bookingAccess module
    const allowedCreatorIds = await getAllowedCreatorIds(pool, user);
    if (allowedCreatorIds !== null) {
      if (allowedCreatorIds.length === 0) {
        return res.status(200).json({ success: true, data: [] });
      }
      const placeholders = allowedCreatorIds.map(() => '?').join(', ');
      sql += ` WHERE c.creator_id IN (${placeholders})`;
      params.push(...allowedCreatorIds);
    }

    sql += ` ORDER BY c.created_at DESC`;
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
 * GET /api/v1/customers/:id - Chi tiết khách hàng (Masked CCCD)
 */
exports.get = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.full_name, c.phone, c.email, c.citizen_id_masked, c.dob, c.creator_id,
              u.full_name as creator_name, c.created_at
       FROM customers c
       LEFT JOIN users u ON c.creator_id = u.id
       WHERE c.id = ? LIMIT 1`,
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Không tìm thấy khách hàng." });
    }

    return res.status(200).json({ success: true, data: rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/customers/:id/reveal-pii - Giải mã CCCD (Yêu cầu quyền & Ghi Audit Log)
 */
exports.revealPII = async (req, res, next) => {
  try {
    let customerId = req.params.id;
    let [rows] = await pool.query(
      `SELECT id, full_name, citizen_id FROM customers WHERE id = ? LIMIT 1`,
      [customerId]
    );

    // If not found directly by customer id, check if caller passed booking_id
    if (!rows.length) {
      const [bookingRows] = await pool.query(
        `SELECT customer_id FROM bookings WHERE id = ? LIMIT 1`,
        [customerId]
      );
      if (bookingRows.length) {
        customerId = bookingRows[0].customer_id;
        [rows] = await pool.query(
          `SELECT id, full_name, citizen_id FROM customers WHERE id = ? LIMIT 1`,
          [customerId]
        );
      }
    }

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Không tìm thấy khách hàng." });
    }

    const customer = rows[0];
    if (!customer.citizen_id) {
      return res.status(404).json({ success: false, message: "Khách hàng chưa cập nhật số CCCD." });
    }

    const decryptedCitizenId = decryptPII(customer.citizen_id);

    // Write Audit Log for sensitive PII view
    await logAudit({
      userId: req.user.id,
      action: 'VIEW_PII',
      targetEntity: 'customers',
      targetId: String(customerId),
      oldValues: { full_name: customer.full_name, status: 'PII_VIEWED' },
      req,
    });

    return res.status(200).json({
      success: true,
      citizen_id: decryptedCitizenId,
      message: "Đã giải mã thông tin nhạy cảm và ghi vết kiểm toán.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/customers - Tạo khách hàng mới (Mã hóa AES-256 CCCD)
 */
exports.create = async (req, res, next) => {
  try {
    const { full_name, phone, email, citizen_id, dob } = req.body;

    if (!full_name || !phone) {
      return res.status(400).json({ success: false, message: "Họ tên và Số điện thoại là bắt buộc." });
    }

    const encryptedCitizenId = citizen_id ? encryptPII(citizen_id) : null;
    const maskedCitizenId = citizen_id ? maskCitizenId(citizen_id) : null;
    const creatorId = req.user.id;

    const [result] = await pool.query(
      `INSERT INTO customers (full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [full_name, phone, email || null, encryptedCitizenId, maskedCitizenId, dob || null, creatorId]
    );

    return res.status(201).json({
      success: true,
      message: "Tạo thông tin khách hàng thành công.",
      data: {
        id: result.insertId,
        full_name,
        phone,
        email,
        citizen_id_masked: maskedCitizenId,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/customers/:id - Cập nhật khách hàng
 */
exports.update = async (req, res, next) => {
  try {
    const { full_name, phone, email, citizen_id, dob } = req.body;
    const customerId = req.params.id;

    let encryptedCitizenId = undefined;
    let maskedCitizenId = undefined;

    if (citizen_id) {
      encryptedCitizenId = encryptPII(citizen_id);
      maskedCitizenId = maskCitizenId(citizen_id);
    }

    await pool.query(
      `UPDATE customers
       SET full_name = COALESCE(?, full_name),
           phone = COALESCE(?, phone),
           email = COALESCE(?, email),
           citizen_id = COALESCE(?, citizen_id),
           citizen_id_masked = COALESCE(?, citizen_id_masked),
           dob = COALESCE(?, dob)
       WHERE id = ?`,
      [full_name, phone, email, encryptedCitizenId, maskedCitizenId, dob, customerId]
    );

    return res.status(200).json({
      success: true,
      message: "Cập nhật thông tin khách hàng thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/customers/:id - Xóa khách hàng
 */
exports.remove = async (req, res, next) => {
  try {
    await pool.query(`DELETE FROM customers WHERE id = ?`, [req.params.id]);
    return res.status(200).json({ success: true, message: "Đã xóa khách hàng." });
  } catch (error) {
    next(error);
  }
};
