const db = require("../config/db");
const { hashPassword } = require("../utils/crypto");

const SAFE_FIELDS =
  "id, full_name, email, phone, role, department, avatar_initials, created_at";

const Employee = {
  findAll: async () => {
    const [rows] = await db.query(
      `SELECT ${SAFE_FIELDS} FROM users ORDER BY id DESC`
    );
    return rows;
  },
  findById: async (id) => {
    const [rows] = await db.query(
      `SELECT ${SAFE_FIELDS} FROM users WHERE id = ?`,
      [id]
    );
    return rows[0] || null;
  },
  create: async (data) => {
    const password_hash = hashPassword(data.password || Math.random().toString(36).slice(2));
    const avatar_initials =
      data.avatar_initials ||
      (data.full_name || "")
        .split(" ")
        .map((w) => w[0])
        .filter(Boolean)
        .slice(-2)
        .join("")
        .toUpperCase();
    const [r] = await db.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, department, avatar_initials)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.full_name, data.email, data.phone || null, password_hash, data.role, data.department || null, avatar_initials]
    );
    return Employee.findById(r.insertId);
  },
  update: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["full_name", "email", "phone", "role", "department", "avatar_initials"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
      }
    }
    if (data.password) {
      fields.push("password_hash = ?");
      values.push(hashPassword(data.password));
    }
    if (!fields.length) return Employee.findById(id);
    values.push(id);
    await db.query(`UPDATE users SET ${fields.join(", ")} WHERE id = ?`, values);
    return Employee.findById(id);
  },
  remove: async (id) => {
    await db.query("DELETE FROM users WHERE id = ?", [id]);
    return true;
  },
};

module.exports = Employee;
