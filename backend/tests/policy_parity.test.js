const assert = require("assert");
const fs = require("fs");
const path = require("path");

const backendPolicy = require("../src/config/commissionPolicy");
const frontendPolicyPath = path.resolve(__dirname, "../../frontend/src/constants/policy.ts");

console.log("==================================================================");
console.log("    TOUR OS - COMMISSION POLICY BACKEND <-> FRONTEND PARITY TEST   ");
console.log("==================================================================");

// 1. Read frontend file content
const frontendContent = fs.readFileSync(frontendPolicyPath, "utf8");

// 2. Test ENABLED_RANKS match
console.log("\n[Parity Test 1] Kiểm tra ENABLED_RANKS đồng bộ 100%:");
const feEnabledMatch = frontendContent.match(/export const ENABLED_RANKS = \[(.*?)\];/s);
assert(feEnabledMatch, "Không tìm thấy ENABLED_RANKS trong frontend policy.ts");
const feEnabledRanks = feEnabledMatch[1]
  .split(",")
  .map((s) => s.replace(/['"\s]/g, ""))
  .filter(Boolean);

console.log("  - Backend ENABLED_RANKS :", backendPolicy.ENABLED_RANKS);
console.log("  - Frontend ENABLED_RANKS:", feEnabledRanks);

assert.deepStrictEqual(
  backendPolicy.ENABLED_RANKS.sort(),
  feEnabledRanks.sort(),
  "ENABLED_RANKS giữa Backend và Frontend không đồng nhất!"
);
console.log("  => Parity Test 1 PASSED!");

// 3. Test 10 Ranks match exactly
console.log("\n[Parity Test 2] Kiểm tra tỷ lệ 10 cấp bậc trong Backend vs Frontend:");
const expectedRanks = [
  { code: "s1", position: "Sale 1", tier: "Cấp 1", pRate: 0.08, tRate: 0.00, isLeader: false },
  { code: "s2", position: "Sale 2", tier: "Cấp 1", pRate: 0.09, tRate: 0.00, isLeader: false },
  { code: "s3", position: "Sale 3", tier: "Cấp 1", pRate: 0.10, tRate: 0.00, isLeader: false },
  { code: "s4", position: "Sale 4", tier: "Cấp 1", pRate: 0.09, tRate: 0.02, isLeader: false },
  { code: "s5", position: "Sale 5", tier: "Cấp 1", pRate: 0.095, tRate: 0.025, isLeader: false },
  { code: "sl1", position: "Sale Leader 1", tier: "Cấp 2", pRate: 0.10, tRate: 0.04, isLeader: true },
  { code: "sl2", position: "Sale Leader 2", tier: "Cấp 2", pRate: 0.10, tRate: 0.05, isLeader: true },
  { code: "sl3", position: "Sale Leader 3", tier: "Cấp 2", pRate: 0.10, tRate: 0.06, isLeader: true },
  { code: "sl4", position: "Sale Leader 4", tier: "Cấp 2", pRate: 0.10, tRate: 0.07, isLeader: true },
  { code: "sl5", position: "Sale Leader 5", tier: "Cấp 2", pRate: 0.10, tRate: 0.08, isLeader: true },
];

for (const exp of expectedRanks) {
  // Check backend
  const beRank = backendPolicy.SALE_COMMISSION_POLICY.find((r) => r.code === exp.code);
  assert(beRank, `Backend thiếu rank ${exp.code}`);
  assert.strictEqual(beRank.position, exp.position, `Backend position sai ở ${exp.code}`);
  assert.strictEqual(beRank.tier, exp.tier, `Backend tier sai ở ${exp.code}`);
  assert.strictEqual(beRank.personalRate, exp.pRate, `Backend personalRate sai ở ${exp.code}`);
  assert.strictEqual(beRank.teamRate, exp.tRate, `Backend teamRate sai ở ${exp.code}`);
  assert.strictEqual(beRank.isLeader, exp.isLeader, `Backend isLeader sai ở ${exp.code}`);

  // Check frontend policy.ts using regex verification for the code block
  const feBlockRegex = new RegExp(`code:\\s*['"]${exp.code}['"][\\s\\S]*?position:\\s*['"]${exp.position}['"][\\s\\S]*?tier:\\s*['"]${exp.tier}['"][\\s\\S]*?personalRate:\\s*${exp.pRate}[\\s\\S]*?teamRate:\\s*${exp.tRate}[\\s\\S]*?isLeader:\\s*${exp.isLeader}`);
  assert(feBlockRegex.test(frontendContent), `Frontend policy.ts định nghĩa sai hoặc thiếu cấu hình cho rank ${exp.code}`);

  console.log(`  - [${exp.code}] ${exp.position}: Cá nhân ${(exp.pRate * 100).toFixed(1)}% | Đội nhóm ${(exp.tRate * 100).toFixed(1)}% | Tier: ${exp.tier} | isLeader: ${exp.isLeader} -> KHỚP 100%`);
}
console.log("  => Parity Test 2 PASSED!");

// 4. Test prohibited keywords (No "Giám đốc kinh doanh vùng/toàn quốc")
console.log("\n[Parity Test 3] Kiểm tra không chứa chức danh ngoài quy chế cho sl4/sl5:");
const forbiddenKeywords = ["Giám đốc kinh doanh vùng", "Giám đốc kinh doanh toàn quốc", "giám đốc kinh doanh"];
for (const kw of forbiddenKeywords) {
  const beHasKw = JSON.stringify(backendPolicy.SALE_COMMISSION_POLICY).toLowerCase().includes(kw.toLowerCase());
  const feHasKw = frontendContent.toLowerCase().includes(kw.toLowerCase());
  assert(!beHasKw, `Backend chứa từ khóa không được phép: ${kw}`);
  assert(!feHasKw, `Frontend policy.ts chứa từ khóa không được phép: ${kw}`);
}
console.log("  - Cả backend và frontend đều dùng chuẩn tên 'Sale Leader 4' và 'Sale Leader 5'.");
console.log("  => Parity Test 3 PASSED!");

console.log("\n==================================================================");
console.log("KẾT QUẢ: TẤT CẢ CÁC BÀI TEST ĐỒNG BỘ BACKEND & FRONTEND ĐỀU ĐẠT 100%!");
console.log("==================================================================");
