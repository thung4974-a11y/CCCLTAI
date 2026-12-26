/**
 * TourOS - Tour Status Auto-Completion Utility
 * Idempotently auto-completes past tour schedules and tours across the system
 */

async function autoCompletePastTours(pool) {
  try {
    // 1. Find schedules that will be marked completed
    const [overdueSchedules] = await pool.query(`
      SELECT ts.id as schedule_id, ts.tour_id, t.name as tour_name, ts.label,
             DATE_FORMAT(ts.start_date, '%d/%m/%Y') as start_date_fmt,
             DATE_FORMAT(ts.end_date, '%d/%m/%Y') as end_date_fmt,
             ts.status as previous_status
      FROM tour_schedules ts
      JOIN tours t ON ts.tour_id = t.id
      WHERE ts.status NOT IN ('completed', 'cancelled')
        AND (
          (ts.end_date IS NOT NULL AND ts.end_date < CURDATE())
          OR (ts.end_date IS NULL AND ts.start_date IS NOT NULL AND ts.start_date < CURDATE())
        )
    `);

    if (overdueSchedules.length > 0) {
      await pool.query(`
        UPDATE tour_schedules
        SET status = 'completed'
        WHERE status NOT IN ('completed', 'cancelled')
          AND (
            (end_date IS NOT NULL AND end_date < CURDATE())
            OR (end_date IS NULL AND start_date IS NOT NULL AND start_date < CURDATE())
          )
      `);
      console.log(`[AUTO-COMPLETE] Đã cập nhật ${overdueSchedules.length} lịch trình quá hạn sang 'completed'.`);
    }

    // 2. Update parent tour status to 'completed' if all its schedules are completed/cancelled
    await pool.query(`
      UPDATE tours t
      SET status = 'completed'
      WHERE status NOT IN ('completed', 'cancelled')
        AND NOT EXISTS (
          SELECT 1 FROM tour_schedules ts
          WHERE ts.tour_id = t.id AND ts.status NOT IN ('completed', 'cancelled')
        )
        AND EXISTS (
          SELECT 1 FROM tour_schedules ts WHERE ts.tour_id = t.id
        )
    `);

    return overdueSchedules;
  } catch (err) {
    console.warn('[AUTO-COMPLETE ERROR]', err.message);
    return [];
  }
}

module.exports = {
  autoCompletePastTours,
};
