"use strict";

/**
 * Automated Data & Security Guard Tests:
 *  1. Single-connection / single-transaction booking confirmation with `SELECT ... FOR UPDATE` on `tour_schedules`.
 *  2. Capacity guards (`max_pax` and `car_slots`) including concurrent last-seat race condition (2 users booking last seat).
 *  3. Duplicate booking guard (same customer on same `tour_schedule_id` rejected; different schedule allowed).
 *  4. Zero `full_name` and zero `dob` sent to Gemini API (replaced with `<NAME_k>` / `<DOB_k>` placeholders across prompts & tool responses).
 *  5. `/public/chat` & `guest` role blocked from probing/applying vouchers (zero DB query, zero enumeration oracle).
 *
 * Run:
 *   ALLOW_DB_MISSING_FOR_UNIT_TEST=true node backend/tests/ai_data_security_guards.test.js
 */

const assert = require("assert");
const http = require("http");
const https = require("https");
const { EventEmitter } = require("events");

process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST = "true";

const config = require("../src/ai/config");
const { AIDataStore, recomputeScheduleCountMemory } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault, redactPii } = require("../src/ai/agent/piiGuard");
const { encryptPII } = require("../src/utils/crypto.util");
const { TourOSToolbox } = require("../src/ai/agent/tools");
const { SemanticCache } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const app = require("../app");

function createEngine() {
  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir, { maxChunkTokens: 500, overlapRatio: 0.15, sanitizeInjections: true });
  const vault = new PIIVault(10 * 60 * 1000);
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);
  return { store, retriever, vault, toolbox, cache, metrics, orchestrator };
}

/**
 * Simulates a transactional MySQL pool with true row-level async `FOR UPDATE` locking
 * on `tour_schedules` so concurrent transactions serialize on the schedule row.
 */
