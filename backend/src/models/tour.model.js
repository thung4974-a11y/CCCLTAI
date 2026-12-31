const db = require("../config/db");
const { formatTourCode, parseTourIdentifier, normalizeCode } = require("../utils/entityCode.util");

function withCode(row) {
  if (!row) return null;
  return { ...row, code: row.code || formatTourCode(row.id) };
}

const Tour = {
  findAll: async ({ status, search } = {}) => {
    let sql = "SELECT id, code, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image, created_at, updated_at FROM tours WHERE 1=1";
    const params = [];
    if (status) { sql += " AND status = ?"; params.push(status); }
    if (search) {
      const parsed = parseTourIdentifier(search);
      sql += " AND (name LIKE ? OR code LIKE ? OR id = ?)";
      params.push(`%${search}%`, `%${normalizeCode(search)}%`, parsed.numericId || -1);
    }
    sql += " ORDER BY id DESC";
    const [rows] = await db.query(sql, params);
    return rows.map(withCode);
  },
  findById: async (id) => {
    const parsed = parseTourIdentifier(id);
    const [rows] = await db.query(
      "SELECT id, code, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image, created_at, updated_at FROM tours WHERE id = ? OR UPPER(code) = ? LIMIT 1",
      [parsed.numericId || -1, parsed.code || ""]
    );
    return withCode(rows[0] || null);
  },
  create: async (data) => {
    const [r] = await db.query(
      `INSERT INTO tours (code, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.code ? normalizeCode(data.code) : null,
        data.name, data.type || 'Trekking', data.location || null, data.description || null,
        data.icon || '⛰️', data.created_by || null, data.status || 'upcoming',
        data.base_price || 2500000, data.combo_price || 0, data.medal_price || 0,
        data.max_pax || 20, data.cover_image || null,
      ]
    );
    if (!data.code) {
      const generated = formatTourCode(r.insertId);
      try {
        await db.query("UPDATE tours SET code = ? WHERE id = ?", [generated, r.insertId]);
      } catch (_) {}
    }
    return Tour.findById(r.insertId);
  },
  update: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["code", "name", "type", "location", "description", "icon", "created_by", "status", "base_price", "combo_price", "medal_price", "max_pax", "cover_image"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(key === "code" ? normalizeCode(data[key]) : data[key]);
      }
    }
    if (!fields.length) return Tour.findById(id);
    values.push(id);
    await db.query(`UPDATE tours SET ${fields.join(", ")} WHERE id = ?`, values);
    return Tour.findById(id);
  },
  remove: async (id) => {
    await db.query("DELETE FROM tours WHERE id = ?", [id]);
    return true;
  },
};

module.exports = Tour;
