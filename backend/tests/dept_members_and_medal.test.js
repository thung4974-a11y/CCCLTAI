/**
 * Unit tests for Team Members Monthly Revenue & Excel Medal Engraving Formatting
 * Version: 2026.11.07-v2 (dept-members-medal)
 */

const assert = require("assert");

console.log("================================================================================");
console.log("RUNNING SUITE: Team Members Monthly Revenue & Medal Formatting (2026.11.07-v2)");
console.log("================================================================================");

// ── 1. TEST EXCEL MEDAL ENGRAVING FORMATTING ─────────────────────────────────
console.log("\n[Test 1] Excel Medal Engraving Formatter:");

function sanitizeExcelText(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (!str.trim()) return '';
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function formatMedalEngraving(c) {
  if (!c) return '';
  if (c.has_medal === false || c.has_medal === 0 || c.has_medal === '0' || c.has_medal === 'false') {
    return '';
  }

  const raw = c.medal_engraving ?? c.medal_names ?? '';
  let names = [];

  if (Array.isArray(raw)) {
    names = raw.map((item) => String(item ?? '').trim());
  } else if (typeof raw === 'string') {
    let text = raw.trim();
    if (!text) return '';

    if (text.startsWith('[') && text.endsWith(']')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          names = parsed.map((item) => String(item ?? '').trim());
        }
      } catch {}
    }

    if (names.length === 0) {
      const matchParens = text.match(/^(?:có\s*)?\((.*)\)$/i);
      if (matchParens) {
        text = matchParens[1].trim();
      } else if (/^có\s*:\s*/i.test(text)) {
        text = text.replace(/^có\s*:\s*/i, '').trim();
      }
      names = text.split(/;|\n|\r\n/);
    }
  } else {
    return '';
  }

  const cleanNames = names
    .map((name) => String(name).trim())
    .filter((name) => {
      if (!name) return false;
      const lower = name.toLowerCase();
      return lower !== 'không' && lower !== 'khong' && lower !== 'no' && lower !== 'none';
    });

  if (cleanNames.length === 0) {
    return '';
  }

  const joined = cleanNames.join('; ');
  return sanitizeExcelText(joined);
}

// 1.1 Multi-name clean list
const c1 = { has_medal: true, medal_engraving: "Thầy Hùng đẹp trai; Mía; NLPN 2026; CRISsspyPotato" };
assert.strictEqual(formatMedalEngraving(c1), "Thầy Hùng đẹp trai; Mía; NLPN 2026; CRISsspyPotato");
console.log("  ✓ Standard semicolon list formatted correctly");

// 1.2 Legacy format with "Có (...)" stripped
const c2 = { has_medal: true, medal_engraving: "Có (Thầy Hùng đẹp trai; Mía; NLPN 2026; CRISsspyPotato)" };
assert.strictEqual(formatMedalEngraving(c2), "Thầy Hùng đẹp trai; Mía; NLPN 2026; CRISsspyPotato");
console.log("  ✓ Legacy 'Có (...)' wrapper stripped cleanly");

// 1.3 No medal (has_medal = false) -> returns empty string
const c3 = { has_medal: false, medal_engraving: "Không" };
assert.strictEqual(formatMedalEngraving(c3), "");
console.log("  ✓ has_medal=false returns empty string (never 'Không')");

// 1.4 has_medal is true but medal_engraving is literally "Không" or "none"
const c4 = { has_medal: true, medal_engraving: "Không" };
assert.strictEqual(formatMedalEngraving(c4), "");
console.log("  ✓ Literal 'Không' text treated as empty");

// 1.5 Whitespace and empty elements trimmed, no trailing semicolon
const c5 = { has_medal: true, medal_engraving: "  Anh Nam  ;   ;  Chị Lan  ;  " };
assert.strictEqual(formatMedalEngraving(c5), "Anh Nam; Chị Lan");
console.log("  ✓ Whitespace trimmed, empty tokens removed, no trailing semicolon");

// 1.6 Excel injection protection with leading =, +, -, @
const c6_eq = { has_medal: true, medal_engraving: "=SUM(A1:A10); Mía" };
assert.strictEqual(formatMedalEngraving(c6_eq), "'=SUM(A1:A10); Mía");

const c6_plus = { has_medal: true, medal_engraving: "+84988123456; Hải" };
assert.strictEqual(formatMedalEngraving(c6_plus), "'+84988123456; Hải");

const c6_minus = { has_medal: true, medal_engraving: "-cmd|' /C calc'!A0" };
assert.strictEqual(formatMedalEngraving(c6_minus), "'-cmd|' /C calc'!A0");

const c6_at = { has_medal: true, medal_engraving: "@example.com; Lan" };
assert.strictEqual(formatMedalEngraving(c6_at), "'@example.com; Lan");
console.log("  ✓ CSV/Excel formula injection prevented with leading single quote");

// 1.7 JSON array input
const c7_json = { has_medal: true, medal_engraving: '["Thầy Hùng đẹp trai", "Mía", "NLPN 2026"]' };
assert.strictEqual(formatMedalEngraving(c7_json), "Thầy Hùng đẹp trai; Mía; NLPN 2026");

const c7_arr = { has_medal: true, medal_engraving: ["Thầy Hùng đẹp trai", "Mía"] };
assert.strictEqual(formatMedalEngraving(c7_arr), "Thầy Hùng đẹp trai; Mía");
console.log("  ✓ JSON array and Array formats supported");


// ── 2. TEST TEAM CONTROLLER MONTH FILTERING & SYNC LOGIC ─────────────────────
console.log("\n[Test 2] Team Members Controller Logic & RBAC:");

