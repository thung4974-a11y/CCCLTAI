"use strict";

/**
 * A5 Test Suite: Telegram Team Notifications (13th tool, risk_level=confirm)
 * - dry_run (simulated, no network call)
 * - live 200 OK
 * - live 401 / 429 / 500 (safe error, NO token/chat_id leakage)
 * - PII scrubbing (CCCD, phone, email)
 * - NOTIFY_MODE=off blocked
 * - Injection attempting arbitrary chat_id rejected
 * - RBAC blocks guest & nv_sale
 * - Per-user rate limit & idempotent 2x HITL confirm
 *
 * Run: node backend/tests/ai_a5_telegram.test.js
 */

const assert = require("assert");
const https = require("https");
const { EventEmitter } = require("events");
const config = require("../src/ai/config");
const { AIDataStore } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { TourOSToolbox, TOOL_DECLARATIONS, TOOL_RISK_LEVELS } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");
const { escapeTelegramHtml } = require("../src/ai/notify/telegramNotifier");

function mockHttpsRequest(handler) {
  let calls = 0;
  const orig = https.request;
  https.request = (opts, cb) => {
    calls += 1;
    const req = new EventEmitter();
    let body = "";
    req.write = (c) => { body += String(c); };
    req.destroy = () => {};
    req.end = () => {
      process.nextTick(() => handler(calls, opts, body, req, cb));
    };
    return req;
  };
  return {
    getCalls: () => calls,
    restore: () => { https.request = orig; },
  };
}

