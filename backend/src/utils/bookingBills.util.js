/**
 * TourOS - Booking Bills Utility
 * Quản lý chứng từ cọc nhiều tệp (ảnh / PDF), hỗ trợ soft-delete và graceful fallback
 * khi cPanel chưa chạy migration 009_create_booking_bills.
 */

const MAX_BILLS_PER_BOOKING = 20;

let _tableExists = null;
let _lastChecked = 0;
let _ensurePromise = null;

/**
 * Kiểm tra xem bảng booking_bills đã tồn tại trong database hay chưa.
 * Kết quả được cache ngắn hạn để tối ưu hiệu năng.
 */
async function isBookingBillsTableAvailable(connOrPool) {
  const now = Date.now();
  if (_tableExists !== null && now - _lastChecked < 30000) {
    return _tableExists;
  }
  try {
    const [rows] = await connOrPool.query("SHOW TABLES LIKE 'booking_bills'");
    _tableExists = rows && rows.length > 0;
    _lastChecked = now;
    return _tableExists;
  } catch (err) {
    return false;
  }
}

/**
 * Reset cache kiểm tra bảng (dùng trong test hoặc khi vừa chạy migration)
 */
function resetTableCache() {
  _tableExists = null;
  _lastChecked = 0;
  _ensurePromise = null;
}

/**
 * Tự động tạo bảng booking_bills nếu chưa tồn tại và backfill dữ liệu cũ từ bookings.deposit_proof_url.
 * An toàn, idempotent, có fallback bỏ FOREIGN KEY nếu bảng bookings/users trên host dùng engine/kiểu cột khác.
 */
async function ensureBookingBillsTable(connOrPool) {
  const createWithFkSql = `
    CREATE TABLE IF NOT EXISTS booking_bills (
      id INT NOT NULL AUTO_INCREMENT,
      booking_id INT NOT NULL,
      file_path VARCHAR(500) NOT NULL,
      original_name VARCHAR(255) NULL,
      mime_type VARCHAR(100) NULL,
      size INT UNSIGNED NULL,
      sort_order INT NOT NULL DEFAULT 0,
      uploaded_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      removed_at TIMESTAMP NULL DEFAULT NULL,
      removed_by INT NULL,
      PRIMARY KEY (id),
      INDEX idx_booking_bills_booking_active (booking_id, removed_at),
      INDEX idx_booking_bills_uploaded_by (uploaded_by),
      INDEX idx_booking_bills_removed_by (removed_by),
      CONSTRAINT fk_booking_bills_booking FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE CASCADE,
      CONSTRAINT fk_booking_bills_uploader FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL,
      CONSTRAINT fk_booking_bills_remover FOREIGN KEY (removed_by) REFERENCES users (id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `;

  const createWithoutFkSql = `
    CREATE TABLE IF NOT EXISTS booking_bills (
      id INT NOT NULL AUTO_INCREMENT,
      booking_id INT NOT NULL,
      file_path VARCHAR(500) NOT NULL,
      original_name VARCHAR(255) NULL,
      mime_type VARCHAR(100) NULL,
      size INT UNSIGNED NULL,
      sort_order INT NOT NULL DEFAULT 0,
      uploaded_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      removed_at TIMESTAMP NULL DEFAULT NULL,
      removed_by INT NULL,
      PRIMARY KEY (id),
      INDEX idx_booking_bills_booking_active (booking_id, removed_at),
      INDEX idx_booking_bills_uploaded_by (uploaded_by),
      INDEX idx_booking_bills_removed_by (removed_by)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `;

  try {
    await connOrPool.query(createWithFkSql);
  } catch (fkErr) {
    // Nếu MySQL từ chối ràng buộc khóa ngoại (errno 150/1215/3780 do MyISAM hoặc lệch kiểu INT/UNSIGNED), tạo bảng không FK để luôn chạy được
    await connOrPool.query(createWithoutFkSql);
  }

  // Backfill legacy bookings.deposit_proof_url -> booking_bills (chỉ cho các đơn chưa có bill nào trong booking_bills)
  try {
    await connOrPool.query(`
      INSERT INTO booking_bills (booking_id, file_path, original_name, sort_order, uploaded_by, created_at)
      SELECT
        b.id AS booking_id,
        TRIM(b.deposit_proof_url) AS file_path,
        SUBSTRING_INDEX(TRIM(b.deposit_proof_url), '/', -1) AS original_name,
        0 AS sort_order,
        b.creator_id AS uploaded_by,
        COALESCE(b.created_at, NOW()) AS created_at
      FROM bookings b
      LEFT JOIN booking_bills bb ON bb.booking_id = b.id AND bb.removed_at IS NULL
      WHERE b.deposit_proof_url IS NOT NULL
        AND TRIM(b.deposit_proof_url) != ''
        AND b.deposit_proof_url NOT IN ('Chuyển khoản cọc', 'Chuyển khoản cọc 50%')
        AND bb.id IS NULL
    `);
  } catch (backfillErr) {
    // Không chặn việc sử dụng bảng mới nếu backfill gặp bản ghi legacy bất thường
  }

  _tableExists = true;
  _lastChecked = Date.now();
  return true;
}

