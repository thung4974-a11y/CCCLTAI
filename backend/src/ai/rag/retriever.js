"use strict";

/**
 * Pure JavaScript Hybrid RAG Retriever (Node 18+, zero native addons).
 * - Strict `access_level` pre-filtering BEFORE ranking.
 * - Uses Gemini embeddings (`gemini-embedding-001`) cached on disk when available.
 * - Automatically falls back to pure-JS TF-IDF + char n-gram cosine + Okapi BM25 when
 *   no GEMINI_API_KEY is configured or the API fails.
 * - Supports 4 modes for ablation: vector | bm25 | hybrid | hybrid_rerank.
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const { loadKnowledgeBase, loadEmbeddingsCache, saveEmbeddingsCache } = require("./ingest");
const { stripAccents, tokenizeVi } = require("./tokenizerVi");

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function charNgrams(text, minN = 3, maxN = 4) {
  const s = ` ${stripAccents(String(text || "").toLowerCase()).replace(/\s+/g, " ").trim()} `;
  const map = new Map();
  for (let n = minN; n <= maxN; n++) {
    for (let i = 0; i <= s.length - n; i++) {
      const g = s.slice(i, i + n);
      map.set(g, (map.get(g) || 0) + 1);
    }
  }
  return map;
}

function sparseCosine(mapA, mapB) {
  if (!mapA.size || !mapB.size) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of mapA.entries()) {
    na += v * v;
    const bv = mapB.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of mapB.values()) nb += v * v;
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const DOMAIN_ANCHOR_RE = /\b(ham lon|ta xua|lao than|ta lien|bach moc|ky quan san|trekking|leo nui|dat coc|hoan huy|huy tour|hoan tien|bo coc|voucher|hoa hong|sale ?[1-5]?|sl[1-5]|hdv|tour|ghep doan|1 minh|mot minh|huy chuong|slot xe|cho xe|tat toan|cccd|sop|giay trekking|giay leo nui|ao mua|bao hiem|do can mang|mang gi|chuan bi|review|danh gia|lich trinh|bang gia|bao gia|thoi tiet|lo trinh|matxanh|touros|\bcoc\b)\b/;

function hasTourOsDomainAnchor(query) {
  const s = stripAccents(String(query || "").toLowerCase());
  return DOMAIN_ANCHOR_RE.test(s);
}

class HybridRetriever {
  constructor(kbDir = config.kbDir, options = {}) {
    this.kbDir = kbDir;
    this.maxChunkTokens = options.maxChunkTokens || 500;
    this.overlapRatio = options.overlapRatio !== undefined ? options.overlapRatio : 0.15;
    this.sanitizeInjections = options.sanitizeInjections !== false;
    this.embeddingsCachePath = options.embeddingsCachePath || config.embeddingsCachePath;

    const loaded = loadKnowledgeBase(this.kbDir, {
      maxChunkTokens: this.maxChunkTokens,
      overlapRatio: this.overlapRatio,
      sanitizeInjections: this.sanitizeInjections,
    });
    this.chunks = loaded.chunks;
    this.corpusHash = loaded.corpusHash;
    this.fileCount = loaded.fileCount;

    this.denseVectors = null; // Map chunk_id -> number[] (when Gemini embeddings ready)
    this.denseModel = null;
    this._buildLexicalIndices();
    this._tryLoadCachedEmbeddings();
  }

  _buildLexicalIndices() {
    this.bm25Tokens = [];
    this.bm25Tf = [];
    this.charMaps = [];
    this.wordIdf = new Map();
    const df = new Map();

    for (const c of this.chunks) {
      const rich = `${c.title} ${c.section_heading} ${c.tags.join(" ")} ${c.content}`;
      const toks = tokenizeVi(rich, true);
      this.bm25Tokens.push(toks);
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      this.bm25Tf.push(tf);
      for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
      this.charMaps.push(charNgrams(rich, 3, 4));
    }

    this.N = Math.max(1, this.chunks.length);
    this.avgdl = this.bm25Tokens.reduce((acc, t) => acc + t.length, 0) / this.N;
    this.idf = new Map();
    for (const [term, freq] of df.entries()) {
      const score = Math.log(1 + (this.N - freq + 0.5) / (freq + 0.5));
      this.idf.set(term, score);
      this.wordIdf.set(term, Math.log((this.N + 1) / (freq + 1)) + 1);
    }

    // Build sparse TF-IDF vectors for pure-JS fallback vector search
    this.tfidfMaps = this.bm25Tf.map((tf) => {
      const vec = new Map();
      for (const [term, freq] of tf.entries()) {
        const w = (1 + Math.log(freq)) * (this.wordIdf.get(term) || 1);
        vec.set(term, w);
      }
      return vec;
    });
  }

  _tryLoadCachedEmbeddings() {
    const cached = loadEmbeddingsCache(this.embeddingsCachePath, config.embeddingModel, this.corpusHash);
    if (cached && cached.vectors) {
      const valid = this.chunks.every((c) => Array.isArray(cached.vectors[c.chunk_id]));
      if (valid) {
        this.denseVectors = cached.vectors;
        this.denseModel = cached.embedding_model;
      }
    }
  }

  async ensureGeminiEmbeddings() {
    if (this.denseVectors && this.denseModel === config.embeddingModel) {
      return { ok: true, source: "cache", model: this.denseModel, chunkCount: this.chunks.length };
    }
    this._tryLoadCachedEmbeddings();
    if (this.denseVectors && this.denseModel === config.embeddingModel) {
      return { ok: true, source: "cache", model: this.denseModel, chunkCount: this.chunks.length };
    }
    if (!config.hasGeminiKey() || config.isForceFallback()) {
      return { ok: false, source: "fallback", reason: "missing_api_key" };
    }

    const texts = this.chunks.map((c) => `${c.title}\n${c.section_heading}\n${c.content}`);
    const vectorsMap = {};
    const batchSize = 20;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const res = await geminiClient.batchEmbedContents(slice, config.embeddingModel);
      if (!res.ok) {
        return { ok: false, source: "fallback", reason: res.fallbackReason, error: res.error };
      }
      for (let j = 0; j < slice.length; j++) {
        vectorsMap[this.chunks[i + j].chunk_id] = res.embeddings[j];
      }
    }

    this.denseVectors = vectorsMap;
    this.denseModel = config.embeddingModel;
    const savedRes = saveEmbeddingsCache(this.embeddingsCachePath, this.denseModel, this.corpusHash, vectorsMap);
    if (savedRes && savedRes.saved === false) {
      return {
        ok: true,
        source: "gemini_api_memory_only",
        model: this.denseModel,
        chunkCount: this.chunks.length,
        cache_write_warning: savedRes.warning,
      };
    }
    return { ok: true, source: "gemini_api_cached", model: this.denseModel, chunkCount: this.chunks.length };
  }

  _bm25Scores(query, candidateIndices, k1 = 1.5, b = 0.75) {
    const qToks = tokenizeVi(query, true);
    const scores = new Map();
    for (const idx of candidateIndices) {
      const dl = this.bm25Tokens[idx].length;
      const tf = this.bm25Tf[idx];
      let s = 0;
      for (const qt of qToks) {
        const f = tf.get(qt);
        if (!f) continue;
        const idf = this.idf.get(qt) || 0;
        s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / Math.max(1, this.avgdl))));
      }
      scores.set(idx, s);
    }
    return scores;
  }

  _fallbackVectorScores(query, candidateIndices) {
    const qToks = tokenizeVi(query, true);
    const qTf = new Map();
    for (const t of qToks) qTf.set(t, (qTf.get(t) || 0) + 1);
    const qVec = new Map();
    for (const [t, f] of qTf.entries()) {
      qVec.set(t, (1 + Math.log(f)) * (this.wordIdf.get(t) || 1));
    }
    const qChar = charNgrams(query, 3, 4);
    const scores = new Map();
    for (const idx of candidateIndices) {
      const sw = sparseCosine(qVec, this.tfidfMaps[idx]);
      const sc = sparseCosine(qChar, this.charMaps[idx]);
      scores.set(idx, 0.55 * sw + 0.45 * sc);
    }
    return scores;
  }

  _rerankScore(query, chunk, vecScore, bm25Score, rrfScore) {
    const qFold = stripAccents(query.toLowerCase());
    const qToks = new Set(tokenizeVi(query, false));
    const hFold = stripAccents(`${chunk.title} ${chunk.section_heading}`.toLowerCase());
    const bodyFold = stripAccents(chunk.content.toLowerCase());

    let headingBonus = 0;
    for (const tok of qToks) {
      if (tok.length >= 2 && hFold.includes(stripAccents(tok))) headingBonus += 0.14;
    }
    let tagBonus = 0;
    for (const tg of chunk.tags) {
      const tgf = stripAccents(String(tg).toLowerCase());
      if (tgf && qFold.includes(tgf)) tagBonus += 0.18;
    }
    let exactBonus = 0;
    for (const marker of ["s1", "s2", "s3", "s4", "s5", "sl1", "sl2", "sl3", "sl4", "sl5", "50%", "12h", "12 thang"]) {
      if (qFold.includes(marker) && bodyFold.includes(marker)) exactBonus += 0.2;
    }

    const normBm25 = Math.min(1, bm25Score / 12);
    return rrfScore * 10 + 0.9 * vecScore + 0.65 * normBm25 + headingBonus + tagBonus + exactBonus;
  }

  async search(query, options = {}) {
    const allowedLevels = new Set(options.allowedAccessLevels || ["public"]);
    const category = options.category || null;
    const topK = options.topK || 5;
    const mode = options.mode || "hybrid_rerank";
    const rrfK = options.rrfK || 60;
    const minConfidence = options.minConfidence !== undefined ? options.minConfidence : config.ragFallbackMinVec;
    const minBm25 = options.minBm25 !== undefined ? options.minBm25 : config.ragFallbackMinBm25;
    const queryEmbedding = options.queryEmbedding || null;

    // 1. STRICT pre-filter by access_level BEFORE ranking
    const candidates = [];
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (allowedLevels.has(c.access_level) && (!category || c.category === category)) {
        candidates.push(i);
      }
    }
    if (!candidates.length) {
      return { results: [], hasSufficientContext: false, vectorSource: "none", fallbackMode: true };
    }

    const bm25Scores = this._bm25Scores(query, candidates);

    // 2. Dense Gemini embedding vector search when available; otherwise pure-JS fallback
    let vecScores;
    let vectorSource = "tfidf_char_fallback";
    let fallbackMode = true;

    let qVec = queryEmbedding;
    if (!qVec && mode !== "bm25" && this.denseVectors && config.hasGeminiKey() && !config.isForceFallback()) {
      const eRes = await geminiClient.embedContent(query, config.embeddingModel);
      if (eRes.ok) qVec = eRes.embedding;
    }

    if (qVec && this.denseVectors) {
      vecScores = new Map();
      for (const idx of candidates) {
        const dv = this.denseVectors[this.chunks[idx].chunk_id];
        vecScores.set(idx, dv ? cosineSimilarity(qVec, dv) : 0);
      }
      vectorSource = `gemini:${this.denseModel}`;
      fallbackMode = false;
    } else {
      vecScores = this._fallbackVectorScores(query, candidates);
    }

    let ranked;
    let finalScores;
    if (mode === "vector") {
      ranked = candidates.slice().sort((a, b) => vecScores.get(b) - vecScores.get(a));
      finalScores = vecScores;
    } else if (mode === "bm25") {
      ranked = candidates.slice().sort((a, b) => bm25Scores.get(b) - bm25Scores.get(a));
      finalScores = bm25Scores;
    } else {
      const vecSorted = candidates.slice().sort((a, b) => vecScores.get(b) - vecScores.get(a));
      const bmSorted = candidates.slice().sort((a, b) => bm25Scores.get(b) - bm25Scores.get(a));
      const vecRank = new Map();
      const bmRank = new Map();
      vecSorted.forEach((id, i) => vecRank.set(id, i + 1));
      bmSorted.forEach((id, i) => bmRank.set(id, i + 1));
      const rrfScores = new Map();
      for (const idx of candidates) {
        rrfScores.set(idx, 1 / (rrfK + vecRank.get(idx)) + 1 / (rrfK + bmRank.get(idx)));
      }
      ranked = candidates.slice().sort((a, b) => rrfScores.get(b) - rrfScores.get(a));
      if (mode === "hybrid_rerank") {
        const pool = ranked.slice(0, 12);
        const rr = new Map();
        for (const idx of pool) {
          rr.set(idx, this._rerankScore(query, this.chunks[idx], vecScores.get(idx), bm25Scores.get(idx), rrfScores.get(idx)));
        }
        ranked = pool.slice().sort((a, b) => rr.get(b) - rr.get(a));
        finalScores = rr;
      } else {
        finalScores = rrfScores;
      }
    }

    const topIdx = ranked.slice(0, topK);
    const bestVec = topIdx.reduce((m, i) => Math.max(m, vecScores.get(i) || 0), 0);
    const bestBm25 = topIdx.reduce((m, i) => Math.max(m, bm25Scores.get(i) || 0), 0);
    // Separate OOS gate:
    // - Fallback mode (calibrated on 21 RAG + 15 short in-domain + 11 OOS queries)
    // - Live Gemini embedding mode (INITIAL VALUES ONLY — NOT YET CALIBRATED without key)
    const isShortDomainMatch =
      hasTourOsDomainAnchor(query) &&
      bestVec >= config.ragFallbackShortDomainMinVec &&
      bestBm25 >= config.ragFallbackShortDomainMinBm25;
    const hasSufficientContext = fallbackMode
      ? (bestVec >= minConfidence && bestBm25 >= minBm25) || isShortDomainMatch
      : (bestVec >= config.ragLiveMinVec || bestBm25 >= config.ragLiveMinBm25);

    const results = topIdx.map((idx) => {
      const c = this.chunks[idx];
      return {
        chunk_id: c.chunk_id,
        doc_id: c.doc_id,
        title: c.title,
        section_heading: c.section_heading,
        category: c.category,
        access_level: c.access_level,
        effective_date: c.effective_date,
        citation: c.citation,
        content: c.content,
        snippet: c.content.length > 280 ? `${c.content.slice(0, 280)}...` : c.content,
        score: Number((finalScores.get(idx) || 0).toFixed(4)),
        vec_score: Number((vecScores.get(idx) || 0).toFixed(4)),
        bm25_score: Number((bm25Scores.get(idx) || 0).toFixed(4)),
        injection_sanitized: c.injection_detected,
      };
    });

    return { results, hasSufficientContext, vectorSource, fallbackMode };
  }
}

module.exports = {
  HybridRetriever,
  cosineSimilarity,
};