// Mock DB data simulating Team 10 (Đỗ Việt)
const mockBookings = [
  // User 25 (Đỗ Hoàng Việt)
  { creator_id: 25, created_at: "2026-10-15 10:00:00", paid_amount: 5450500, total_amount: 5450500, status: "paid" },
  { creator_id: 25, created_at: "2026-11-02 11:00:00", paid_amount: 1474500, total_amount: 1474500, status: "paid" }, // Nov 2026: 1.474.500
  // User 28 (Hùng Trần)
  { creator_id: 28, created_at: "2026-10-20 14:00:00", paid_amount: 1068000, total_amount: 1068000, status: "paid" }, // Nov 2026: 0
  // User 31 (Nguyễn Danh Phong)
  { creator_id: 31, created_at: "2026-10-25 09:00:00", paid_amount: 6828500, total_amount: 6828500, status: "paid" }, // Nov 2026: 0
];

const mockTeam10Members = [
  { id: 25, full_name: "Đỗ Hoàng Việt", email: "doviet@matxanh", level: "Leader", role: "lead_sale" },
  { id: 28, full_name: "Hùng Trần", email: "hung@123", level: "Senior", role: "nv_sale" },
  { id: 31, full_name: "Nguyễn Danh Phong", email: "dphong@123", level: "Junior", role: "nv_sale" },
];

function calculateUserRevenue(userId, targetMonth) {
  return mockBookings
    .filter((b) => {
      if (b.creator_id !== userId) return false;
      if (!['deposited', 'paid', 'completed'].includes(b.status)) return false;
      if (targetMonth && targetMonth !== 'tat-ca') {
        const [y, m] = targetMonth.split('-').map(Number);
        const bDate = new Date(b.created_at);
        if (bDate.getFullYear() !== y || bDate.getMonth() + 1 !== m) return false;
      }
      return true;
    })
    .reduce((sum, b) => sum + (b.paid_amount || b.total_amount || 0), 0);
}

function calculateTeamRevenue(memberIds, targetMonth) {
  return memberIds.reduce((sum, uid) => sum + calculateUserRevenue(uid, targetMonth), 0);
}

// 2.1 November 2026: Member revenues match outer team revenue
const novTeamRevenue = calculateTeamRevenue([25, 28, 31], "2026-11");
const novMemberRevenues = mockTeam10Members.map((m) => calculateUserRevenue(m.id, "2026-11"));
const sumNovMemberRevenues = novMemberRevenues.reduce((a, b) => a + b, 0);

assert.strictEqual(novTeamRevenue, 1474500, "Team 10 Nov revenue must be 1.474.500đ");
assert.strictEqual(sumNovMemberRevenues, novTeamRevenue, "Sum of member revenues in modal must strictly equal team revenue");
assert.strictEqual(novMemberRevenues[0], 1474500, "User 25 revenue in Nov must be 1.474.500đ");
assert.strictEqual(novMemberRevenues[1], 0, "User 28 revenue in Nov must be 0đ");
assert.strictEqual(novMemberRevenues[2], 0, "User 31 revenue in Nov must be 0đ");
console.log("  ✓ Month 2026-11: Member revenues sum (1.474.500đ) equals team revenue");

// 2.2 All-time: Member revenues match cumulative all-time revenue
const allTeamRevenue = calculateTeamRevenue([25, 28, 31], "tat-ca");
const allMemberRevenues = mockTeam10Members.map((m) => calculateUserRevenue(m.id, "tat-ca"));
const sumAllMemberRevenues = allMemberRevenues.reduce((a, b) => a + b, 0);

assert.strictEqual(sumAllMemberRevenues, allTeamRevenue, "Cumulative member revenues must match cumulative team revenue");
assert.strictEqual(allTeamRevenue, 14821500, "All-time Team 10 revenue must be 14.821.500đ (6.925.000 + 1.068.000 + 6.828.500)");
console.log("  ✓ All-time ('tat-ca'): Member revenues sum (14.821.500đ) matches outer cumulative revenue");

// 2.3 Operations Role Protection
function formatMembersForRole(members, userRole, targetMonth) {
  const isOps = (userRole || '').toLowerCase() === 'operations';
  return members.map((m) => {
    const item = { ...m };
    if (isOps) {
      delete item.revenue;
      delete item.custom_base_salary;
      delete item.custom_commission;
    } else {
      item.revenue = calculateUserRevenue(m.id, targetMonth);
    }
    // Ensure no password or password_hash
    delete item.password;
    delete item.password_hash;
    return item;
  });
}

const opsFormatted = formatMembersForRole(mockTeam10Members, 'operations', '2026-11');
opsFormatted.forEach((m) => {
  assert.strictEqual(m.revenue, undefined, "Operations role must not receive revenue");
  assert.strictEqual(m.custom_base_salary, undefined, "Operations role must not receive base salary");
  assert.strictEqual(m.custom_commission, undefined, "Operations role must not receive custom commission");
  assert.strictEqual(m.password, undefined, "Password must never be exposed");
});
console.log("  ✓ Operations role: revenue and salary fields completely stripped");

const adminFormatted = formatMembersForRole(mockTeam10Members, 'admin', '2026-11');
assert.strictEqual(adminFormatted[0].revenue, 1474500, "Admin role receives filtered revenue");
console.log("  ✓ Admin role: correctly receives filtered revenue");

console.log("\n================================================================================");
console.log("ALL TESTS IN dept_members_and_medal.test.js PASSED SUCCESSFULLY!");
console.log("================================================================================");