/**
 * Đảm bảo bảng booking_bills sẵn sàng trước khi thao tác (dùng pool ngoài transaction).
 * Nhanh (dùng cache 30s khi bảng đã có), chống gọi trùng song song.
 */
async function ensureBookingBillsTableReady(pool) {
  const alreadyAvailable = await isBookingBillsTableAvailable(pool);
  if (alreadyAvailable) {
    return true;
  }

  if (!_ensurePromise) {
    _ensurePromise = ensureBookingBillsTable(pool)
      .catch(() => false)
      .finally(() => {
        _ensurePromise = null;
      });
  }

  return _ensurePromise;
}

/**
 * Chuyển URL đầy đủ (vd: https://example.com/uploads/bills/...) về đường dẫn tương đối /uploads/bills/...
 */
function normalizeUploadPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^https?:\/\/[^/]+(\/uploads\/.+)$/i);
  if (match) {
    return match[1];
  }
  return trimmed;
}

/**
 * Chuẩn hóa một mục bill từ request thành object chuẩn
 */
function normalizeBillItem(item, defaultSort = 0) {
  if (!item) return null;
  if (typeof item === 'string') {
    const trimmed = normalizeUploadPath(item);
    if (!trimmed) return null;
    const originalName = trimmed.split('/').pop() || trimmed;
    const isPdf = /\.pdf$/i.test(trimmed);
    return {
      file_path: trimmed,
      original_name: originalName,
      mime_type: isPdf ? 'application/pdf' : 'image/jpeg',
      size: null,
      sort_order: defaultSort,
    };
  }

  if (typeof item === 'object') {
    const rawPath = item.file_path || item.url || item.relativePath || item.path;
    if (!rawPath || typeof rawPath !== 'string') return null;
    const trimmedPath = normalizeUploadPath(rawPath);
    if (!trimmedPath) return null;
    const originalName = item.original_name || item.originalName || trimmedPath.split('/').pop() || trimmedPath;
    const mimeType = item.mime_type || item.mimetype || (/\.pdf$/i.test(trimmedPath) ? 'application/pdf' : 'image/jpeg');
    const size = Number(item.size) || null;
    const sortOrder = Number(item.sort_order) >= 0 ? Number(item.sort_order) : defaultSort;

    return {
      id: item.id ? Number(item.id) : undefined,
      file_path: trimmedPath,
      original_name: originalName,
      mime_type: mimeType,
      size,
      sort_order: sortOrder,
    };
  }

  return null;
}

/**
 * Lấy danh sách bills của nhiều booking cùng lúc.
 * Trả về Map: { [booking_id]: Array<BillObject> }
 */
async function fetchBillsForBookings(connOrPool, bookingIds) {
  if (!Array.isArray(bookingIds) || bookingIds.length === 0) {
    return {};
  }

  const tableExists = await isBookingBillsTableAvailable(connOrPool);
  if (!tableExists) {
    return {};
  }

  try {
    const [rows] = await connOrPool.query(
      `SELECT id, booking_id, file_path, original_name, mime_type, size, sort_order, created_at
       FROM booking_bills
       WHERE booking_id IN (?) AND removed_at IS NULL
       ORDER BY sort_order ASC, id ASC`,
      [bookingIds]
    );

    const map = {};
    for (const id of bookingIds) {
      map[id] = [];
    }

    for (const r of rows) {
      if (!map[r.booking_id]) {
        map[r.booking_id] = [];
      }
      map[r.booking_id].push({
        id: r.id,
        booking_id: r.booking_id,
        file_path: r.file_path,
        original_name: r.original_name,
        mime_type: r.mime_type,
        size: r.size,
        sort_order: r.sort_order,
        created_at: r.created_at,
      });
    }

    return map;
  } catch (err) {
    // Graceful fallback nếu table chưa tồn tại hoặc lỗi query
    if (err.code === 'ER_NO_SUCH_TABLE') {
      _tableExists = false;
    }
    return {};
  }
}

/**
 * Lấy danh sách bills còn hiệu lực (active) của một booking
 */
async function getActiveBills(connOrPool, bookingId) {
  const map = await fetchBillsForBookings(connOrPool, [bookingId]);
  return map[bookingId] || [];
}

