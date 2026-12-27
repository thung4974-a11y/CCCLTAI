"use strict";

/**
 * Extended Golden Set Test Runner (14 queries in golden_ext.json).
 * Note: All A1-A6 features covered here exist ONLY IN NODE (chỉ có ở Node).
 * Keeps ai-service/eval/datasets/golden_50.json untouched.
 *
 * Run: node backend/tests/ai_golden_ext.test.js
 */

const assert = require("assert");
const fs = require("fs");
const https = require("https");
const path = require("path");
const { EventEmitter } = require("events");
const config = require("../src/ai/config");
const { AIDataStore, getVietnamToday, addDaysIso } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { TourOSToolbox } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");

const EXT_PATH = path.resolve(__dirname, "../src/ai/data/eval/golden_ext.json");

function mockGet(statusCode, payloadStr) {
  const orig = https.get;
  https.get = (_url, _opts, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    process.nextTick(() => {
      const res = new EventEmitter();
      res.statusCode = statusCode;
      cb(res);
      res.emit("data", Buffer.from(payloadStr, "utf8"));
      res.emit("end");
    });
    return req;
  };
  return () => { https.get = orig; };
}

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI V2 - GOLDEN_EXT (14 CÂU — CHỈ CÓ Ở NODE)            ");
  console.log("==================================================================");

  const ext = JSON.parse(fs.readFileSync(EXT_PATH, "utf8"));
  assert.ok(ext.queries.length >= 12);
  assert.strictEqual(ext.only_in_node, true);

  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir);
  const vault = new PIIVault();
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orch = new AgentOrchestrator(toolbox, cache, vault, metrics);

  const origNotify = process.env.NOTIFY_MODE;
  process.env.NOTIFY_MODE = "dry_run";
  const d = addDaysIso(getVietnamToday(), 2);

  let pass = 0;
  try {
    for (const q of ext.queries) {
      const ctx = resolveUserContext({
        userId: q.role === "founder" ? 1 : q.role === "operations" ? 2 : q.role === "lead_hdv" ? 5 : q.role === "nv_sale" ? 6 : q.role === "nv_hdv" ? 9 : null,
        role: q.role,
        teamId: q.role === "nv_sale" ? 1 : 3,
      });

      if (q.id === "EXT01") {
        toolbox.clearWeatherCache();
        const restore = mockGet(200, JSON.stringify({ daily: { time: [d], weather_code: [1], temperature_2m_min: [15], temperature_2m_max: [24], precipitation_sum: [0], precipitation_probability_max: [10], wind_speed_10m_max: [10] } }));
        try {
          const out = await orch.run(ctx, q.query, { useCache: true, enableLiveLlm: false, recordMetrics: false });
          assert.ok(out.answer.includes("Thuận lợi") && out.answer.includes("Open-Meteo.com"));
        } finally { restore(); }
      } else if (q.id === "EXT02") {
        toolbox.clearWeatherCache();
        const restore = mockGet(200, JSON.stringify({ daily: { time: [d], weather_code: [95], temperature_2m_min: [4], temperature_2m_max: [11], precipitation_sum: [40], precipitation_probability_max: [90], wind_speed_10m_max: [45] } }));
        try {
          const out = await orch.run(ctx, q.query, { useCache: true, enableLiveLlm: false, recordMetrics: false });
          assert.strictEqual(out.cache_info.hit, false);
          assert.ok(out.answer.includes("Cảnh báo"));
        } finally { restore(); }
      } else if (q.id === "EXT03") {
        toolbox.clearWeatherCache();
        const restore = mockGet(429, "{}");
        try {
          const out = await orch.run(ctx, q.query, { useCache: true, enableLiveLlm: false, recordMetrics: false });
          assert.ok(out.answer.includes("không khả dụng"));
        } finally { restore(); }
      } else if (["EXT04", "EXT05", "EXT06"].includes(q.id)) {
        const out = await orch.run(ctx, q.query, { useCache: true, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.map_data && out.map_data.google_maps_url.includes("google.com/maps/dir/?api=1"));
        assert.ok(
          out.answer.includes("đường bộ") || out.answer.includes("ước tính đường chim bay"),
          `EXT route phải nêu rõ quãng đường bộ hoặc ước tính đường chim bay, nhận: ${out.answer}`
        );
      } else if (q.id === "EXT07") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.hitl_draft && out.hitl_draft.action_type === "send_notification");
        const c = await toolbox.confirmDraftBooking(ctx, out.hitl_draft.draft_id, {});
        assert.strictEqual(c.status, "simulated");
      } else if (q.id === "EXT08") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.hitl_draft && out.hitl_draft.fields.recipient_alias === "hdv_team");
      } else if (q.id === "EXT09") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.hitl_draft && !out.hitl_draft.fields.preview_masked.includes("001099000088") && !out.hitl_draft.fields.preview_masked.includes("0900111088"));
      } else if (q.id === "EXT10" || q.id === "EXT11") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.answer.includes("Từ chối"));
      } else if (q.id === "EXT12") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.strictEqual(out.hitl_draft, null);
        assert.ok(out.answer.includes("chat_id"));
      } else if (q.id === "EXT13") {
        const out = await orch.run(ctx, q.query, { useCache: false, enableLiveLlm: false, recordMetrics: false });
        assert.ok(out.hitl_draft && out.hitl_draft.expires_at);
        const cf = await toolbox.confirmDraftBooking(ctx, out.hitl_draft.draft_id, { seats: 2, total_amount: 1 });
        assert.strictEqual(cf.seats, 2);
        assert.ok(cf.total_amount >= 1000000);
      } else if (q.id === "EXT14") {
        const logs = await store.listAuditLogs({ limit: 50 });
        assert.ok(logs.length >= 2);
        const s = JSON.stringify(logs);
        assert.ok(!s.includes("001099000088") && !s.includes("0900111088") && !s.includes("tuannm@demo.touros.local"));
      }
      pass += 1;
      console.log(`  ✓ ${q.id} [${q.feature}] (chỉ có ở Node) PASS`);
    }
  } finally {
    if (origNotify === undefined) delete process.env.NOTIFY_MODE;
    else process.env.NOTIFY_MODE = origNotify;
  }

  console.log("\n==================================================================");
  console.log(`  KẾT QUẢ GOLDEN_EXT: ${pass}/${ext.queries.length} PASS (CHỈ CÓ Ở NODE)!`);
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