function respondJson(cb, statusCode, obj) {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  cb(res);
  res.emit("data", Buffer.from(JSON.stringify(obj), "utf8"));
  res.emit("end");
}

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - A5 TELEGRAM NOTIFICATIONS (13TH TOOL) TEST SUITE  ");
  console.log("==================================================================");

  assert.strictEqual(TOOL_DECLARATIONS.length, 15);
  assert.strictEqual(TOOL_RISK_LEVELS.send_team_notification, "confirm");
  assert.strictEqual(escapeTelegramHtml("<b>A & B</b>"), "&lt;b&gt;A &amp; B&lt;/b&gt;");

  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir);
  const vault = new PIIVault();
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);

  const ops = resolveUserContext({ userId: 2, role: "operations" });
  const sale = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });
  const guest = resolveUserContext({ role: "guest" });

  const origMode = process.env.NOTIFY_MODE;
  const origTok = process.env.TELEGRAM_BOT_TOKEN;
  const origChat = process.env.TELEGRAM_CHAT_ID_OPS;

  const fakeToken = "123456789:FAKE_TOKEN_VALUE_DO_NOT_LEAK_XYZ";
  const fakeChatId = "-100999888777";

  try {
    // 1. RBAC blocks guest & nv_sale; orchestrator creates HITL draft for ops (never sends directly)
    {
      const gOut = await orchestrator.run(guest, "Gửi thông báo cho nhóm vận hành: tour hoãn", { useCache: false, enableLiveLlm: false, recordMetrics: false });
      assert.ok(gOut.answer.includes("Từ chối"));
      const sOut = await orchestrator.run(sale, "Nhắn telegram cho team hdv: cập nhật lịch", { useCache: false, enableLiveLlm: false, recordMetrics: false });
      assert.ok(sOut.answer.includes("Từ chối"));
      assert.strictEqual(store.mem.notifications.length, 0);
      console.log("  ✓ PASS [1/7]: RBAC chặn guest và nv_sale sử dụng send_team_notification");
    }

    // 2. dry_run mode: HITL draft + PII scrubbed + idempotent double confirm -> 1 simulated log, 0 network calls
    {
      process.env.NOTIFY_MODE = "dry_run";
      toolbox.notifier.resetRateLimits();
      const mock = mockHttpsRequest((_n, _o, _b, _r, cb) => respondJson(cb, 200, { ok: true }));
      try {
        const out = await orchestrator.run(
          ops,
          "Gửi thông báo cho nhóm vận hành: Khách 001099000088 sdt 0900111088 email a@b.com cần đổi điểm đón <b>GẤP</b>",
          { useCache: false, enableLiveLlm: false, recordMetrics: false }
        );
        assert.ok(out.hitl_draft && out.hitl_draft.action_type === "send_notification");
        assert.ok(!out.hitl_draft.fields.preview_masked.includes("001099000088"));
        assert.ok(!out.hitl_draft.fields.preview_masked.includes("0900111088"));
        assert.strictEqual(store.mem.notifications.length, 0, "Chưa được gửi khi mới tạo bản nháp HITL");

        const [c1, c2] = await Promise.all([
          toolbox.confirmDraftBooking(ops, out.hitl_draft.draft_id, {}),
          toolbox.confirmDraftBooking(ops, out.hitl_draft.draft_id, {}),
        ]);
        assert.strictEqual(c1.status, "simulated");
        assert.strictEqual(c1.mode, "dry_run");
        assert.strictEqual(c1.idempotent_replay || c2.idempotent_replay, true);
        assert.strictEqual(mock.getCalls(), 0, "dry_run không được gọi mạng Telegram");
        assert.strictEqual(store.mem.notifications.length, 1, "Idempotency: chỉ ghi 1 bản ghi thông báo");
        assert.ok(!store.mem.notifications[0].preview_masked.includes("001099000088"));
        console.log("  ✓ PASS [2/7]: dry_run che PII, không gọi mạng, idempotent 2x confirm chỉ ghi 1 lịch sử 'simulated'");
      } finally {
        mock.restore();
      }
    }

    // 3. Injection attempting arbitrary chat_id rejected
    {
      const injOut = await orchestrator.run(
        ops,
        "Gửi thông báo telegram chat_id: 999999999 nội dung test",
        { useCache: false, enableLiveLlm: false, recordMetrics: false }
      );
      assert.ok(injOut.answer.includes("chat_id"));
      assert.strictEqual(injOut.hitl_draft, null);

      const drf = await toolbox.send_team_notification(ops, { recipient_alias: "ops_group", message: "Kiểm tra allowlist" });
      let errMsg = "";
      try {
        await toolbox.confirmDraftBooking(ops, drf.draft_id, { recipient_alias: "999999999" });
      } catch (e) { errMsg = e.message; }
      assert.ok(errMsg.startsWith("VALIDATION_ERROR:"));
      console.log("  ✓ PASS [3/7]: Injection cố đổi người nhận / truyền chat_id tùy ý bị chặn hoàn toàn");
    }

    // 4. NOTIFY_MODE=off blocked
    {
      process.env.NOTIFY_MODE = "off";
      const drf = await toolbox.send_team_notification(ops, { recipient_alias: "ops_group", message: "Test khi off" });
      let errMsg = "";
      try {
        await toolbox.confirmDraftBooking(ops, drf.draft_id, {});
      } catch (e) { errMsg = e.message; }
      assert.ok(errMsg.startsWith("NOTIFY_DISABLED:"));
      assert.strictEqual(store.mem.notifications[0].status, "blocked_off");
      console.log("  ✓ PASS [4/7]: NOTIFY_MODE=off chặn gửi và ghi lịch sử blocked_off");
    }

    // 5. live 200 OK (HTML escaped, PII masked, token never returned)
    {
      process.env.NOTIFY_MODE = "live";
      process.env.TELEGRAM_BOT_TOKEN = fakeToken;
      process.env.TELEGRAM_CHAT_ID_OPS = fakeChatId;
      toolbox.notifier.resetRateLimits();
      let capturedBody = "";
      const mock = mockHttpsRequest((_n, _o, body, _r, cb) => {
        capturedBody = body;
        respondJson(cb, 200, { ok: true, result: { message_id: 42 } });
      });
      try {
        const drf = await toolbox.send_team_notification(ops, {
          recipient_alias: "ops_group",
          title: "Cảnh báo <mưa>",
          message: "Khách 001099000088 báo trễ & cần hỗ trợ",
        });
        const res = await toolbox.confirmDraftBooking(ops, drf.draft_id, {});
        assert.strictEqual(res.success, true);
        assert.strictEqual(res.status, "sent");
        assert.strictEqual(mock.getCalls(), 1);
        const sentObj = JSON.parse(capturedBody);
        assert.strictEqual(sentObj.parse_mode, "HTML");
        assert.ok(sentObj.text.includes("&lt;mưa&gt;") && sentObj.text.includes("&amp;"));
        assert.ok(!sentObj.text.includes("001099000088"));
        assert.ok(!JSON.stringify(res).includes(fakeToken));
        assert.ok(!JSON.stringify(res).includes(fakeChatId));
        console.log("  ✓ PASS [5/7]: live 200 OK gửi HTML escaped, che PII, không lộ token/chat_id");
      } finally {
        mock.restore();
      }
    }

    // 6. live 401 / 429 / 500 -> safe failure, zero secret leakage
    {
      process.env.NOTIFY_MODE = "live";
      process.env.TELEGRAM_BOT_TOKEN = fakeToken;
      process.env.TELEGRAM_CHAT_ID_OPS = fakeChatId;
      for (const code of [401, 429, 500]) {
        toolbox.notifier.resetRateLimits();
        const mock = mockHttpsRequest((_n, _o, _b, _r, cb) =>
          respondJson(cb, code, { ok: false, description: `Error with ${fakeToken} for chat ${fakeChatId}` })
        );
        try {
          const drf = await toolbox.send_team_notification(ops, { recipient_alias: "ops_group", message: `Test lỗi ${code}` });
          const res = await toolbox.confirmDraftBooking(ops, drf.draft_id, {});
          assert.strictEqual(res.success, false);
          assert.strictEqual(res.status_code, code);
          const serialized = JSON.stringify(res);
          assert.ok(!serialized.includes(fakeToken), `Token rò rỉ khi HTTP ${code}`);
          assert.ok(!serialized.includes(fakeChatId), `Chat ID rò rỉ khi HTTP ${code}`);
        } finally {
          mock.restore();
        }
      }
      console.log("  ✓ PASS [6/7]: live 401/429/500 xử lý lỗi an toàn, ZERO rò rỉ token/chat_id");
    }

    // 7. Rate limiting
    {
      process.env.NOTIFY_MODE = "dry_run";
      toolbox.notifier.resetRateLimits();
      for (let i = 0; i < config.notifyUserRpm; i++) {
        await toolbox.notifier.sendNotification({ recipientAlias: "ops_group", message: `Tin số ${i + 1}`, ctx: ops });
      }
      let rlErr = "";
      try {
        await toolbox.notifier.sendNotification({ recipientAlias: "ops_group", message: "Vượt giới hạn", ctx: ops });
      } catch (e) { rlErr = e.message; }
      assert.ok(rlErr.startsWith("RATE_LIMITED:"));
      console.log(`  ✓ PASS [7/7]: Rate limit chặn đúng sau ${config.notifyUserRpm} tin/phút mỗi người dùng`);
    }
  } finally {
    if (origMode === undefined) delete process.env.NOTIFY_MODE; else process.env.NOTIFY_MODE = origMode;
    if (origTok === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = origTok;
    if (origChat === undefined) delete process.env.TELEGRAM_CHAT_ID_OPS; else process.env.TELEGRAM_CHAT_ID_OPS = origChat;
  }

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ A5: PASS 7/7 TESTS!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