/**
 * Đồng bộ giá trị deposit_proof_url trong bảng bookings với bill đầu tiên còn hiệu lực
 */
async function syncDepositProofUrl(conn, bookingId) {
  try {
    const tableExists = await isBookingBillsTableAvailable(conn);
    if (!tableExists) return;

    const [rows] = await conn.query(
      `SELECT file_path FROM booking_bills
       WHERE booking_id = ? AND removed_at IS NULL
       ORDER BY sort_order ASC, id ASC
       LIMIT 1`,
      [bookingId]
    );

    const firstBillPath = rows.length > 0 ? rows[0].file_path : null;
    await conn.query(
      `UPDATE bookings SET deposit_proof_url = ? WHERE id = ?`,
      [firstBillPath, bookingId]
    );
  } catch (err) {
    // Không làm gián đoạn transaction nếu lỗi đồng bộ cột cũ
  }
}

/**
 * Lưu các bills mới vào bảng booking_bills cho một booking
 */
async function saveBookingBills(conn, bookingId, bills, uploaderId) {
  if (!Array.isArray(bills) || bills.length === 0) {
    return [];
  }

  const tableExists = await isBookingBillsTableAvailable(conn);
  if (!tableExists) {
    // Fallback: khi chưa có bảng booking_bills, lưu bill đầu tiên vào deposit_proof_url
    const first = normalizeBillItem(bills[0]);
    if (first && first.file_path) {
      await conn.query(
        `UPDATE bookings SET deposit_proof_url = ? WHERE id = ?`,
        [first.file_path, bookingId]
      );
    }
    return [];
  }

  // Đọc danh sách bill hiện tại còn hiệu lực để đếm và chống lưu trùng file_path
  const [activeRows] = await conn.query(
    `SELECT file_path FROM booking_bills WHERE booking_id = ? AND removed_at IS NULL`,
    [bookingId]
  );
  const existingPaths = new Set(
    (activeRows || []).map((r) => normalizeUploadPath(r.file_path)).filter(Boolean)
  );
  let currentCount = existingPaths.size;

  const inserted = [];
  for (let i = 0; i < bills.length; i++) {
    if (currentCount >= MAX_BILLS_PER_BOOKING) break; // Tối đa 20 bill

    const norm = normalizeBillItem(bills[i], currentCount);
    if (!norm || !norm.file_path) continue;
    if (existingPaths.has(norm.file_path)) continue; // Tránh lưu trùng bill đã tồn tại

    const [res] = await conn.query(
      `INSERT INTO booking_bills (
        booking_id, file_path, original_name, mime_type, size, sort_order, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        bookingId,
        norm.file_path,
        norm.original_name,
        norm.mime_type,
        norm.size,
        norm.sort_order,
        uploaderId || null,
      ]
    );

    existingPaths.add(norm.file_path);
    inserted.push({
      id: res.insertId,
      booking_id: bookingId,
      ...norm,
    });
    currentCount++;
  }

  // Đồng bộ cột bookings.deposit_proof_url
  await syncDepositProofUrl(conn, bookingId);

  return inserted;
}

/**
 * Xóa mềm một bill (soft-delete): ghi nhận thời điểm và người xóa, giữ nguyên tệp trên đĩa
 */
async function softDeleteBill(conn, bookingId, billId, removerId) {
  const tableExists = await isBookingBillsTableAvailable(conn);
  if (!tableExists) {
    // Fallback khi bảng chưa tồn tại: xóa cột deposit_proof_url trong bookings
    await conn.query(
      `UPDATE bookings SET deposit_proof_url = NULL WHERE id = ?`,
      [bookingId]
    );
    return { success: true, countRemaining: 0 };
  }

  const [res] = await conn.query(
    `UPDATE booking_bills
     SET removed_at = NOW(), removed_by = ?
     WHERE id = ? AND booking_id = ? AND removed_at IS NULL`,
    [removerId || null, billId, bookingId]
  );

  if (res.affectedRows === 0) {
    return { success: false, notFound: true };
  }

  // Đồng bộ lại deposit_proof_url với bill còn lại đầu tiên
  await syncDepositProofUrl(conn, bookingId);

  const remaining = await getActiveBills(conn, bookingId);
  return { success: true, countRemaining: remaining.length, remaining };
}

module.exports = {
  MAX_BILLS_PER_BOOKING,
  isBookingBillsTableAvailable,
  resetTableCache,
  ensureBookingBillsTable,
  ensureBookingBillsTableReady,
  normalizeUploadPath,
  normalizeBillItem,
  fetchBillsForBookings,
  getActiveBills,
  saveBookingBills,
  softDeleteBill,
  syncDepositProofUrl,
};