function createTransactionalMockPool(initialState) {
  const db = {
    drafts: new Map(initialState.drafts || []),
    schedules: new Map(initialState.schedules || []),
    customers: [...(initialState.customers || [])],
    bookings: [...(initialState.bookings || [])],
    vouchers: [...(initialState.vouchers || [])],
    nextCustomerId: 100,
    nextBookingId: 500,
  };
  const stats = {
    getConnectionCalls: 0,
    beginCalls: 0,
    commitCalls: 0,
    rollbackCalls: 0,
    releaseCalls: 0,
    scheduleForUpdateCalls: 0,
    voucherQueries: 0,
    connLog: [],
  };

  // Async row lock queue per schedule_id to simulate InnoDB FOR UPDATE
  const rowLocks = new Map();
  const acquireRowLock = async (schedId) => {
    const key = String(schedId);
    const prev = rowLocks.get(key) || Promise.resolve();
    let release;
    const myLock = new Promise((r) => { release = r; });
    rowLocks.set(key, prev.then(() => myLock));
    await prev;
    return () => {
      release();
      if (rowLocks.get(key) === myLock) rowLocks.delete(key);
    };
  };

  const pool = {
    isConfigured: true,
    query: async (sql, params) => {
      const s = String(sql);
      if (s.includes("FROM vouchers")) {
        stats.voucherQueries++;
        return [db.vouchers.filter((v) => v.code.toUpperCase() === String(params[0] || "").toUpperCase())];
      }
      if (s.includes("FROM ai_booking_drafts WHERE draft_id = ?")) {
        const d = db.drafts.get(params[0]);
        return [d ? [d] : []];
      }
      if (s.includes("FROM tours t") && s.includes("INNER JOIN tour_schedules ts")) {
        return [Array.from(db.schedules.values())];
      }
      return [[]];
    },
    getConnection: async () => {
      const connId = ++stats.getConnectionCalls;
      const undoOps = [];
      const heldReleases = [];

      const conn = {
        connId,
        beginTransaction: async () => {
          stats.beginCalls++;
          stats.connLog.push(`conn#${connId}:BEGIN`);
        },
        query: async (sql, params = []) => {
          const s = String(sql).replace(/\s+/g, " ").trim();
          stats.connLog.push(`conn#${connId}:${s.slice(0, 65)}`);

          if (s.includes("FROM ai_booking_drafts WHERE draft_id = ? FOR UPDATE")) {
            const d = db.drafts.get(params[0]);
            return [d ? [{ ...d }] : []];
          }
          if (s.includes("FROM tour_schedules ts") && s.includes("FOR UPDATE")) {
            stats.scheduleForUpdateCalls++;
            const schedId = Number(params[0]);
            const rel = await acquireRowLock(schedId);
            heldReleases.push(rel);
            // Yield microtask to genuinely stress concurrent waiters
            await new Promise((r) => setTimeout(r, 15));
            const row = db.schedules.get(schedId);
            return [row ? [{ ...row }] : []];
          }
          if (s.includes("FROM bookings b") && s.includes("WHERE b.tour_schedule_id = ?")) {
            const schedId = Number(params[0]);
            const active = db.bookings
              .filter((b) => Number(b.tour_schedule_id) === schedId && b.status !== "cancelled" && b.status !== "forfeited")
              .map((b) => {
                const c = db.customers.find((x) => x.id === b.customer_id) || {};
                return {
                  id: b.id,
                  pax: b.pax,
                  special_request: b.special_request,
                  phone: c.phone || "",
                  citizen_id: c.citizen_id || null,
                  citizen_id_masked: c.citizen_id_masked || "",
                  full_name: c.full_name || "",
                };
              });
            return [active];
          }
          if (s.startsWith("INSERT INTO customers")) {
            const id = db.nextCustomerId++;
            db.customers.push({
              id,
              full_name: params[0],
              phone: params[1],
              email: params[2],
              citizen_id: params[3],
              citizen_id_masked: params[4],
              dob: params[5],
              creator_id: params[6],
            });
            undoOps.push(() => {
              const i = db.customers.findIndex((c) => c.id === id);
              if (i >= 0) db.customers.splice(i, 1);
            });
            return [{ insertId: id }];
          }
          if (s.startsWith("INSERT INTO bookings")) {
            const id = db.nextBookingId++;
            db.bookings.push({
              id,
              booking_code: params[0],
              tour_schedule_id: params[1],
              customer_id: params[2],
              creator_id: params[3],
              pax: params[4],
              unit_price: params[5],
              total_amount: params[6],
              deposit_amount: params[7],
              deposit_proof_url: params[8],
              paid_amount: params[9],
              special_request: params[10],
              status: params[11],
            });
            undoOps.push(() => {
              const i = db.bookings.findIndex((b) => b.id === id);
              if (i >= 0) db.bookings.splice(i, 1);
            });
            return [{ insertId: id }];
          }
          if (s.startsWith("UPDATE tour_schedules SET booked_pax = ?, booked_car_pax = ?")) {
            const row = db.schedules.get(Number(params[2]));
            if (row) {
              const prevPax = row.booked_pax;
              const prevCar = row.booked_car_pax;
              row.booked_pax = Number(params[0]);
              row.booked_car_pax = Number(params[1]);
              undoOps.push(() => {
                row.booked_pax = prevPax;
                row.booked_car_pax = prevCar;
              });
            }
            return [{ affectedRows: 1 }];
          }
          if (s.startsWith("UPDATE ai_booking_drafts SET status = 'confirmed'")) {
            const d = db.drafts.get(params[2]);
            if (d) {
              const prev = { status: d.status, code: d.confirmed_booking_code, res: d.result_json };
              d.status = "confirmed";
              d.confirmed_booking_code = params[0];
              d.result_json = params[1];
              undoOps.push(() => {
                d.status = prev.status;
                d.confirmed_booking_code = prev.code;
                d.result_json = prev.res;
              });
            }
            return [{ affectedRows: 1 }];
          }
          return [[]];
        },
        commit: async () => {
          stats.commitCalls++;
          stats.connLog.push(`conn#${connId}:COMMIT`);
          undoOps.length = 0;
          while (heldReleases.length) heldReleases.pop()();
        },
        rollback: async () => {
          stats.rollbackCalls++;
          stats.connLog.push(`conn#${connId}:ROLLBACK`);
          while (undoOps.length) undoOps.pop()();
          while (heldReleases.length) heldReleases.pop()();
        },
        release: () => {
          stats.releaseCalls++;
          while (heldReleases.length) heldReleases.pop()();
        },
      };
      return conn;
    },
  };

  return { pool, db, stats };
}

