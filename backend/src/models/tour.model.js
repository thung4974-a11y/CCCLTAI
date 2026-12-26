const db = require("../config/db");

const Tour = {
  findAll: async ({ status, search } = {}) => {
    let sql = "SELECT id, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image, created_at, updated_at FROM tours WHERE 1=1";
    const params = [];
    if (status) { sql += " AND status = ?"; params.push(status); }
    if (search) { sql += " AND name LIKE ?"; params.push(`%${search}%`); }
    sql += " ORDER BY id DESC";
    const [rows] = await db.query(sql, params);
    return rows;
  },
  findById: async (id) => {
    const [rows] = await db.query("SELECT id, name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image, created_at, updated_at FROM tours WHERE id = ?", [id]);
    return rows[0] || null;
  },
  create: async (data) => {
    const [r] = await db.query(
      `INSERT INTO tours (name, type, location, description, icon, created_by, status, base_price, combo_price, medal_price, max_pax, cover_image)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.name, data.type || 'Trekking', data.location || null, data.description || null,
        data.icon || '⛰️', data.created_by || null, data.status || 'upcoming',
        data.base_price || 2500000, data.combo_price || 0, data.medal_price || 0,
        data.max_pax || 20, data.cover_image || null,
      ]
    );
    return Tour.findById(r.insertId);
  },
  update: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["name", "type", "location", "description", "icon", "created_by", "status", "base_price", "combo_price", "medal_price", "max_pax", "cover_image"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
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
