"use strict";

/**
 * Pure Node.js 18+ OpenAI REST Client using built-in `https` (zero external SDK deps).
 * - Targets OpenAI Responses API (`POST /v1/responses`) as officially recommended for `gpt-6-luna`
 *   native function calling & reasoning (`reasoning.effort`), with `store: false` for privacy.
 * - Also supports Embeddings API (`POST /v1/embeddings`) with mandatory PII / local-privacy guard
 *   so customer/PII/uncertain-name queries are NEVER sent to OpenAI embeddings.
 * - Authenticates strictly via `Authorization: Bearer <OPENAI_API_KEY>` header (never in URL).
 * - Redacts any `sk-...` or `AIza...` secret shape from error messages before returning.
 */

const https = require("https");
const { URL } = require("url");
const config = require("../config");
const { redactPii, redactTextForLlm, assessLocalPrivacyRouting } = require("../agent/piiGuard");

const ENDPOINTS = {
  get baseUrl() {
    return config.getOpenAiBaseUrl();
  },
  responses: () => `${config.getOpenAiBaseUrl()}/responses`,
  embeddings: () => `${config.getOpenAiBaseUrl()}/embeddings`,
  authHeader: "Authorization",
};

function sanitizeSecretInError(msg) {
  return String(msg || "")
    .replace(/sk-(?:proj-|live-|test-)?[A-Za-z0-9_\-]{12,}/g, "[REDACTED]")
    .replace(/AIza[0-9A-Za-z_\-]{12,}/g, "[REDACTED]");
}

function convertSchemaTypesToLowercase(schema) {
  if (schema === null || schema === undefined) return schema;
  if (Array.isArray(schema)) return schema.map(convertSchemaTypesToLowercase);
  if (typeof schema === "object") {
    const out = {};
    for (const [k, v] of Object.entries(schema)) {
      if (k === "type" && typeof v === "string") {
        out[k] = v.toLowerCase();
      } else {
        out[k] = convertSchemaTypesToLowercase(v);
      }
    }
    return out;
  }
  return schema;
}

/**
 * Converts internal TOOL_DECLARATIONS (Gemini-style uppercase JSON types)
 * into OpenAI Responses API function tool definitions.
 */
function toOpenAiResponsesTools(declarations) {
  return (declarations || []).map(({ name, description, parameters }) => ({
    type: "function",
    name,
    description,
    parameters: parameters
      ? convertSchemaTypesToLowercase(parameters)
      : { type: "object", properties: {} },
  }));
}

function postJsonHttps(targetUrl, payload, apiKey, timeoutMs) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      return resolve({ ok: false, fallbackReason: "invalid_url", statusCode: 0, error: err.message });
    }

    const body = JSON.stringify(payload);
    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          Authorization: `Bearer ${apiKey}`,
        },
        timeout: timeoutMs || config.llmTimeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          const status = res.statusCode || 0;
          if (status >= 200 && status < 300) {
            try {
              return resolve({ ok: true, statusCode: status, data: JSON.parse(raw) });
            } catch (parseErr) {
              return resolve({ ok: false, fallbackReason: "invalid_json", statusCode: status, error: parseErr.message });
            }
          }
          let reason = "api_error";
          if (status === 401 || status === 403) reason = "auth_error";
          else if (status === 429) reason = "quota_exceeded";
          else if (status >= 500) reason = "server_error";
          else if (status === 400) reason = "bad_request";

          let safeMsg = `HTTP ${status}`;
          try {
            const errObj = JSON.parse(raw);
            if (errObj && errObj.error && errObj.error.message) {
              safeMsg = sanitizeSecretInError(errObj.error.message);
            }
          } catch (_) {}
          return resolve({ ok: false, fallbackReason: reason, statusCode: status, error: safeMsg });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, fallbackReason: "timeout", statusCode: 0, error: "OpenAI API request timed out" });
    });

    req.on("error", (err) => {
      resolve({ ok: false, fallbackReason: "network_error", statusCode: 0, error: sanitizeSecretInError(err.message) });
    });

    req.write(body);
    req.end();
  });
}

async function createResponse({
  instructions,
  input,
  tools,
  model,
  timeoutMs,
  reasoningEffort,
  temperature,
} = {}) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0, error: "LLM_PROVIDER=mock" };
  }
  const apiKey = config.getOpenAiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0, error: "OPENAI_API_KEY not configured" };
  }
  const targetModel = model || config.getActiveLlmModel();
  const effort = reasoningEffort !== undefined ? reasoningEffort : config.getOpenAiReasoningEffort();

  const payload = {
    model: targetModel,
    input,
    store: false, // Privacy: do not store TourOS requests server-side on OpenAI
  };
  if (instructions) {
    payload.instructions = instructions;
  }
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools;
  }
  if (effort && effort !== "none") {
    payload.reasoning = { effort };
    // Omit temperature when reasoning effort is active (prevents HTTP 400 on GPT-6 reasoning models)
  } else {
    if (effort === "none") payload.reasoning = { effort: "none" };
    if (temperature !== undefined) payload.temperature = temperature;
  }

  return postJsonHttps(ENDPOINTS.responses(), payload, apiKey, timeoutMs);
}

