const db = require("../config/db");

const TourStaff = {
  findByTour: async (tourId) => {
    try {
      const [rows] = await db.query(
        `SELECT ts.id, ts.guide_id, ts.guide_ids, u.full_name, u.role AS employee_role, u.avatar_initials
         FROM tour_schedules ts
         LEFT JOIN users u ON u.id = ts.guide_id
         WHERE ts.tour_id = ?`,
        [tourId]
      );
      return rows;
    } catch (e) {
      return [];
    }
  },

  findById: async (id) => {
    try {
      const [rows] = await db.query(
        `SELECT ts.id, ts.guide_id, u.full_name, u.role AS employee_role
         FROM tour_schedules ts
         LEFT JOIN users u ON u.id = ts.guide_id
         WHERE ts.id = ?`,
        [id]
      );
      return rows[0] || null;
    } catch (e) {
      return null;
    }
  },

  create: async (data) => {
    return { id: 0, ...data };
  },

  update: async (id, data) => {
    return { id, ...data };
  },

  remove: async (id) => {
    return true;
  },

  findByTourForCommission: async (tourId) => {
    return [];
  },
};

module.exports = TourStaff;
