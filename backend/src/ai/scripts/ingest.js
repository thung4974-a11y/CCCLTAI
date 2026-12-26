"use strict";

/**
 * CLI: Ingest 14 Markdown Knowledge Base Documents & Precompute/Cache Gemini Embeddings.
 * - Pure Node.js 18+ (zero native addons, zero Python).
 * - Writes `backend/src/ai/data/kb_manifest.json` with doc list + SHA-256 corpus_hash.
 * - Writes `backend/src/ai/data/embeddings_cache.json` ONLY when valid GEMINI_API_KEY is available
 *   (includes `embedding_model` + `corpus_hash` so cache invalidates automatically on change).
 * - Never writes fake/dummy vectors to the cache file when running without an API key.
 *
 * Usage:
 *   npm run ai:ingest              (from backend/)
 *   node src/ai/scripts/ingest.js --force
 */

const fs = require("fs");
const path = require("path");
const config = require("../config");
const { loadKnowledgeBase, loadEmbeddingsCache } = require("../rag/ingest");
const { HybridRetriever } = require("../rag/retriever");

const args = new Set(process.argv.slice(2));
const forceRecompute = args.has("--force");

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - KNOWLEDGE BASE INGEST & EMBEDDING CACHE BUILDER   ");
  console.log("==================================================================");

  const loaded = loadKnowledgeBase(config.kbDir, {
    maxChunkTokens: 500,
    overlapRatio: 0.15,
    sanitizeInjections: true,
  });

  const docsMap = new Map();
  const accessDist = { public: 0, internal: 0, management: 0 };
  for (const c of loaded.chunks) {
    accessDist[c.access_level] = (accessDist[c.access_level] || 0) + 1;
    if (!docsMap.has(c.doc_id)) {
      docsMap.set(c.doc_id, {
        doc_id: c.doc_id,
        title: c.title,
        category: c.category,
        access_level: c.access_level,
        source_path: c.source_path,
        chunks: 0,
      });
    }
    docsMap.get(c.doc_id).chunks += 1;
  }

  console.log(`📁 Thư mục tri thức: ${config.kbDir}`);
  console.log(`📄 Số tài liệu Markdown: ${loaded.fileCount}`);
  console.log(`🧩 Tổng số đoạn (chunks): ${loaded.chunks.length}`);
  console.log(`🔐 Phân bố access_level: public=${accessDist.public}, internal=${accessDist.internal}, management=${accessDist.management}`);
  console.log(`🔑 Embedding model: ${config.embeddingModel}`);
  console.log(`#️⃣ SHA-256 corpus_hash: ${loaded.corpusHash}`);

  const existingCache = forceRecompute
    ? null
    : loadEmbeddingsCache(config.embeddingsCachePath, config.embeddingModel, loaded.corpusHash);

  let embeddingStatus = "not_cached";
  if (existingCache) {
    embeddingStatus = "cache_valid_skipped";
    console.log(`\n✅ CACHE_VALID_SKIPPED: ${config.embeddingsCachePath}`);
    console.log(`   Cache khớp cả model (${existingCache.embedding_model}) và corpus_hash (${existingCache.chunk_count} vectors). Không gọi lại Gemini API.`);
  } else if (!config.hasGeminiKey() || config.isForceFallback()) {
    embeddingStatus = "fallback_no_key";
    console.log("\nℹ️ FALLBACK_NO_KEY: Chưa có GEMINI_API_KEY (hoặc LLM_PROVIDER=mock) nên chưa tính vector Gemini.");
    console.log("   Hệ thống vẫn chạy ổn định bằng BM25 + TF-IDF/char-ngram. Khi nạp key, chỉ cần chạy lại: npm run ai:ingest");
  } else {
    console.log(`\n🔄 Đang gọi Gemini batchEmbedContents (${config.embeddingModel}) cho ${loaded.chunks.length} đoạn...`);
    const retriever = new HybridRetriever(config.kbDir, {
      embeddingsCachePath: config.embeddingsCachePath,
    });
    if (forceRecompute) {
      retriever.denseVectors = null;
      retriever.denseModel = null;
    }
    const res = await retriever.ensureGeminiEmbeddings();
    if (res.ok) {
      embeddingStatus = "gemini_api_cached";
      console.log(`✅ Đã tính và lưu ${res.chunkCount} vector vào ${config.embeddingsCachePath} (model=${res.model}).`);
    } else {
      embeddingStatus = `fallback_error:${res.reason}`;
      console.log(`⚠️ Không thể gọi Gemini API (${res.reason}: ${res.error || "no detail"}). Chưa ghi cache lỗi; hệ thống sẽ tự dùng fallback.`);
    }
  }

  const manifestPath = path.join(config.dataDir, "kb_manifest.json");
  const manifest = {
    updated_at: new Date().toISOString(),
    file_count: loaded.fileCount,
    chunk_count: loaded.chunks.length,
    access_distribution: accessDist,
    embedding_model: config.embeddingModel,
    corpus_hash: loaded.corpusHash,
    embeddings_cache_path: path.basename(config.embeddingsCachePath),
    embeddings_status: embeddingStatus,
    documents: Array.from(docsMap.values()),
  };
  try {
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
    console.log(`📝 Đã ghi manifest: ${manifestPath}`);
  } catch (err) {
    console.warn(`⚠️ Không thể ghi manifest (${manifestPath}): ${err.message}. Tiếp tục ở chế độ fallback.`);
  }
}

main().catch((err) => {
  console.error("❌ Lỗi ingest:", err.message);
  process.exit(1);
});
