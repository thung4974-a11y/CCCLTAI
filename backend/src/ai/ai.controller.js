"use strict";

/**
 * In-process Node.js AI Controller (NO Python, NO external proxy).
 * Supports both SSE streaming (with X-Accel-Buffering: no + flush) and non-stream JSON fallback.
 */

const config = require("./config");
const geminiClient = require("./llm/geminiClient");
const openaiClient = require("./llm/openaiClient");
const { HybridRetriever } = require("./rag/retriever");
const { AIDataStore } = require("./db/aiDataStore");
const { PIIVault } = require("./agent/piiGuard");
const { resolveUserContext, getAllowedAccessLevels, getAllowedTools } = require("./agent/rbac");
const { TourOSToolbox } = require("./agent/tools");
const { SemanticCache } = require("./cache/semanticCache");
const { PublicRateLimiter } = require("./cache/rateLimiter");
const { MetricsLogger } = require("./cache/metrics");
const { AgentOrchestrator } = require("./agent/orchestrator");
const realtimeBus = require("../utils/realtimeBus");

// Singleton AI engine initialized inside the Express process
const store = new AIDataStore();
const retriever = new HybridRetriever(config.kbDir, {
  maxChunkTokens: 500,
  overlapRatio: 0.15,
  sanitizeInjections: true,
});
const vault = new PIIVault(10 * 60 * 1000);
const toolbox = new TourOSToolbox(store, retriever, vault);
const cache = new SemanticCache();
const rateLimiter = new PublicRateLimiter(config.publicWidgetRpm, config.publicWidgetDailyTokenCap, "Public Widget");
const staffRateLimiter = new PublicRateLimiter(config.staffChatRpm, config.staffChatDailyTokenCap, "TourOS Copilot");
const metrics = new MetricsLogger(store);
const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);

function validatePromptMessage(rawMessage) {
  const maxChars = config.maxPromptChars || 3000;
  const message = String(rawMessage || "").trim();
  if (!message) {
    return { ok: false, code: "EMPTY_PROMPT", message: "Vui lòng nhập nội dung câu hỏi.", max_chars: maxChars, current_chars: 0 };
  }
  if (message.length > maxChars) {
    return {
      ok: false,
      code: "PROMPT_TOO_LONG",
      message: `Bạn đã nhập vượt quá giới hạn ${maxChars.toLocaleString("vi-VN")} ký tự (hiện tại: ${message.length.toLocaleString("vi-VN")} ký tự). Vui lòng rút gọn nội dung rồi gửi lại.`,
      max_chars: maxChars,
      current_chars: message.length,
    };
  }
  return { ok: true, message, max_chars: maxChars, current_chars: message.length };
}

function writeSseEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  if (typeof res.flush === "function") res.flush();
}