function makeDraftRow(draftId, creatorId, schedId, fields) {
  return {
    draft_id: draftId,
    action_type: "create_booking",
    session_id: "test_sess",
    creator_id: creatorId,
    creator_role: "nv_sale",
    tour_schedule_id: schedId,
    vault_id: null,
    fields_json: JSON.stringify(fields),
    missing_fields_json: "[]",
    warnings_json: "[]",
    status: "pending",
    confirmed_booking_code: null,
    result_json: null,
    expires_at: Date.now() + 600000,
  };
}

function mockHttpsSequence(handlers) {
  const origRequest = https.request;
  let idx = 0;
  const capturedBodies = [];
  https.request = (options, cb) => {
    const req = new EventEmitter();
    let reqBody = "";
    req.write = (chunk) => { reqBody += String(chunk); };
    req.destroy = () => {};
    req.end = () => {
      const parsed = reqBody ? JSON.parse(reqBody) : null;
      capturedBodies.push({ options, body: parsed });
      const handler = handlers[Math.min(idx++, handlers.length - 1)];
      const spec = typeof handler === "function" ? handler(parsed) : handler;
      const res = new EventEmitter();
      res.statusCode = spec.statusCode || 200;
      process.nextTick(() => {
        cb(res);
        res.emit("data", Buffer.from(JSON.stringify(spec.body || {}), "utf8"));
        res.emit("end");
      });
    };
    return req;
  };
  return {
    capturedBodies,
    restore: () => { https.request = origRequest; },
  };
}

