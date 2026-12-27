"use strict";

const path = require("path");

const AI_DIR = __dirname;
const DATA_DIR = path.join(AI_DIR, "data");
const KB_DIR = path.join(DATA_DIR, "knowledge_base");
const STRUCTURED_DIR = path.join(DATA_DIR, "structured");
const EMBEDDINGS_CACHE_PATH = path.join(DATA_DIR, "embeddings_cache.json");

function getLlmProvider() {
  const raw = String(process.env.LLM_PROVIDER || "").trim().toLowerCase();
  if (raw === "mock") return "mock";
  if (raw === "openai" || raw === "gpt") return "openai";
  if (raw === "gemini") return "gemini";
  // Auto-detect when LLM_PROVIDER is unset: prefer openai if only OPENAI_API_KEY is configured
  const hasOa = Boolean(String(process.env.OPENAI_API_KEY || "").trim() && !String(process.env.OPENAI_API_KEY || "").trim().startsWith("your_"));
  const hasGm = Boolean(String(process.env.GEMINI_API_KEY || "").trim() && !String(process.env.GEMINI_API_KEY || "").trim().startsWith("your_"));
  if (hasOa && !hasGm) return "openai";
  return "gemini";
}

function getGeminiApiKey() {
  const provider = getLlmProvider();
  const key = process.env.GEMINI_API_KEY || (provider === "gemini" ? process.env.LLM_API_KEY : "") || "";
  const trimmed = String(key).trim();
  if (!trimmed || trimmed.startsWith("your_")) return "";
  return trimmed;
}

function getOpenAiApiKey() {
  const provider = getLlmProvider();
  const key = process.env.OPENAI_API_KEY || (provider === "openai" ? process.env.LLM_API_KEY : "") || "";
  const trimmed = String(key).trim();
  if (!trimmed || trimmed.startsWith("your_")) return "";
  return trimmed;
}

function getActiveLlmModel() {
  const explicit = String(process.env.LLM_MODEL || "").trim();
  if (explicit) return explicit;
  return getLlmProvider() === "openai" ? "gpt-6-luna" : "gemini-2.5-flash";
}

function getActiveEmbeddingModel() {
  const explicit = String(process.env.EMBEDDING_MODEL || "").trim();
  if (explicit) return explicit;
  return getLlmProvider() === "openai" ? "text-embedding-3-small" : "gemini-embedding-001";
}

function getOpenAiBaseUrl() {
  return String(process.env.OPENAI_API_BASE_URL || "https://api.openai.com/v1").trim().replace(/\/$/, "");
}

function getOpenAiReasoningEffort() {
  const raw = String(process.env.OPENAI_REASONING_EFFORT || "low").trim().toLowerCase();
  return ["none", "low", "medium", "high", "xhigh", "max"].includes(raw) ? raw : "low";
}

// Official verified token pricing (USD per 1M tokens)
// - gpt-6-luna: $0.10 input / $0.01 cached input / $0.50 output (official OpenAI API pricing)
// - gemini-2.5-flash: $0.15 input / $0.0375 cached input / $0.60 output
function getTokenRatesUsd(provider = null, model = null) {
  const overrideIn = Number(process.env.LLM_COST_IN_PER_1M);
  const overrideOut = Number(process.env.LLM_COST_OUT_PER_1M);
  const overrideCached = Number(process.env.LLM_COST_CACHED_IN_PER_1M);
  const prov = provider || getLlmProvider();
  const mod = String(model || getActiveLlmModel()).toLowerCase();

  let defaults = { input: 0.15, cachedInput: 0.0375, output: 0.60 };
  if (prov === "openai" || mod.includes("gpt-6-luna")) {
    defaults = { input: 0.10, cachedInput: 0.01, output: 0.50 };
  }

  return {
    input: !Number.isNaN(overrideIn) && overrideIn > 0 ? overrideIn : defaults.input,
    cachedInput: !Number.isNaN(overrideCached) && overrideCached >= 0 ? overrideCached : defaults.cachedInput,
    output: !Number.isNaN(overrideOut) && overrideOut > 0 ? overrideOut : defaults.output,
  };
}

