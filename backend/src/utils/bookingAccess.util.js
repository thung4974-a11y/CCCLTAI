/**
 * Booking Access & Data Ownership Scoping Service
 * Centralized authorization module for bookings and customers.
 *
 * Rules:
 * 1. Sale: Only sees, edits, deletes bookings created by themselves.
 * 2. Team Leader (leader_id of >= 1 teams): Sees, edits, deletes bookings created by themselves
 *    and members currently in teams they lead. If member leaves team, leader no longer sees their bookings.
 *    If lead_sale leads NO teams, restricted to sale scope (own bookings only).
 * 3. Founder & Operations: Full access to view, edit, delete all bookings.
 * 4. HDV (nv_hdv, lead_hdv): View-only access to passengers on assigned tour schedules for attendance & insurance.
 * 5. Create booking: creator_id is always taken from authenticated user (server-side).
 *    Edit booking: creator_id is immutable (ignored from payload).
 */

const ROLES = {
  FOUNDER: 'founder',
  OPERATIONS: 'operations',
  LEAD_SALE: 'lead_sale',
  NV_SALE: 'nv_sale',
  LEAD_HDV: 'lead_hdv',
  NV_HDV: 'nv_hdv',
};

/**
 * Returns the list of creator user IDs accessible by this user.
 * Returns null if user has unrestricted access (founder, operations).
 *
 * @param {object} pool - MySQL connection or pool
 * @param {object} user - Authenticated user object { id, role }
 * @returns {Promise<number[]|null>} Array of allowed user IDs, or null for ALL
 */
async function getAllowedCreatorIds(pool, user) {
  if (!user || !user.id) return [];

  const role = (user.role || '').toLowerCase();

  // Founder & Operations have unrestricted access
  if (role === ROLES.FOUNDER || role === ROLES.OPERATIONS) {
    return null;
  }

  // HDV roles do not operate via creator_id scoping
  if (role === ROLES.NV_HDV || role === ROLES.LEAD_HDV) {
    return [user.id];
  }

  try {
    // Check if user is a team leader in `teams` table
    const [ledTeams] = await pool.query(
      `SELECT id FROM teams WHERE leader_id = ?`,
      [user.id]
    );

    if (ledTeams.length > 0) {
      const teamIds = ledTeams.map((t) => t.id);
      const placeholders = teamIds.map(() => '?').join(', ');

      // Query current team members of all teams led by this user
      const [members] = await pool.query(
        `SELECT DISTINCT user_id FROM team_members WHERE team_id IN (${placeholders})`,
        teamIds
      );

      const creatorSet = new Set([user.id]);
      for (const m of members) {
        if (m.user_id) creatorSet.add(Number(m.user_id));
      }

      return Array.from(creatorSet);
    }
  } catch (err) {
    console.error('[bookingAccess] Error querying led teams:', err.message);
  }

  // Regular sale or lead_sale who does not lead any team
  return [user.id];
}

/**
 * Checks permission on a specific booking for read, update, or delete.
 *
 * @param {object} pool - MySQL connection or pool
 * @param {object} user - Authenticated user object
 * @param {number|object} bookingOrId - Booking ID or already-fetched booking record
 * @param {'view'|'edit'|'delete'} action - Action to perform
 * @returns {Promise<{ allowed: boolean, notFound?: boolean, message?: string, booking?: object }>}
 */
async function canManageBooking(pool, user, bookingOrId, action = 'edit') {
  if (!user || !user.id) {
    return { allowed: false, message: 'Chưa đăng nhập.' };
  }

  const role = (user.role || '').toLowerCase();

  // Founder & Operations have full management access
  if (role === ROLES.FOUNDER || role === ROLES.OPERATIONS) {
    if (typeof bookingOrId === 'object' && bookingOrId !== null) {
      return { allowed: true, booking: bookingOrId };
    }
    const [[booking]] = await pool.query(
      `SELECT id, creator_id, tour_schedule_id, status FROM bookings WHERE id = ? LIMIT 1`,
      [bookingOrId]
    );
    if (!booking) {
      return { allowed: false, notFound: true, message: 'Không tìm thấy đặt chỗ.' };
    }
    return { allowed: true, booking };
  }

  // HDV cannot edit or delete bookings
  if ((action === 'edit' || action === 'delete') && (role === ROLES.NV_HDV || role === ROLES.LEAD_HDV)) {
    return {
      allowed: false,
      message: 'Không có quyền.',
    };
  }

  // Fetch booking if only ID was passed
  let booking = bookingOrId;
  if (typeof bookingOrId !== 'object' || bookingOrId === null) {
    const [[row]] = await pool.query(
      `SELECT id, creator_id, tour_schedule_id, status FROM bookings WHERE id = ? LIMIT 1`,
      [bookingOrId]
    );
    if (!row) {
      return { allowed: false, notFound: true, message: 'Không tìm thấy đặt chỗ.' };
    }
    booking = row;
  }

  const allowedCreatorIds = await getAllowedCreatorIds(pool, user);

  // Unrestricted access
  if (allowedCreatorIds === null) {
    return { allowed: true, booking };
  }

  // Check if booking's creator is in allowed scope
  if (booking.creator_id && allowedCreatorIds.includes(Number(booking.creator_id))) {
    return { allowed: true, booking };
  }

  return {
    allowed: false,
    message: 'Không có quyền.',
  };
}

