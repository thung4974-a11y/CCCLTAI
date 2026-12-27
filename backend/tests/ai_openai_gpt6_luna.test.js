"use strict";

/**
 * Automated verification for OpenAI `gpt-6-luna` integration (Responses API `/v1/responses` + `/v1/embeddings`).
 * Offline-safe (mocks Node `https.request`, zero external network traffic):
 * 1. Verifies `/v1/responses` endpoint, `Authorization: Bearer` header (never in URL), `store: false`,
 *    default model `gpt-6-luna`, `reasoning.effort` without `temperature`, lowercase JSON Schema tool defs.
 * 2. Verifies multi-step ReAct loop with parallel `function_call` -> `function_call_output` (matching `call_id`),
 *    and exact `$0.10 / $0.01 / $0.50` per 1M token pricing calculation.
 * 3. Verifies HTTP 401 & 429 error classification, `sk-proj-...` key redaction, and clean Fallback degradation.
 * 4. Verifies fail-closed local-privacy & PII guard blocks BOTH `/v1/responses` AND `/v1/embeddings` (0 HTTP calls).
 * 5. Verifies RBAC enforcement (`nv_sale` denied `get_finance_summary`) & guest voucher block inside OpenAI loop.
 * 6. Verifies switching providers purely via env (`openai` <-> `gemini` <-> `mock`).
 */

const assert = require("assert");
const https = require("https");
const { EventEmitter } = require("events");

const config = require("../src/ai/config");
const openaiClient = require("../src/ai/llm/openaiClient");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { AIDataStore } = require("../src/ai/db/aiDataStore");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { TourOSToolbox } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger, estimateCostUsd } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");
const { resolveUserContext } = require("../src/ai/agent/rbac");

function createFakeHttpsMock(handler) {
  const original = https.request;
  const calls = [];
  https.request = (opts, cb) => {
    const req = new EventEmitter();
    let bodyStr = "";
    req.write = (chunk) => { bodyStr += String(chunk); };
    req.destroy = () => {};
    req.end = () => {
      let parsedBody = null;
      try { parsedBody = JSON.parse(bodyStr); } catch (_) {}
      const callInfo = {
        hostname: opts.hostname,
        path: opts.path,
        method: opts.method,
        headers: opts.headers,
        body: parsedBody,
      };
      calls.push(callInfo);
      const reply = handler(callInfo, calls.length);
      const res = new EventEmitter();
      res.statusCode = reply.statusCode || 200;
      process.nextTick(() => {
        cb(res);
        res.emit("data", Buffer.from(JSON.stringify(reply.json || {}), "utf8"));
        res.emit("end");
      });
    };
    return req;
  };
  return {
    calls,
    restore: () => { https.request = original; },
  };
}

function makeTestEngine() {
  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir);
  const vault = new PIIVault();
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);
  return { store, retriever, vault, toolbox, cache, metrics, orchestrator };
}

