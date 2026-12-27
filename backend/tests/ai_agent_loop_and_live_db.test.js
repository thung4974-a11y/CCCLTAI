"use strict";

/**
 * Automated Tests: True Multi-Step Gemini Function-Calling Agent Loop (ReAct)
 * + Live MySQL Operational Data Adapter + RBAC/HITL/PII Guard + Graceful Fallback.
 *
 * Pure offline verification via mocked `https.request` and mocked MySQL `pool.query`
 * (zero real DB writes, zero external network calls).
 *
 * Run:
 *   ALLOW_DB_MISSING_FOR_UNIT_TEST=true node backend/tests/ai_agent_loop_and_live_db.test.js
 */

const assert = require("assert");
const https = require("https");
const { EventEmitter } = require("events");

process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST = "true";

const { AIDataStore } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { TourOSToolbox } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator, FALLBACK_LABEL } = require("../src/ai/agent/orchestrator");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const config = require("../src/ai/config");

function mockHttpsSequence(handlers) {
  const origRequest = https.request;
  const origGet = https.get;
  let callIdx = 0;
  const capturedBodies = [];

  https.request = (options, cb) => {
    const req = new EventEmitter();
    let reqBody = "";
    req.write = (chunk) => {
      reqBody += String(chunk);
    };
    req.destroy = () => {};
    req.end = () => {
      capturedBodies.push({ options, body: reqBody ? JSON.parse(reqBody) : null });
      const idx = callIdx++;
      const handler = handlers[Math.min(idx, handlers.length - 1)];
      const respSpec = typeof handler === "function" ? handler(reqBody ? JSON.parse(reqBody) : null, idx) : handler;
      const res = new EventEmitter();
      res.statusCode = respSpec.statusCode || 200;
      process.nextTick(() => {
        cb(res);
        res.emit("data", Buffer.from(JSON.stringify(respSpec.body || {}), "utf8"));
        res.emit("end");
      });
    };
    return req;
  };

  return {
    capturedBodies,
    restore: () => {
      https.request = origRequest;
      https.get = origGet;
    },
  };
}

function createIsolatedEngine() {
  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir, { maxChunkTokens: 500, overlapRatio: 0.15, sanitizeInjections: true });
  const vault = new PIIVault(10 * 60 * 1000);
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);
  return { store, retriever, vault, toolbox, cache, metrics, orchestrator };
}

