const db = require("../config/db");

const COST_SELECT = `
  SELECT c.id, c.tour_schedule_id, c.category, c.amount, c.incurred_date, c.recorded_by, c.approved_by, c.note, c.receipt_url, c.status, c.created_at, c.updated_at,
    ts.slot_code,
    ec.full_name AS created_by_name,
    ea.full_name AS approved_by_name
  FROM costs c
  LEFT JOIN tour_schedules ts ON ts.id = c.tour_schedule_id
  LEFT JOIN users ec ON ec.id = c.recorded_by
  LEFT JOIN users ea ON ea.id = c.approved_by
`;

const Cost = {
  findAll: async ({ tour_schedule_id } = {}) => {
    let sql = `${COST_SELECT} WHERE 1=1`;
    const params = [];
    if (tour_schedule_id) { sql += " AND c.tour_schedule_id = ?"; params.push(tour_schedule_id); }
    sql += " ORDER BY c.incurred_date DESC";
    const [rows] = await db.query(sql, params);
    return rows;
  },
  findById: async (id) => {
    const [rows] = await db.query(`${COST_SELECT} WHERE c.id = ?`, [id]);
    return rows[0] || null;
  },
  create: async (data) => {
    const [r] = await db.query(
      `INSERT INTO costs (tour_schedule_id, category, amount, incurred_date, recorded_by, note, receipt_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.tour_schedule_id || null,
        data.category,
        data.amount,
        data.incurred_date || data.incurred_at,
        data.recorded_by || data.created_by || null,
        data.note || null,
        data.receipt_url || null,
        data.status || "pending",
      ]
    );
    return Cost.findById(r.insertId);
  },
  update: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["tour_schedule_id", "category", "amount", "incurred_date", "recorded_by", "approved_by", "note", "receipt_url", "status"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
      }
    }
    if (!fields.length) return Cost.findById(id);
    values.push(id);
    await db.query(`UPDATE costs SET ${fields.join(", ")} WHERE id = ?`, values);
    return Cost.findById(id);
  },
  remove: async (id) => {
    await db.query("DELETE FROM costs WHERE id = ?", [id]);
    return true;
  },
};

module.exports = Cost;
