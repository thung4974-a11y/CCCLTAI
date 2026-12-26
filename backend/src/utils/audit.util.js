const pool = require('../config/db');

/**
 * Record an audit log entry for sensitive actions
 * Actions: 'VIEW_PII', 'CANCEL_BOOKING', 'SALARY_OVERRIDE', 'ISSUE_VOUCHER', 'PROMOTE_USER', 'DELETE_TOUR'
 */
async function logAudit({
  userId,
  action,
  targetEntity,
  targetId,
  oldValues = null,
  newValues = null,
  req = null,
}) {
  try {
    const ipAddress = req
      ? req.headers['x-forwarded-for'] || req.socket.remoteAddress || null
      : null;
    const userAgent = req ? req.headers['user-agent'] || null : null;

    const oldJson = oldValues ? JSON.stringify(oldValues) : null;
    const newJson = newValues ? JSON.stringify(newValues) : null;

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_entity, target_id, old_values, new_values, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId || null,
        action,
        targetEntity,
        String(targetId),
        oldJson,
        newJson,
        ipAddress,
        userAgent,
      ]
    );
  } catch (error) {
    // Audit logging should not crash the main transaction but must log error to console
    console.error('Failed to write audit log:', error);
  }
}

module.exports = {
  logAudit,
};
