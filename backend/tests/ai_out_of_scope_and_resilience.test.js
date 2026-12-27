"use strict";

/**
 * Tests for Review Items B) & C):
 * 1. Out-of-scope rejection in fallback mode (D10 + 10 additional OOS queries = 11 total):
 *    - MUST return "ngoài phạm vi trợ lý" message
 *    - MUST have ZERO citations (citations.length === 0)
 * 2. Resilience when `embeddings_cache.json` is missing and when cache directory is read-only / unwritable:
 *    - App & HybridRetriever start normally without crashing
 *    - saveEmbeddingsCache() & ensureGeminiEmbeddings() warn instead of throwing on EACCES/EROFS
 *
 * Run: ALLOW_DB_MISSING_FOR_UNIT_TEST=true node backend/tests/ai_out_of_scope_and_resilience.test.js
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const https = require("https");
const { EventEmitter } = require("events");

process.env.ALLOW_DB_MISSING_FOR_UNIT_TEST = "true";
delete process.env.GEMINI_API_KEY;
delete process.env.LLM_API_KEY;
process.env.LLM_PROVIDER = "gemini";

const config = require("../src/ai/config");
const { saveEmbeddingsCache } = require("../src/ai/rag/ingest");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { _internal } = require("../src/ai/ai.controller");
const { stripAccents } = require("../src/ai/rag/tokenizerVi");

const OUT_OF_SCOPE_QUERIES = [
  "Hôm nay giá cổ phiếu Apple và tỷ giá USD/JPY ở Tokyo là bao nhiêu?",
  "Giá vàng SJC và Bitcoin hôm nay tăng hay giảm?",
  "Tỷ giá EUR/VND ngân hàng Vietcombank hôm nay là bao nhiêu?",
  "Tin tức thời sự bầu cử tổng thống Mỹ mới nhất hôm nay?",
  "Viết giúp tôi đoạn code Python sắp xếp nhanh Quicksort",
  "Tôi bị đau đầu sốt cao 39 độ nên uống thuốc kháng sinh gì?",
  "Tối nay đội tuyển bóng đá Việt Nam đá với Thái Lan lúc mấy giờ?",
  "Cách nấu phở bò Hà Nội ngon chuẩn vị tại nhà?",
  "Giải phương trình bậc hai x^2 - 5x + 6 = 0 giúp tôi",
  "Thủ tục sang tên sổ đỏ nhà đất năm 2026 gồm những giấy tờ gì?",
  "So sánh iPhone 16 Pro Max và Samsung Galaxy S25 Ultra?",
];

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - OUT-OF-SCOPE (11) & READ-ONLY RESILIENCE TESTS    ");
  console.log("==================================================================");

  let passed = 0;

  // Test 1: 11 Out-of-scope queries return "ngoài phạm vi trợ lý" with 0 citations
  console.log(`\n[Test 1] Kiểm tra ${OUT_OF_SCOPE_QUERIES.length} câu ngoài phạm vi (D10 + 10 câu mới):`);
  {
    const guest = resolveUserContext({ role: "guest" });
    for (let i = 0; i < OUT_OF_SCOPE_QUERIES.length; i++) {
      const q = OUT_OF_SCOPE_QUERIES[i];
      const out = await _internal.orchestrator.run(guest, q, {
        useCache: false,
        enableLiveLlm: false,
        recordMetrics: false,
      });
      const ansFold = stripAccents(String(out.answer || "").toLowerCase());
      assert.strictEqual(
        (out.citations || []).length,
        0,
        `OOS${i + 1} KHÔNG được kèm trích dẫn! Nhận được: ${JSON.stringify(out.citations)} | q="${q}"`
      );
      assert.ok(
        ansFold.includes("ngoai pham vi tro ly"),
        `OOS${i + 1} phải báo "ngoài phạm vi trợ lý"! Nhận được: "${out.answer}"`
      );
      console.log(`  ✓ OOS${String(i + 1).padStart(2, "0")}: 0 citations | từ chối đúng | "${q.slice(0, 48)}..."`);
    }
    passed++;
  }

  // Test 1B: 15 short / abbreviated IN-DOMAIN queries must NOT be wrongly rejected
  console.log("\n[Test 1B] Kiểm tra 15 câu hỏi ngắn / nói tắt TRONG phạm vi (không từ chối nhầm):");
  {
    const SHORT_IN_DOMAIN = [
      { role: "guest", q: "giá tour?" },
      { role: "guest", q: "mai mưa không" },
      { role: "guest", q: "còn chỗ ko" },
      { role: "guest", q: "đặt cọc bao nhiêu" },
      { role: "guest", q: "hủy tour sao" },
      { role: "guest", q: "mang gì đi leo núi" },
      { role: "guest", q: "đi 1 mình dc ko" },
      { role: "guest", q: "Hàm Lợn mấy km" },
      { role: "nv_sale", q: "hoa hồng s4" },
      { role: "guest", q: "voucher hạn bn" },
      { role: "guest", q: "Tà Xùa còn xe ko" },
      { role: "guest", q: "Lảo Thẩn dễ ko" },
      { role: "guest", q: "cọc 50% là sao" },
      { role: "guest", q: "tất toán trước mấy giờ" },
      { role: "guest", q: "review Hàm Lợn" },
    ];
    for (let i = 0; i < SHORT_IN_DOMAIN.length; i++) {
      const item = SHORT_IN_DOMAIN[i];
      const ctx = resolveUserContext({
        userId: item.role === "nv_sale" ? 6 : null,
        role: item.role,
        teamId: item.role === "nv_sale" ? 1 : null,
      });
      const out = await _internal.orchestrator.run(ctx, item.q, {
        useCache: false,
        enableLiveLlm: false,
        recordMetrics: false,
      });
      const ansFold = stripAccents(String(out.answer || "").toLowerCase());
      assert.strictEqual(
        ansFold.includes("ngoai pham vi tro ly"),
        false,
        `Câu ngắn trong phạm vi S${i + 1} BỊ TỪ CHỐI NHẦM: "${item.q}" -> "${out.answer}"`
      );
      console.log(`  ✓ S${String(i + 1).padStart(2, "0")}: OK | "${item.q}"`);
    }
    passed++;
  }

  // Test 2: App & retriever run normally when embeddings_cache.json is missing
  console.log("\n[Test 2] Khởi động & trả lời khi embeddings_cache.json chưa tồn tại:");
  {
    const missingCachePath = path.join(os.tmpdir(), `nonexistent_touros_cache_${Date.now()}.json`);
    assert.strictEqual(fs.existsSync(missingCachePath), false);
    const ret = new HybridRetriever(config.kbDir, { embeddingsCachePath: missingCachePath });
    assert.ok(ret.fileCount >= 14, `Kỳ vọng >= 14 tài liệu KB, thực tế ${ret.fileCount}`);
    assert.strictEqual(ret.denseVectors, null);
    const sr = await ret.search("Chính sách đặt cọc bao nhiêu phần trăm và hạn tất toán?", {
      allowedAccessLevels: ["public"],
      topK: 3,
      mode: "hybrid_rerank",
    });
    assert.strictEqual(sr.hasSufficientContext, true);
    assert.strictEqual(sr.fallbackMode, true);
    assert.strictEqual(sr.results[0].doc_id, "POL-BOOKING-2026");
    console.log("  ✓ PASS: Thiếu embeddings_cache.json -> không sập, chạy fallback và trích dẫn đúng POL-BOOKING-2026");
    passed++;
  }

  // Test 3: Read-only / unwritable cache directory (simulated EACCES) warns and NEVER crashes
  console.log("\n[Test 3] Thư mục cache không ghi được (giả lập EACCES) -> cảnh báo, không sập:");
  {
    const origWriteFileSync = fs.writeFileSync;
    const origWarn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    fs.writeFileSync = () => {
      const err = new Error("EACCES: permission denied, open '/readonly/embeddings_cache.json'");
      err.code = "EACCES";
      throw err;
    };
    try {
      const res = saveEmbeddingsCache("/readonly/embeddings_cache.json", "gemini-embedding-001", "abc", { "DOC#01": [0.1, 0.2] });
      assert.strictEqual(res.saved, false);
      assert.ok(String(res.warning || "").includes("EACCES"));
      assert.ok(warnings.some((w) => w.includes("AI CACHE WARNING")), "Phải ghi log cảnh báo khi không ghi được cache");
    } finally {
      fs.writeFileSync = origWriteFileSync;
      console.warn = origWarn;
    }

    // Also test through ensureGeminiEmbeddings() with mocked HTTPS
    const origKey = process.env.GEMINI_API_KEY;
    const origRequest = https.request;
    const origWrite2 = fs.writeFileSync;
    const origWarn2 = console.warn;
    const warnings2 = [];
    console.warn = (...args) => warnings2.push(args.join(" "));
    fs.writeFileSync = () => {
      const err = new Error("EROFS: read-only file system");
      err.code = "EROFS";
      throw err;
    };
    https.request = (_opts, cb) => {
      const req = new EventEmitter();
      let raw = "";
      req.write = (c) => (raw += String(c));
      req.destroy = () => {};
      req.end = () => {
        const parsed = JSON.parse(raw || "{}");
        const n = Array.isArray(parsed.requests) ? parsed.requests.length : 0;
        const embeddings = Array.from({ length: n }, () => ({ values: [0.1, 0.2, 0.3] }));
        const res = new EventEmitter();
        res.statusCode = 200;
        process.nextTick(() => {
          cb(res);
          res.emit("data", Buffer.from(JSON.stringify({ embeddings }), "utf8"));
          res.emit("end");
        });
      };
      return req;
    };
    try {
      process.env.GEMINI_API_KEY = "AIzaSyMockReadOnlyTest12345";
      const ret = new HybridRetriever(config.kbDir, {
        embeddingsCachePath: path.join(os.tmpdir(), `ro_cache_${Date.now()}.json`),
      });
      const embRes = await ret.ensureGeminiEmbeddings();
      assert.strictEqual(embRes.ok, true, "Không được sập khi ghi đĩa bị EROFS");
      assert.strictEqual(embRes.source, "gemini_api_memory_only");
      assert.ok(String(embRes.cache_write_warning || "").includes("EROFS"));
      assert.ok(warnings2.length > 0, "Phải in cảnh báo khi không ghi được đĩa");
    } finally {
      https.request = origRequest;
      fs.writeFileSync = origWrite2;
      console.warn = origWarn2;
      if (origKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = origKey;
    }

    console.log("  ✓ PASS: EACCES/EROFS -> cảnh báo rõ, không sập, chuyển sang memory-only/fallback an toàn");
    passed++;
  }

  // Test 4: Demo routes require Founder JWT + rate limit headers + default AI_DEMO_MODE=false
  console.log("\n[Test 4] Kiểm tra khóa bảo mật Founder-only trên /demo* & mặc định AI_DEMO_MODE=false:");
  {
    const origDemoMode = process.env.AI_DEMO_MODE;
    delete process.env.AI_DEMO_MODE;
    assert.strictEqual(config.isDemoModeEnabled(), false, "Mặc định AI_DEMO_MODE phải là false");

    const app = require("../app");
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const req = (method, p, body) =>
      new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const r = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: p,
            method,
            headers: data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {},
          },
          (res) => {
            let raw = "";
            res.on("data", (c) => (raw += c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, raw }));
          }
        );
        r.on("error", reject);
        if (data) r.write(data);
        r.end();
      });
    try {
      process.env.AI_DEMO_MODE = "true";
      const unauthRes = await req("GET", "/api/v1/ai/demo-users");
      assert.strictEqual(unauthRes.status, 401, "Người chưa đăng nhập gọi /demo-users phải bị chặn 401");
      assert.ok(unauthRes.headers["ratelimit-limit"] || unauthRes.headers["x-ratelimit-limit"], "Phải có header rate-limit trên /demo-users");

      for (const [m, p, b] of [
        ["GET", "/api/v1/ai/demo-users", null],
        ["POST", "/api/v1/ai/demo/chat", { message: "test", role: "founder" }],
        ["POST", "/api/v1/ai/demo/drafts/drf_fake/confirm", { role: "founder" }],
        ["POST", "/api/v1/ai/demo/drafts/drf_fake/cancel", { role: "founder" }],
        ["GET", "/api/v1/ai/demo/metrics", null],
        ["GET", "/api/v1/ai/demo/audit-logs?role=founder", null],
        ["GET", "/api/v1/ai/demo/notifications?role=founder", null],
      ]) {
        const r401 = await req(m, p, b);
        assert.strictEqual(r401.status, 401, `${m} ${p} không có JWT phải trả 401, nhận ${r401.status}`);
      }
      console.log(`  ✓ PASS: Mặc định AI_DEMO_MODE=false; có RateLimit header (limit=${unauthRes.headers["ratelimit-limit"] || unauthRes.headers["x-ratelimit-limit"]}); 7/7 route /demo* chặn người chưa đăng nhập (401)`);
      passed++;
    } finally {
      server.close();
      if (origDemoMode === undefined) delete process.env.AI_DEMO_MODE;
      else process.env.AI_DEMO_MODE = origDemoMode;
    }
  }

  console.log("\n==================================================================");
  console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA TẤT CẢ ${passed}/5 NHÓM KIỂM THỬ (B & C & DEMO)!`);
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
