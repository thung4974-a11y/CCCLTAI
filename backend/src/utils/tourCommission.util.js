/**
 * Shared utility for calculating Tour Sale Commissions (Item 8) with full parity.
 *
 * Rules:
 * 1. Personal commission = creator revenue * personal rate (from 10-rank policy: s1..s5, sl1..sl5).
 * 2. Team commission = eligible team member revenue * team rate of the team leader.
 *    - Applies to leaders (sl1..sl5: 4%..8%) and assigned leaders (s4: 2%, s5: 2.5%).
 *    - Even if the leader had 0 personal sales in this tour, they STILL receive their team
 *      commission from their members' sales in this tour.
 * 3. Total tour sale commission = sum of all personal commissions + sum of all leader team commissions.
 * 4. Breakdown provides complete transparency for auditing in the tour summary modal.
 */

const {
  getCommissionPolicy,
  calcPersonalCommission,
  calcTeamCommission,
  getBookingCommissionRevenue,
} = require('../config/commissionPolicy');

/**
 * Calculates tour sale commissions and individual breakdown for a tour schedule.
 *
 * @param {Object} options
 * @param {Array} options.bookings - List of bookings/customers for this schedule
 * @param {Object} options.userMap - Map of userId -> user record { id, full_name, role, level, department, custom_commission_rate }
 * @param {Array} options.teams - Array of teams [{ id, name, leader_id, dept }]
 * @param {Array} options.teamMembers - Array of [{ team_id, user_id }]
 * @param {number} [options.basePrice=2500000]
 * @param {number} [options.comboPrice=0]
 * @param {number} [options.medalPrice=0]
 * @returns {Object} { totalSaleCommission, totalPersonalCommission, totalTeamCommission, breakdown }
 */