function httpPostJson(port, reqPath, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function runTests() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - DATA & SECURITY GUARDS TEST SUITE                 ");
  console.log("==================================================================");

  const origKey = process.env.GEMINI_API_KEY;
  const origProv = process.env.LLM_PROVIDER;
  let passed = 0;

  try {
    // ── TEST 1: Single Connection, Single Transaction, FOR UPDATE Lock ──────
    console.log("\n[Test 1] Xác nhận đơn dùng 1 transaction trên 1 connection + khóa tour_schedules FOR UPDATE:");
    {
      const { store, toolbox } = createEngine();
      const draftRow = makeDraftRow("drf_single_tx_1", 6, 101, {
        full_name: "Nguyễn Văn An",
        phone: "0911111111",
        email: "an@test.local",
        dob: "1995-05-10",
        transport: "Combo (Có xe đưa đón)",
        seats: 1,
        tour_schedule_id: 101,
      });
      const mockDb = createTransactionalMockPool({
        drafts: [["drf_single_tx_1", draftRow]],
        schedules: [[101, { id: 101, max_pax: 20, booked_pax: 10, car_slots: 16, booked_car_pax: 8, base_price: 550000, combo_price: 850000, medal_price: 120000, status: "scheduled" }]],
      });
      store.setPoolForTest(mockDb.pool);

      const saleCtx = { ...resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 }), useLiveDb: true };
      const res = await toolbox.confirmDraftBooking(saleCtx, "drf_single_tx_1", {});

      assert.strictEqual(res.success, true);
      assert.strictEqual(res.single_transaction, true, "Phải chạy trong cùng 1 transaction duy nhất");
      assert.strictEqual(mockDb.stats.getConnectionCalls, 1, `Kỳ vọng đúng 1 connection, thực tế ${mockDb.stats.getConnectionCalls}`);
      assert.strictEqual(mockDb.stats.beginCalls, 1, "Kỳ vọng đúng 1 BEGIN");
      assert.strictEqual(mockDb.stats.commitCalls, 1, "Kỳ vọng đúng 1 COMMIT");
      assert.strictEqual(mockDb.stats.rollbackCalls, 0);
      assert.strictEqual(mockDb.stats.scheduleForUpdateCalls, 1, "Phải khóa tour_schedules bằng FOR UPDATE");
      assert.strictEqual(mockDb.db.schedules.get(101).booked_pax, 11);
      assert.strictEqual(mockDb.db.schedules.get(101).booked_car_pax, 9);
      assert.strictEqual(mockDb.db.drafts.get("drf_single_tx_1").status, "confirmed");
      store.setPoolForTest(null);
      console.log("  ✓ PASS: 1 connection, 1 BEGIN, 1 COMMIT, khóa tour_schedules FOR UPDATE thành công");
      passed++;
    }

    // ── TEST 2A: Race Condition — Hai người cùng đặt chỗ cuối (MySQL FOR UPDATE) ─
    console.log("\n[Test 2A] Hai người cùng đặt CHỖ CUỐI đồng thời (MySQL FOR UPDATE — 15/16 chỗ xe):");
    {
      const { store, toolbox } = createEngine();
      const d1 = makeDraftRow("drf_race_1", 6, 201, {
        full_name: "Khách Đặt Thứ Nhất",
        phone: "0922222201",
        transport: "Combo (Có xe đưa đón)",
        seats: 1,
        tour_schedule_id: 201,
      });
      const d2 = makeDraftRow("drf_race_2", 7, 201, {
        full_name: "Khách Đặt Thứ Hai",
        phone: "0922222202",
        transport: "Combo (Có xe đưa đón)",
        seats: 1,
        tour_schedule_id: 201,
      });
      const mockDb = createTransactionalMockPool({
        drafts: [["drf_race_1", d1], ["drf_race_2", d2]],
        schedules: [[201, { id: 201, max_pax: 20, booked_pax: 15, car_slots: 16, booked_car_pax: 15, base_price: 550000, combo_price: 850000, medal_price: 120000, status: "scheduled" }]],
      });
      store.setPoolForTest(mockDb.pool);

      const sale1 = { ...resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 }), useLiveDb: true };
      const sale2 = { ...resolveUserContext({ userId: 7, role: "nv_sale", teamId: 1 }), useLiveDb: true };

      const outcomes = await Promise.allSettled([
        toolbox.confirmDraftBooking(sale1, "drf_race_1", {}),
        toolbox.confirmDraftBooking(sale2, "drf_race_2", {}),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");
      assert.strictEqual(fulfilled.length, 1, `Đúng 1 người được đặt chỗ cuối, thực tế: ${fulfilled.length}`);
      assert.strictEqual(rejected.length, 1, `Đúng 1 người phải bị từ chối vượt chỗ, thực tế: ${rejected.length}`);
      assert.ok(String(rejected[0].reason.message).startsWith("CAPACITY_EXCEEDED:"), `Lý do từ chối phải là CAPACITY_EXCEEDED, nhận: ${rejected[0].reason.message}`);
      assert.strictEqual(mockDb.db.schedules.get(201).booked_car_pax, 16, "booked_car_pax tuyệt đối không vượt 16");
      assert.strictEqual(mockDb.db.bookings.length, 1, "Chỉ đúng 1 booking được tạo");
      assert.strictEqual(mockDb.stats.commitCalls, 1);
      assert.strictEqual(mockDb.stats.rollbackCalls, 1, "Transaction của người thứ 2 phải ROLLBACK sạch");
      store.setPoolForTest(null);
      console.log(`  ✓ PASS: 2 giao dịch đồng thời tranh 1 chỗ xe cuối -> 1 COMMIT (16/16), 1 ROLLBACK (${rejected[0].reason.message})`);
      passed++;
    }

    // ── TEST 2B: Race Condition — Hai người cùng đặt chỗ cuối (RAM fallback mutex) ─
    console.log("\n[Test 2B] Hai người cùng đặt CHỖ CUỐI đồng thời (RAM fallback — 19/20 tổng đoàn):");
    {
      const { store, toolbox } = createEngine();
      // Set schedule #8 max_pax = 1 so ONLY 1 seat remains!
      const sched8 = store.mem.tourSchedules.find((s) => s.id === 8);
      sched8.max_pax = 1;
      sched8.car_slots = 1;
      recomputeScheduleCountMemory(store.mem, 8);

      const sale1 = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });
      const sale2 = resolveUserContext({ userId: 7, role: "nv_sale", teamId: 1 });
      const drfA = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "Người Một", phone: "0933333301", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });
      const drfB = await toolbox.create_draft_booking(sale2, {
        extracted_result: { display_fields: { full_name: "Người Hai", phone: "0933333302", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });

      const outcomes = await Promise.allSettled([
        toolbox.confirmDraftBooking(sale1, drfA.draft_id, {}),
        toolbox.confirmDraftBooking(sale2, drfB.draft_id, {}),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");
      assert.strictEqual(fulfilled.length, 1);
      assert.strictEqual(rejected.length, 1);
      assert.ok(String(rejected[0].reason.message).startsWith("CAPACITY_EXCEEDED:"));
      assert.strictEqual(sched8.booked_pax, 1, "Tổng đoàn không được vượt max_pax=1");
      console.log("  ✓ PASS: RAM fallback mutex chặn vượt max_pax khi 2 người bấm cùng lúc (1 thành công, 1 CAPACITY_EXCEEDED)");
      passed++;
    }

    // ── TEST 3: Duplicate Booking Rule (phone+name OR full CCCD hash; shared phone & same last-4 allowed) ─
    console.log("\n[Test 3] Quy tắc đặt trùng: trùng (SĐT + họ tên) hoặc trùng hash CCCD đầy đủ; CHO PHÉP 2 người khác tên chung SĐT hoặc trùng 4 số cuối CCCD:");
    {
      const { store, toolbox } = createEngine();
      const sale1 = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });

      // 3a. Person 1 books schedule #8
      const d1 = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "Đỗ Thị Lan", phone: "0944444444", citizen_id: "001090001234", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });
      const ok1 = await toolbox.confirmDraftBooking(sale1, d1.draft_id, {});
      assert.strictEqual(ok1.success, true);

      // 3b. Exact same customer (same phone + same normalized name, unaccented) -> BLOCKED
      const d2SamePhoneName = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "do thi lan", phone: "0944444444", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });
      let dupErr = "";
      try { await toolbox.confirmDraftBooking(sale1, d2SamePhoneName.draft_id, {}); } catch (e) { dupErr = e.message; }
      assert.ok(dupErr.startsWith("DUPLICATE_BOOKING:"), `Cùng SĐT + cùng tên chuẩn hóa phải bị chặn, nhận: ${dupErr}`);

      // 3c. DIFFERENT person sharing the SAME phone (0944444444) AND DIFFERENT CCCD -> ALLOWED!
      const d3SharedPhone = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "Nguyễn Văn Hùng", phone: "0944444444", citizen_id: "001095991234", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });
      // Notice citizen_id "001095991234" ALSO shares the same last 4 digits "1234" as Person 1 ("001090001234")!
      const okSharedPhoneAndLast4 = await toolbox.confirmDraftBooking(sale1, d3SharedPhone.draft_id, {});
      assert.strictEqual(okSharedPhoneAndLast4.success, true, "2 người khác tên chung SĐT và trùng 4 số cuối CCCD vẫn phải đặt được!");

      // 3d. SAME FULL CCCD ("001090001234") even with different name/phone -> BLOCKED via full CCCD HMAC hash!
      const d4SameFullCccd = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "Tên Khác Hẳn", phone: "0988888888", citizen_id: "001090001234", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 8 }, missing_fields: [], warnings: [] },
      });
      let cccdDupErr = "";
      try { await toolbox.confirmDraftBooking(sale1, d4SameFullCccd.draft_id, {}); } catch (e) { cccdDupErr = e.message; }
      assert.ok(cccdDupErr.startsWith("DUPLICATE_BOOKING:"), `Trùng CCCD đầy đủ (so hash) phải bị chặn, nhận: ${cccdDupErr}`);

      // 3e. Same customer on a DIFFERENT schedule (#9) must succeed
      const d5DiffSched = await toolbox.create_draft_booking(sale1, {
        extracted_result: { display_fields: { full_name: "Đỗ Thị Lan", phone: "0944444444", citizen_id: "001090001234", transport: "Tự túc di chuyển", seats: 1, tour_schedule_id: 9 }, missing_fields: [], warnings: [] },
      });
      const okDiff = await toolbox.confirmDraftBooking(sale1, d5DiffSched.draft_id, {});
      assert.strictEqual(okDiff.success, true);

      // 3f. Verify live MySQL path: same full CCCD hash triggers DUPLICATE_BOOKING + ROLLBACK; shared phone different person succeeds!
      const existingEncCccd = encryptPII("001090001234");
      const liveDupDraft = makeDraftRow("drf_dup_live", 6, 301, {
        full_name: "Đỗ Thị Lan (Tên Khác)",
        phone: "0977777777",
        citizen_id: "001090001234",
        transport: "Tự túc di chuyển",
        seats: 1,
        tour_schedule_id: 301,
      });
      const liveSharedPhoneDraft = makeDraftRow("drf_shared_live", 6, 301, {
        full_name: "Trần Thị Mai",
        phone: "0944444444",
        citizen_id: "001098991234", // Same last-4 "1234", different full CCCD!
        transport: "Tự túc di chuyển",
        seats: 1,
        tour_schedule_id: 301,
      });
      const mockDb = createTransactionalMockPool({
        drafts: [["drf_dup_live", liveDupDraft], ["drf_shared_live", liveSharedPhoneDraft]],
        schedules: [[301, { id: 301, max_pax: 20, booked_pax: 1, car_slots: 16, booked_car_pax: 0, base_price: 550000, combo_price: 850000, medal_price: 120000, status: "scheduled" }]],
        customers: [{ id: 50, full_name: "Đỗ Thị Lan", phone: "0944444444", citizen_id: existingEncCccd, citizen_id_masked: "********1234" }],
        bookings: [{ id: 60, tour_schedule_id: 301, customer_id: 50, pax: 1, status: "deposited", special_request: "{}" }],
      });
      store.setPoolForTest(mockDb.pool);
      const liveSale = { ...sale1, useLiveDb: true };
      let liveDupErr = "";
      try { await toolbox.confirmDraftBooking(liveSale, "drf_dup_live", {}); } catch (e) { liveDupErr = e.message; }
      assert.ok(liveDupErr.startsWith("DUPLICATE_BOOKING:"), `Live DB phải chặn trùng hash CCCD đầy đủ, nhận: ${liveDupErr}`);
      assert.strictEqual(mockDb.stats.rollbackCalls, 1, "Live DB phải ROLLBACK khi trùng đơn");

      const liveSharedOk = await toolbox.confirmDraftBooking(liveSale, "drf_shared_live", {});
      assert.strictEqual(liveSharedOk.success, true, "Live DB phải cho phép 2 người khác tên chung SĐT và trùng 4 số cuối CCCD");
      store.setPoolForTest(null);
      console.log("  ✓ PASS: Chặn trùng (SĐT+tên) và hash CCCD đầy đủ; cho phép chung SĐT khác tên & trùng 4 số cuối CCCD");
      passed++;
    }

    // ── TEST 4: Local-only routing for customer/uncertain-name flows + RE_CCCD N13 fix + LLM tool scrubbing ─
    console.log("\n[Test 4] Luồng khách hàng & tên không chắc chắn xử lý CỤC BỘ (0 gọi Gemini) + sửa RE_CCCD (N13) + che tên trong tool:");
    {
      process.env.GEMINI_API_KEY = "AIzaSyFakePiiAgentTestKey123456";
      process.env.LLM_PROVIDER = "gemini";

      // 4A: Verify RE_CCCD N13 fix ("trần văn nam 0977889900 15/05/1995 đi hàm lợn combo")
      const n13Vault = new PIIVault(60000);
      const n13Res = redactPii("trần văn nam 0977889900 15/05/1995 đi hàm lợn combo", n13Vault, "n13");
      const n13Map = n13Vault.load(n13Res.vaultId);
      assert.strictEqual(n13Map["<PHONE_1>"], "0977889900", "RE_CCCD không được nuốt SĐT đứng sát ngày sinh!");
      assert.strictEqual(n13Map["<DOB_1>"], "1995-05-15", "Ngày sinh 15/05/1995 phải được tách thành <DOB_1>!");
      assert.strictEqual(n13Map["<CCCD_1>"], undefined, "Không được nhận nhầm SĐT+ngày thành CCCD!");

      // 4B: Booking, manifest, and uncertain-name prompts MUST stay 100% local (0 HTTP calls to Gemini)
      const { orchestrator } = createEngine();
      const mockNoCall = mockHttpsSequence([
        { statusCode: 500, body: { error: { message: "Gemini must NOT be called for customer/name flows" } } },
      ]);
      try {
        const saleCtx = resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 });
        const founderCtx = resolveUserContext({ userId: 1, role: "founder" });

        const rBook = await orchestrator.run(
          saleCtx,
          "Chốt đơn cho chị Trần Thị Ngọc Lan, sinh 19/08/1996, SĐT 0912345678, CCCD 001096123456, email ngoclan@example.com, đi Hàm Lợn combo xe",
          { useCache: false, recordMetrics: false }
        );
        assert.strictEqual(rBook.mode, "local_privacy_guard");
        assert.strictEqual(rBook.security.local_only_privacy, true);
        assert.strictEqual(rBook.hitl_draft.fields.full_name, "Trần Thị Ngọc Lan");
        assert.strictEqual(rBook.hitl_draft.fields.dob, "1996-08-19");

        const rManifest = await orchestrator.run(founderCtx, "Xem danh sách khách đợt 1", { useCache: false, recordMetrics: false });
        assert.strictEqual(rManifest.mode, "local_privacy_guard");
        assert.strictEqual(rManifest.security.local_only_privacy, true);

        const rUncertain = await orchestrator.run(saleCtx, "tạo đơn giúp bạn nguyen van binh đi Hàm Lợn", { useCache: false, recordMetrics: false });
        assert.strictEqual(rUncertain.mode, "local_privacy_guard");
        assert.strictEqual(rUncertain.security.local_only_privacy, true);

        assert.strictEqual(mockNoCall.capturedBodies.length, 0, "Cả 3 câu khách hàng/tên người phải xử lý cục bộ (0 gọi Gemini)");
      } finally {
        mockNoCall.restore();
      }

      // 4C: Non-customer Gemini call (HDV assignment) still scrubs staff full_name in tool response & never leaks history PII
      const mockHdv = mockHttpsSequence([
        {
          statusCode: 200,
          body: { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "suggest_hdv_assignment", args: { schedule_id: 8 } } }] } }] },
        },
        {
          statusCode: 200,
          body: { candidates: [{ content: { role: "model", parts: [{ text: "Gợi ý HDV trống lịch cho đợt 8: <NAME_1>, <NAME_2>." }] } }] },
        },
      ]);
      try {
        const founderCtx = resolveUserContext({ userId: 1, role: "founder" });
        const outHdv = await orchestrator.run(founderCtx, "Gợi ý HDV nào rảnh cho đợt 8?", { useCache: false, recordMetrics: false });
        assert.strictEqual(outHdv.agent_loop, true);
        const sentHdv = JSON.stringify(mockHdv.capturedBodies);
        assert.ok(!sentHdv.includes("Phạm HDV Một"), "Tên HDV không được gửi lên Gemini");
        assert.ok(sentHdv.includes("<NAME_1>"), "Tên nhân sự trong tool phải được thay bằng <NAME_1>");
      } finally {
        mockHdv.restore();
      }

      console.log("  ✓ PASS: Luồng khách/tên không chắc chắn chạy 100% cục bộ (0 gọi Gemini), sửa RE_CCCD (N13), che tên trong tool HDV");
      passed++;
    }

    // ── TEST 5: /public/chat blocks guest voucher lookup (zero oracle) ──────
    console.log("\n[Test 5] /public/chat chặn khách vãng lai kiểm tra/áp mã voucher (không lộ mã tồn tại hay hết hạn):");
    {
      const { store, toolbox } = createEngine();
      const mockDb = createTransactionalMockPool({
        schedules: [[1, { schedule_id: 1, tour_id: 1, tour_name: "Núi Hàm Lợn (1 ngày)", tour_location: "Sóc Sơn, Hà Nội", label: "Hàm Lợn cuối tuần", start_date: "2027-01-02", end_date: "2027-01-02", max_pax: 20, booked_pax: 10, car_slots: 16, booked_car_pax: 8, base_price: 550000, combo_price: 850000, medal_price: 120000, status: "scheduled" }]],
        vouchers: [{ id: 1, code: "TREK500K", value: 500000, status: "active", expiry_date: "2028-12-31" }],
      });
      store.setPoolForTest(mockDb.pool);

      const guestCtx = { ...resolveUserContext({ role: "guest" }), useLiveDb: true };
      const saleCtx = { ...resolveUserContext({ userId: 6, role: "nv_sale", teamId: 1 }), useLiveDb: true };

      // Guest tries 4 different codes (active, used, expired, fake) -> MUST NOT query DB & MUST return identical note
      const codes = ["TREK500K", "USED100K", "OLD300K", "KHONGTONTAI999"];
      const notes = new Set();
      for (const code of codes) {
        const q = await toolbox.calculate_tour_quote(guestCtx, { tour_name: "Hàm Lợn", pax: 2, transport: "combo", voucher_code: code });
        assert.strictEqual(q.voucher_blocked_for_guest, true, `Guest phải bị chặn tra mã ${code}`);
        assert.strictEqual(q.voucher_discount, 0, "Guest không được áp giảm giá voucher");
        assert.strictEqual(q.voucher_code, null);
        notes.add(q.voucher_note);
      }
      assert.strictEqual(mockDb.stats.voucherQueries, 0, "Guest tuyệt đối KHÔNG được kích hoạt câu SQL truy vấn bảng vouchers!");
      assert.strictEqual(notes.size, 1, "Thông báo trả về phải giống hệt nhau cho mọi mã (không tạo oracle dò mã)");

      // Authenticated Sale STILL applies voucher normally
      const saleQ = await toolbox.calculate_tour_quote(saleCtx, { tour_name: "Hàm Lợn", pax: 2, transport: "combo", voucher_code: "TREK500K" });
      assert.strictEqual(saleQ.voucher_discount, 500000, "Sale đã đăng nhập vẫn áp dụng được mã TREK500K");
      assert.strictEqual(mockDb.stats.voucherQueries, 1);
      store.setPoolForTest(null);

      // End-to-end HTTP test on POST /api/v1/ai/public/chat
      delete process.env.GEMINI_API_KEY;
      const server = http.createServer(app);
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      const port = server.address().port;
      try {
        const rActive = await httpPostJson(port, "/api/v1/ai/public/chat", {
          message: "Báo giá 2 khách Hàm Lợn combo áp mã TREK500K",
          stream: false,
          use_cache: false,
        });
        const rFake = await httpPostJson(port, "/api/v1/ai/public/chat", {
          message: "Báo giá 2 khách Hàm Lợn combo áp mã FAKE9999",
          stream: false,
          use_cache: false,
        });
        const rProbeOnly = await httpPostJson(port, "/api/v1/ai/public/chat", {
          message: "Kiểm tra mã voucher TREK500K còn dùng được không",
          stream: false,
          use_cache: false,
        });
        assert.strictEqual(rActive.status, 200);
        assert.strictEqual(rFake.status, 200);
        assert.strictEqual(rProbeOnly.status, 200);
        assert.strictEqual(rActive.json.data.answer, rFake.json.data.answer, "Phản hồi cho mã thật và mã giả trên /public/chat phải giống hệt nhau");
        assert.ok(!rActive.json.data.answer.includes("500.000"), "Không được lộ mệnh giá voucher cho guest");
        assert.ok(rActive.json.data.answer.includes("không thể kiểm tra hoặc áp mã voucher"));
        assert.ok(rProbeOnly.json.data.answer.includes("không thể kiểm tra hoặc áp mã voucher"));
      } finally {
        server.close();
      }
      console.log("  ✓ PASS: /public/chat chặn hoàn toàn tra cứu voucher (0 SQL vouchers, không lộ mã thật/giả; Sale vẫn dùng bình thường)");
      passed++;
    }

    console.log("\n==================================================================");
    console.log(`  KẾT QUẢ: ${passed}/6 DATA & SECURITY GUARD TESTS PASSED!`);
    console.log("==================================================================");
    process.exit(0);
  } finally {
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origProv === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = origProv;
  }
}

runTests().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
