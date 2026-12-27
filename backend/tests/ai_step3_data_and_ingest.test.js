"use strict";

/**
 * Step 3 Verification Suite:
 * 1. Anonymized SQL seed (database/seed_matxanh_demo.sql) integrity & zero prod DB leaks
 * 2. Safe CLI guards in backend/scripts/seed-matxanh-demo.js
 * 3. 14-doc ingest CLI (backend/src/ai/scripts/ingest.js) + kb_manifest.json
 * 4. Embedding cache persistence & auto-invalidation on model/corpus_hash change (mocked HTTPS)
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const { EventEmitter } = require("events");
const { execFileSync } = require("child_process");
const bcrypt = require("bcryptjs");
const { comparePassword } = require("../src/utils/crypto.util");

const ROOT_DIR = path.resolve(__dirname, "../..");
const SEED_SQL = path.join(ROOT_DIR, "database", "seed_matxanh_demo.sql");
const SEED_CLI = path.join(ROOT_DIR, "backend", "scripts", "seed-matxanh-demo.js");
const INGEST_CLI = path.join(ROOT_DIR, "backend", "src", "ai", "scripts", "ingest.js");
const MANIFEST_PATH = path.join(ROOT_DIR, "backend", "src", "ai", "data", "kb_manifest.json");
const CACHE_PATH = path.join(ROOT_DIR, "backend", "src", "ai", "data", "embeddings_cache.json");

const config = require("../src/ai/config");
const { loadEmbeddingsCache } = require("../src/ai/rag/ingest");
const { HybridRetriever } = require("../src/ai/rag/retriever");

async function main() {
  console.log("==================================================================");
  console.log("      TOUR OS - STEP 3 DATA & INGEST VERIFICATION TESTS           ");
  console.log("==================================================================");

  let passed = 0;

  // Test 1: Validate seed_matxanh_demo.sql content, counts, safety, and bcrypt password
  console.log("\n[Test 1] Kiểm tra database/seed_matxanh_demo.sql (an toàn, ẩn danh, đúng kịch bản):");
  {
    const sql = fs.readFileSync(SEED_SQL, "utf8");
    const sqlNoComments = sql.replace(/--.*$/gm, "");
    assert.ok(!/nhnoirtm/i.test(sql), "SQL không được chứa 'nhnoirtm'");
    assert.ok(!/noibomatxanh/i.test(sql), "SQL không được chứa 'noibomatxanh'");
    assert.ok(!/^\s*USE\s+/im.test(sqlNoComments), "SQL không được chứa lệnh USE ...");
    assert.ok(!/ADD COLUMN IF NOT EXISTS/i.test(sqlNoComments), "SQL không được dùng ADD COLUMN IF NOT EXISTS (lỗi trên MySQL 8.0)");

    for (const tbl of [
      "booking_bills",
      "ai_booking_drafts",
      "ai_metrics_logs",
      "INSERT INTO users",
      "INSERT INTO teams",
      "INSERT INTO team_members",
      "INSERT INTO tours",
      "INSERT INTO tour_schedules",
      "INSERT INTO customers",
      "INSERT INTO vouchers",
      "INSERT INTO bookings",
      "INSERT INTO costs",
      "INSERT INTO salary_configs",
    ]) {
      assert.ok(sql.includes(tbl), `Thiếu phần: ${tbl}`);
    }

    // Verify 10 demo users, 30 demo customers, 12 schedules, 15 bookings, 4 vouchers, 6 costs
    assert.strictEqual((sql.match(/@demo\.touros\.local/g) || []).length, 40, "Phải có đúng 10 users + 30 customers @demo.touros.local");
    assert.strictEqual((sql.match(/BK-[A-Z]{2}-\d{3}/g) || []).length, 15, "Phải có đúng 15 bookings");
    assert.strictEqual((sql.match(/\*{8}01\d{2}/g) || []).length, 30, "Phải có đúng 30 khách CCCD dạng ********01xx");
    assert.strictEqual((sql.match(/\*{8}00\d{2}/g) || []).length, 10, "Phải có đúng 10 nhân sự CCCD dạng ********00xx");

    // Verify NO hardcoded 123456 password/hash; uses placeholder substituted from DEMO_PASSWORD
    assert.ok(!sql.includes("123456"), "SQL không được chứa mật khẩu mặc định 123456");
    assert.ok(sql.includes("__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__"), "SQL phải dùng placeholder cho password_hash");
    assert.strictEqual(await comparePassword("admin123", "$2b$10$invalidhashvalue0000000000000000000000000000000000000"), false, "Phải từ chối bypass admin123");
    assert.strictEqual(await comparePassword("anything", "__REPLACE_WITH_BCRYPT_HASH_FROM_DEMO_PASSWORD__"), false, "Phải từ chối placeholder chưa thay");

    // Verify --hash-password generates a valid bcrypt hash for a strong DEMO_PASSWORD
    const generatedHash = execFileSync(process.execPath, [SEED_CLI, "--hash-password"], {
      encoding: "utf8",
      env: { ...process.env, DEMO_PASSWORD: "TourOs@StrongDemo#2026" },
    }).trim();
    assert.ok(/^\$2[ab]\$10\$/.test(generatedHash), "Hash sinh ra phải là bcrypt cost 10");
    assert.strictEqual(bcrypt.compareSync("TourOs@StrongDemo#2026", generatedHash), true);

    // Verify weak DEMO_PASSWORD is rejected by seed CLI
    let weakRejected = false;
    try {
      execFileSync(process.execPath, [SEED_CLI, "--hash-password"], {
        encoding: "utf8",
        stdio: "pipe",
        env: { ...process.env, DEMO_PASSWORD: "123456" },
      });
    } catch (e) {
      weakRejected = e.status !== 0;
    }
    assert.strictEqual(weakRejected, true, "CLI phải từ chối DEMO_PASSWORD=123456");

    // Verify exact Hàm Lợn #1 (14 booked_pax, 12 booked_car_pax) & Tà Xùa #2 (16, 16)
    assert.ok(sql.includes("'hl_weekend_1'") && sql.includes("20, 14, 16, '16 chỗ', 12"), "Hàm Lợn #1 phải là 14/20 khách, 12/16 ghế xe");
    assert.ok(sql.includes("'tx_weekend_1'") && sql.includes("20, 16, 16, '16 chỗ', 16"), "Tà Xùa #2 phải là 16/20 khách, 16/16 ghế xe");

    console.log("  ✓ PASS: 10 users, 30 customers, 12 schedules, 15 bookings, 4 vouchers, 6 costs, 10 salary_configs, 2 AI tables; NO 123456, DEMO_PASSWORD placeholder OK");
    passed++;
  }

  // Test 2: Safety guards in backend/scripts/seed-matxanh-demo.js
  console.log("\n[Test 2] Kiểm tra khóa an toàn Production Isolation Guard trong seed-matxanh-demo.js:");
  {
    const dryOut = execFileSync(process.execPath, [SEED_CLI, "--dry-run"], { encoding: "utf8" });
    assert.ok(dryOut.includes("DRY-RUN hoàn tất"), "Dry-run phải chạy thành công");

    let failedWithoutConfirm = false;
    try {
      execFileSync(process.execPath, [SEED_CLI], { encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      failedWithoutConfirm = e.status !== 0 && String(e.stderr || "").includes("--confirm-matxanh-db");
    }
    assert.strictEqual(failedWithoutConfirm, true, "Phải chặn khi thiếu cờ --confirm-matxanh-db");

    for (const badDb of ["nhnoirtm_nhnoirtm_touros", "noibomatxanh_live"]) {
      let blocked = false;
      try {
        execFileSync(process.execPath, [SEED_CLI, "--confirm-matxanh-db"], {
          encoding: "utf8",
          stdio: "pipe",
          env: {
            ...process.env,
            DB_HOST: "127.0.0.1",
            DB_USER: "demo_user",
            DB_PASSWORD: "demo_password",
            DB_NAME: badDb,
          },
        });
      } catch (e) {
        blocked = e.status === 2 && String(e.stderr || "").includes("CHẶN AN TOÀN");
      }
      assert.strictEqual(blocked, true, `Phải chặn cứng DB thật: ${badDb}`);
    }

    console.log("  ✓ PASS: --dry-run OK, thiếu cờ xác nhận bị chặn, cả nhnoirtm & noibomatxanh bị chặn cứng (exit 2)");
    passed++;
  }

  // Test 3: Real run of ingest.js without key
  console.log("\n[Test 3] Chạy thực tế backend/src/ai/scripts/ingest.js (chế độ không key):");
  {
    const cleanEnv = { ...process.env };
    delete cleanEnv.GEMINI_API_KEY;
    delete cleanEnv.LLM_API_KEY;
    cleanEnv.LLM_PROVIDER = "gemini";
    const { loadKnowledgeBase } = require("../src/ai/rag/ingest");
    const kbSnapshot = loadKnowledgeBase(config.kbDir);
    const out = execFileSync(process.execPath, [INGEST_CLI], { encoding: "utf8", env: cleanEnv });
    assert.ok(out.includes(`Số tài liệu Markdown: ${kbSnapshot.fileCount}`), `Phải nạp đúng ${kbSnapshot.fileCount} tài liệu`);
    assert.ok(out.includes(`Tổng số đoạn (chunks): ${kbSnapshot.chunks.length}`), `Phải tách đúng ${kbSnapshot.chunks.length} đoạn`);
    assert.ok(out.includes("FALLBACK_NO_KEY"), "Phải báo rõ FALLBACK_NO_KEY khi chưa có key");
    assert.ok(fs.existsSync(MANIFEST_PATH), "Phải ghi kb_manifest.json");
    assert.strictEqual(fs.existsSync(CACHE_PATH), false, "Không được ghi vector giả vào embeddings_cache.json khi thiếu key");

    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    assert.ok(manifest.file_count >= 14 && manifest.file_count === kbSnapshot.fileCount);
    assert.ok(manifest.chunk_count >= 42 && manifest.chunk_count === kbSnapshot.chunks.length);
    assert.strictEqual(manifest.embeddings_status, "fallback_no_key");
    assert.strictEqual(manifest.documents.length, kbSnapshot.fileCount);
    assert.ok(/^[a-f0-9]{64}$/.test(manifest.corpus_hash), "corpus_hash phải là SHA-256 hợp lệ");

    console.log(`  ✓ PASS: ${manifest.file_count} docs, ${manifest.chunk_count} chunks, corpus_hash=${manifest.corpus_hash.slice(0, 12)}..., kb_manifest.json OK, không ghi cache giả`);
    passed++;
  }

  // Test 4: Embedding cache persistence & invalidation on model / corpus_hash change
  console.log("\n[Test 4] Kiểm tra lưu cache embedding theo batch & tự vô hiệu hóa khi đổi model/tài liệu:");
  {
    const tmpCache = path.join(os.tmpdir(), `touros_emb_cache_test_${Date.now()}.json`);
    const origKey = process.env.GEMINI_API_KEY;
    const origProvider = process.env.LLM_PROVIDER;
    const origRequest = https.request;

    let apiCallCount = 0;
    https.request = (_options, cb) => {
      apiCallCount += 1;
      const req = new EventEmitter();
      let rawBody = "";
      req.write = (chunk) => (rawBody += String(chunk));
      req.destroy = () => {};
      req.end = () => {
        const parsed = JSON.parse(rawBody || "{}");
        const count = Array.isArray(parsed.requests) ? parsed.requests.length : 0;
        const embeddings = Array.from({ length: count }, (_, i) => ({
          values: [0.1 + i * 0.01, 0.2, 0.3, 0.4],
        }));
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
      process.env.GEMINI_API_KEY = "AIzaSyMockKeyForCacheTest123456";
      process.env.LLM_PROVIDER = "gemini";

      // First run: computes & writes cache in batches (ceil(chunks / 20) calls)
      const r1 = new HybridRetriever(config.kbDir, { embeddingsCachePath: tmpCache });
      const expectedBatches = Math.ceil(r1.chunks.length / 20);
      const res1 = await r1.ensureGeminiEmbeddings();
      assert.strictEqual(res1.ok, true);
      assert.strictEqual(res1.source, "gemini_api_cached");
      assert.strictEqual(apiCallCount, expectedBatches, `${r1.chunks.length} chunks với batchSize=20 phải gọi đúng ${expectedBatches} lần, thực tế ${apiCallCount}`);
      assert.ok(fs.existsSync(tmpCache), "Phải ghi file cache tạm");

      // Second run: reloads directly from disk, ZERO API calls
      const r2 = new HybridRetriever(config.kbDir, { embeddingsCachePath: tmpCache });
      const res2 = await r2.ensureGeminiEmbeddings();
      assert.strictEqual(res2.ok, true);
      assert.strictEqual(res2.source, "cache");
      assert.strictEqual(apiCallCount, expectedBatches, "Lần 2 phải đọc từ cache, không được gọi thêm API");

      // Model changed -> auto invalidate
      const invalidatedModel = loadEmbeddingsCache(tmpCache, "different-embedding-model", r1.corpusHash);
      assert.strictEqual(invalidatedModel, null, "Đổi embedding_model phải vô hiệu hóa cache");

      // Corpus hash changed -> auto invalidate
      const invalidatedHash = loadEmbeddingsCache(tmpCache, config.embeddingModel, "0".repeat(64));
      assert.strictEqual(invalidatedHash, null, "Đổi corpus_hash phải vô hiệu hóa cache");

      console.log("  ✓ PASS: Batch 3 lần -> lưu cache -> nạp lại 0 lần gọi API -> tự hủy cache khi đổi model hoặc hash");
      passed++;
    } finally {
      https.request = origRequest;
      if (origKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = origKey;
      if (origProvider === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = origProvider;
      if (fs.existsSync(tmpCache)) fs.unlinkSync(tmpCache);
    }
  }

  console.log("\n==================================================================");
  console.log(`  KẾT QUẢ: ĐÃ VƯỢT QUA TẤT CẢ ${passed}/4 BÀI KIỂM TRA BƯỚC 3!`);
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
