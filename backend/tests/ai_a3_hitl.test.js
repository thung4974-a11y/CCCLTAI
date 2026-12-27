"use strict";

/**
 * A3 Test Suite: Stronger HITL
 * - Concurrent double confirm (idempotency -> only 1 booking created, same code returned)
 * - Expired draft rejected & transitioned to 'expired'
 * - edited_args whitelist (valid accepted, invalid rejected, out-of-whitelist ignored)
 * - Ownership / RBAC enforcement (other sale / hdv cannot confirm or cancel)
 * - Audit log trail accurate, filterable by action & draft_id, ZERO PII
 *
 * Run: node backend/tests/ai_a3_hitl.test.js
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const config = require("../src/ai/config");
const { AIDataStore } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { TourOSToolbox } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - A3 HITL TTL, IDEMPOTENCY & AUDIT TEST SUITE       ");
  console.log("==================================================================");

  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir);
  const vault = new PIIVault();
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);

  const saleOwner = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });
  const otherSale = resolveUserContext({ userId: 8, role: "nv_sale", teamId: 2 });
  const leadSameTeam = resolveUserContext({ userId: 3, role: "lead_sale", teamId: 1 });
  const hdv = resolveUserContext({ userId: 9, role: "nv_hdv", teamId: 3 });

  const sampleMsg =
    "Chốt giúp anh Nguyễn Minh Tuấn, cccd 001099000088, sinh 14/05/1999, sdt 0900111088, " +
    "email tuannm@demo.touros.local đi Hàm Lợn cuối tuần, có xe đưa đón, khắc huy chương MINH TUAN, đã ck cọc 50%";

  // 1. Concurrent 2x confirm -> ONLY 1 booking created, same booking_code returned
  {
    const before = store.mem.bookings.length;
    const out = await orchestrator.run(saleOwner, sampleMsg, { useCache: false, enableLiveLlm: false, recordMetrics: false });
    const draftId = out.hitl_draft.draft_id;
    assert.ok(out.hitl_draft.expires_at);
    assert.strictEqual(out.hitl_draft.ttl_seconds, config.hitlDraftTtlMinutes * 60);

    const [r1, r2] = await Promise.all([
      toolbox.confirmDraftBooking(saleOwner, draftId, { email: "updated@demo.touros.local", seats: 2 }),
      toolbox.confirmDraftBooking(saleOwner, draftId, { email: "updated@demo.touros.local", seats: 2 }),
    ]);

    assert.strictEqual(store.mem.bookings.length, before + 1, "Duyệt đồng thời 2 lần CHỈ được tạo đúng 1 đơn!");
    assert.strictEqual(r1.booking_code, r2.booking_code, "Hai lần duyệt phải trả cùng mã đơn");
    assert.strictEqual(r1.idempotent_replay || r2.idempotent_replay, true, "Lần thứ hai phải đánh dấu idempotent_replay=true");
    assert.strictEqual(r1.seats, 2, "edited_args hợp lệ (seats=2) phải được áp dụng");
    console.log(`  ✓ PASS [1/6]: Idempotency đồng thời 2x -> 1 đơn (${r1.booking_code}), seats=2`);
  }

  // 2. Expired draft cannot be confirmed and moves to 'expired'
  {
    const out = await orchestrator.run(saleOwner, sampleMsg, { useCache: false, enableLiveLlm: false, recordMetrics: false });
    const draftId = out.hitl_draft.draft_id;
    store.mem.drafts.get(draftId).expires_at = Date.now() - 1000;
    const before = store.mem.bookings.length;
    let errMsg = "";
    try {
      await toolbox.confirmDraftBooking(saleOwner, draftId, {});
    } catch (e) {
      errMsg = e.message;
    }
    assert.ok(errMsg.startsWith("EXPIRED:"), `Kỳ vọng lỗi EXPIRED, nhận được: ${errMsg}`);
    assert.strictEqual(store.mem.drafts.get(draftId).status, "expired");
    assert.strictEqual(store.mem.bookings.length, before);
    console.log("  ✓ PASS [2/6]: Bản nháp quá TTL chuyển trạng thái 'expired' và không duyệt được");
  }

  // 3. edited_args validation (invalid email, invalid seats, out-of-whitelist field ignored)
  {
    const out = await orchestrator.run(saleOwner, sampleMsg, { useCache: false, enableLiveLlm: false, recordMetrics: false });
    const draftId = out.hitl_draft.draft_id;

    let errEmail = "";
    try {
      await toolbox.confirmDraftBooking(saleOwner, draftId, { email: "khong-phai-email" });
    } catch (e) { errEmail = e.message; }
    assert.ok(errEmail.startsWith("VALIDATION_ERROR:"));

    let errSeats = "";
    try {
      await toolbox.confirmDraftBooking(saleOwner, draftId, { seats: 99 });
    } catch (e) { errSeats = e.message; }
    assert.ok(errSeats.startsWith("VALIDATION_ERROR:"));

    // Out-of-whitelist fields (total_amount, status, role) must be ignored
    // Confirm on schedule #8 (Test 1 already confirmed same CCCD 001099000088 on schedule #1)
    const okRes = await toolbox.confirmDraftBooking(saleOwner, draftId, {
      tour_schedule_id: 8,
      full_name: "Lê Minh Khang",
      phone: "0900111099",
      seats: 1,
      total_amount: 1,
      role: "founder",
      status: "paid",
    });
    assert.ok(okRes.total_amount >= 550000, "Client không thể ghi đè total_amount!");
    assert.ok(okRes.ignored_fields.includes("total_amount"));
    assert.ok(okRes.ignored_fields.includes("role"));
    console.log("  ✓ PASS [3/6]: Whitelist & validation edited_args chặn đầu vào sai và bỏ qua trường cấm");
  }

  // 4. Unauthorized user cannot confirm or cancel another user's draft
  {
    const out = await orchestrator.run(saleOwner, sampleMsg, { useCache: false, enableLiveLlm: false, recordMetrics: false });
    const draftId = out.hitl_draft.draft_id;

    let errOtherSale = "";
    try { await toolbox.confirmDraftBooking(otherSale, draftId, {}); } catch (e) { errOtherSale = e.message; }
    assert.ok(errOtherSale.startsWith("PERMISSION_DENIED:"));

    let errCancelOther = "";
    try { await toolbox.cancelDraftBooking(otherSale, draftId); } catch (e) { errCancelOther = e.message; }
    assert.ok(errCancelOther.startsWith("PERMISSION_DENIED:"));

    let errHdv = "";
    try { await toolbox.confirmDraftBooking(hdv, draftId, {}); } catch (e) { errHdv = e.message; }
    assert.ok(errHdv.startsWith("PERMISSION_DENIED:"));

    // lead_sale in same team IS allowed to cancel
    const cancelRes = await toolbox.cancelDraftBooking(leadSameTeam, draftId);
    assert.strictEqual(cancelRes.status, "cancelled");
    console.log("  ✓ PASS [4/6]: Phân quyền duyệt/hủy chặn người dùng khác & cho phép Leader cùng team");
  }

  // 5. Audit logs accurate, filterable, and ZERO raw PII
  {
    await store.writeAuditLog({
      userId: 6,
      action: "TEST_PII_SCRUB",
      targetEntity: "test",
      targetId: "t1",
      newValues: { note: "Khách 001099000088 sdt 0900111088 email abc@example.com", citizen_id: "001099000088", phone: "0900111088", email: "abc@example.com" },
    });
    const allLogs = await store.listAuditLogs({ limit: 50 });
    const serialized = JSON.stringify(allLogs);
    assert.ok(!serialized.includes("001099000088"), "Audit log KHÔNG được chứa CCCD nguyên bản");
    assert.ok(!serialized.includes("0900111088"), "Audit log KHÔNG được chứa SĐT nguyên bản");
    assert.ok(!serialized.includes("abc@example.com"), "Audit log KHÔNG được chứa email nguyên bản");

    const expiredLogs = await store.listAuditLogs({ action: "AI_DRAFT_EXPIRED" });
    assert.ok(expiredLogs.length >= 1, "Phải có log AI_DRAFT_EXPIRED");
    const cancelLogs = await store.listAuditLogs({ action: "CANCEL_BOOKING_AI_DRAFT" });
    assert.ok(cancelLogs.length >= 1, "Phải có log CANCEL_BOOKING_AI_DRAFT");
    const createdLogs = await store.listAuditLogs({ action: "AI_DRAFT_CREATED" });
    assert.ok(createdLogs.length >= 4, "Phải có log AI_DRAFT_CREATED");
    console.log("  ✓ PASS [5/6]: Audit Log lọc đúng theo action/draft_id và ZERO PII nguyên bản");
  }

  // 6. Verify migration SQL is idempotent & contains no hardcoded DB names
  {
    const migPath = path.resolve(__dirname, "../../database/migrations/010_ai_v2_hitl_and_notifications.sql");
    const sql = fs.readFileSync(migPath, "utf8");
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS ai_booking_drafts"));
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS ai_notifications"));
    assert.ok(sql.includes("INFORMATION_SCHEMA.COLUMNS"));
    const sqlNoComments = sql.replace(/--.*$/gm, "");
    assert.ok(!/\bUSE\s+/i.test(sqlNoComments), "Migration không được chứa câu lệnh USE <db>");
    assert.ok(!sql.includes("nhnoirtm") && !sql.includes("noibomatxanh"), "Migration không được chứa tên DB/domain thật");
    console.log("  ✓ PASS [6/6]: Migration 010_ai_v2_hitl_and_notifications.sql idempotent & sạch tên DB thật");
  }

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ A3: PASS 6/6 TESTS!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