function sendChatResponse(req, res, result) {
  const wantsNonStream =
    req.query?.stream === "false" ||
    req.body?.stream === false ||
    String(req.headers.accept || "").includes("application/json") && !String(req.headers.accept || "").includes("text/event-stream");

  if (wantsNonStream) {
    return res.status(200).json({ success: true, data: result });
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  writeSseEvent(res, "cache_info", result.cache_info);
  for (const step of result.tool_trace || []) {
    writeSseEvent(res, "tool_start", { step: step.step, tool: step.tool, args_preview: step.args_preview });
    writeSseEvent(res, "tool_result", { step: step.step, tool: step.tool, latency_ms: step.latency_ms, status: step.status });
  }
  for (const cit of result.citations || []) {
    writeSseEvent(res, "citation", cit);
  }

  const words = String(result.answer || "").split(" ");
  let buf = [];
  for (let i = 0; i < words.length; i++) {
    buf.push(words[i]);
    if (buf.length >= 6 || i === words.length - 1) {
      writeSseEvent(res, "token", { delta: buf.join(" ") + (i === words.length - 1 ? "" : " ") });
      buf = [];
    }
  }

  if (result.map_data) {
    writeSseEvent(res, "map_data", result.map_data);
  }

  if (result.hitl_draft) {
    writeSseEvent(res, "hitl_draft", result.hitl_draft);
  }

  writeSseEvent(res, "done", {
    ...(result.usage || {}),
    mode: result.mode,
    agent_loop: Boolean(result.agent_loop),
    fallback_mode: result.fallback_mode,
    fallback_label: result.fallback_label,
    fallback_reason: result.fallback_reason,
    intent_bucket: result.intent_bucket,
    security: result.security,
    limit_info: result.limit_info || null,
  });
  return res.end();
}

function getClientIp(req) {
  return (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip || req.socket?.remoteAddress || "unknown";
}

exports.health = (_req, res) => {
  const provider = config.getLlmProvider();
  const auth = provider === "openai" ? openaiClient.getAuthInfo() : geminiClient.getAuthInfo();
  const liveMode = provider === "openai" ? "openai_live" : "gemini_live";
  return res.json({
    ok: true,
    runtime: `node-${process.version}`,
    service: "touros-ai-embedded",
    kb_files: retriever.fileCount,
    kb_chunks: retriever.chunks.length,
    embeddings_cached: Boolean(retriever.denseVectors),
    llm_provider: provider,
    llm_mode: auth.hasKey && !auth.forceFallback ? liveMode : "fallback_no_key",
    llm_endpoint: provider === "openai" ? auth.responsesEndpoint : auth.baseUrl,
    llm_auth_header: auth.authHeader,
    gemini_endpoint: geminiClient.ENDPOINTS.baseUrl,
    gemini_auth_header: geminiClient.ENDPOINTS.authHeader,
    llm_model: auth.llmModel,
    embedding_model: auth.embeddingModel,
    storage_mode: store.getStorageMode(),
    semantic_cache_enabled: config.semanticCacheEnabled,
    max_prompt_chars: config.maxPromptChars || 3000,
  });
};

exports.demoUsers = (_req, res) => {
  if (!config.isDemoModeEnabled()) {
    return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  }
  const items = [
    {
      id: null,
      full_name: "Khách vãng lai (Guest)",
      role: "guest",
      scope: "PUBLIC",
      team_id: null,
      level: "Public Widget",
      allowed_access_levels: getAllowedAccessLevels(resolveUserContext({ role: "guest" })),
      allowed_tools_count: getAllowedTools(resolveUserContext({ role: "guest" })).size,
    },
  ];
  for (const u of store.getDemoUsers()) {
    const ctx = resolveUserContext({ userId: u.id, role: u.role, teamId: u.team_id, fullName: u.full_name });
    items.push({
      ...u,
      scope: ctx.scope,
      allowed_access_levels: getAllowedAccessLevels(ctx),
      allowed_tools_count: getAllowedTools(ctx).size,
    });
  }
  return res.json({ success: true, data: items });
};

exports.publicChat = async (req, res) => {
  const clientIp = getClientIp(req);
  const promptCheck = validatePromptMessage(req.body?.message);
  if (!promptCheck.ok) {
    return res.status(400).json({
      success: false,
      code: promptCheck.code,
      max_chars: promptCheck.max_chars,
      current_chars: promptCheck.current_chars,
      message: promptCheck.message,
    });
  }
  const check = rateLimiter.checkAllowed(clientIp);
  if (!check.allowed) {
    return res.status(429).json({
      success: false,
      code: "RATE_LIMITED",
      limit_type: check.limit_type,
      retry_after_sec: check.retry_after_sec,
      remaining_rpm: check.remaining_rpm,
      rpm_limit: check.rpm_limit,
      message: check.message,
    });
  }
  try {
    const ctx = resolveUserContext({ role: "guest", fullName: "Khách vãng lai" });
    ctx.useLiveDb = true;
    const result = await orchestrator.run(ctx, promptCheck.message, {
      sessionId: req.body?.session_id || `pub_${clientIp}`,
      useCache: req.body?.use_cache !== false,
      ragMode: req.body?.rag_mode || "hybrid_rerank",
      useLiveDb: true,
    });
    rateLimiter.recordTokens(clientIp, (result.usage?.tokens_in || 0) + (result.usage?.tokens_out || 0));
    result.limit_info = {
      max_prompt_chars: promptCheck.max_chars,
      remaining_rpm: check.remaining_rpm,
      rpm_limit: check.rpm_limit,
    };
    return sendChatResponse(req, res, result);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.chat = async (req, res) => {
  const promptCheck = validatePromptMessage(req.body?.message);
  if (!promptCheck.ok) {
    return res.status(400).json({
      success: false,
      code: promptCheck.code,
      max_chars: promptCheck.max_chars,
      current_chars: promptCheck.current_chars,
      message: promptCheck.message,
    });
  }
  const user = req.user || {};
  const limiterKey = user.id ? `user:${user.id}` : `ip:${getClientIp(req)}`;
  const check = staffRateLimiter.checkAllowed(limiterKey);
  if (!check.allowed) {
    return res.status(429).json({
      success: false,
      code: "RATE_LIMITED",
      limit_type: check.limit_type,
      retry_after_sec: check.retry_after_sec,
      remaining_rpm: check.remaining_rpm,
      rpm_limit: check.rpm_limit,
      message: check.message,
    });
  }
  const ctx = resolveUserContext({
    userId: user.id,
    role: user.role || "nv_sale",
    teamId: user.team_id,
    fullName: user.full_name || user.role,
  });
  ctx.useLiveDb = true;
  try {
    const result = await orchestrator.run(ctx, promptCheck.message, {
      sessionId: req.body?.session_id || `u_${ctx.user_id}`,
      useCache: req.body?.use_cache !== false,
      ragMode: req.body?.rag_mode || "hybrid_rerank",
      useLiveDb: true,
    });
    staffRateLimiter.recordTokens(limiterKey, (result.usage?.tokens_in || 0) + (result.usage?.tokens_out || 0));
    result.limit_info = {
      max_prompt_chars: promptCheck.max_chars,
      remaining_rpm: check.remaining_rpm,
      rpm_limit: check.rpm_limit,
    };
    return sendChatResponse(req, res, result);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.demoChat = async (req, res) => {
  if (!config.isDemoModeEnabled()) {
    return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  }
  const promptCheck = validatePromptMessage(req.body?.message);
  if (!promptCheck.ok) {
    return res.status(400).json({
      success: false,
      code: promptCheck.code,
      max_chars: promptCheck.max_chars,
      current_chars: promptCheck.current_chars,
      message: promptCheck.message,
    });
  }
  const ctx = resolveUserContext({
    userId: req.body?.user_id,
    role: req.body?.role || "nv_sale",
    teamId: req.body?.team_id,
  });
  ctx.useLiveDb = false;
  try {
    const result = await orchestrator.run(ctx, promptCheck.message, {
      sessionId: req.body?.session_id || `demo_${ctx.role}`,
      useCache: req.body?.use_cache !== false,
      ragMode: req.body?.rag_mode || "hybrid_rerank",
      useLiveDb: false,
    });
    return sendChatResponse(req, res, result);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

async function handleConfirm(ctx, draftId, req, res) {
  try {
    const edited = req.body?.edited_args || req.body?.edited_fields || {};
    const data = await toolbox.confirmDraftBooking(ctx, draftId, edited, getClientIp(req));
    if (data.action_type !== "send_notification") {
      data.cache_invalidated_entries = cache.invalidate(["tour_availability", "tour_quote", "rag_static"]);
    }
    if (data.action_type === "manage_tour") {
      realtimeBus.emitChange("tours", data.operation || "updated", { id: data.tour_id, code: data.tour_code });
    } else if (data.action_type !== "send_notification") {
      realtimeBus.emitChange("bookings", "created", { id: data.booking_id });
      realtimeBus.emitChange("tours", "booking_changed", { booking_id: data.booking_id });
    }
    return res.json({ success: true, data });
  } catch (err) {
    const msg = String(err.message || "");
    const status = msg.startsWith("PERMISSION_DENIED")
      ? 403
      : msg.startsWith("NOT_FOUND")
      ? 404
      : msg.startsWith("EXPIRED")
      ? 410
      : msg.startsWith("CAPACITY_EXCEEDED") || msg.startsWith("DUPLICATE_BOOKING")
      ? 409
      : msg.startsWith("RATE_LIMITED")
      ? 429
      : 400;
    return res.status(status).json({ success: false, message: msg });
  }
}

async function handleCancel(ctx, draftId, req, res) {
  try {
    const data = await toolbox.cancelDraftBooking(ctx, draftId, getClientIp(req));
    return res.json({ success: true, data });
  } catch (err) {
    const msg = String(err.message || "");
    const status = msg.startsWith("PERMISSION_DENIED")
      ? 403
      : msg.startsWith("NOT_FOUND")
      ? 404
      : msg.startsWith("EXPIRED")
      ? 410
      : 400;
    return res.status(status).json({ success: false, message: msg });
  }
}

exports.confirmDraft = (req, res) => {
  const user = req.user || {};
  const ctx = resolveUserContext({ userId: user.id, role: user.role, teamId: user.team_id });
  ctx.useLiveDb = true;
  return handleConfirm(ctx, req.params.draftId, req, res);
};

exports.cancelDraft = (req, res) => {
  const user = req.user || {};
  const ctx = resolveUserContext({ userId: user.id, role: user.role, teamId: user.team_id });
  ctx.useLiveDb = true;
  return handleCancel(ctx, req.params.draftId, req, res);
};

exports.demoConfirmDraft = (req, res) => {
  if (!config.isDemoModeEnabled()) return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  const ctx = resolveUserContext({ userId: req.body?.user_id, role: req.body?.role || "nv_sale" });
  ctx.useLiveDb = false;
  return handleConfirm(ctx, req.params.draftId, req, res);
};

exports.demoCancelDraft = (req, res) => {
  if (!config.isDemoModeEnabled()) return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  const ctx = resolveUserContext({ userId: req.body?.user_id, role: req.body?.role || "nv_sale" });
  ctx.useLiveDb = false;
  return handleCancel(ctx, req.params.draftId, req, res);
};

exports.metricsSummary = (_req, res) => res.json({ success: true, data: metrics.summary() });

exports.demoMetrics = (_req, res) => {
  if (!config.isDemoModeEnabled()) return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  return res.json({ success: true, data: metrics.summary() });
};

exports.listAuditLogs = async (req, res) => {
  try {
    const data = await store.listAuditLogs({
      action: req.query?.action || null,
      draftId: req.query?.draft_id || null,
      limit: req.query?.limit || 50,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.demoAuditLogs = async (req, res) => {
  if (!config.isDemoModeEnabled()) return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  const role = String(req.query?.role || "").trim().toLowerCase();
  if (role !== "founder" && role !== "operations") {
    return res.status(403).json({ success: false, message: "Chỉ vai trò founder hoặc operations được xem Audit Log." });
  }
  return exports.listAuditLogs(req, res);
};

exports.listNotifications = async (req, res) => {
  try {
    const data = await store.listNotifications({
      draftId: req.query?.draft_id || null,
      limit: req.query?.limit || 50,
    });
    return res.json({
      success: true,
      notify_mode: config.getNotifyMode(),
      data,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.demoNotifications = async (req, res) => {
  if (!config.isDemoModeEnabled()) return res.status(403).json({ success: false, message: "Chế độ Demo AI đang bị tắt." });
  const role = String(req.query?.role || "").trim().toLowerCase();
  if (!["founder", "operations", "lead_sale", "lead_hdv"].includes(role)) {
    return res.status(403).json({ success: false, message: "Vai trò này không có quyền xem lịch sử thông báo." });
  }
  return exports.listNotifications(req, res);
};

exports.invalidateCacheAsync = (buckets = ["tour_availability"]) => {
  try { cache.invalidate(buckets); } catch (_) {}
};

// Export internal engine instances for automated tests & Step 4 Python-vs-Node parity evaluation
exports._internal = { store, retriever, vault, toolbox, cache, metrics, orchestrator };