/**
 * Privacy-guarded OpenAI Embedding call (`POST /v1/embeddings`).
 * Unless `allowStaticKb` is true (for static non-customer KB ingestion),
 * blocks any text containing PII, customer intent, or uncertain person names
 * and scrubs remaining text before sending.
 */
async function embedContent(text, model, timeoutMs, options = {}) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0 };
  }
  const apiKey = config.getOpenAiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0 };
  }
  const raw = String(text || "");
  const pii = redactPii(raw, null, "embed_guard");
  if (!options.allowStaticKb) {
    const gate = assessLocalPrivacyRouting({
      rawMessage: raw,
      sanitizedMsg: pii.sanitizedText,
      hasPii: pii.hasPii,
      intentBucket: pii.hasPii ? "write_hitl" : "",
      nonNameTerms: options.nonNameTerms || [],
    });
    if (gate.forceLocal) {
      return { ok: false, fallbackReason: "local_privacy_blocked", statusCode: 0, reason: gate.reason };
    }
  }
  const safeInput = options.allowStaticKb
    ? pii.sanitizedText
    : redactTextForLlm(pii.sanitizedText, null, options.nonNameTerms || []);

  const targetModel = model || config.getActiveEmbeddingModel();
  const res = await postJsonHttps(
    ENDPOINTS.embeddings(),
    { model: targetModel, input: safeInput },
    apiKey,
    timeoutMs || 10000
  );
  if (!res.ok) return res;
  const vec = res.data && Array.isArray(res.data.data) && res.data.data[0] && Array.isArray(res.data.data[0].embedding)
    ? res.data.data[0].embedding
    : null;
  if (!vec) return { ok: false, fallbackReason: "empty_embedding", statusCode: res.statusCode };
  return { ok: true, model: targetModel, embedding: vec };
}

async function batchEmbedContents(texts, model, timeoutMs, options = {}) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0 };
  }
  const apiKey = config.getOpenAiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0 };
  }
  const safeInputs = [];
  for (const t of texts || []) {
    const raw = String(t || "");
    const pii = redactPii(raw, null, "embed_batch_guard");
    if (!options.allowStaticKb) {
      const gate = assessLocalPrivacyRouting({
        rawMessage: raw,
        sanitizedMsg: pii.sanitizedText,
        hasPii: pii.hasPii,
        intentBucket: pii.hasPii ? "write_hitl" : "",
        nonNameTerms: options.nonNameTerms || [],
      });
      if (gate.forceLocal) {
        return { ok: false, fallbackReason: "local_privacy_blocked", statusCode: 0, reason: gate.reason };
      }
      safeInputs.push(redactTextForLlm(pii.sanitizedText, null, options.nonNameTerms || []));
    } else {
      safeInputs.push(pii.sanitizedText);
    }
  }

  const targetModel = model || config.getActiveEmbeddingModel();
  const res = await postJsonHttps(
    ENDPOINTS.embeddings(),
    { model: targetModel, input: safeInputs },
    apiKey,
    timeoutMs || 25000
  );
  if (!res.ok) return res;
  const rows = res.data && Array.isArray(res.data.data)
    ? res.data.data.slice().sort((a, b) => Number(a.index || 0) - Number(b.index || 0)).map((d) => d.embedding)
    : null;
  if (!rows || rows.length !== safeInputs.length) {
    return { ok: false, fallbackReason: "incomplete_batch_embeddings", statusCode: res.statusCode };
  }
  return { ok: true, model: targetModel, embeddings: rows };
}

function getAuthInfo() {
  return {
    provider: "openai",
    baseUrl: ENDPOINTS.baseUrl,
    responsesEndpoint: ENDPOINTS.responses(),
    authHeader: ENDPOINTS.authHeader,
    llmModel: config.getActiveLlmModel(),
    embeddingModel: config.getActiveEmbeddingModel(),
    reasoningEffort: config.getOpenAiReasoningEffort(),
    hasKey: config.hasOpenAiKey(),
    forceFallback: config.isForceFallback(),
  };
}

module.exports = {
  ENDPOINTS,
  toOpenAiResponsesTools,
  createResponse,
  embedContent,
  batchEmbedContents,
  getAuthInfo,
};
