"use strict";

/**
 * Pure Node.js 18+ Gemini REST Client using built-in `https`.
 * - NEVER passes API key in URL query string (prevents leaking key in server/proxy logs).
 * - ALWAYS authenticates via HTTP header: `x-goog-api-key`.
 * - Gracefully degrades on missing key, network errors, timeouts, 401/403/429/5xx.
 *
 * Endpoints used:
 *   Base URL:        https://generativelanguage.googleapis.com/v1beta
 *   GenerateContent: POST /models/{model}:generateContent
 *   EmbedContent:    POST /models/{embeddingModel}:embedContent
 *   BatchEmbed:      POST /models/{embeddingModel}:batchEmbedContents
 */

const https = require("https");
const { URL } = require("url");
const config = require("../config");
const { redactPii, redactTextForLlm, assessLocalPrivacyRouting } = require("../agent/piiGuard");

const ENDPOINTS = {
  baseUrl: config.geminiBaseUrl,
  generateContent: (model) => `${config.geminiBaseUrl}/models/${encodeURIComponent(model)}:generateContent`,
  embedContent: (model) => `${config.geminiBaseUrl}/models/${encodeURIComponent(model)}:embedContent`,
  batchEmbedContents: (model) => `${config.geminiBaseUrl}/models/${encodeURIComponent(model)}:batchEmbedContents`,
  authHeader: "x-goog-api-key",
};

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
          "x-goog-api-key": apiKey,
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
          // Classify HTTP failure safely without ever printing API key
          let reason = "api_error";
          if (status === 401 || status === 403) reason = "auth_error";
          else if (status === 429) reason = "quota_exceeded";
          else if (status >= 500) reason = "server_error";
          let safeMsg = `HTTP ${status}`;
          try {
            const errObj = JSON.parse(raw);
            if (errObj && errObj.error && errObj.error.message) {
              safeMsg = String(errObj.error.message).replace(/AIza[0-9A-Za-z_\-]+/g, "[REDACTED]");
            }
          } catch (_) {}
          return resolve({ ok: false, fallbackReason: reason, statusCode: status, error: safeMsg });
        });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, fallbackReason: "timeout", statusCode: 0, error: "Gemini API request timed out" });
    });

    req.on("error", (err) => {
      resolve({ ok: false, fallbackReason: "network_error", statusCode: 0, error: err.message });
    });

    req.write(body);
    req.end();
  });
}

async function generateContent({ contents, systemInstruction, tools, model, timeoutMs, temperature = 0.2 }) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0, error: "LLM_PROVIDER=mock" };
  }
  const apiKey = config.getGeminiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0, error: "GEMINI_API_KEY not configured" };
  }
  const targetModel = model || config.llmModel;
  const payload = {
    contents,
    generationConfig: {
      temperature,
    },
  };
  if (systemInstruction) {
    payload.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = [{ functionDeclarations: tools }];
  }
  return postJsonHttps(ENDPOINTS.generateContent(targetModel), payload, apiKey, timeoutMs);
}

async function embedContent(text, model, timeoutMs, options = {}) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0 };
  }
  const apiKey = config.getGeminiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0 };
  }
  const raw = String(text || "");
  const pii = redactPii(raw, null, "gemini_embed_guard");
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

  const targetModel = model || config.embeddingModel;
  const res = await postJsonHttps(
    ENDPOINTS.embedContent(targetModel),
    {
      model: `models/${targetModel}`,
      content: { parts: [{ text: safeInput }] },
    },
    apiKey,
    timeoutMs || 10000
  );
  if (!res.ok) return res;
  const values = res.data && res.data.embedding && Array.isArray(res.data.embedding.values)
    ? res.data.embedding.values
    : null;
  if (!values) return { ok: false, fallbackReason: "empty_embedding", statusCode: res.statusCode };
  return { ok: true, model: targetModel, embedding: values };
}

async function batchEmbedContents(texts, model, timeoutMs, options = {}) {
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode", statusCode: 0 };
  }
  const apiKey = config.getGeminiApiKey();
  if (!apiKey) {
    return { ok: false, fallbackReason: "missing_api_key", statusCode: 0 };
  }
  const targetModel = model || config.embeddingModel;
  const requests = [];
  for (const t of texts || []) {
    const raw = String(t || "");
    const pii = redactPii(raw, null, "gemini_batch_embed_guard");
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
      requests.push({
        model: `models/${targetModel}`,
        content: { parts: [{ text: redactTextForLlm(pii.sanitizedText, null, options.nonNameTerms || []) }] },
      });
    } else {
      requests.push({
        model: `models/${targetModel}`,
        content: { parts: [{ text: pii.sanitizedText }] },
      });
    }
  }
  const res = await postJsonHttps(
    ENDPOINTS.batchEmbedContents(targetModel),
    { requests },
    apiKey,
    timeoutMs || 25000
  );
  if (!res.ok) return res;
  const list = res.data && Array.isArray(res.data.embeddings)
    ? res.data.embeddings.map((e) => e.values)
    : null;
  if (!list || list.length !== texts.length) {
    return { ok: false, fallbackReason: "incomplete_batch_embeddings", statusCode: res.statusCode };
  }
  return { ok: true, model: targetModel, embeddings: list };
}

function getAuthInfo() {
  return {
    baseUrl: ENDPOINTS.baseUrl,
    authHeader: ENDPOINTS.authHeader,
    llmModel: config.llmModel,
    embeddingModel: config.embeddingModel,
    hasKey: config.hasGeminiKey(),
    forceFallback: config.isForceFallback(),
  };
}

module.exports = {
  ENDPOINTS,
  generateContent,
  embedContent,
  batchEmbedContents,
  getAuthInfo,
};