function calculateTourSaleCommissions({
  bookings = [],
  userMap = {},
  teams = [],
  teamMembers = [],
  basePrice = 2500000,
  comboPrice = 0,
  medalPrice = 0,
}) {
  const normBasePrice = Number(basePrice) || 2500000;
  const normComboPrice = Number(comboPrice) || 0;
  const normMedalPrice = Number(medalPrice) || 0;

  // 1. Build lookup tables for teams and memberships
  const teamById = new Map();
  for (const t of teams) {
    if (t && t.id) {
      teamById.set(Number(t.id), {
        id: Number(t.id),
        name: t.name || `Đội #${t.id}`,
        leader_id: t.leader_id ? Number(t.leader_id) : null,
        dept: t.dept || 'Sale',
      });
    }
  }

  // Map user -> array of team_ids they belong to
  const userTeamIdsMap = new Map();
  for (const tm of teamMembers) {
    if (tm && tm.user_id && tm.team_id) {
      const uId = Number(tm.user_id);
      const tId = Number(tm.team_id);
      if (!userTeamIdsMap.has(uId)) {
        userTeamIdsMap.set(uId, []);
      }
      userTeamIdsMap.get(uId).push(tId);
    }
  }

  // Set of users who are leaders of ANY team (their revenue does not roll up into other leaders)
  const leaderUserIds = new Set();
  const teamsLedByUserId = new Map();
  for (const t of teams) {
    if (t && t.leader_id) {
      const lId = Number(t.leader_id);
      leaderUserIds.add(lId);
      if (!teamsLedByUserId.has(lId)) {
        teamsLedByUserId.set(lId, []);
      }
      teamsLedByUserId.get(lId).push(teamById.get(Number(t.id)) || t);
    }
  }

  // Helper to determine the primary team of a user
  const getUserPrimaryTeam = (userId) => {
    const numId = Number(userId);
    // If user is a leader of a team, that is their primary team
    if (teamsLedByUserId.has(numId) && teamsLedByUserId.get(numId).length > 0) {
      return teamsLedByUserId.get(numId)[0];
    }
    // Else check member teams
    const mTeamIds = userTeamIdsMap.get(numId) || [];
    if (mTeamIds.length > 0 && teamById.has(mTeamIds[0])) {
      return teamById.get(mTeamIds[0]);
    }
    return null;
  };

  // 2. Aggregate paid commission revenue per creator in this tour (strictly based on paid_amount)
  const creatorRevenueMap = new Map();
  const creatorBookingsMap = new Map();

  for (const b of bookings) {
    // Skip cancelled bookings
    const status = String(b.status || b.booking_status || '').toLowerCase();
    if (status === 'cancelled' || b.pay === 'Đã hủy') continue;

    const paidRev = getBookingCommissionRevenue(b);
    const creatorId = b.creator_id ? Number(b.creator_id) : null;
    if (creatorId) {
      creatorRevenueMap.set(creatorId, (creatorRevenueMap.get(creatorId) || 0) + paidRev);
      if (!creatorBookingsMap.has(creatorId)) {
        creatorBookingsMap.set(creatorId, []);
      }
      creatorBookingsMap.get(creatorId).push(b);
    }
  }

  // 3. Calculate Personal Commission for all creators who sold in this tour
  const recipientMap = new Map();

  for (const [creatorId, pRev] of creatorRevenueMap.entries()) {
    const userObj = userMap[creatorId] || { id: creatorId, full_name: `Nhân sự #${creatorId}` };
    const policy = getCommissionPolicy(userObj);
    const pRate = policy && policy.valid ? (policy.personalRate || 0) : 0;
    const pComm = calcPersonalCommission(pRev, policy);
    const primaryTeam = getUserPrimaryTeam(creatorId);
    const isLeader = leaderUserIds.has(creatorId);

    recipientMap.set(creatorId, {
      userId: creatorId,
      name: userObj.full_name || `Nhân sự #${creatorId}`,
      role: userObj.role || 'nv_sale',
      level: userObj.level || '',
      rankCode: policy?.code || '',
      rankName: policy?.position || userObj.level || '',
      teamId: primaryTeam ? primaryTeam.id : null,
      teamName: primaryTeam ? primaryTeam.name : 'Chưa phân đội',
      isLeader,
      personalRevenue: pRev,
      personalRate: pRate,
      personalRatePercent: pRate > 0 ? `${(pRate * 100).toFixed(pRate * 100 % 1 === 0 ? 0 : 1)}%` : '0%',
      personalCommission: pComm,
      teamRevenueEligible: 0,
      teamRate: 0,
      teamRatePercent: '0%',
      teamCommission: 0,
      totalCommission: pComm,
    });
  }

  // 4. Calculate Team Commission for each team's leader
  // A team leader gets: (Sum of tour revenue of all other members in their team) * leader.teamRate
  for (const team of teamById.values()) {
    const leaderId = team.leader_id;
    if (!leaderId) continue;

    const leaderUser = userMap[leaderId] || { id: leaderId, full_name: `Leader #${leaderId}`, role: 'lead_sale' };
    const leaderPolicy = getCommissionPolicy(leaderUser);

    // Leader must have a valid team commission rate
    const tRate = leaderPolicy && leaderPolicy.valid ? (leaderPolicy.teamRate || 0) : 0;
    if (tRate <= 0) continue;

    // Check if leader is allowed team commission (s4 & s5 only if they actually lead this team, sl1..sl5 always)
    if ((leaderPolicy.code === 's4' || leaderPolicy.code === 's5') && !teamsLedByUserId.has(leaderId)) {
      continue;
    }

    // Find all other members belonging to this team
    // Members can be found via userTeamIdsMap or teamMembers
    const memberIdsInTeam = [];
    for (const [uId, tIds] of userTeamIdsMap.entries()) {
      if (tIds.includes(team.id) && uId !== leaderId) {
        // Exclude members who are themselves leaders of another independent team (Rule from commissionPolicy.js)
        if (!leaderUserIds.has(uId)) {
          memberIdsInTeam.push(uId);
        }
      }
    }

    // Sum their revenue in this specific tour
    let teamRevInTour = 0;
    for (const mId of memberIdsInTeam) {
      const mRev = creatorRevenueMap.get(mId) || 0;
      teamRevInTour += mRev;
    }

    if (teamRevInTour > 0) {
      const teamComm = calcTeamCommission(teamRevInTour, leaderPolicy, true);
      const tRatePercent = `${(tRate * 100).toFixed(tRate * 100 % 1 === 0 ? 0 : 1)}%`;

      if (recipientMap.has(leaderId)) {
        // Leader also has personal sales in this tour
        const r = recipientMap.get(leaderId);
        r.teamRevenueEligible = (r.teamRevenueEligible || 0) + teamRevInTour;
        r.teamRate = tRate;
        r.teamRatePercent = tRatePercent;
        r.teamCommission = (r.teamCommission || 0) + teamComm;
        r.totalCommission = r.personalCommission + r.teamCommission;
      } else {
        // Leader has 0 personal sales in this tour, but members sold bookings -> Add leader!
        recipientMap.set(leaderId, {
          userId: leaderId,
          name: leaderUser.full_name || `Leader #${leaderId}`,
          role: leaderUser.role || 'lead_sale',
          level: leaderUser.level || '',
          rankCode: leaderPolicy.code || '',
          rankName: leaderPolicy.position || leaderUser.level || 'Sale Leader',
          teamId: team.id,
          teamName: team.name,
          isLeader: true,
          personalRevenue: 0,
          personalRate: leaderPolicy.personalRate || 0,
          personalRatePercent: (leaderPolicy.personalRate || 0) > 0
            ? `${((leaderPolicy.personalRate || 0) * 100).toFixed((leaderPolicy.personalRate || 0) * 100 % 1 === 0 ? 0 : 1)}%`
            : '0%',
          personalCommission: 0,
          teamRevenueEligible: teamRevInTour,
          teamRate: tRate,
          teamRatePercent: tRatePercent,
          teamCommission: teamComm,
          totalCommission: teamComm,
        });
      }
    }
  }

  // 5. Convert to sorted array
  const breakdown = Array.from(recipientMap.values()).sort((a, b) => {
    // Leaders first
    if (a.isLeader && !b.isLeader) return -1;
    if (!a.isLeader && b.isLeader) return 1;
    // Higher total commission first
    if (b.totalCommission !== a.totalCommission) {
      return b.totalCommission - a.totalCommission;
    }
    // Name alphabetical
    return a.name.localeCompare(b.name, 'vi');
  });

  const totalPersonalCommission = breakdown.reduce((sum, r) => sum + r.personalCommission, 0);
  const totalTeamCommission = breakdown.reduce((sum, r) => sum + r.teamCommission, 0);
  let totalSaleCommission = totalPersonalCommission + totalTeamCommission;

  // Fallback: If no creators mapped on bookings (e.g. legacy unmapped bookings), STILL calculate strictly on paid_amount
  if (totalSaleCommission === 0 && bookings.length > 0 && creatorRevenueMap.size === 0) {
    const totalPaidRev = bookings.reduce((sum, b) => sum + getBookingCommissionRevenue(b), 0);
    if (totalPaidRev > 0) {
      totalSaleCommission = Math.round(totalPaidRev * 0.08);
    }
  }

  return {
    totalSaleCommission,
    totalPersonalCommission,
    totalTeamCommission,
    breakdown,
  };
}

module.exports = {
  calculateTourSaleCommissions,
};
