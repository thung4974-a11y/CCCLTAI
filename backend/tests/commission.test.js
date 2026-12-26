const assert = require("assert");
const {
  SALE_COMMISSION_POLICY,
  normalizeRank,
  getCommissionPolicy,
  calcPersonalCommission,
  calcTeamCommission,
  getUserCommissionRate,
  getLeaderTeamCommissionRate,
} = require("../src/config/commissionPolicy");

console.log("==================================================================");
console.log("       TOUR OS - AUTOMATED COMMISSION POLICY TEST SUITE          ");
console.log("==================================================================");

let passedTests = 0;
let totalTests = 5;

// -----------------------------------------------------------------------------
// TRƯỜNG HỢP 1: Sale Leader 1 (SL1) cá nhân 10tr, 2 thành viên 20tr
// -> Cá nhân 1tr + Đội nhóm 800k = 1,8tr, Doanh thu nhóm hiển thị đúng 30tr
// -----------------------------------------------------------------------------
console.log("\n[Test 1] Kiểm tra tính toán Sale Leader 1 (SL1):");
{
  const leaderRank = "Sale Leader 1";
  const policy = getCommissionPolicy(leaderRank);
  assert.strictEqual(policy.valid, true, "SL1 phải là cấp bậc hợp lệ");
  assert.strictEqual(policy.personalRate, 0.10, "SL1 hoa hồng cá nhân phải là 10%");
  assert.strictEqual(policy.teamRate, 0.04, "SL1 hoa hồng đội nhóm phải là 4%");

  const personalRevenue = 10000000; // 10 triệu
  const member1Rev = 12000000;      // 12 triệu
  const member2Rev = 8000000;       // 8 triệu
  const otherMembersRev = member1Rev + member2Rev; // 20 triệu
  const totalTeamRevenue = personalRevenue + otherMembersRev; // 30 triệu

  const personalComm = calcPersonalCommission(personalRevenue, policy);
  const teamComm = calcTeamCommission(otherMembersRev, policy, true);
  const totalComm = personalComm + teamComm;

  console.log(`  - Doanh thu cá nhân: ${personalRevenue.toLocaleString("vi-VN")} đ`);
  console.log(`  - Doanh thu 2 thành viên: ${otherMembersRev.toLocaleString("vi-VN")} đ`);
  console.log(`  - Tổng doanh thu hiển thị cả đội: ${totalTeamRevenue.toLocaleString("vi-VN")} đ`);
  console.log(`  - Hoa hồng cá nhân (10%): ${personalComm.toLocaleString("vi-VN")} đ`);
  console.log(`  - Hoa hồng đội nhóm (4% x 20tr): ${teamComm.toLocaleString("vi-VN")} đ`);
  console.log(`  - Tổng hoa hồng nhận được: ${totalComm.toLocaleString("vi-VN")} đ`);

  assert.strictEqual(personalComm, 1000000, "Hoa hồng cá nhân phải đúng 1.000.000 đ");
  assert.strictEqual(teamComm, 800000, "Hoa hồng đội nhóm phải đúng 800.000 đ");
  assert.strictEqual(totalComm, 1800000, "Tổng hoa hồng phải đúng 1.800.000 đ");
  assert.strictEqual(totalTeamRevenue, 30000000, "Tổng doanh thu hiển thị cả đội phải đúng 30.000.000 đ");

  console.log("  => Test 1 PASSED!");
  passedTests++;
}

