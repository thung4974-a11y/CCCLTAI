const db = require("../config/db");

const Customer = {
  findAll: async ({ creator_id } = {}) => {
    let sql = "SELECT id, full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id, created_at, updated_at FROM customers WHERE 1=1";
    const params = [];
    if (creator_id) { sql += " AND creator_id = ?"; params.push(creator_id); }
    sql += " ORDER BY id DESC";
    const [rows] = await db.query(sql, params);
    return rows;
  },
  findById: async (id) => {
    const [rows] = await db.query("SELECT id, full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id, created_at, updated_at FROM customers WHERE id = ?", [id]);
    return rows[0] || null;
  },
  create: async (data) => {
    const [r] = await db.query(
      `INSERT INTO customers (full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.full_name, data.phone || null, data.email || null, data.citizen_id || null,
        data.citizen_id_masked || null, data.dob || null, data.creator_id || null,
      ]
    );
    return Customer.findById(r.insertId);
  },
  update: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["full_name", "phone", "email", "citizen_id", "citizen_id_masked", "dob", "creator_id"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
      }
    }
    if (!fields.length) return Customer.findById(id);
    values.push(id);
    await db.query(`UPDATE customers SET ${fields.join(", ")} WHERE id = ?`, values);
    return Customer.findById(id);
  },
  remove: async (id) => {
    await db.query("DELETE FROM customers WHERE id = ?", [id]);
    return true;
  },
};

module.exports = Customer;