const config = {
  aiDir: AI_DIR,
  dataDir: DATA_DIR,
  kbDir: KB_DIR,
  structuredDir: STRUCTURED_DIR,
  embeddingsCachePath: EMBEDDINGS_CACHE_PATH,

  // Gemini REST API configuration (Node 18 built-in https, auth via x-goog-api-key header ONLY)
  geminiBaseUrl: String(process.env.GEMINI_API_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").trim().replace(/\/$/, ""),
  // OpenAI Responses & Embeddings API configuration (auth via Authorization: Bearer header ONLY)
  openaiBaseUrl: getOpenAiBaseUrl(),
  get llmModel() {
    return getActiveLlmModel();
  },
  get embeddingModel() {
    return getActiveEmbeddingModel();
  },
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS || 20000),
  llmMaxAgentSteps: Number(process.env.LLM_MAX_AGENT_STEPS || 5),

  // Semantic Cache (calibrated by ai_semantic_cache.test.js: 0/22 FP, 83.3% HIT in fallback mode at 0.50)
  semanticCacheEnabled: String(process.env.SEMANTIC_CACHE_ENABLED || "true").toLowerCase() !== "false",
  semanticCacheThresholdEmbedding: Number(process.env.SEMANTIC_CACHE_THRESHOLD_EMBEDDING || 0.86),
  semanticCacheThresholdFallback: Number(process.env.SEMANTIC_CACHE_THRESHOLD_FALLBACK || 0.50),

  // Public Widget & Demo Console abuse protection
  publicWidgetRpm: Number(process.env.PUBLIC_WIDGET_RPM || 20),
  publicWidgetDailyTokenCap: Number(process.env.PUBLIC_WIDGET_DAILY_TOKEN_CAP || 50000),
  demoAiRpm: Number(process.env.DEMO_AI_RPM || 30),

  // Retrieval out-of-scope rejection thresholds:
  // - Fallback mode (calibrated on 21 in-domain + 15 short in-domain + 11 OOS queries)
  ragFallbackMinVec: Number(process.env.RAG_FALLBACK_MIN_VEC || 0.24),
  ragFallbackMinBm25: Number(process.env.RAG_FALLBACK_MIN_BM25 || 12.0),
  ragFallbackShortDomainMinVec: Number(process.env.RAG_FALLBACK_SHORT_DOMAIN_MIN_VEC || 0.15),
  ragFallbackShortDomainMinBm25: Number(process.env.RAG_FALLBACK_SHORT_DOMAIN_MIN_BM25 || 3.0),
  // - Live Gemini embedding mode (INITIAL VALUES — NOT YET CALIBRATED without GEMINI_API_KEY)
  ragLiveMinVec: Number(process.env.RAG_LIVE_MIN_VEC || 0.45),
  ragLiveMinBm25: Number(process.env.RAG_LIVE_MIN_BM25 || 12.0),

  // Demo Console & external API flags (opt-in only: default false for production safety)
  demoModeEnabled: String(process.env.AI_DEMO_MODE || "false").toLowerCase() === "true",
  isDemoModeEnabled: () => String(process.env.AI_DEMO_MODE || "false").toLowerCase() === "true",
  enableLiveExternalApis: String(process.env.ENABLE_LIVE_EXTERNAL_APIS || "false").toLowerCase() === "true",

  // A1: Open-Meteo real weather forecast configuration
  weatherApiBaseUrl: String(process.env.WEATHER_API_BASE_URL || "https://api.open-meteo.com/v1/forecast").trim(),
  weatherTimeoutMs: Number(process.env.WEATHER_TIMEOUT_MS || 8000),
  weatherMaxRetries: Number(process.env.WEATHER_MAX_RETRIES || 1),
  weatherCacheTtlMs: Number(process.env.WEATHER_CACHE_TTL_MS || 30 * 60 * 1000), // 30 minutes
  weatherMaxForecastDays: 7,

  // A6: OSRM real driving route & Photon/Nominatim geocoding configuration (OpenStreetMap, no API key needed)
  routeApiBaseUrl: String(process.env.ROUTE_API_BASE_URL || "https://router.project-osrm.org/route/v1/driving").trim().replace(/\/$/, ""),
  routeTimeoutMs: Number(process.env.ROUTE_TIMEOUT_MS || 6000),
  routeCacheTtlMs: Number(process.env.ROUTE_CACHE_TTL_MS || 30 * 60 * 1000), // 30 minutes
  photonGeocodeBaseUrl: String(process.env.PHOTON_GEOCODE_URL || "https://photon.komoot.io/api").trim().replace(/\/$/, ""),
  geocodeApiBaseUrl: String(process.env.GEOCODE_API_BASE_URL || "https://nominatim.openstreetmap.org/search").trim(),
  geocodeTimeoutMs: Number(process.env.GEOCODE_TIMEOUT_MS || 5000),
  geocodeCacheTtlMs: Number(process.env.GEOCODE_CACHE_TTL_MS || 24 * 60 * 60 * 1000), // 24 hours
  // Operational risk thresholds — TEAM CONVENTION (not official meteorological standard)
  weatherRiskThresholds: {
    warningRainMm: Number(process.env.WEATHER_WARN_RAIN_MM || 25),
    warningRainProb: Number(process.env.WEATHER_WARN_RAIN_PROB || 80),
    warningWindKmh: Number(process.env.WEATHER_WARN_WIND_KMH || 40),
    warningTempMinC: Number(process.env.WEATHER_WARN_TEMP_MIN_C || 5),
    warningWmoCodes: [65, 67, 75, 82, 86, 95, 96, 99],
    cautionRainMm: Number(process.env.WEATHER_CAUTION_RAIN_MM || 8),
    cautionRainProb: Number(process.env.WEATHER_CAUTION_RAIN_PROB || 50),
    cautionWindKmh: Number(process.env.WEATHER_CAUTION_WIND_KMH || 25),
    cautionTempMinC: Number(process.env.WEATHER_CAUTION_TEMP_MIN_C || 10),
    cautionWmoCodes: [51, 53, 55, 61, 63, 80, 81],
  },

  // A3: HITL draft TTL (default 10 minutes)
  hitlDraftTtlMinutes: Number(process.env.HITL_DRAFT_TTL_MINUTES || 10),
  get hitlDraftTtlMs() {
    return Math.max(1, Number(process.env.HITL_DRAFT_TTL_MINUTES || this.hitlDraftTtlMinutes || 10)) * 60 * 1000;
  },

  // A5: Telegram Team Notifications (risk_level = confirm, HITL required)
  getNotifyMode: () => {
    const m = String(process.env.NOTIFY_MODE || "dry_run").trim().toLowerCase();
    return ["off", "dry_run", "live"].includes(m) ? m : "dry_run";
  },
  getTelegramBotToken: () => String(process.env.TELEGRAM_BOT_TOKEN || "").trim(),
  getTelegramRecipients: () => {
    const fallbackChatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
    return {
      ops_group: String(process.env.TELEGRAM_CHAT_ID_OPS || fallbackChatId).trim(),
      sale_team: String(process.env.TELEGRAM_CHAT_ID_SALE || fallbackChatId).trim(),
      hdv_team: String(process.env.TELEGRAM_CHAT_ID_HDV || fallbackChatId).trim(),
      management: String(process.env.TELEGRAM_CHAT_ID_MGMT || fallbackChatId).trim(),
    };
  },
  telegramApiBaseUrl: String(process.env.TELEGRAM_API_BASE_URL || "https://api.telegram.org").trim().replace(/\/$/, ""),
  telegramTimeoutMs: Number(process.env.TELEGRAM_TIMEOUT_MS || 8000),
  notifyMaxLength: Math.min(4096, Math.max(100, Number(process.env.NOTIFY_MAX_LENGTH || 1000))),
  notifyUserRpm: Number(process.env.NOTIFY_USER_RPM || 5),
  notifyGlobalRpm: Number(process.env.NOTIFY_GLOBAL_RPM || 20),

  // Dynamic token cost rates (USD per 1M tokens) — respects active provider/model (e.g. gpt-6-luna $0.10/$0.50)
  get costPer1mInputUsd() {
    return getTokenRatesUsd().input;
  },
  get costPer1mCachedInputUsd() {
    return getTokenRatesUsd().cachedInput;
  },
  get costPer1mOutputUsd() {
    return getTokenRatesUsd().output;
  },

  // Runtime getters so env changes take effect without hardcoding
  getLlmProvider,
  getGeminiApiKey,
  getOpenAiApiKey,
  getActiveLlmModel,
  getActiveEmbeddingModel,
  getOpenAiBaseUrl,
  getOpenAiReasoningEffort,
  getTokenRatesUsd,
  hasGeminiKey: () => Boolean(getGeminiApiKey()),
  hasOpenAiKey: () => Boolean(getOpenAiApiKey()),
  hasLiveLlmKey: () => {
    const p = getLlmProvider();
    if (p === "mock") return false;
    return p === "openai" ? Boolean(getOpenAiApiKey()) : Boolean(getGeminiApiKey());
  },
  isForceFallback: () => String(process.env.LLM_PROVIDER || "").trim().toLowerCase() === "mock",
};

module.exports = config;
