"use strict";

/**
 * Role-partitioned Semantic Cache with Entity Anti-Collision Guard (Node 18+, pure JS).
 * - Uses Gemini dense embeddings (`cosineSimilarity`) when GEMINI_API_KEY is available.
 * - Automatically falls back to pure-JS synonym-canonicalized Jaccard + char n-gram similarity.
 * - Separate starting thresholds:
 *     embedding mode: SEMANTIC_CACHE_THRESHOLD_EMBEDDING (default 0.86)
 *     fallback mode:  SEMANTIC_CACHE_THRESHOLD_FALLBACK  (default 0.55)
 *   (calibrated by automated evaluation suite targeting 0 False Positives).
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const { cosineSimilarity } = require("../rag/retriever");
const { extractEntitySignature, stripAccents } = require("../rag/tokenizerVi");

const TTL_MS_BY_BUCKET = {
  rag_static: 24 * 3600 * 1000,      // 24h
  tour_availability: 5 * 60 * 1000,  // 5 min (+ immediate invalidation on booking write)
  // weather & route intentionally excluded (bypassed) — live weather uses its own 30-min (lat,lng,date) tool cache,
  // and route computes Haversine instantly + emits map_data on every call.
};

function buildPartitionKey(ctx, intentBucket) {
  const teamPart = ctx.team_id ? String(ctx.team_id) : "none";
  return `${ctx.role}:${ctx.scope}:${teamPart}:${intentBucket}`;
}

function entitiesCompatible(e1, e2) {
  for (const field of ["routes", "time_hints", "dates", "ranks", "origins", "vouchers", "pax", "transport", "medal", "day_windows", "schedule_ids", "policy_topics"]) {
    const a = JSON.stringify(e1[field] || []);
    const b = JSON.stringify(e2[field] || []);
    if (a !== b) return false;
  }
  return true;
}

function isCacheable(ctx, intentBucket, hasPii) {
  if (hasPii) return false;
  if (["write_hitl", "security_refusal", "out_of_scope", "dynamic_personal", "weather", "route"].includes(intentBucket)) return false;
  if (intentBucket === "commission_progress" && ctx.scope === "OWN") return false;
  return Boolean(TTL_MS_BY_BUCKET[intentBucket]);
}

function canonicalizeFallback(txt) {
  let out = stripAccents(String(txt || "").toLowerCase());
  const rep = [
    ["chu nhat tuan nay", "cuoi_tuan"], ["thu 7 tuan nay", "cuoi_tuan"], ["t7 tuan nay", "cuoi_tuan"],
    ["cn tuan nay", "cuoi_tuan"], ["cuoi tuan nay", "cuoi_tuan"], ["cuoi tuan", "cuoi_tuan"],
    ["slot o to", "cho_xe"], ["ghe xe", "cho_xe"], ["slot xe", "cho_xe"],
    ["may cho xe", "cho_xe"], ["may ghe xe", "cho_xe"], ["cho xe", "cho_xe"],
    ["con trong", "con"], ["con nao", "con"], ["o to", "xe"], ["oto", "xe"],
    ["chinh sach", "quy_dinh"], ["quy dinh", "quy_dinh"],
    ["tien coc", "coc"], ["dat coc", "coc"], ["dat tour", "coc"], ["phan tram", "%"],
    ["can chuan bi", "can_mang"], ["phai mang theo", "can_mang"], ["can mang theo", "can_mang"], ["can mang", "can_mang"],
    ["do dung", "do"], ["leo nui", "trekking"], ["du bao thoi tiet", "thoi_tiet"], ["thoi tiet", "thoi_tiet"],
    ["co mua khong", "mua"], ["gap mua", "mua"], ["mua mua", "mua"], ["troi mua", "mua"],
    ["bao xa", "quang_duong"], ["bao nhieu km", "quang_duong"], ["quang duong", "quang_duong"], ["lo trinh", "quang_duong"],
    ["mat may tieng", "thoi_gian"], ["bao lau", "thoi_gian"],
    ["may thang", "thoi_han"], ["thoi han su dung", "thoi_han"], ["han dung", "thoi_han"], ["thoi han", "thoi_han"], ["co han", "thoi_han"],
    ["di le 1 minh", "1_minh"], ["di mot minh", "1_minh"], ["di 1 minh", "1_minh"],
    ["duoc ghep doan", "ghep_doan"], ["co ghep doan", "ghep_doan"], ["ghep doan", "ghep_doan"],
    ["chua tung leo nui", "nguoi_moi"], ["nguoi moi bat dau", "nguoi_moi"], ["nguoi moi", "nguoi_moi"],
    ["duoc huong", "hoa_hong"], ["quy che hoa hong", "hoa_hong"], ["muc hoa hong", "hoa_hong"], ["hoa hong", "hoa_hong"],
    ["doi nhom", "doi_nhom"], ["ca nhan", "ca_nhan"], ["kiem tra", "con"], ["xe dua don", "xe"],
    ["tour", ""], ["cung", ""], ["leo", ""], ["dinh", ""], ["nui", ""], ["khong", ""],
    ["the nao", ""], ["la gi", ""], ["nhu the nao", ""], ["bao nhieu", ""], ["cho hoi", ""],
    ["xem", ""], ["em", ""], ["minh", ""], ["cua", ""], ["thi", ""], ["co", ""], ["va", ""], ["di", ""],
  ];
  for (const [a, b] of rep) out = out.split(a).join(b);
  return out.replace(/[?,.!:;()]/g, " ").split(/\s+/).filter((t) => t.length >= 2 || t === "%").join(" ");
}

function charNg(s, n = 3) {
  const m = new Map();
  const str = ` ${s} `;
  for (let i = 0; i <= str.length - n; i++) {
    const g = str.slice(i, i + n);
    m.set(g, (m.get(g) || 0) + 1);
  }
  return m;
}

function mapCosine(a, b) {
  let dot = 0; let na = 0; let nb = 0;
  for (const [k, v] of a.entries()) { na += v * v; if (b.has(k)) dot += v * b.get(k); }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

function fallbackSimilarity(q1, q2) {
  const c1 = canonicalizeFallback(q1);
  const c2 = canonicalizeFallback(q2);
  if (!c1 || !c2) return 0;
  if (c1 === c2) return 0.99;
  const s1 = new Set(c1.split(" "));
  const s2 = new Set(c2.split(" "));
  let inter = 0;
  for (const t of s1) if (s2.has(t)) inter++;
  const union = new Set([...s1, ...s2]).size;
  const jaccard = union ? inter / union : 0;
  const charSim = mapCosine(charNg(c1, 3), charNg(c2, 3));
  return Number((0.55 * jaccard + 0.45 * charSim).toFixed(4));
}

class SemanticCache {
  constructor(options = {}) {
    this.thresholdEmbedding = options.thresholdEmbedding || config.semanticCacheThresholdEmbedding;
    this.thresholdFallback = options.thresholdFallback || config.semanticCacheThresholdFallback;
    this.entries = []; // Bounded in-memory array (max 500 entries for shared hosting RAM safety)
    this.maxEntries = 500;
  }

  _prune() {
    const now = Date.now();
    this.entries = this.entries.filter((e) => e.expiresAt > now);
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(this.entries.length - this.maxEntries);
    }
  }

  async lookup(ctx, query, intentBucket, { hasPii = false, threshold = null, queryEmbedding = null } = {}) {
    if (!isCacheable(ctx, intentBucket, hasPii)) return { hit: false, response: null, similarity: 0, mode: "bypass" };
    this._prune();

    const pkey = buildPartitionKey(ctx, intentBucket);
    const qEntities = extractEntitySignature(query);
    const candidates = this.entries.filter((e) => e.partitionKey === pkey && entitiesCompatible(qEntities, e.entities));
    if (!candidates.length) return { hit: false, response: null, similarity: 0, mode: "miss" };

    let qVec = queryEmbedding;
    let useDense = false;
    if (!qVec && config.hasGeminiKey() && !config.isForceFallback() && candidates.some((c) => Array.isArray(c.embedding))) {
      const eRes = await geminiClient.embedContent(query, config.embeddingModel);
      if (eRes.ok) { qVec = eRes.embedding; useDense = true; }
    } else if (qVec && candidates.some((c) => Array.isArray(c.embedding))) {
      useDense = true;
    }

    const th = threshold !== null ? threshold : (useDense ? this.thresholdEmbedding : this.thresholdFallback);
    let bestSim = 0;
    let bestResp = null;

    for (const c of candidates) {
      const sim = (useDense && Array.isArray(c.embedding))
        ? Number(cosineSimilarity(qVec, c.embedding).toFixed(4))
        : fallbackSimilarity(query, c.queryText);
      if (sim > bestSim) {
        bestSim = sim;
        if (sim >= th) bestResp = c.response;
      }
    }

    return {
      hit: Boolean(bestResp),
      response: bestResp,
      similarity: bestSim,
      mode: useDense ? "embedding" : "fallback_lexical",
      thresholdUsed: th,
    };
  }

  async put(ctx, query, intentBucket, responsePayload, { hasPii = false, embedding = null } = {}) {
    if (!isCacheable(ctx, intentBucket, hasPii)) return false;
    this._prune();
    let vec = embedding;
    if (!vec && config.hasGeminiKey() && !config.isForceFallback()) {
      const eRes = await geminiClient.embedContent(query, config.embeddingModel);
      if (eRes.ok) vec = eRes.embedding;
    }
    this.entries.push({
      partitionKey: buildPartitionKey(ctx, intentBucket),
      intentBucket,
      queryText: query,
      entities: extractEntitySignature(query),
      embedding: vec,
      response: responsePayload,
      createdAt: Date.now(),
      expiresAt: Date.now() + (TTL_MS_BY_BUCKET[intentBucket] || 300000),
    });
    return true;
  }

  invalidate(buckets = null) {
    const before = this.entries.length;
    if (!buckets || !buckets.length) {
      this.entries = [];
      return before;
    }
    const bset = new Set(buckets);
    this.entries = this.entries.filter((e) => !bset.has(e.intentBucket));
    return before - this.entries.length;
  }

  clearAll() {
    this.invalidate(null);
  }
}

module.exports = {
  SemanticCache,
  buildPartitionKey,
  isCacheable,
  fallbackSimilarity,
};
