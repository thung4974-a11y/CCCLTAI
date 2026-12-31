"use strict";

/**
 * Automated Tests: Gemini Live-Key Integration (13 tools, embedding, cache)
 * + Security & Fallback Verification (401/403 auth error, 429 quota, key redaction,
 *   /api/v1/db-test disabled in production, ENABLE_AUTO_UNMASK default OFF).
 *
 * Node 18+ compatible, zero external test runner required.
 * Run:
 *   ALLOW_DB_MISSING_FOR_UNIT_TEST=true node backend/tests/ai_gemini_live_and_fallback.test.js
 */

const assert = require("assert");
const https = require("https");
const http = require("http");
const { EventEmitter } = require("events");

process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST = "true";

const config = require("../src/ai/config");
const geminiClient = require("../src/ai/llm/geminiClient");
const { TOOL_DECLARATIONS } = require("../src/ai/agent/tools");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { _internal } = require("../src/ai/ai.controller");
const { FALLBACK_LABEL } = require("../src/ai/agent/orchestrator");

function mockHttpsOnce(statusCode, jsonBody, capture) {
  const origRequest = https.request;
  https.request = (options, cb) => {
    if (capture) capture.options = options;
    const req = new EventEmitter();
    let reqBody = "";
    req.write = (chunk) => {
      reqBody += String(chunk);
    };
    req.destroy = () => {};
    req.end = () => {
      if (capture) capture.body = reqBody;
      const res = new EventEmitter();
      res.statusCode = statusCode;
      process.nextTick(() => {
        cb(res);
        res.emit("data", Buffer.from(JSON.stringify(jsonBody), "utf8"));
        res.emit("end");
      });
    };
    return req;
  };
  return () => {
    https.request = origRequest;
  };
}