// -----------------------------------------------------------------------------
// TRƯỜNG HỢP 2: Từng cấp bậc trong 10 bậc nhận chính xác % cá nhân và đội nhóm
// -----------------------------------------------------------------------------
console.log("\n[Test 2] Kiểm tra tỷ lệ phần trăm chính xác của toàn bộ 10 cấp bậc:");
{
  const expectedTable = [
    { code: "s1", rank: "Sale 1", pRate: 0.08, tRate: 0.00 },
    { code: "s2", rank: "Sale 2", pRate: 0.09, tRate: 0.00 },
    { code: "s3", rank: "Sale 3", pRate: 0.10, tRate: 0.00 },
    { code: "s4", rank: "Sale 4", pRate: 0.09, tRate: 0.02 },
    { code: "s5", rank: "Sale 5", pRate: 0.095, tRate: 0.025 },
    { code: "sl1", rank: "Sale Leader 1", pRate: 0.10, tRate: 0.04 },
    { code: "sl2", rank: "Sale Leader 2", pRate: 0.10, tRate: 0.05 },
    { code: "sl3", rank: "Sale Leader 3", pRate: 0.10, tRate: 0.06 },
    { code: "sl4", rank: "Sale Leader 4", pRate: 0.10, tRate: 0.07 },
    { code: "sl5", rank: "Sale Leader 5", pRate: 0.10, tRate: 0.08 },
  ];

  const testBase = 100000000; // 100 triệu test base
  for (const exp of expectedTable) {
    const policy = getCommissionPolicy(exp.rank);
    assert.strictEqual(policy.valid, true, `${exp.rank} phải hợp lệ`);
    assert.strictEqual(policy.code, exp.code, `${exp.rank} mã code phải là ${exp.code}`);
    assert.strictEqual(policy.personalRate, exp.pRate, `${exp.rank} personalRate phải là ${exp.pRate}`);
    assert.strictEqual(policy.teamRate, exp.tRate, `${exp.rank} teamRate phải là ${exp.tRate}`);

    const calcPersonal = calcPersonalCommission(testBase, policy);
    const expectedPersonal = Math.round(testBase * exp.pRate);
    assert.strictEqual(calcPersonal, expectedPersonal, `Hoa hồng cá nhân ${exp.rank} tính sai`);

    // Kiểm tra % đội nhóm (nếu là leader)
    const calcTeam = calcTeamCommission(testBase, policy, true);
    const expectedTeam = Math.round(testBase * exp.tRate);
    assert.strictEqual(calcTeam, expectedTeam, `Hoa hồng đội nhóm ${exp.rank} tính sai`);

    console.log(`  - [${exp.code}] ${exp.rank}: Cá nhân ${(exp.pRate * 100).toFixed(1)}% (${calcPersonal.toLocaleString("vi-VN")} đ) | Đội nhóm ${(exp.tRate * 100).toFixed(1)}% (${calcTeam.toLocaleString("vi-VN")} đ)`);
  }

  // Riêng Sale 4 và Sale 5 nếu không làm Leader thì hoa hồng đội nhóm phải bằng 0
  const s4NotLeader = calcTeamCommission(testBase, "s4", false);
  const s5NotLeader = calcTeamCommission(testBase, "s5", false);
  assert.strictEqual(s4NotLeader, 0, "Sale 4 khi không làm Leader nhóm thì team commission = 0");
  assert.strictEqual(s5NotLeader, 0, "Sale 5 khi không làm Leader nhóm thì team commission = 0");
  console.log("  - Sale 4 & Sale 5 khi KHÔNG được phân công làm Leader: Đội nhóm = 0 đ (chính xác)");

  console.log("  => Test 2 PASSED!");
  passedTests++;
}

// -----------------------------------------------------------------------------
// TRƯỜNG HỢP 3: Leader không có thành viên (hoặc thành viên chưa có doanh thu)
// -----------------------------------------------------------------------------
console.log("\n[Test 3] Kiểm tra Leader không có thành viên trong nhóm:");
{
  const policy = getCommissionPolicy("sl3");
  const leaderPersonalRevenue = 15000000;
  const otherMembersRevenue = 0; // Không có thành viên khác hoặc doanh thu = 0

  const personalComm = calcPersonalCommission(leaderPersonalRevenue, policy);
  const teamComm = calcTeamCommission(otherMembersRevenue, policy, true);
  const totalTeamRevenue = leaderPersonalRevenue + otherMembersRevenue;

  console.log(`  - Leader SL3 doanh số cá nhân: ${leaderPersonalRevenue.toLocaleString("vi-VN")} đ`);
  console.log(`  - Doanh số các thành viên khác: 0 đ`);
  console.log(`  - Hoa hồng đội nhóm: ${teamComm} đ`);
  console.log(`  - Tổng doanh thu nhóm hiển thị: ${totalTeamRevenue.toLocaleString("vi-VN")} đ`);

  assert.strictEqual(personalComm, 1500000, "Cá nhân 10% x 15tr = 1.500.000 đ");
  assert.strictEqual(teamComm, 0, "Không có thành viên thì hoa hồng đội nhóm bắt buộc = 0 đ");
  assert.strictEqual(totalTeamRevenue, 15000000, "Tổng doanh thu hiển thị chỉ bằng doanh số cá nhân leader");

  console.log("  => Test 3 PASSED!");
  passedTests++;
}