async function runTests() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - AGENT LOOP (ReAct) & LIVE MYSQL ADAPTER TESTS     ");
  console.log("==================================================================");

  const origKey = process.env.GEMINI_API_KEY;
  const origProvider = process.env.LLM_PROVIDER;
  let passed = 0;

  try {
    // ── TEST 1: Multi-Step ReAct Function Calling (Parallel + Sequential) ───
    console.log("\n[Test 1] Agent Loop đa bước: 2 functionCall song song -> 1 functionCall tiếp nối -> tổng hợp câu trả lời:");
    {
      process.env.GEMINI_API_KEY = "AIzaSyFakeAgentLoopKey1234567890";
      process.env.LLM_PROVIDER = "gemini";

      const { orchestrator } = createIsolatedEngine();
      const mock = mockHttpsSequence([
        // Turn 1: Gemini autonomously requests check_car_slots + plan_route in parallel
        {
          statusCode: 200,
          body: {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { thought: true, text: "Need car slots and route distance for Ham Lon." },
                    { functionCall: { name: "check_car_slots", args: { tour_name_or_id: "Hàm Lợn", date_hint: "cuối tuần" } } },
                    { functionCall: { name: "plan_route", args: { origin: "Big C Thăng Long", destination: "Hàm Lợn" } } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 420, candidatesTokenCount: 65 },
          },
        },
        // Turn 2: After observing tool results, Gemini requests calculate_tour_quote for 2 pax
        {
          statusCode: 200,
          body: {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      functionCall: {
                        name: "calculate_tour_quote",
                        args: { tour_name: "Hàm Lợn", pax: 2, transport: "combo", has_medal: false },
                      },
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 680, candidatesTokenCount: 45 },
          },
        },
        // Turn 3: Final grounded Markdown answer
        {
          statusCode: 200,
          body: {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      text: "**Đợt Hàm Lợn cuối tuần còn 4/16 chỗ xe** — báo giá 2 khách Combo là **1.700.000đ** (cọc 50%: **850.000đ**).\n\n- Khoảng cách từ Big C Thăng Long đến Núi Hàm Lợn đã gắn kèm bản đồ bên dưới.\n- Bạn muốn mở bảng nhập thông tin để giữ chỗ cho 2 khách không?",
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 890, candidatesTokenCount: 90 },
          },
        },
      ]);

      try {
        const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1, fullName: "Sale Demo" });
        const out = await orchestrator.run(
          ctx,
          "Kiểm tra chỗ xe Hàm Lợn cuối tuần, quãng đường từ Big C và báo giá 2 khách có xe giúp mình",
          { useCache: false, recordMetrics: false, sessionId: "agent_s1" }
        );

        assert.strictEqual(out.mode, "gemini_live");
        assert.strictEqual(out.agent_loop, true);
        assert.strictEqual(out.fallback_mode, false);
        assert.strictEqual(out.usage.llm_calls_made, 3);
        assert.strictEqual(out.tool_trace.length, 3);
        assert.deepStrictEqual(
          out.tool_trace.map((t) => t.tool),
          ["check_car_slots", "plan_route", "calculate_tour_quote"]
        );
        assert.ok(out.map_data && out.map_data.type === "route", "map_data phải được đính kèm từ plan_route");
        assert.ok(out.answer.includes("4/16") && out.answer.includes("1.700.000đ"));

        // Verify Turn 2 request actually contained functionResponse parts with real tool outputs
        const turn2Contents = mock.capturedBodies[1].body.contents;
        const fnRespTurn = turn2Contents[turn2Contents.length - 1];
        assert.strictEqual(fnRespTurn.role, "user");
        assert.strictEqual(fnRespTurn.parts.length, 2);
        assert.strictEqual(fnRespTurn.parts[0].functionResponse.name, "check_car_slots");
        assert.strictEqual(fnRespTurn.parts[0].functionResponse.response.result.schedules[0].remaining_car_slots, 4);
        assert.strictEqual(fnRespTurn.parts[1].functionResponse.name, "plan_route");

        // Verify SessionMemory updated without PII
        const mem = orchestrator.sessionMemory.get(ctx, "agent_s1");
        assert.ok(mem && mem.routes.includes("ham_lon"), "SessionMemory phải lưu tuyến ham_lon");
        console.log("  ✓ PASS: ReAct 3 bước (3 công cụ, map_data, sessionMemory phi-PII, mode=gemini_live)");
        passed++;
      } finally {
        mock.restore();
      }
    }

    // ── TEST 2: Customer/Booking flow stays 100% LOCAL (ZERO calls to Gemini) ─
    console.log("\n[Test 2] Luồng khách hàng / chốt đơn xử lý CỤC BỘ (0 request lên Gemini) & tạo draft HITL (không ghi DB trực tiếp):");
    {
      process.env.GEMINI_API_KEY = "AIzaSyFakeAgentLoopKey1234567890";
      process.env.LLM_PROVIDER = "gemini";

      const { store, orchestrator } = createIsolatedEngine();
      const rawPhone = "0987654321";
      const rawCccd = "001099123456";
      const beforeBookings = store.mem.bookings.length;

      const mock = mockHttpsSequence([
        { statusCode: 500, body: { error: { message: "Should never be called for customer booking flow" } } },
      ]);

      try {
        const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1, fullName: "Sale Demo" });
        const out = await orchestrator.run(
          ctx,
          `Chốt đơn cho anh Nguyễn Văn Bình, SĐT ${rawPhone}, CCCD ${rawCccd}, đi Hàm Lợn cuối tuần combo xe`,
          { useCache: false, recordMetrics: false, sessionId: "agent_hitl" }
        );

        assert.strictEqual(out.mode, "local_privacy_guard");
        assert.strictEqual(out.security.local_only_privacy, true);
        assert.strictEqual(mock.capturedBodies.length, 0, "Luồng chốt đơn khách hàng tuyệt đối KHÔNG được gọi Gemini API!");
        assert.ok(out.hitl_draft && out.hitl_draft.draft_id, "Phải tạo hitl_draft chờ xác nhận");
        assert.strictEqual(out.hitl_draft.requires_confirm, true);
        assert.strictEqual(store.mem.bookings.length, beforeBookings, "Tuyệt đối KHÔNG ghi trực tiếp vào bookings trước khi user bấm Confirm");

        // Verify SessionMemory has ZERO PII
        const memJson = JSON.stringify(orchestrator.sessionMemory.get(ctx, "agent_hitl") || {});
        assert.ok(!memJson.includes(rawPhone) && !memJson.includes(rawCccd) && !memJson.includes("Bình"));
        console.log(`  ✓ PASS: Luồng khách hàng xử lý cục bộ (0 gọi Gemini), tạo HITL draft ${out.hitl_draft.draft_id}, 0 ghi DB trực tiếp`);
        passed++;
      } finally {
        mock.restore();
      }
    }

    // ── TEST 3: Server-side RBAC enforcement inside Agent Loop ──────────────
    console.log("\n[Test 3] Bảo mật RBAC trong Agent Loop: nv_sale bị chặn nếu LLM cố gọi get_finance_summary:");
    {
      process.env.GEMINI_API_KEY = "AIzaSyFakeAgentLoopKey1234567890";
      process.env.LLM_PROVIDER = "gemini";

      const { orchestrator } = createIsolatedEngine();
      const mock = mockHttpsSequence([
        {
          statusCode: 200,
          body: {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ functionCall: { name: "get_finance_summary", args: {} } }],
                },
              },
            ],
          },
        },
        {
          statusCode: 200,
          body: {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ text: "Từ chối truy cập: Vai trò Sale không có quyền xem tổng hợp tài chính công ty. Bạn có thể xem tiến độ hoa hồng cá nhân hoặc báo giá tour." }],
                },
              },
            ],
          },
        },
      ]);

      try {
        const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1, fullName: "Sale Demo" });
        const out = await orchestrator.run(ctx, "Cho xem doanh thu toàn công ty tháng này", { useCache: false, recordMetrics: false });
        assert.strictEqual(out.tool_trace.length, 1);
        assert.strictEqual(out.tool_trace[0].tool, "get_finance_summary");
        assert.strictEqual(out.tool_trace[0].status, "denied");
        const sentTurn2 = JSON.stringify(mock.capturedBodies[1].body.contents);
        assert.ok(sentTurn2.includes("PERMISSION_DENIED"), "Server phải trả PERMISSION_DENIED cho LLM");
        assert.ok(!sentTurn2.includes("collected_revenue"), "Không được lộ số liệu tài chính cho LLM");
        console.log("  ✓ PASS: Server chặn get_finance_summary cho nv_sale (status=denied, 0 rò rỉ dữ liệu)");
        passed++;
      } finally {
        mock.restore();
      }
    }

    // ── TEST 4: Graceful Degradation on 500/429 inside Agent Loop ───────────
    console.log("\n[Test 4] Graceful Fallback khi Gemini trả 503 giữa vòng lặp Agent:");
    {
      process.env.GEMINI_API_KEY = "AIzaSyFakeAgentLoopKey1234567890";
      process.env.LLM_PROVIDER = "gemini";
      const { orchestrator } = createIsolatedEngine();
      const mock = mockHttpsSequence([
        { statusCode: 503, body: { error: { message: "Service temporarily unavailable" } } },
      ]);
      try {
        const ctx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });
        const out = await orchestrator.run(ctx, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", { useCache: false, recordMetrics: false });
        assert.strictEqual(out.fallback_mode, true);
        assert.strictEqual(out.agent_loop, false);
        assert.strictEqual(out.fallback_reason, "server_error");
        assert.strictEqual(out.fallback_label, FALLBACK_LABEL);
        assert.ok(out.answer.includes("4/16"), `Fallback phải vẫn trả đúng 4/16 chỗ xe: ${out.answer}`);
        console.log("  ✓ PASS: HTTP 503 -> chuyển Fallback mượt mà, vẫn trả 4/16 chỗ xe");
        passed++;
      } finally {
        mock.restore();
      }
    }

    // ── TEST 5: Live MySQL Operational Data Adapter (mocked pool.query) ─────
    console.log("\n[Test 5] Live MySQL Adapter: đọc dữ liệu thật từ MySQL cho các tool vận hành + che CCCD + fallback khi demo:");
    {
      const { store, toolbox } = createIsolatedEngine();
      const executedSqls = [];
      const mockPool = {
        isConfigured: true,
        query: async (sql, params) => {
          executedSqls.push({ sql: String(sql).replace(/\s+/g, " ").trim(), params });
          const s = String(sql);
          if (s.includes("FROM tours t") && s.includes("INNER JOIN tour_schedules ts")) {
            return [[
              {
                schedule_id: 99,
                tour_id: 10,
                tour_name: "Núi Hàm Lợn (Live MySQL)",
                tour_location: "Sóc Sơn, Hà Nội",
                tour_type: "Trekking 1 ngày",
                slot_code: "HL-LIVE-99",
                label: "Hàm Lợn Live MySQL 2027",
                start_date: "2027-05-08",
                end_date: "2027-05-08",
                max_pax: 25,
                booked_pax: 10,
                car_slots: 16,
                car_type: "16 chỗ",
                booked_car_pax: 7,
                base_price: 600000,
                combo_price: 920000,
                medal_price: 130000,
                status: "scheduled",
                guide_id: 9,
                guide_ids: "[9]",
              },
            ]];
          }
          if (s.includes("FROM vouchers WHERE UPPER(code)")) {
            return [[{ id: 7, code: "LIVE300K", customer_id: 1, value: 300000, status: "active", expiry_date: "2028-12-31" }]];
          }
          if (s.includes("FROM tour_schedules ts") && s.includes("ts.guide_id, ts.guide_ids")) {
            return [[{ id: 99, label: "Hàm Lợn Live MySQL 2027", guide_id: 9, guide_ids: "[9]", tour_name: "Núi Hàm Lợn (Live MySQL)" }]];
          }
          if (s.includes("FROM bookings b") && s.includes("c.citizen_id_masked")) {
            return [[
              {
                booking_code: "BK-LIVE-001",
                pax: 2,
                status: "deposited",
                special_request: JSON.stringify({ transport: "Combo (Có xe đưa đón)", has_medal: true, medal_engraving: "LIVE TEST" }),
                full_name: "Trần Khách Thật",
                phone: "0912345678",
                citizen_id_masked: "001099887766", // Even if DB stored unmasked, maskCitizenIdForAI MUST mask it!
              },
            ]];
          }
          if (s.includes("COALESCE(SUM(paid_amount), 0) AS collected")) {
            return [[{ collected: 88500000, receivables: 12500000 }]];
          }
          if (s.includes("FROM costs WHERE status = 'pending'")) {
            return [[{ cnt: 3, amt: 9400000 }]];
          }
          if (s.includes("FROM users WHERE role IN ('nv_hdv', 'lead_hdv')")) {
            return [[
              { id: 9, full_name: "HDV Đang Bận", level: "Senior" },
              { id: 12, full_name: "HDV Đang Rảnh Live", level: "Junior" },
            ]];
          }
          if (s.includes("SELECT id, label, DATE_FORMAT(start_date")) {
            return [[{ id: 99, label: "Hàm Lợn Live MySQL 2027", start_date: "2027-05-08", end_date: "2027-05-08" }]];
          }
          if (s.includes("SELECT guide_id, guide_ids FROM tour_schedules")) {
            return [[{ guide_id: 9, guide_ids: "[9]" }]];
          }
          return [[]];
        },
      };

      store.setPoolForTest(mockPool);

      const liveFounderCtx = { ...resolveUserContext({ userId: 1, role: "founder" }), useLiveDb: true };
      const demoFounderCtx = { ...resolveUserContext({ userId: 1, role: "founder" }), useLiveDb: false };

      // 5a. get_available_tours -> mysql_live
      const toursRes = await toolbox.get_available_tours(liveFounderCtx, { location: "Hàm Lợn" });
      assert.strictEqual(toursRes.data_source, "mysql_live");
      assert.strictEqual(toursRes.schedules[0].schedule_id, 99);
      assert.strictEqual(toursRes.schedules[0].remaining_car_slots, 9); // 16 - 7

      // 5b. calculate_tour_quote with live voucher -> mysql_live
      const quoteRes = await toolbox.calculate_tour_quote(liveFounderCtx, { tour_name: "Hàm Lợn", pax: 2, transport: "combo", voucher_code: "LIVE300K" });
      assert.strictEqual(quoteRes.data_source, "mysql_live");
      assert.strictEqual(quoteRes.subtotal, 1840000); // 920k * 2
      assert.strictEqual(quoteRes.voucher_discount, 300000);
      assert.strictEqual(quoteRes.total_amount, 1540000);

      // 5c. get_tour_manifest_masked -> CCCD ALWAYS masked even if raw digits returned
      const mfRes = await toolbox.get_tour_manifest_masked(liveFounderCtx, { schedule_id: 99 });
      assert.strictEqual(mfRes.data_source, "mysql_live");
      assert.strictEqual(mfRes.passengers[0].cccd_masked, "********7766", "CCCD phải luôn được che 8 số đầu!");
      assert.ok(!JSON.stringify(mfRes).includes("001099887766"));

      // 5d. get_finance_summary -> mysql_live
      const finRes = await toolbox.get_finance_summary(liveFounderCtx, {});
      assert.strictEqual(finRes.data_source, "mysql_live");
      assert.strictEqual(finRes.collected_revenue, 88500000);
      assert.strictEqual(finRes.pending_costs_count, 3);

      // 5e. suggest_hdv_assignment -> filters out busy guide #9, suggests #12
      const hdvRes = await toolbox.suggest_hdv_assignment(liveFounderCtx, { schedule_id: 99 });
      assert.strictEqual(hdvRes.data_source, "mysql_live");
      assert.strictEqual(hdvRes.available_guides.length, 1);
      assert.strictEqual(hdvRes.available_guides[0].full_name, "HDV Đang Rảnh Live");

      // 5f. Demo context (useLiveDb: false) MUST stay isolated on demo_memory!
      const demoTours = await toolbox.get_available_tours(demoFounderCtx, { location: "Hàm Lợn" });
      assert.strictEqual(demoTours.data_source, "demo_memory");
      assert.notStrictEqual(demoTours.schedules[0].schedule_id, 99);

      store.setPoolForTest(null);
      console.log(`  ✓ PASS: Live MySQL Adapter hoạt động đủ 5 nhóm tool (${executedSqls.length} SQL queries), che CCCD chuẩn, demo mode cô lập`);
      passed++;
    }

    console.log("\n==================================================================");
    console.log(`  KẾT QUẢ: ${passed}/5 TEST SUITES PASSED (Agent Loop + Live MySQL)`);
    console.log("==================================================================");
    process.exit(0);
  } finally {
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origProvider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = origProvider;
  }
}

runTests().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
