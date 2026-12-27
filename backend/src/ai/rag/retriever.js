"use strict";

/**
 * Pure JavaScript Hybrid RAG Retriever (Node 18+, zero native addons).
 * - Strict `access_level` pre-filtering BEFORE ranking.
 * - Uses active provider embeddings (`text-embedding-3-small` for OpenAI or `gemini-embedding-001` for Gemini)
 *   cached on disk when available, with mandatory local-privacy/PII check before sending user queries.
 * - Automatically falls back to pure-JS TF-IDF + char n-gram cosine + Okapi BM25 when
 *   no API key is configured, query contains customer/PII/uncertain name, or the API fails.
 * - Supports 4 modes for ablation: vector | bm25 | hybrid | hybrid_rerank.
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const openaiClient = require("../llm/openaiClient");
const { redactPii, assessLocalPrivacyRouting } = require("../agent/piiGuard");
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

const DOMAIN_ANCHOR_RE = /\b(ham lon|ta xua|lao than|ta lien|bach moc|ky quan san|pu luong|binh huong|da giang|ho mat ngoc|thanh dang|chua ba vang|yen tu|lang nuong|trekking|leo nui|di nui|dat coc|hoan huy|huy tour|huy|sat gio|hoan tien|bo coc|voucher|hoa hong|sale ?[1-5]?|sl[1-5]|hdv|tour|ghep doan|1 minh|mot minh|huy chuong|slot xe|cho xe|tat toan|cccd|sop|cskh|giay trekking|giay leo nui|ao mua|bao hiem|do can mang|do dac|gear|trang bi|hanh ly|mang gi|chuan bi|review|danh gia|lich trinh|bang gia|bao gia|thoi tiet|lo trinh|matxanh|touros|\bcoc\b)\b/;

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
    this._kbRouteProfiles = this._extractKbRouteProfiles();
  }

  _extractKbRouteProfiles() {
    const byDoc = new Map();
    for (const c of this.chunks || []) {
      if (c.category !== "route") continue;
      if (!byDoc.has(c.doc_id)) {
        byDoc.set(c.doc_id, {
          doc_id: c.doc_id,
          title: c.title || c.doc_id,
          tags: Array.isArray(c.tags) ? c.tags.slice() : [],
          access_level: c.access_level || "public",
        });
      }
    }
    return Array.from(byDoc.values());
  }

  getKbRouteProfiles() {
    return this._kbRouteProfiles || [];
  }

  getKbRouteNonNameTerms() {
    const out = new Set();
    const stopGeneric = new Set(["1 ngay", "2n1d", "3n2d", "basic", "plus", "premium", "tu tuc", "tron goi", "trekking", "mua he", "mua lanh"]);
    for (const p of this.getKbRouteProfiles()) {
      if (p.title) {
        out.add(p.title);
        for (const seg of String(p.title).split(/[–—\-/,()]+/)) {
          const clean = seg.trim();
          if (clean.length >= 3) out.add(clean);
        }
      }
      for (const tg of p.tags || []) {
        const clean = String(tg || "").trim();
        const fold = stripAccents(clean.toLowerCase());
        if (clean.length >= 3 && !stopGeneric.has(fold) && !/^thang\s*\d+$/.test(fold)) {
          out.add(clean);
        }
      }
    }
    return Array.from(out);
  }

  hasKbRouteMatch(text) {
    const fold = stripAccents(String(text || "").toLowerCase()).replace(/\s+/g, " ").trim();
    if (!fold) return [];
    const GENERIC_TAGS = new Set([
      "1 ngay", "2n1d", "3n2d", "basic", "plus", "premium", "tu tuc", "tron goi",
      "trekking", "leo nui", "mua he", "mua lanh", "homestay", "xe may", "bbq",
      "hoang hon", "binh minh", "leo dem", "trekking dem", "cap treo", "thu gian",
      "healing", "massage", "nghi duong", "tam linh", "ban do qr", "cheo sup", "be tre",
    ]);
    const matched = [];
    for (const p of this.getKbRouteProfiles()) {
      const needles = [];
      if (p.title) {
        const cleanTitle = p.title.replace(/^Hồ sơ\s+(?:tuyến|tour)\s+/i, "").trim();
        for (const seg of cleanTitle.split(/[–—\-,()]+/)) {
          const nf = stripAccents(seg.toLowerCase()).trim();
          if (nf.length >= 4 && !GENERIC_TAGS.has(nf)) needles.push(nf);
        }
      }
      for (const tg of p.tags || []) {
        const nf = stripAccents(String(tg || "").toLowerCase()).trim();
        if (nf.length >= 4 && !GENERIC_TAGS.has(nf) && !/^thang\s*\d+$/.test(nf)) needles.push(nf);
      }
      if (needles.some((n) => fold.includes(n))) {
        matched.push(p);
      }
    }
    return matched;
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
    const activeModel = config.getActiveEmbeddingModel();
    const cached = loadEmbeddingsCache(this.embeddingsCachePath, activeModel, this.corpusHash);
    if (cached && cached.vectors) {
      const valid = this.chunks.every((c) => Array.isArray(cached.vectors[c.chunk_id]));
      if (valid) {
        this.denseVectors = cached.vectors;
        this.denseModel = cached.embedding_model;
      }
    }
  }

  async ensureEmbeddings() {
    const activeModel = config.getActiveEmbeddingModel();
    const provider = config.getLlmProvider();
    if (this.denseVectors && this.denseModel === activeModel) {
      return { ok: true, source: "cache", provider, model: this.denseModel, chunkCount: this.chunks.length };
    }
    this._tryLoadCachedEmbeddings();
    if (this.denseVectors && this.denseModel === activeModel) {
      return { ok: true, source: "cache", provider, model: this.denseModel, chunkCount: this.chunks.length };
    }
    if (!config.hasLiveLlmKey() || config.isForceFallback()) {
      return { ok: false, source: "fallback", reason: "missing_api_key" };
    }

    const texts = this.chunks.map((c) => `${c.title}\n${c.section_heading}\n${c.content}`);
    const vectorsMap = {};
    const batchSize = 20;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const res = provider === "openai"
        ? await openaiClient.batchEmbedContents(slice, activeModel, 25000, { allowStaticKb: true })
        : await geminiClient.batchEmbedContents(slice, activeModel, 25000, { allowStaticKb: true });
      if (!res.ok) {
        return { ok: false, source: "fallback", reason: res.fallbackReason, error: res.error };
      }
      for (let j = 0; j < slice.length; j++) {
        vectorsMap[this.chunks[i + j].chunk_id] = res.embeddings[j];
      }
    }

    this.denseVectors = vectorsMap;
    this.denseModel = activeModel;
    const savedRes = saveEmbeddingsCache(this.embeddingsCachePath, this.denseModel, this.corpusHash, vectorsMap);
    const apiTag = provider === "openai" ? "openai_api" : "gemini_api";
    if (savedRes && savedRes.saved === false) {
      return {
        ok: true,
        source: `${apiTag}_memory_only`,
        provider,
        model: this.denseModel,
        chunkCount: this.chunks.length,
        cache_write_warning: savedRes.warning,
      };
    }
    return { ok: true, source: `${apiTag}_cached`, provider, model: this.denseModel, chunkCount: this.chunks.length };
  }

  async ensureGeminiEmbeddings() {
    return this.ensureEmbeddings();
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

    // 2. Dense embedding vector search when available & privacy-safe; otherwise pure-JS fallback
    let vecScores;
    let vectorSource = "tfidf_char_fallback";
    let fallbackMode = true;
    const activeProvider = config.getLlmProvider();
    const activeEmbedModel = config.getActiveEmbeddingModel();

    let qVec = queryEmbedding;
    if (
      !qVec &&
      mode !== "bm25" &&
      this.denseVectors &&
      this.denseModel === activeEmbedModel &&
      config.hasLiveLlmKey() &&
      !config.isForceFallback()
    ) {
      const pii = redactPii(query, null, "retriever_embed_guard");
      const gate = assessLocalPrivacyRouting({
        rawMessage: query,
        sanitizedMsg: pii.sanitizedText,
        hasPii: pii.hasPii,
        intentBucket: pii.hasPii ? "write_hitl" : "rag_static",
        nonNameTerms: options.nonNameTerms || [],
      });
      if (!gate.forceLocal) {
        const eRes = activeProvider === "openai"
          ? await openaiClient.embedContent(pii.sanitizedText, activeEmbedModel, 10000, { nonNameTerms: options.nonNameTerms || [] })
          : await geminiClient.embedContent(pii.sanitizedText, activeEmbedModel, 10000, { nonNameTerms: options.nonNameTerms || [] });
        if (eRes.ok) qVec = eRes.embedding;
      }
    }

    if (qVec && this.denseVectors && (queryEmbedding || this.denseModel === activeEmbedModel)) {
      vecScores = new Map();
      for (const idx of candidates) {
        const dv = this.denseVectors[this.chunks[idx].chunk_id];
        vecScores.set(idx, dv ? cosineSimilarity(qVec, dv) : 0);
      }
      vectorSource = `${activeProvider}:${this.denseModel}`;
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