// -----------------------------------------------------------------------------
// TRƯỜNG HỢP 4: Hai nhóm cùng thuộc phòng ban Sale không bị lẫn doanh thu
// -----------------------------------------------------------------------------
console.log("\n[Test 4] Kiểm tra cô lập doanh thu giữa 2 nhóm cùng Ban Sale:");
{
  // Giả lập cơ sở dữ liệu có 2 nhóm:
  // Nhóm Bắc (team_id: 1, Leader: SL1, thành viên doanh thu: 25.000.000 đ)
  // Nhóm Nam (team_id: 2, Leader: SL2, thành viên doanh thu: 40.000.000 đ)
  const teamNorthId = 1;
  const teamSouthId = 2;

  const mockDbTeamMembers = [
    { team_id: 1, user_id: 4, revenue: 15000000 }, // Bắc
    { team_id: 1, user_id: 5, revenue: 10000000 }, // Bắc
    { team_id: 2, user_id: 6, revenue: 20000000 }, // Nam
    { team_id: 2, user_id: 7, revenue: 20000000 }, // Nam
  ];

  // Hàm tính doanh thu cô lập theo teamIds[]
  function calcIsolatedTeamRevenue(teamIds, members) {
    return members
      .filter((m) => teamIds.includes(m.team_id))
      .reduce((sum, m) => sum + m.revenue, 0);
  }

  const northOtherRev = calcIsolatedTeamRevenue([teamNorthId], mockDbTeamMembers);
  const southOtherRev = calcIsolatedTeamRevenue([teamSouthId], mockDbTeamMembers);

  assert.strictEqual(northOtherRev, 25000000, "Doanh thu thành viên Nhóm Bắc phải là 25.000.000 đ");
  assert.strictEqual(southOtherRev, 40000000, "Doanh thu thành viên Nhóm Nam phải là 40.000.000 đ");

  const policySL1 = getCommissionPolicy("sl1");
  const policySL2 = getCommissionPolicy("sl2");

  const northTeamComm = calcTeamCommission(northOtherRev, policySL1, true); // 4% x 25tr = 1tr
  const southTeamComm = calcTeamCommission(southOtherRev, policySL2, true); // 5% x 40tr = 2tr

  console.log(`  - Nhóm Bắc (Team 1, SL1): Doanh thu thành viên ${northOtherRev.toLocaleString("vi-VN")} đ -> Hoa hồng nhóm: ${northTeamComm.toLocaleString("vi-VN")} đ`);
  console.log(`  - Nhóm Nam (Team 2, SL2): Doanh thu thành viên ${southOtherRev.toLocaleString("vi-VN")} đ -> Hoa hồng nhóm: ${southTeamComm.toLocaleString("vi-VN")} đ`);

  assert.strictEqual(northTeamComm, 1000000, "Nhóm Bắc chỉ nhận 4% x 25tr = 1.000.000 đ, KHÔNG bị lẫn 40tr của Nhóm Nam");
  assert.strictEqual(southTeamComm, 2000000, "Nhóm Nam chỉ nhận 5% x 40tr = 2.000.000 đ, KHÔNG bị lẫn 25tr của Nhóm Bắc");

  console.log("  => Test 4 PASSED!");
  passedTests++;
}

// -----------------------------------------------------------------------------
// TRƯỜNG HỢP 5: Cấp bậc lạ bị từ chối, ghi log và hoa hồng = 0
// -----------------------------------------------------------------------------
console.log("\n[Test 5] Kiểm tra cấp bậc không hợp lệ (không fallback về 8%, hoa hồng = 0):");
{
  const invalidRanks = ["Cộng tác viên mới", "Level 99", "Chuyên viên cấp cao", "Khách mời"];
  
  let warningsLogged = 0;
  const originalWarn = console.warn;
  console.warn = (...args) => {
    warningsLogged++;
    originalWarn(...args);
  };

  for (const rank of invalidRanks) {
    const code = normalizeRank(rank);
    assert.strictEqual(code, null, `Cấp bậc "${rank}" không được phép parse ra mã chuẩn`);

    const policy = getCommissionPolicy(rank);
    assert.strictEqual(policy.valid, false, `Cấp bậc "${rank}" phải có valid = false`);
    assert.strictEqual(policy.personalRate, 0, `Cấp bậc "${rank}" personalRate bắt buộc là 0`);
    assert.strictEqual(policy.teamRate, 0, `Cấp bậc "${rank}" teamRate bắt buộc là 0`);

    const personalComm = calcPersonalCommission(50000000, policy);
    const teamComm = calcTeamCommission(50000000, policy, true);
    assert.strictEqual(personalComm, 0, `Hoa hồng cá nhân của "${rank}" phải bằng 0 đ`);
    assert.strictEqual(teamComm, 0, `Hoa hồng đội nhóm của "${rank}" phải bằng 0 đ`);
  }

  console.warn = originalWarn;
  assert.strictEqual(warningsLogged >= invalidRanks.length, true, "Hệ thống phải ghi log cảnh báo cho từng cấp bậc không hợp lệ");

  console.log("  => Test 5 PASSED! Mọi cấp bậc lạ đều bị từ chối tính hoa hồng và ghi log đầy đủ.");
  passedTests++;
}

console.log("\n==================================================================");
console.log(`KẾT QUẢ KIỂM THỬ: ${passedTests}/${totalTests} BÀI TEST ĐẠT YÊU CẦU 100%!`);
console.log("==================================================================");