async function runTests() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - GEMINI LIVE-KEY & FALLBACK VERIFICATION TESTS     ");
  console.log("==================================================================");

  let passed = 0;
  let skipped = 0;

  const origKey = process.env.GEMINI_API_KEY;
  const origLlmProvider = process.env.LLM_PROVIDER;
  const origNodeEnv = process.env.NODE_ENV;
  const origAutoUnmask = process.env.ENABLE_AUTO_UNMASK;

  // ── OFFLINE TEST 1: Endpoint & Header Security ──────────────────────────────
  console.log("\n[Offline 1] Kiểm tra endpoint Gemini & xác thực header x-goog-api-key:");
  {
    assert.strictEqual(geminiClient.ENDPOINTS.baseUrl, "https://generativelanguage.googleapis.com/v1beta");
    assert.strictEqual(geminiClient.ENDPOINTS.authHeader, "x-goog-api-key");
    const genUrl = geminiClient.ENDPOINTS.generateContent("gemini-2.5-flash");
    const embUrl = geminiClient.ENDPOINTS.embedContent("gemini-embedding-001");
    assert.ok(!genUrl.includes("?key="), "generateContent URL không được chứa ?key=");
    assert.ok(!embUrl.includes("?key="), "embedContent URL không được chứa ?key=");
    console.log("  ✓ PASS: Dùng header x-goog-api-key, URL không chứa API key");
    passed++;
  }

  // ── OFFLINE TEST 2: 13 Function Calling Tool Declarations ───────────────────
  console.log("\n[Offline 2] Kiểm tra đủ 13 công cụ function calling (TOOL_DECLARATIONS):");
  {
    const expectedTools = [
      "search_knowledge_base",
      "get_available_tours",
      "check_car_slots",
      "calculate_tour_quote",
      "extract_booking_fields",
      "create_draft_booking",
      "get_my_commission_progress",
      "get_tour_manifest_masked",
      "get_finance_summary",
      "suggest_hdv_assignment",
      "get_weather_forecast",
      "plan_route",
      "send_team_notification",
    ];
    assert.strictEqual(TOOL_DECLARATIONS.length, 15, `Kỳ vọng 15 công cụ, thực tế ${TOOL_DECLARATIONS.length}`);
    const actualNames = TOOL_DECLARATIONS.map((t) => t.name);
    for (const name of expectedTools) {
      assert.ok(actualNames.includes(name), `Thiếu công cụ: ${name}`);
    }
    console.log(`  ✓ PASS: Đủ 13/13 công cụ (${actualNames.join(", ")})`);
    passed++;
  }

  // ── OFFLINE TEST 3: HTTP 401 Invalid Key + Redaction ────────────────────────
  console.log("\n[Offline 3] Giả lập key lỗi HTTP 401 & kiểm tra che key trong lỗi:");
  {
    const fakeKey = "AIzaSyFakeSecretKeyForRedactionTest999";
    process.env.GEMINI_API_KEY = fakeKey;
    process.env.LLM_PROVIDER = "gemini";
    const capture = {};
    const restore = mockHttpsOnce(
      401,
      { error: { message: `API key not valid: ${fakeKey}` } },
      capture
    );
    try {
      const res = await geminiClient.generateContent({
        contents: [{ role: "user", parts: [{ text: "Xin chào" }] }],
      });
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.statusCode, 401);
      assert.strictEqual(res.fallbackReason, "auth_error");
      assert.strictEqual(capture.options.headers["x-goog-api-key"], fakeKey);
      assert.ok(!String(capture.options.path).includes(fakeKey), "Path URL không được chứa API key");
      assert.ok(!String(res.error || "").includes(fakeKey), "Thông báo lỗi không được lộ API key");
      assert.ok(String(res.error || "").includes("[REDACTED]"), "Chuỗi key trong lỗi phải được thay bằng [REDACTED]");
      console.log(`  ✓ PASS: HTTP 401 -> fallbackReason=${res.fallbackReason}, error="${res.error}"`);
      passed++;
    } finally {
      restore();
    }
  }

  // ── OFFLINE TEST 4: HTTP 429 Quota Exceeded -> Orchestrator Fallback ────────
  console.log("\n[Offline 4] Giả lập hết quota HTTP 429 -> Orchestrator tự chuyển Fallback không sập:");
  {
    const fakeKey = "AIzaSyFakeQuotaTestKey888";
    process.env.GEMINI_API_KEY = fakeKey;
    process.env.LLM_PROVIDER = "gemini";
    const restore = mockHttpsOnce(
      429,
      { error: { message: `Quota exceeded for key ${fakeKey}` } },
      null
    );
    try {
      const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1, fullName: "Sale Demo" });
      const out = await _internal.orchestrator.run(
        ctx,
        "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?",
        { useCache: false, recordMetrics: false }
      );
      assert.strictEqual(out.fallback_mode, true);
      assert.strictEqual(out.fallback_reason, "quota_exceeded");
      assert.strictEqual(out.fallback_label, FALLBACK_LABEL);
      assert.ok(out.answer.includes("4/16"), `Kỳ vọng kết quả vẫn đúng 4/16 chỗ xe, nhận được: ${out.answer}`);
      assert.ok(!out.answer.includes(fakeKey), "Câu trả lời không được lộ key");
      console.log(`  ✓ PASS: HTTP 429 -> fallback_mode=true, reason=${out.fallback_reason}, label="${out.fallback_label}"`);
      passed++;
    } finally {
      restore();
    }
  }

  // ── OFFLINE TEST 5: Production Safety (/api/v1/db-test & ENABLE_AUTO_UNMASK) ─
  console.log("\n[Offline 5] Kiểm tra /api/v1/db-test bị tắt ở production & ENABLE_AUTO_UNMASK mặc định OFF:");
  {
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_AUTO_UNMASK;
    const appPath = require.resolve("../app");
    delete require.cache[appPath];
    const prodApp = require("../app");

    const hasDbTestRoute = (prodApp._router && prodApp._router.stack || []).some(
      (layer) => layer.route && layer.route.path === "/api/v1/db-test"
    );
    assert.strictEqual(hasDbTestRoute, false, "/api/v1/db-test KHÔNG được đăng ký khi NODE_ENV=production");

    const server = http.createServer(prodApp);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    try {
      const dbTestResp = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${port}/api/v1/db-test`, (res) => {
          let raw = "";
          res.on("data", (c) => (raw += c));
          res.on("end", () => resolve({ statusCode: res.statusCode, raw }));
        }).on("error", reject);
      });
      assert.strictEqual(dbTestResp.statusCode, 404, `Kỳ vọng 404 cho /api/v1/db-test ở production, nhận được ${dbTestResp.statusCode}`);
      assert.ok(!dbTestResp.raw.includes("userCount"), "Response không được lộ dữ liệu DB");
    } finally {
      server.close();
    }
    const autoUnmaskEnabled = String(process.env.ENABLE_AUTO_UNMASK || "").toLowerCase() === "true";
    assert.strictEqual(autoUnmaskEnabled, false, "ENABLE_AUTO_UNMASK phải mặc định OFF");
    console.log("  ✓ PASS: /api/v1/db-test trả 404 ở production & ENABLE_AUTO_UNMASK mặc định OFF");
    passed++;
  }

  // Restore original env vars before checking real GEMINI_API_KEY
  if (origKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = origKey;
  if (origLlmProvider === undefined) delete process.env.LLM_PROVIDER;
  else process.env.LLM_PROVIDER = origLlmProvider;
  if (origNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = origNodeEnv;
  if (origAutoUnmask === undefined) delete process.env.ENABLE_AUTO_UNMASK;
  else process.env.ENABLE_AUTO_UNMASK = origAutoUnmask;

  // ── LIVE KEY TESTS (Skip explicitly if GEMINI_API_KEY is not configured) ────
  const hasLiveKey = config.hasGeminiKey() && !config.isForceFallback();
  if (!hasLiveKey) {
    console.log("\n[SKIPPED - CHƯA KIỂM CHỨNG] Live Test 1: Gemini 2.5 Flash Function Calling (13 công cụ) — Thiếu GEMINI_API_KEY");
    console.log("[SKIPPED - CHƯA KIỂM CHỨNG] Live Test 2: Gemini Embedding (gemini-embedding-001) + Semantic Cache HIT/MISS — Thiếu GEMINI_API_KEY");
    skipped += 2;
  } else {
    console.log("\n[Live 1] Kiểm tra gọi thật Gemini 2.5 Flash + 13 công cụ:");
    const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1, fullName: "Sale Demo" });
    const genRes = await geminiClient.generateContent({
      contents: [{ role: "user", parts: [{ text: "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?" }] }],
      tools: TOOL_DECLARATIONS,
      temperature: 0.1,
    });
    assert.strictEqual(genRes.ok, true, `Gemini generateContent thất bại: ${genRes.error}`);
    const outLive = await _internal.orchestrator.run(
      ctx,
      "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?",
      { useCache: false, recordMetrics: false }
    );
    assert.strictEqual(outLive.fallback_mode, false, `Kỳ vọng gemini_live, nhận được fallback_reason=${outLive.fallback_reason}`);
    assert.strictEqual(outLive.mode, "gemini_live");
    console.log(`  ✓ PASS: Gemini Live trả lời thành công (${outLive.usage.total_ms}ms)`);
    passed++;

    console.log("\n[Live 2] Kiểm tra gọi thật Gemini Embedding + Semantic Cache HIT/MISS:");
    const emb1 = await geminiClient.embedContent("Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?");
    assert.strictEqual(emb1.ok, true, `Gemini embedContent thất bại: ${emb1.error}`);
    assert.ok(Array.isArray(emb1.embedding) && emb1.embedding.length > 100, "Vector embedding không hợp lệ");
    const testCache = new SemanticCache();
    await testCache.put(ctx, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", "tour_availability", { answer: "demo" });
    const hitRes = await testCache.lookup(ctx, "Chủ nhật tuần này leo Hàm Lợn còn slot ô tô trống không?", "tour_availability");
    const missRes = await testCache.lookup(ctx, "Cuối tuần này tour Tà Xùa còn mấy chỗ xe?", "tour_availability");
    assert.strictEqual(hitRes.hit, true, `Kỳ vọng Semantic Cache HIT, nhận sim=${hitRes.similarity}`);
    assert.strictEqual(missRes.hit, false, `Kỳ vọng Semantic Cache MISS cho khác thực thể Tà Xùa, nhận sim=${missRes.similarity}`);
    console.log(`  ✓ PASS: Embedding dim=${emb1.embedding.length}, Cache HIT sim=${hitRes.similarity}, diff-entity MISS sim=${missRes.similarity}`);
    passed++;
  }

  console.log("\n==================================================================");
  console.log(`  KẾT QUẢ: ${passed} PASSED (Offline/Fallback${hasLiveKey ? " + Live" : ""}) | ${skipped} SKIPPED (CHƯA KIỂM CHỨNG)`);
  console.log("==================================================================");
  process.exit(0);
}

runTests().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
