"use strict";

/**
 * Automated Semantic Cache Calibration & Safety Test Suite (Node 18+).
 * - Evaluates 30 positive paraphrase pairs (from cache_benchmark.json)
 *   + 22 hard-negative near-duplicate pairs with different entities/roles/teams
 *   (12 original + 10 extended: origins, pax, vouchers, transport, medal, cross-team).
 * - Sweeps thresholds targeting 0 False Positives.
 * - Verifies RBAC partitioning, PII/write/personal bypass, and instant invalidation.
 *
 * Run: node backend/tests/ai_semantic_cache.test.js
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const config = require("../src/ai/config");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { classifyIntentBucket } = require("../src/ai/agent/orchestrator");
const { SemanticCache, buildPartitionKey, isCacheable } = require("../src/ai/cache/semanticCache");

const BENCH_PATH = fs.existsSync(path.resolve(__dirname, "../../eval/datasets/cache_benchmark.json"))
  ? path.resolve(__dirname, "../../eval/datasets/cache_benchmark.json")
  : path.resolve(__dirname, "../../ai-service/eval/datasets/cache_benchmark.json");
const bench = JSON.parse(fs.readFileSync(BENCH_PATH, "utf8"));

// 20 extended hard negatives (near-identical phrasing, different critical entity/role/team)
const EXTENDED_HARD_NEGATIVES = [
  { q1: "Quãng đường từ Big C Thăng Long đi Núi Hàm Lợn bao xa?", r1: "guest", q2: "Quãng đường từ Mỹ Đình đi Núi Hàm Lợn bao xa?", r2: "guest" },
  { q1: "Quãng đường từ Big C Thăng Long đi Núi Hàm Lợn bao xa?", r1: "guest", q2: "Quãng đường từ Nhà hát Lớn đi Núi Hàm Lợn bao xa?", r2: "guest" },
  { q1: "Báo giá tour Hàm Lợn cho 1 người có xe đưa đón", r1: "guest", q2: "Báo giá tour Hàm Lợn cho 2 người có xe đưa đón", r2: "guest" },
  { q1: "Báo giá tour Hàm Lợn cho 2 người có xe đưa đón áp mã TREK500K", r1: "guest", q2: "Báo giá tour Hàm Lợn cho 2 người có xe đưa đón áp mã MATXANH200K", r2: "guest" },
  { q1: "Báo giá tour Hàm Lợn cho 1 người có xe đưa đón", r1: "guest", q2: "Báo giá tour Hàm Lợn cho 1 người tự túc", r2: "guest" },
  { q1: "Báo giá tour Hàm Lợn cho 1 người có xe đưa đón kèm huy chương", r1: "guest", q2: "Báo giá tour Hàm Lợn cho 1 người có xe đưa đón không huy chương", r2: "guest" },
  { q1: "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", r1: "lead_sale", t1: 1, q2: "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", r2: "lead_sale", t2: 2 },
  { q1: "Hoa hồng của bậc Sale 4 là bao nhiêu?", r1: "nv_sale", q2: "Hoa hồng của bậc Sale 5 là bao nhiêu?", r2: "nv_sale" },
  { q1: "Báo giá tour Tà Xùa cho 2 người tự túc", r1: "guest", q2: "Báo giá tour Tà Xùa cho 4 người tự túc", r2: "guest" },
  { q1: "Lộ trình từ Đại học Quốc gia đi Lảo Thẩn bao xa?", r1: "guest", q2: "Lộ trình từ Big C Thăng Long đi Lảo Thẩn bao xa?", r2: "guest" },
  // +10 new hard negatives requested in review B)
  { q1: "Kiểm tra slot xe tour Hàm Lợn ngày 25/12", r1: "guest", q2: "Kiểm tra slot xe tour Hàm Lợn ngày 26/12", r2: "guest" },
  { q1: "Hủy tour trước 3 ngày có được hoàn tiền không?", r1: "guest", q2: "Hủy tour trước 7 ngày có được hoàn tiền không?", r2: "guest" },
  { q1: "Chính sách đặt cọc tour trekking như thế nào?", r1: "guest", q2: "Chính sách hoàn hủy tour trekking như thế nào?", r2: "guest" },
  { q1: "Lịch trình tour Lảo Thẩn gồm những gì?", r1: "guest", q2: "Lịch trình tour Tả Liên Sơn gồm những gì?", r2: "guest" },
  { q1: "Hoa hồng của bậc Sale 2 là bao nhiêu?", r1: "nv_sale", q2: "Hoa hồng của bậc Sale 3 là bao nhiêu?", r2: "nv_sale" },
  { q1: "Hoa hồng của bậc Sale Leader 2 là bao nhiêu?", r1: "lead_sale", t1: 1, q2: "Hoa hồng của bậc Sale Leader 3 là bao nhiêu?", r2: "lead_sale", t2: 1 },
  { q1: "Dự báo thời tiết Tà Xùa cuối tuần này?", r1: "guest", q2: "Dự báo thời tiết Tà Xùa tuần sau?", r2: "guest" },
  { q1: "Quy chế hoa hồng 10 bậc là gì?", r1: "founder", q2: "Quy chế hoa hồng 10 bậc là gì?", r2: "operations" },
  { q1: "Đồ dùng cần mang khi đi trekking trời mưa?", r1: "guest", q2: "Đồ dùng cần mang khi đi trekking trời mưa?", r2: "nv_hdv" },
  { q1: "Đỉnh Hàm Lợn cao bao nhiêu mét?", r1: "guest", q2: "Tour Hàm Lợn có xe giá bao nhiêu?", r2: "guest" },
];

const ALL_NEGATIVES = bench.hard_negatives.concat(EXTENDED_HARD_NEGATIVES);

function makeCtx(role, teamId) {
  const defaultTeam = role === "lead_sale" ? (teamId || 1) : (role === "nv_sale" ? 1 : (role === "lead_hdv" || role === "nv_hdv" ? 3 : null));
  return resolveUserContext({ userId: 1, role, teamId: teamId !== undefined ? teamId : defaultTeam });
}

async function evalThresholdFallback(threshold) {
  let posTotal = 0;
  let posHits = 0;
  let bypassedGroups = 0;
  for (const grp of bench.positive_groups) {
    const cache = new SemanticCache({ thresholdFallback: threshold });
    const ctx = makeCtx(grp.role);
    const intent = classifyIntentBucket(grp.seed, false);
    if (!isCacheable(ctx, intent, false)) {
      bypassedGroups += 1;
      continue; // weather & route intentionally bypass Semantic Cache (A1/A6)
    }
    await cache.put(ctx, grp.seed, intent, { answer: `seed:${grp.seed}` });
    for (const p of grp.paraphrases) {
      posTotal += 1;
      const pIntent = classifyIntentBucket(p, false);
      const res = await cache.lookup(ctx, p, pIntent, { threshold });
      if (res.hit) posHits += 1;
    }
  }

  let negFP = 0;
  const fpPairs = [];
  for (const neg of ALL_NEGATIVES) {
    const cache = new SemanticCache({ thresholdFallback: threshold });
    const ctx1 = makeCtx(neg.r1, neg.t1);
    const ctx2 = makeCtx(neg.r2, neg.t2);
    const i1 = classifyIntentBucket(neg.q1, false);
    const i2 = classifyIntentBucket(neg.q2, false);
    await cache.put(ctx1, neg.q1, i1, { answer: "q1" });
    const res = await cache.lookup(ctx2, neg.q2, i2, { threshold });
    if (res.hit) {
      negFP += 1;
      fpPairs.push({ q1: neg.q1, q2: neg.q2, sim: res.similarity });
    }
  }

  return {
    threshold,
    posHits,
    posTotal,
    hitRatePct: Number(((posHits / posTotal) * 100).toFixed(1)),
    negFP,
    negTotal: ALL_NEGATIVES.length,
    fpPairs,
  };
}

async function evalThresholdEmbedding(threshold) {
  // Deterministic synthetic unit vectors simulating Gemini embedding cosine similarity:
  // - positive paraphrases: ~0.91 - 0.96 cosine
  // - same-topic diff-entity hard negatives: ~0.88 cosine (must still be blocked by entity guard!)
  const vBase = [1, 0, 0, 0];
  const vPara = [0.93, Math.sqrt(1 - 0.93 * 0.93), 0, 0];
  const vDiffEntity = [0.89, Math.sqrt(1 - 0.89 * 0.89), 0, 0];
  const vUnrelated = [0.40, Math.sqrt(1 - 0.40 * 0.40), 0, 0];

  const cache = new SemanticCache({ thresholdEmbedding: threshold });
  const ctx = makeCtx("guest");
  await cache.put(ctx, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", "tour_availability", { answer: "4/16" }, { embedding: vBase });

  const hitPara = await cache.lookup(ctx, "Chủ nhật tuần này leo Hàm Lợn còn slot ô tô trống không?", "tour_availability", { queryEmbedding: vPara, threshold });
  const missDiffEntity = await cache.lookup(ctx, "Cuối tuần này tour Tà Xùa còn mấy chỗ xe?", "tour_availability", { queryEmbedding: vDiffEntity, threshold });
  const missUnrelated = await cache.lookup(ctx, "Chính sách hoàn hủy tour Hàm Lợn cuối tuần?", "tour_availability", { queryEmbedding: vUnrelated, threshold });

  return {
    threshold,
    paraHit: hitPara.hit,
    paraSim: hitPara.similarity,
    diffEntityFP: missDiffEntity.hit,
    unrelatedFP: missUnrelated.hit,
  };
}

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - SEMANTIC CACHE CALIBRATION & SAFETY TEST SUITE    ");
  console.log("==================================================================");

  // 1. Threshold Sweep — Fallback mode
  console.log(`\n[Calibration 1] Threshold Sweep (Fallback mode — cacheable Positives [excl. weather/route bypass], ${ALL_NEGATIVES.length} Hard Negatives):`);
  console.log("  Threshold | Positive HIT       | Hard-Neg FP (target = 0)");
  console.log("  ----------+--------------------+-------------------------");
  let configuredResult = null;
  for (const th of [0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75]) {
    const r = await evalThresholdFallback(th);
    console.log(
      `  ${th.toFixed(2)}      | ${String(r.posHits).padStart(2)}/${r.posTotal} (${String(r.hitRatePct).padStart(5)}%)     | ${r.negFP}/${r.negTotal}`
    );
    if (th === config.semanticCacheThresholdFallback) configuredResult = r;
  }
  if (!configuredResult) {
    configuredResult = await evalThresholdFallback(config.semanticCacheThresholdFallback);
  }
  assert.strictEqual(
    configuredResult.negFP,
    0,
    `PHẢI đạt 0 False Positives tại ngưỡng cấu hình (${config.semanticCacheThresholdFallback}), thực tế: ${configuredResult.negFP} ${JSON.stringify(configuredResult.fpPairs)}`
  );
  assert.ok(
    configuredResult.hitRatePct >= 75,
    `Kỳ vọng Positive HIT rate >= 75% tại ngưỡng ${config.semanticCacheThresholdFallback} (sau khi bypass weather/route), thực tế: ${configuredResult.hitRatePct}%`
  );
  console.log(`  ✓ PASS: Ngưỡng Fallback ${config.semanticCacheThresholdFallback} đạt ${configuredResult.hitRatePct}% HIT (${configuredResult.posHits}/${configuredResult.posTotal} nhóm cacheable, đã bypass weather/route), 0/${configuredResult.negTotal} False Positives`);

  // 2. Threshold Sweep — Embedding mode (simulated cosine vectors)
  console.log("\n[Calibration 2] Threshold Sweep (Embedding mode — cosine mô phỏng + Entity Guard):");
  for (const th of [0.80, 0.84, 0.86, 0.88, 0.90]) {
    const r = await evalThresholdEmbedding(th);
    console.log(`  th=${th.toFixed(2)} | paraHit=${r.paraHit} (sim=${r.paraSim}) | diffEntityFP=${r.diffEntityFP} | unrelatedFP=${r.unrelatedFP}`);
    if (th === config.semanticCacheThresholdEmbedding) {
      assert.strictEqual(r.paraHit, true);
      assert.strictEqual(r.diffEntityFP, false, "Entity guard phải chặn diff-entity dù cosine = 0.89 >= 0.86");
      assert.strictEqual(r.unrelatedFP, false);
    }
  }
  console.log(`  ✓ PASS: Ngưỡng Embedding ${config.semanticCacheThresholdEmbedding} chặn tuyệt đối khác thực thể & unrelated`);

  // 3. RBAC Partitioning, Bypass Rules & Instant Invalidation
  console.log("\n[Safety 3] Kiểm tra phân vùng RBAC, bypass PII/write/OWN & vô hiệu hóa cache:");
  {
    const guest = makeCtx("guest");
    const sale = makeCtx("nv_sale", 1);
    const lead1 = makeCtx("lead_sale", 1);
    const lead2 = makeCtx("lead_sale", 2);

    assert.notStrictEqual(buildPartitionKey(guest, "rag_static"), buildPartitionKey(sale, "rag_static"));
    assert.notStrictEqual(buildPartitionKey(lead1, "tour_availability"), buildPartitionKey(lead2, "tour_availability"));

    assert.strictEqual(isCacheable(sale, "rag_static", true), false, "hasPii=true phải bypass cache");
    assert.strictEqual(isCacheable(sale, "write_hitl", false), false, "write_hitl phải bypass cache");
    assert.strictEqual(isCacheable(sale, "security_refusal", false), false, "security_refusal phải bypass cache");
    assert.strictEqual(isCacheable(sale, "dynamic_personal", false), false, "dynamic_personal phải bypass cache");
    assert.strictEqual(isCacheable(sale, "commission_progress", false), false, "commission_progress OWN phải bypass cache");
    assert.strictEqual(isCacheable(guest, "weather", false), false, "weather phải bypass semantic cache (A1)");
    assert.strictEqual(isCacheable(guest, "route", false), false, "route phải bypass semantic cache (A6)");
    assert.strictEqual(isCacheable(guest, "rag_static", false), true);
    assert.strictEqual(isCacheable(guest, "tour_availability", false), true);

    const cache = new SemanticCache();
    await cache.put(guest, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", "tour_availability", { answer: "4/16" });
    await cache.put(guest, "Chính sách đặt cọc bao nhiêu phần trăm?", "rag_static", { answer: "50%" });
    const removed = cache.invalidate(["tour_availability"]);
    assert.strictEqual(removed, 1);
    const afterSlot = await cache.lookup(guest, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", "tour_availability");
    const afterPol = await cache.lookup(guest, "Chính sách đặt cọc bao nhiêu phần trăm?", "rag_static");
    assert.strictEqual(afterSlot.hit, false, "Cache tour_availability phải bị xóa sau khi ghi đơn");
    assert.strictEqual(afterPol.hit, true, "Cache rag_static không bị ảnh hưởng");
    console.log("  ✓ PASS: RBAC partition, PII/write/OWN bypass, và invalidation sau booking hoạt động đúng");
  }

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ: SEMANTIC CACHE ĐẠT 0 FALSE POSITIVES & PASS 100%!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