async function run() {
  const savedEnv = {
    LLM_PROVIDER: process.env.LLM_PROVIDER,
    LLM_MODEL: process.env.LLM_MODEL,
    EMBEDDING_MODEL: process.env.EMBEDDING_MODEL,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_REASONING_EFFORT: process.env.OPENAI_REASONING_EFFORT,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  };

  try {
    // --- TEST 1: Default config, Responses API contract, tool schema conversion, pricing ---
    process.env.LLM_PROVIDER = "openai";
    delete process.env.LLM_MODEL;
    delete process.env.EMBEDDING_MODEL;
    process.env.OPENAI_API_KEY = "sk-proj-fakekey1234567890abcdefghijklmnop";
    process.env.OPENAI_REASONING_EFFORT = "low";

    assert.strictEqual(config.getLlmProvider(), "openai");
    assert.strictEqual(config.getActiveLlmModel(), "gpt-6-luna", "Default OpenAI model MUST be gpt-6-luna");
    assert.strictEqual(config.getActiveEmbeddingModel(), "text-embedding-3-small");
    assert.strictEqual(config.hasLiveLlmKey(), true);

    const rates = config.getTokenRatesUsd();
    assert.strictEqual(rates.input, 0.10);
    assert.strictEqual(rates.cachedInput, 0.01);
    assert.strictEqual(rates.output, 0.50);

    // Pricing check: 1000 total input (400 cached -> 600 uncached @ $0.10 + 400 cached @ $0.01) + 500 output @ $0.50
    // = (600*0.10 + 400*0.01 + 500*0.50) / 1,000,000 = (60 + 4 + 250) / 1,000,000 = 0.000314
    const cost = estimateCostUsd(1000, 500, 400);
    assert.strictEqual(cost, 0.000314, `Expected exact gpt-6-luna cost 0.000314, got ${cost}`);

    const sampleTools = openaiClient.toOpenAiResponsesTools([
      {
        name: "calculate_tour_quote",
        description: "Tính giá tour",
        parameters: {
          type: "OBJECT",
          properties: {
            location_name: { type: "STRING" },
            pax: { type: "INTEGER" },
            options: { type: "ARRAY", items: { type: "STRING" } },
          },
          required: ["location_name"],
        },
      },
    ]);
    assert.strictEqual(sampleTools[0].type, "function");
    assert.strictEqual(sampleTools[0].parameters.type, "object");
    assert.strictEqual(sampleTools[0].parameters.properties.location_name.type, "string");
    assert.strictEqual(sampleTools[0].parameters.properties.pax.type, "integer");
    assert.strictEqual(sampleTools[0].parameters.properties.options.items.type, "string");
    console.log("PASS 1: gpt-6-luna default model, Responses tool schema, and $0.10/$0.01/$0.50 pricing verified");

    // --- TEST 2: Multi-step OpenAI Responses ReAct Loop (parallel tool calls -> follow-up tool -> final text) ---
    const engine = makeTestEngine();
    const guestCtx = resolveUserContext({ role: "guest" });
    let turn = 0;
    const mock2 = createFakeHttpsMock((call) => {
      if (call.path.endsWith("/embeddings")) {
        return { statusCode: 200, json: { data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] } };
      }
      turn++;
      if (turn === 1) {
        return {
          statusCode: 200,
          json: {
            id: "resp_1",
            output: [
              {
                type: "function_call",
                id: "fc_1",
                call_id: "call_slots_1",
                name: "check_car_slots",
                arguments: JSON.stringify({ tour_name_or_id: "Tà Xùa" }),
              },
              {
                type: "function_call",
                id: "fc_2",
                call_id: "call_route_2",
                name: "plan_route",
                arguments: JSON.stringify({ origin: "Big C Thăng Long", destination: "Tà Xùa" }),
              },
            ],
            usage: {
              input_tokens: 1200,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens: 80,
              output_tokens_details: { reasoning_tokens: 20 },
            },
          },
        };
      }
      if (turn === 2) {
        return {
          statusCode: 200,
          json: {
            id: "resp_2",
            output: [
              {
                type: "function_call",
                id: "fc_3",
                call_id: "call_quote_3",
                name: "calculate_tour_quote",
                arguments: JSON.stringify({ tour_name: "Tà Xùa", pax: 2, transport: "combo", has_medal: false }),
              },
            ],
            usage: {
              input_tokens: 1800,
              input_tokens_details: { cached_tokens: 1000 },
              output_tokens: 60,
              output_tokens_details: { reasoning_tokens: 15 },
            },
          },
        };
      }
      return {
        statusCode: 200,
        json: {
          id: "resp_3",
          output_text: "**Tà Xùa cuối tuần** còn chỗ xe và quãng đường từ Big C Thăng Long đã sẵn sàng cho 2 người (Combo có xe).",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: "**Tà Xùa cuối tuần** còn chỗ xe và quãng đường từ Big C Thăng Long đã sẵn sàng cho 2 người (Combo có xe)." }],
            },
          ],
          usage: {
            input_tokens: 2000,
            input_tokens_details: { cached_tokens: 1500 },
            output_tokens: 120,
            output_tokens_details: { reasoning_tokens: 25 },
          },
        },
      };
    });

    try {
      const res = await engine.orchestrator.run(
        guestCtx,
        "Tà Xùa đi từ Big C Thăng Long bao xa, còn chỗ xe không và tính giá 2 người có xe?",
        { sessionId: "oa_t2", useCache: false }
      );
      assert.strictEqual(res.mode, "openai_live");
      assert.strictEqual(res.agent_loop, true);
      assert.strictEqual(res.fallback_mode, false);
      assert.strictEqual(res.provider, "openai");
      assert.strictEqual(res.model, "gpt-6-luna");
      assert.strictEqual(res.usage.llm_calls_made, 3);
      assert.strictEqual(res.usage.tokens_in, 5000);
      assert.strictEqual(res.usage.cached_tokens_in, 2500);
      assert.strictEqual(res.usage.tokens_out, 260);
      assert.strictEqual(res.usage.reasoning_tokens, 60);
      assert.strictEqual(res.usage.estimated_cost_usd, estimateCostUsd(5000, 260, 2500));
      assert.ok(res.map_data && res.map_data.type === "route", "map_data should be populated from plan_route");
      assert.deepStrictEqual(
        res.tool_trace.map((t) => t.tool),
        ["check_car_slots", "plan_route", "calculate_tour_quote"]
      );

      // Verify wire protocol on /v1/responses calls
      const respCalls = mock2.calls.filter((c) => c.path.endsWith("/responses"));
      assert.strictEqual(respCalls.length, 3);
      for (const c of respCalls) {
        assert.strictEqual(c.hostname, "api.openai.com");
        assert.strictEqual(c.path, "/v1/responses");
        assert.ok(!c.path.includes("sk-"), "API key MUST NEVER appear in URL path");
        assert.strictEqual(c.headers.Authorization, `Bearer ${process.env.OPENAI_API_KEY}`);
        assert.strictEqual(c.body.model, "gpt-6-luna");
        assert.strictEqual(c.body.store, false);
        assert.deepStrictEqual(c.body.reasoning, { effort: "low" });
        assert.strictEqual(c.body.temperature, undefined, "temperature MUST be omitted when reasoning.effort != none");
      }
      // Verify Turn 2 sent matching function_call_output items for both parallel calls
      const turn2Outputs = respCalls[1].body.input.filter((it) => it.type === "function_call_output");
      assert.deepStrictEqual(turn2Outputs.map((x) => x.call_id), ["call_slots_1", "call_route_2"]);
      console.log("PASS 2: Multi-step OpenAI Responses ReAct loop (parallel tool calls + call_id + cost) verified");
    } finally {
      mock2.restore();
    }

    // --- TEST 3: Error handling (401 auth_error + 429 quota_exceeded) -> redact sk- key & fallback ---
    const mockErr = createFakeHttpsMock(() => ({
      statusCode: 401,
      json: { error: { message: "Incorrect API key provided: sk-proj-fakekey1234567890abcdefghijklmnop." } },
    }));
    try {
      const directErr = await openaiClient.createResponse({ instructions: "test", input: [{ role: "user", content: "hi" }] });
      assert.strictEqual(directErr.ok, false);
      assert.strictEqual(directErr.fallbackReason, "auth_error");
      assert.ok(!directErr.error.includes("sk-proj-"), "Error message MUST redact sk-proj key");
      assert.ok(directErr.error.includes("[REDACTED]"));

      const fbRes = await engine.orchestrator.run(guestCtx, "Chính sách đặt cọc tour là bao nhiêu phần trăm?", {
        sessionId: "oa_t3_401",
        useCache: false,
      });
      assert.strictEqual(fbRes.fallback_mode, true);
      assert.strictEqual(fbRes.fallback_reason, "auth_error");
      assert.strictEqual(fbRes.mode, "fallback_no_key");
      assert.ok(fbRes.answer.includes("50%"), "Fallback RAG must still answer accurately on 401");
    } finally {
      mockErr.restore();
    }

    const mock429 = createFakeHttpsMock(() => ({
      statusCode: 429,
      json: { error: { message: "Rate limit reached for gpt-6-luna" } },
    }));
    try {
      const fb429 = await engine.orchestrator.run(guestCtx, "Chính sách đặt cọc tour là bao nhiêu phần trăm?", {
        sessionId: "oa_t3_429",
        useCache: false,
      });
      assert.strictEqual(fb429.fallback_mode, true);
      assert.strictEqual(fb429.fallback_reason, "quota_exceeded");
      console.log("PASS 3: HTTP 401/429 handling, sk-... secret redaction, and Fallback degradation verified");
    } finally {
      mock429.restore();
    }

    // --- TEST 4: Fail-closed PII & local-only privacy guard (0 HTTP calls to /responses AND /embeddings!) ---
    const mockPrivacy = createFakeHttpsMock((call) => {
      if (call.path.endsWith("/embeddings")) {
        return { statusCode: 200, json: { data: [{ index: 0, embedding: [0.25, 0.5, 0.75] }] } };
      }
      return { statusCode: 200, json: { output_text: "should never be called for PII" } };
    });
    try {
      const saleCtx = resolveUserContext({ userId: 2, role: "nv_sale", teamId: 1 });
      // 4a. Full orchestrator with cache ENABLED -> customer booking message MUST make 0 calls to OpenAI!
      const piiChat = await engine.orchestrator.run(
        saleCtx,
        "Chốt đơn Hàm Lợn cuối tuần cho anh Nguyễn Văn Bình 0912345678 CCCD 001095012345",
        { sessionId: "oa_t4_pii", useCache: true }
      );
      assert.strictEqual(piiChat.mode, "local_privacy_guard");
      assert.strictEqual(piiChat.security.local_only_privacy, true);
      assert.ok(piiChat.hitl_draft && piiChat.hitl_draft.draft_id, "HITL draft must still be created locally");
      assert.strictEqual(mockPrivacy.calls.length, 0, "Customer/PII query MUST trigger 0 OpenAI HTTP calls (chat + embeddings)");

      // 4b. Uncertain person name query -> 0 OpenAI HTTP calls!
      const nameChat = await engine.orchestrator.run(
        saleCtx,
        "Hỏi giúp chị Trần Thị Lan xem đi Tà Xùa có phù hợp không",
        { sessionId: "oa_t4_name", useCache: true }
      );
      assert.strictEqual(nameChat.mode, "local_privacy_guard");
      assert.strictEqual(mockPrivacy.calls.length, 0, "Uncertain person name MUST trigger 0 OpenAI HTTP calls");

      // 4c. Direct openaiClient.embedContent with PII/customer name -> blocked locally with 0 HTTP calls!
      const blockedEmb = await openaiClient.embedContent("Chốt đơn cho anh Nguyễn Văn Bình 0912345678");
      assert.strictEqual(blockedEmb.ok, false);
      assert.strictEqual(blockedEmb.fallbackReason, "local_privacy_blocked");
      assert.strictEqual(mockPrivacy.calls.length, 0, "openaiClient.embedContent MUST block customer/PII locally");

      // 4d. Non-PII static policy query -> allowed to call /v1/embeddings
      const okEmb = await openaiClient.embedContent("Quy định đặt cọc 50% trước khởi hành");
      assert.strictEqual(okEmb.ok, true);
      assert.strictEqual(okEmb.model, "text-embedding-3-small");
      assert.strictEqual(mockPrivacy.calls.length, 1);
      assert.strictEqual(mockPrivacy.calls[0].path, "/v1/embeddings");
      console.log("PASS 4: Fail-closed local-privacy guard blocks BOTH /v1/responses and /v1/embeddings (0 leaks)");
    } finally {
      mockPrivacy.restore();
    }

    // --- TEST 5: RBAC + Guest Voucher Block inside OpenAI Responses Loop ---
    const saleCtx2 = resolveUserContext({ userId: 2, role: "nv_sale", teamId: 1 });
    let rbacStep = 0;
    const mockRbac = createFakeHttpsMock(() => {
      rbacStep++;
      if (rbacStep === 1) {
        return {
          statusCode: 200,
          json: {
            output: [{
              type: "function_call",
              call_id: "call_fin_denied",
              name: "get_finance_summary",
              arguments: "{}",
            }],
            usage: { input_tokens: 300, output_tokens: 30 },
          },
        };
      }
      return {
        statusCode: 200,
        json: {
          output_text: "Vai trò Sale không có quyền xem doanh thu toàn công ty.",
          usage: { input_tokens: 400, output_tokens: 40 },
        },
      };
    });
    try {
      const rbacRes = await engine.orchestrator.run(saleCtx2, "Cho tôi xem doanh thu toàn công ty tháng này", {
        sessionId: "oa_t5_rbac",
        useCache: false,
      });
      assert.strictEqual(rbacRes.mode, "openai_live");
      assert.strictEqual(rbacRes.tool_trace[0].tool, "get_finance_summary");
      assert.strictEqual(rbacRes.tool_trace[0].status, "denied");
    } finally {
      mockRbac.restore();
    }

    // Guest voucher block inside OpenAI loop
    let vStep = 0;
    let observedVoucherToolOutput = null;
    const mockGuestV = createFakeHttpsMock((call) => {
      vStep++;
      if (vStep === 1) {
        return {
          statusCode: 200,
          json: {
            output: [{
              type: "function_call",
              call_id: "call_guest_v",
              name: "calculate_tour_quote",
              arguments: JSON.stringify({ tour_name: "Tà Xùa", pax: 1, voucher_code: "TREK500K" }),
            }],
            usage: { input_tokens: 300, output_tokens: 30 },
          },
        };
      }
      const outItem = (call.body.input || []).find((x) => x.type === "function_call_output");
      observedVoucherToolOutput = outItem ? JSON.parse(outItem.output) : null;
      return {
        statusCode: 200,
        json: {
          output_text: "Giá tour Tà Xùa cho 1 khách là 2.300.000đ. Khách vãng lai chưa thể kiểm tra hoặc áp mã voucher tự động.",
          usage: { input_tokens: 450, output_tokens: 50 },
        },
      };
    });
    try {
      const gRes = await engine.orchestrator.run(guestCtx, "Báo giá Tà Xùa 1 người và kiểm tra mã TREK500K", {
        sessionId: "oa_t5_voucher",
        useCache: false,
      });
      assert.strictEqual(gRes.mode, "openai_live");
      assert.ok(observedVoucherToolOutput, "Must capture tool output sent back to OpenAI");
      assert.strictEqual(observedVoucherToolOutput.voucher_blocked_for_guest, true);
      assert.strictEqual(observedVoucherToolOutput.voucher_discount, 0);
      console.log("PASS 5: RBAC denial & guest voucher block verified inside OpenAI Responses loop");
    } finally {
      mockGuestV.restore();
    }

    // --- TEST 6: Switching providers purely via .env (openai <-> gemini <-> mock) ---
    process.env.LLM_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "AIzaSyFakeGeminiKeyForSwitchTest12345";
    delete process.env.LLM_MODEL;
    delete process.env.EMBEDDING_MODEL;
    assert.strictEqual(config.getLlmProvider(), "gemini");
    assert.strictEqual(config.getActiveLlmModel(), "gemini-2.5-flash");
    assert.strictEqual(config.getActiveEmbeddingModel(), "gemini-embedding-001");
    assert.strictEqual(config.hasLiveLlmKey(), true);

    process.env.LLM_PROVIDER = "mock";
    assert.strictEqual(config.getLlmProvider(), "mock");
    assert.strictEqual(config.isForceFallback(), true);
    assert.strictEqual(config.hasLiveLlmKey(), false);
    console.log("PASS 6: Switching LLM_PROVIDER (openai <-> gemini <-> mock) via env verified");

    // --- TEST 7: Verify all 4 regression fixes (G06 filter fallback, G03 HDV restore w/o leak, A14 intent guard, A08 safety gear merge) ---
    process.env.LLM_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-proj-fakekey1234567890abcdefghijklmnop";
    delete process.env.LLM_MODEL;

    // 7A (G06): get_available_tours with empty month filter returns filter_matched_empty + nearest_open_schedules
    const emptyMonthRes = await engine.toolbox.get_available_tours(guestCtx, { location: "Núi Hàm Lợn", month: "2099-12" });
    assert.strictEqual(emptyMonthRes.count, 0);
    assert.strictEqual(emptyMonthRes.filter_matched_empty, true);
    assert.ok(emptyMonthRes.other_open_schedules_count > 0, "Must reveal open schedules in other months");
    assert.ok(Array.isArray(emptyMonthRes.nearest_open_schedules) && emptyMonthRes.nearest_open_schedules.length > 0);

    // 7B (A08): search_knowledge_base with category="route" for mandatory gear auto-merges POL-SAFETY-GEAR
    const gearKbRes = await engine.toolbox.search_knowledge_base(guestCtx, {
      query: "leo Bạch Mộc cần chuẩn bị đồ đạc gì bắt buộc",
      category: "route",
      top_k: 5,
    });
    assert.strictEqual(gearKbRes.included_general_safety_policy, true);
    assert.ok(gearKbRes.results.some((r) => r.doc_id === "POL-SAFETY-GEAR"), "Must include POL-SAFETY-GEAR");

    // 7C (G03): suggest_hdv_assignment sends ONLY <NAME_k> to OpenAI, restores real HDV names locally for founder
    const founderCtx = resolveUserContext({ userId: 1, role: "founder" });
    const rawGuides = await engine.toolbox.suggest_hdv_assignment(founderCtx, { schedule_id: 8 });
    assert.ok(rawGuides.available_guides.length > 0);
    const firstGuideRealName = rawGuides.available_guides[0].full_name;
    let g3Turn = 0;
    let g3OutboundPayload = "";
    const mockG3 = createFakeHttpsMock((call) => {
      g3Turn++;
      if (g3Turn === 1) {
        return {
          statusCode: 200,
          json: {
            output: [{ type: "function_call", call_id: "call_hdv_1", name: "suggest_hdv_assignment", arguments: JSON.stringify({ schedule_id: 8 }) }],
            usage: { input_tokens: 300, output_tokens: 30 },
          },
        };
      }
      g3OutboundPayload = JSON.stringify(call.body);
      return {
        statusCode: 200,
        json: {
          output_text: "Đợt 8 có HDV rảnh: <NAME_1>.",
          usage: { input_tokens: 400, output_tokens: 30 },
        },
      };
    });
    try {
      const g3Out = await engine.orchestrator.run(founderCtx, "Gợi ý HDV rảnh cho đợt 8", { sessionId: "oa_t7_g3", useCache: false });
      assert.strictEqual(g3Out.mode, "openai_live");
      assert.ok(!g3OutboundPayload.includes(firstGuideRealName), "Real HDV name MUST NEVER be sent to OpenAI!");
      assert.ok(g3OutboundPayload.includes("<NAME_1>"), "OpenAI must only receive <NAME_1> alias");
      assert.ok(g3Out.answer.includes(firstGuideRealName), "Authorized founder response MUST restore real HDV name");
      assert.ok(!g3Out.answer.includes("<NAME_1>"), "Final answer must not leak raw <NAME_1>");
    } finally {
      mockG3.restore();
    }

    // 7D (A14): "đổi sang Tả Liên Sơn" after plan_route blocks accidental create_draft_booking & preserves route intent
    engine.orchestrator.sessionMemory.update(saleCtx2, "oa_t7_a14", { routes: ["ta_xua"], intent: "route", origin: "Nhà hát Lớn" });
    let a14Turn = 0;
    let a14GuardOutput = null;
    const mockA14 = createFakeHttpsMock((call) => {
      a14Turn++;
      if (a14Turn === 1) {
        return {
          statusCode: 200,
          json: {
            output: [{ type: "function_call", call_id: "call_bad_draft", name: "create_draft_booking", arguments: JSON.stringify({ tour_schedule_id: 6 }) }],
            usage: { input_tokens: 300, output_tokens: 30 },
          },
        };
      }
      if (a14Turn === 2) {
        const outItem = (call.body.input || []).find((x) => x.type === "function_call_output");
        a14GuardOutput = outItem ? JSON.parse(outItem.output) : null;
        return {
          statusCode: 200,
          json: {
            output: [{ type: "function_call", call_id: "call_route_fixed", name: "plan_route", arguments: JSON.stringify({ origin: "Nhà hát Lớn", destination: "Tả Liên Sơn" }) }],
            usage: { input_tokens: 450, output_tokens: 30 },
          },
        };
      }
      return {
        statusCode: 200,
        json: {
          output_text: "Từ Nhà hát Lớn đến Đỉnh Tả Liên Sơn ước tính đường chim bay khoảng 285 km.",
          usage: { input_tokens: 550, output_tokens: 40 },
        },
      };
    });
    try {
      const a14Out = await engine.orchestrator.run(saleCtx2, "đổi sang Tả Liên Sơn", { sessionId: "oa_t7_a14", useCache: false });
      assert.strictEqual(a14Out.mode, "openai_live");
      assert.strictEqual(a14Out.hitl_draft, null, "Must NEVER create a booking draft on route-switching follow-up");
      assert.ok(a14GuardOutput && a14GuardOutput.blocked_wrong_intent === true, "Server guard must block accidental draft");
      assert.ok(a14Out.map_data && a14Out.map_data.type === "route", "Must attach route map_data after steering back to plan_route");
      console.log("PASS 7: All 4 fixes (G06 filter fallback, G03 HDV restore, A14 intent guard, A08 gear merge) verified");
    } finally {
      mockA14.restore();
    }

    console.log("\nALL 7 OPENAI GPT-6-LUNA TESTS PASSED!");
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("FAIL:", err);
    process.exit(1);
  });
