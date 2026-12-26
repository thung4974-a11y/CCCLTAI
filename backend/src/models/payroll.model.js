const db = require("../config/db");

const Payroll = {
  findAllPeriods: async () => {
    const [rows] = await db.query(
      "SELECT id, period_name, status, payment_date, created_at FROM payroll_periods ORDER BY id DESC"
    );
    return rows;
  },

  findPeriodById: async (id) => {
    const [rows] = await db.query(
      "SELECT id, period_name, status, payment_date, created_at FROM payroll_periods WHERE id = ?",
      [id]
    );
    return rows[0] || null;
  },

  createPeriod: async (data) => {
    const [r] = await db.query(
      `INSERT INTO payroll_periods (period_name, status, payment_date)
       VALUES (?, ?, ?)`,
      [data.period_name || data.name, data.status || "open", data.payment_date || null]
    );
    return Payroll.findPeriodById(r.insertId);
  },

  updatePeriod: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["period_name", "status", "payment_date"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
      }
    }
    if (!fields.length) return Payroll.findPeriodById(id);
    values.push(id);
    await db.query(`UPDATE payroll_periods SET ${fields.join(", ")} WHERE id = ?`, values);
    return Payroll.findPeriodById(id);
  },

  findOpenPeriodForDate: async () => {
    const [rows] = await db.query(
      `SELECT id, period_name, status, payment_date, created_at FROM payroll_periods
       WHERE status = 'open'
       ORDER BY id DESC LIMIT 1`
    );
    return rows[0] || null;
  },

  getPeriodSummary: async (periodId) => {
    const period = await Payroll.findPeriodById(periodId);
    if (!period) return null;

    const [salaries] = await db.query(
      `SELECT pr.*, u.full_name, u.email, u.role AS employee_role, u.department
       FROM payroll_records pr
       JOIN users u ON u.id = pr.user_id
       WHERE pr.period_id = ?
       ORDER BY u.full_name`,
      [periodId]
    );

    return { period, salaries };
  },

  findSalaryById: async (id) => {
    const [rows] = await db.query(
      `SELECT pr.*, u.full_name, pp.status AS period_status, pp.period_name AS period_name
       FROM payroll_records pr
       JOIN users u ON u.id = pr.user_id
       JOIN payroll_periods pp ON pp.id = pr.period_id
       WHERE pr.id = ?`,
      [id]
    );
    return rows[0] || null;
  },

  findSalaryByEmployeePeriod: async (userId, periodId) => {
    const [rows] = await db.query(
      "SELECT * FROM payroll_records WHERE user_id = ? AND period_id = ?",
      [userId, periodId]
    );
    return rows[0] || null;
  },

  createSalary: async (data) => {
    const [r] = await db.query(
      `INSERT INTO payroll_records (user_id, period_id, base_salary, commission_personal, commission_team, tour_allowance, bonus, deductions, net_salary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.user_id || data.employee_id,
        data.period_id || data.payroll_period_id,
        data.base_salary ?? 0,
        data.commission_personal ?? data.commission_total ?? 0,
        data.commission_team ?? 0,
        data.tour_allowance ?? 0,
        data.bonus ?? 0,
        data.deductions ?? 0,
        data.net_salary ?? 0,
        data.status || "draft",
      ]
    );
    return Payroll.findSalaryById(r.insertId);
  },

  updateSalary: async (id, data) => {
    const fields = [];
    const values = [];
    for (const key of ["base_salary", "commission_personal", "commission_team", "tour_allowance", "bonus", "deductions", "net_salary", "status"]) {
      if (data[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(data[key]);
      }
    }
    if (!fields.length) return Payroll.findSalaryById(id);
    values.push(id);
    await db.query(`UPDATE payroll_records SET ${fields.join(", ")} WHERE id = ?`, values);
    return Payroll.findSalaryById(id);
  },
};

module.exports = Payroll;