/**
 * Filter an array of customer bookings for a tour schedule based on user role and permissions.
 *
 * @param {object} user - Current user { id, role }
 * @param {Array} custs - Array of customer/booking objects
 * @param {object} scheduleInfo - Schedule info { id, guide_id, guide_ids }
 * @param {number[]|null} allowedCreatorIds - Result from getAllowedCreatorIds
 * @returns {Array} Filtered customer list
 */
function filterScheduleCustomers(user, custs, scheduleInfo = {}, allowedCreatorIds = null) {
  if (!Array.isArray(custs) || custs.length === 0) return [];
  if (!user || !user.id) return [];

  const role = (user.role || '').toLowerCase();

  // Founder & Operations see all customers
  if (role === ROLES.FOUNDER || role === ROLES.OPERATIONS) {
    return custs.map(c => ({ ...c, can_edit: true }));
  }

  // HDV: View-only access if assigned to this schedule
  if (role === ROLES.NV_HDV || role === ROLES.LEAD_HDV) {
    let guideIds = [];
    if (scheduleInfo.guide_ids) {
      try {
        const parsed = typeof scheduleInfo.guide_ids === 'string'
          ? JSON.parse(scheduleInfo.guide_ids)
          : scheduleInfo.guide_ids;
        if (Array.isArray(parsed)) guideIds = parsed.map(Number);
      } catch (e) {
        guideIds = String(scheduleInfo.guide_ids)
          .split(',')
          .map(s => parseInt(s.trim(), 10))
          .filter(n => !isNaN(n));
      }
    }
    if (guideIds.length === 0 && scheduleInfo.guide_id) {
      guideIds = [Number(scheduleInfo.guide_id)];
    }

    const isAssigned = guideIds.includes(Number(user.id));
    if (isAssigned) {
      return custs.map(c => ({ ...c, can_edit: false }));
    }
    return [];
  }

  // Sale / Leader Sale / Other roles: Filter by allowedCreatorIds
  if (allowedCreatorIds === null) {
    return custs.map(c => ({ ...c, can_edit: true }));
  }

  const allowedSet = new Set(allowedCreatorIds);
  return custs
    .filter(c => c.creator_id && allowedSet.has(Number(c.creator_id)))
    .map(c => ({ ...c, can_edit: true }));
}

/**
 * Kiểm tra xem người dùng có phải là Trưởng nhóm Sale hay không.
 * Điều kiện:
 * 1. Role là 'lead_sale', HOẶC
 * 2. Là leader_id của ít nhất một đội trong bảng teams (kể cả role nv_sale ví dụ Sale 4/Sale 5 dẫn đội).
 *
 * @param {object} pool - MySQL connection pool
 * @param {object} user - User object { id, role, is_team_leader }
 * @returns {Promise<boolean>}
 */
async function isSaleTeamLeader(pool, user) {
  if (!user || !user.id) return false;
  const role = (user.role || '').toLowerCase();
  if (role === ROLES.LEAD_SALE) return true;
  if (role !== ROLES.NV_SALE) return false;

  // Nếu user profile đã có sẵn cờ is_team_leader
  if (typeof user.is_team_leader === 'boolean') {
    return user.is_team_leader;
  }

  // Tra cứu bảng teams
  if (pool && typeof pool.query === 'function') {
    try {
      const [ledTeams] = await pool.query(
        `SELECT id FROM teams WHERE leader_id = ? LIMIT 1`,
        [user.id]
      );
      return ledTeams.length > 0;
    } catch (err) {
      console.error('[bookingAccess] Error checking isSaleTeamLeader:', err.message);
      return false;
    }
  }

  return false;
}

module.exports = {
  ROLES,
  getAllowedCreatorIds,
  canManageBooking,
  filterScheduleCustomers,
  isSaleTeamLeader,
};
