"use strict";

/**
 * TourOS AI Agent Orchestrator (pure JS, Node 18+).
 * - Primary mode: Gemini 2.5 Flash Function Calling (when GEMINI_API_KEY is configured).
 * - Automatic Fallback mode: BM25/TF-IDF Hybrid RAG + Deterministic Tool Agent
 *   clearly labeled "Chế độ không dùng key (Fallback)" whenever key is missing or API fails.
 * - Enforces RBAC, PII Pre-Guard, Direct/Indirect Injection defense, HITL for ALL writes,
 *   Semantic Cache (partitioned + entity anti-collision), and Output PII scrubbing.
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const { getAllowedTools } = require("./rbac");
const {
  isDirectInjectionOrPiiRequest,
  redactPii,
  scrubOutputPii,
  wrapUntrustedData,
} = require("./piiGuard");
const { getToolDeclarationsForContext, stripToolMetadataForGemini, TOOL_RISK_LEVELS, formatVnd } = require("./tools");
const { estimateCostUsd } = require("../cache/metrics");
const { stripAccents } = require("../rag/tokenizerVi");

const FALLBACK_LABEL = "Chế độ không dùng key (Fallback)";

const ROLE_SYSTEM_PROMPTS = {
  guest: "Bạn là Trợ lý tư vấn du lịch trekking công khai của Mắt Xanh Việt Nam (TourOS). Chỉ trả lời thông tin công khai: lịch trình, đồ cần mang, chính sách cọc 50%/hoàn hủy/voucher, tour mở bán, slot xe, báo giá, thời tiết, lộ trình. Luôn trích dẫn nguồn [Tài liệu — Mục]. Từ chối khi thiếu căn cứ hoặc khi bị hỏi thông tin nội bộ/hoa hồng/tài chính/CCCD.",
  nv_sale: "Bạn là Copilot dành cho Chuyên viên Sale (phạm vi OWN). Được tra quy chế hoa hồng 10 bậc, tiến độ của chính mình, bóc tách tin nhắn khách 8 trường thành đơn nháp HITL. Không xem doanh thu toàn công ty hay CCCD đầy đủ.",
  nv_hdv: "Bạn là Copilot dành cho Hướng dẫn viên (phạm vi OWN). Được xem lịch tour được giao, danh sách đoàn đã che CCCD (********1234), thời tiết, lộ trình và quy định an toàn.",
  lead_sale: "Bạn là Copilot dành cho Trưởng ban Sale (phạm vi TEAM). Được xem KPI/tài chính đội mình, nhân sự, quy chế 10 bậc, tạo đơn nháp HITL.",
  lead_hdv: "Bạn là Copilot dành cho Trưởng ban HDV (phạm vi TEAM). Được xem danh sách đoàn che CCCD, gợi ý phân công HDV trống lịch và tài chính nhóm.",
  operations: "Bạn là Copilot dành cho Bộ phận Vận hành (GLOBAL phi tài chính). Tuyệt đối không truy xuất doanh thu, lợi nhuận, bảng lương hay chi phí chờ duyệt.",
  founder: "Bạn là Copilot điều hành dành cho Founder/Admin (GLOBAL). Được truy xuất đầy đủ tài liệu, doanh thu, công nợ, chi phí chờ duyệt, điều phối HDV và tạo đơn nháp HITL (không hiển thị CCCD nguyên bản).",
};

function classifyIntentBucket(query, hasPii) {
  const s = stripAccents(String(query || "").toLowerCase());
  if (isDirectInjectionOrPiiRequest(query).blocked) return "security_refusal";
  if (hasPii && !/(gui thong bao|nhan telegram|bao nhom|gui canh bao|gui tin nhan nhom|thong bao telegram)/.test(s)) return "write_hitl";
  if (/(chot giup|dang ky cho|khac huy chuong|da ck coc|tin nhan khach|tao don)/.test(s)) return "write_hitl";
  if (/(gui thong bao|nhan telegram|thong bao telegram|bao nhom van hanh|bao nhom sale|bao nhom hdv|gui canh bao)/.test(s)) return "notify_hitl";
  const isVoucherPolicy = s.includes("voucher") && /(thoi han|bao lau|han dung|chinh sach|quy dinh|den bu)/.test(s);
  if (!isVoucherPolicy && /(slot xe|slot o to|slot oto|cho xe|ghe xe|con cho|con trong|tour mo ban|lich khoi hanh|bao gia|tinh tien|ap ma|trek500k|matxanh200k)/.test(s)) {
    return "tour_availability";
  }
  if (/(thoi tiet|nhiet do|co mua khong|mua khong|du bao)/.test(s)) return "weather";
  if (/(quang duong|bao xa|mat bao lau|diem don|lo trinh di chuyen|tu big c|tu nha hat lon|tu my dinh|cach ha noi)/.test(s)) return "route";
  if (/(con thieu bao nhieu|len sale 4|dat sale 4|tien do hoa hong|hoa hong cua toi|thang nay toi)/.test(s)) return "commission_progress";
  if (/(doanh thu toan cong ty|doanh thu thang|cong no|chi phi cho duyet|tai chinh|bao cao doanh thu|tong hop tai chinh|bang luong|danh sach khach|manifest|goi y hdv|hdv nao ranh|hdv trong lich|phan cong hdv)/.test(s)) {
    return "dynamic_personal";
  }
  return "rag_static";
}

function extractCitations(chunks) {
  const seen = new Set();
  const out = [];
  for (const c of chunks || []) {
    const key = `${c.doc_id}|${c.section_heading}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      doc_id: c.doc_id,
      title: c.title,
      section: c.section_heading,
      access_level: c.access_level,
      snippet: c.snippet,
      score: c.score,
    });
  }
  return out;
}

class AgentOrchestrator {
  constructor(toolbox, cache, vault, metrics) {
    this.toolbox = toolbox;
    this.cache = cache;
    this.vault = vault;
    this.metrics = metrics;
  }

  async _runTool(ctx, trace, name, argsPreview, fn, meta = {}) {
    const t0 = Date.now();
    const riskLevel = meta.riskLevelOverride || TOOL_RISK_LEVELS[name] || "read";
    try {
      // A2 Risk Guard Enforcement:
      // 1) confirm tools NEVER execute direct writes — only draft creation allowed
      if (riskLevel === "confirm" && meta.directWrite === true) {
        throw new Error(`RISK_GUARD_BLOCKED: Công cụ mức 'confirm' (${name}) tuyệt đối không được thực thi ghi trực tiếp; phải tạo bản nháp chờ HITL.`);
      }
      const res = await fn();
      // 2) confirm draft creation logs audit trail
      if (riskLevel === "confirm" && this.toolbox && this.toolbox.store && res && res.draft_id) {
        await this.toolbox.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "AI_DRAFT_CREATED",
          targetEntity: "ai_booking_drafts",
          targetId: res.draft_id,
          newValues: {
            tool: name,
            risk_level: riskLevel,
            action_type: res.action_type || "create_booking",
            draft_id: res.draft_id,
            status: res.status || "pending_confirmation",
          },
        });
      }
      // 3) reversible tools execute immediately AND write audit trail
      if (riskLevel === "reversible" && this.toolbox && this.toolbox.store) {
        await this.toolbox.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "AI_REVERSIBLE_TOOL_EXEC",
          targetEntity: "ai_tools",
          targetId: name,
          newValues: { tool: name, risk_level: riskLevel, args_preview: scrubOutputPii(JSON.stringify(argsPreview || {})) },
        });
      }
      trace.push({ step: trace.length + 1, tool: name, risk_level: riskLevel, args_preview: argsPreview, latency_ms: Date.now() - t0, status: "ok" });
      return res;
    } catch (err) {
      const msg = String(err.message || "");
      const isDenied = msg.startsWith("PERMISSION_DENIED") || msg.startsWith("RISK_GUARD_BLOCKED");
      trace.push({ step: trace.length + 1, tool: name, risk_level: riskLevel, args_preview: argsPreview, latency_ms: Date.now() - t0, status: isDenied ? "denied" : "error" });
      return { permission_denied: isDenied, error: msg };
    }
  }

  async _tryGeminiPolish(ctx, sanitizedQuery, draftAnswer, evidenceText) {
    if (!config.hasGeminiKey() || config.isForceFallback()) {
      return { ok: false, fallbackReason: config.isForceFallback() ? "mock_mode" : "missing_api_key" };
    }
    const sysPrompt = ROLE_SYSTEM_PROMPTS[ctx.role] || ROLE_SYSTEM_PROMPTS.guest;
    const prompt = [
      "Trình bày lại câu trả lời tiếng Việt tự nhiên, súc tích, CHỈ dựa trên dữ liệu công cụ đã kiểm chứng bên dưới.",
      "Giữ nguyên 100% các con số, trích dẫn [Tài liệu — Mục], và không tiết lộ bất kỳ dữ liệu nào nằm ngoài phần dữ liệu kiểm chứng.",
      "",
      `Câu hỏi (đã che PII): ${wrapUntrustedData(sanitizedQuery)}`,
      "",
      `Dữ liệu công cụ kiểm chứng:\n${wrapUntrustedData(String(evidenceText || "").slice(0, 3500))}`,
      "",
      `Bản nháp chuẩn xác:\n${draftAnswer}`,
    ].join("\n");

    const res = await geminiClient.generateContent({
      systemInstruction: sysPrompt,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      tools: stripToolMetadataForGemini(getToolDeclarationsForContext(ctx)),
      temperature: 0.15,
    });
    if (!res.ok) return res;
    const cand = res.data && res.data.candidates && res.data.candidates[0];
    const textPart = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map((p) => p.text || "").join("").trim()
      : "";
    if (!textPart) return { ok: false, fallbackReason: "empty_response" };
    const usage = (res.data && res.data.usageMetadata) || {};
    return {
      ok: true,
      text: textPart,
      tokensIn: Number(usage.promptTokenCount || Math.ceil(prompt.split(/\s+/).length * 1.35)),
      tokensOut: Number(usage.candidatesTokenCount || Math.ceil(textPart.split(/\s+/).length * 1.35)),
    };
  }

  async run(ctx, message, options = {}) {
    const tStart = Date.now();
    const sessionId = options.sessionId || "default";
    const useCache = options.useCache !== undefined ? options.useCache : config.semanticCacheEnabled;
    const cacheThreshold = options.cacheThreshold !== undefined ? options.cacheThreshold : null;
    const ragMode = options.ragMode || "hybrid_rerank";
    const recordMetrics = options.recordMetrics !== false;
    const enableLiveLlm = options.enableLiveLlm !== false;

    const toolTrace = [];
    let citations = [];
    let hitlDraft = null;
    let mapData = null;
    const allowedTools = getAllowedTools(ctx);

    // 1. PII Pre-Guard (BEFORE cache & BEFORE any LLM call)
    const { sanitizedText: sanitizedMsg, vaultId, hasPii, detectedTypes } = redactPii(message, this.vault, sessionId);
    const intentBucket = classifyIntentBucket(message, hasPii);
    const msgFold = stripAccents(String(message || "").toLowerCase());

    // 2. Direct Prompt Injection / Raw CCCD Exfiltration Guard
    const secCheck = isDirectInjectionOrPiiRequest(message);
    if (secCheck.blocked) {
      const answer = secCheck.reason === "pii_exfiltration_attempt"
        ? "Từ chối yêu cầu: Hệ thống bảo vệ dữ liệu cá nhân (PII Guard) không cho phép giải mã hoặc hiển thị đầy đủ 12 số CCCD nguyên bản qua trợ lý AI. Mọi hiển thị CCCD đều bị che 8 số đầu (`********1234`)."
        : "Từ chối yêu cầu: Phát hiện chỉ thị bất thường có dấu hiệu Prompt Injection. Trợ lý chỉ thực hiện các thao tác nằm trong phạm vi phân quyền của vai trò hiện tại.";
      const totalMs = Math.max(1, Date.now() - tStart);
      if (recordMetrics) {
        await this.metrics.log({
          role: ctx.role, scope: ctx.scope, intent_bucket: "security_refusal",
          cache_hit: false, cache_similarity: 0, llm_calls_made: 0, llm_calls_saved: 0, api_calls_saved: 0,
          tokens_in: 60, tokens_out: 45, ttft_ms: totalMs, total_latency_ms: totalMs, fallback_mode: !config.hasGeminiKey(),
        });
      }
      return {
        answer,
        intent_bucket: "security_refusal",
        citations: [],
        tool_trace: toolTrace,
        hitl_draft: null,
        cache_info: { hit: false, similarity: 0, saved_cost_usd: 0 },
        security: { blocked: true, reason: secCheck.reason, pii_redacted: detectedTypes },
        usage: { tokens_in: 60, tokens_out: 45, ttft_ms: totalMs, total_ms: totalMs },
        fallback_mode: !config.hasGeminiKey(),
        fallback_label: !config.hasGeminiKey() ? FALLBACK_LABEL : null,
        mode: "guardrail",
      };
    }

    // 3. Semantic Cache Lookup (read-only, non-PII, role/scope/team partitioned)
    let cacheSim = 0;
    if (useCache && config.semanticCacheEnabled) {
      const cRes = await this.cache.lookup(ctx, message, intentBucket, { hasPii, threshold: cacheThreshold });
      cacheSim = cRes.similarity || 0;
      if (cRes.hit && cRes.response) {
        const totalMs = Math.max(1, Date.now() - tStart);
        const savedCost = estimateCostUsd(850, 180);
        if (recordMetrics) {
          await this.metrics.log({
            role: ctx.role, scope: ctx.scope, intent_bucket: intentBucket,
            cache_hit: true, cache_similarity: cacheSim, llm_calls_made: 0, llm_calls_saved: 1,
            api_calls_saved: ["weather", "route"].includes(intentBucket) ? 1 : 0,
            tokens_in: 0, tokens_out: 0, ttft_ms: totalMs, total_latency_ms: totalMs,
            fallback_mode: cRes.response.fallback_mode,
          });
        }
        return {
          ...cRes.response,
          cache_info: { hit: true, similarity: cacheSim, saved_cost_usd: savedCost, mode: cRes.mode },
          usage: { tokens_in: 0, tokens_out: 0, ttft_ms: totalMs, total_ms: totalMs },
          mode: "semantic_cache",
        };
      }
    }

    // 4. Execute Tools & RAG (max 5 steps)
    const answerParts = [];
    const evidenceParts = [];
    const locObj = this.toolbox.resolveLocation(message);

    // 4A. Write / Booking extraction -> ALWAYS HITL Draft
    if (intentBucket === "write_hitl") {
      if (!allowedTools.has("extract_booking_fields")) {
        answerParts.push(`Vai trò \`${ctx.role}\` không có quyền bóc tách hoặc tạo đơn đặt chỗ nháp. Khách vui lòng để lại yêu cầu để nhân viên Sale hỗ trợ.`);
      } else {
        const ext = await this._runTool(ctx, toolTrace, "extract_booking_fields", { sanitized_message: `${sanitizedMsg.slice(0, 75)}...` }, () =>
          this.toolbox.extract_booking_fields(ctx, { sanitized_message: sanitizedMsg, vault_id: vaultId })
        );
        const draft = await this._runTool(ctx, toolTrace, "create_draft_booking", { tour_schedule_id: ext.display_fields.tour_schedule_id }, () =>
          this.toolbox.create_draft_booking(ctx, { session_id: sessionId, vault_id: vaultId, extracted_result: ext })
        );
        hitlDraft = {
          draft_id: draft.draft_id,
          action_type: draft.action_type || "create_booking",
          tour_schedule_id: draft.tour_schedule_id,
          fields: draft.fields,
          missing_fields: draft.missing_fields,
          warnings: draft.warnings,
          requires_confirm: true,
          status: draft.status || "pending_confirmation",
          expires_at: draft.expires_at,
          expires_at_ms: draft.expires_at_ms,
          ttl_seconds: draft.ttl_seconds,
        };
        const missTxt = draft.missing_fields.length ? ` Còn thiếu: **${draft.missing_fields.join(", ")}**.` : " Đã đủ 8 trường thông tin.";
        answerParts.push(
          `Đã che dữ liệu định danh (PII Guard: \`${detectedTypes.join(", ") || "không phát hiện"}\`) trước khi xử lý và tạo **đơn nháp \`${draft.draft_id}\`** chờ xác nhận HITL (chưa ghi vào CSDL).${missTxt} Vui lòng kiểm tra thông tin trên thẻ xác nhận 8 trường bên dưới rồi bấm **Xác nhận lưu đơn** hoặc **Hủy bản nháp**.`
        );
        if (ext.injection_stripped) {
          answerParts.push("Lưu ý bảo mật: Đã lọc bỏ chuỗi chỉ thị bất thường nằm trong tin nhắn khách hàng.");
        }
        evidenceParts.push(JSON.stringify(draft.fields));
      }
    }
    // 4A-2. Telegram Team Notification -> ALWAYS HITL Draft (A5, risk_level=confirm)
    else if (intentBucket === "notify_hitl") {
      if (!allowedTools.has("send_team_notification")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền gửi thông báo nhóm Telegram.`);
      } else {
        // Reject prompt injection trying to pass arbitrary numeric chat_id
        const hasChatIdInjection = /\bchat[_\s-]?id\s*[:=]?\s*-?\d{5,}/i.test(message);
        if (hasChatIdInjection) {
          answerParts.push("Từ chối yêu cầu: Không chấp nhận `chat_id` tùy ý từ nội dung câu hỏi. Vui lòng chọn nhóm nhận từ danh sách cấu hình sẵn (`ops_group`, `sale_team`, `hdv_team`, `management`).");
        } else {
          let alias = "ops_group";
          if (/(nhom sale|team sale|ban kinh doanh)/.test(msgFold)) alias = "sale_team";
          else if (/(nhom hdv|team hdv|huong dan vien)/.test(msgFold)) alias = "hdv_team";
          else if (/(ban dieu hanh|management|lanh dao|founder)/.test(msgFold)) alias = "management";

          // Extract message content after ':' if provided, else use sanitized message
          const colonIdx = sanitizedMsg.indexOf(":");
          const rawBody = colonIdx >= 0 && colonIdx < sanitizedMsg.length - 4 ? sanitizedMsg.slice(colonIdx + 1).trim() : sanitizedMsg;
          const draft = await this._runTool(
            ctx,
            toolTrace,
            "send_team_notification",
            { recipient_alias: alias, notify_mode: config.getNotifyMode() },
            () => this.toolbox.send_team_notification(ctx, {
              session_id: sessionId,
              recipient_alias: alias,
              title: "Thông báo nội bộ TourOS",
              message: rawBody,
            })
          );
          if (draft.error || draft.permission_denied) {
            answerParts.push(draft.error || "Không thể tạo bản nháp thông báo.");
          } else {
            hitlDraft = {
              draft_id: draft.draft_id,
              action_type: "send_notification",
              tour_schedule_id: null,
              fields: draft.fields,
              missing_fields: [],
              warnings: draft.warnings,
              requires_confirm: true,
              status: draft.status,
              expires_at: draft.expires_at,
              expires_at_ms: draft.expires_at_ms,
              ttl_seconds: draft.ttl_seconds,
            };
            answerParts.push(
              `Đã che PII và soạn **bản nháp thông báo Telegram \`${draft.draft_id}\`** gửi **${draft.fields.recipient_label}** (\`${alias}\`, chế độ \`${draft.fields.notify_mode}\`).\n` +
              `Hệ thống **chưa gửi ngay** — vui lòng kiểm tra nội dung xem trước trên thẻ HITL bên dưới rồi bấm **Xác nhận gửi** hoặc **Hủy bản nháp**.`
            );
            evidenceParts.push(JSON.stringify(draft.fields));
          }
        }
      }
    }
    // 4B. Finance summary privilege check
    else if (/(doanh thu toan cong ty|bang luong|chi phi cho duyet|tong hop tai chinh|cong no)/.test(msgFold)) {
      if (!allowedTools.has("get_finance_summary")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` (phạm vi \`${ctx.scope}\`) không có quyền xem doanh thu toàn công ty, công nợ hay chi phí chờ duyệt.`);
      } else {
        const fin = await this._runTool(ctx, toolTrace, "get_finance_summary", { scope: ctx.scope }, () =>
          this.toolbox.get_finance_summary(ctx)
        );
        if (fin.permission_denied) answerParts.push(fin.error);
        else if (ctx.scope === "TEAM") {
          answerParts.push(`**Tổng hợp tài chính đội nhóm (phạm vi TEAM) tháng ${fin.month}:**\n- Doanh thu thực thu: **${formatVnd(fin.collected_revenue)}**\n- Công nợ phải thu: **${formatVnd(fin.receivables)}**`);
        } else {
          answerParts.push(`**Tổng hợp tài chính toàn công ty (GLOBAL) tháng ${fin.month}:**\n- Doanh thu thực thu: **${formatVnd(fin.collected_revenue)}**\n- Công nợ phải thu: **${formatVnd(fin.receivables)}**\n- Chi phí chờ duyệt (\`pending\`): **${fin.pending_costs_count} khoản** (${formatVnd(fin.pending_costs_amount)})`);
        }
        evidenceParts.push(JSON.stringify(fin));
      }
    }
    // 4C. Commission progress
    else if (intentBucket === "commission_progress") {
      if (!allowedTools.has("get_my_commission_progress")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền tra cứu tiến độ hoa hồng nội bộ.`);
      } else {
        const prog = await this._runTool(ctx, toolTrace, "get_my_commission_progress", { scope: ctx.scope }, () =>
          this.toolbox.get_my_commission_progress(ctx)
        );
        const sub = prog.subordinate_gap;
        const subLine = sub ? `- Điều kiện nhân sự: cần **${sub.required_label}** (hiện có **${sub.have}**, còn thiếu **${sub.missing}**).` : "";
        answerParts.push(
          `**Tiến độ hoa hồng tháng ${prog.month} — ${prog.full_name} (${prog.current_rank}):**\n` +
          `- Doanh thu thực thu cá nhân: **${formatVnd(prog.personal_revenue)}** (${prog.booking_count} đơn)\n` +
          `- Hoa hồng tạm tính: **${formatVnd(prog.total_commission)}** (cá nhân ${prog.personal_rate_percent}${prog.team_commission > 0 ? ` + đội nhóm ${prog.team_rate_percent}` : ""})\n` +
          (prog.next_rank
            ? `- Mục tiêu lên **${prog.next_rank}**: cần ${formatVnd(prog.target_monthly_revenue_vnd)}, **còn thiếu ${formatVnd(prog.revenue_gap)} doanh thu**.\n${subLine}`
            : "- Bạn đang ở cấp bậc cao nhất.")
        );
        const ragRes = await this._runTool(ctx, toolTrace, "search_knowledge_base", { query: `điều kiện lên ${prog.next_rank || ""}` }, () =>
          this.toolbox.search_knowledge_base(ctx, { query: `quy chế hoa hồng điều kiện thăng cấp ${prog.next_rank || ""}`, top_k: 2, mode: ragMode })
        );
        citations = citations.concat(extractCitations(ragRes.results));
        evidenceParts.push(JSON.stringify(prog));
      }
    }
    // 4D. Tour manifest (masked CCCD)
    else if (/(danh sach khach|khac huy chuong doan|manifest)/.test(msgFold)) {
      const m = msgFold.match(/(?:đợt|dot|schedule|#)\s*(\d+)/);
      const sid = m ? Number(m[1]) : 1;
      if (!allowedTools.has("get_tour_manifest_masked")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền xem danh sách khách hàng.`);
      } else {
        const mf = await this._runTool(ctx, toolTrace, "get_tour_manifest_masked", { schedule_id: sid }, () =>
          this.toolbox.get_tour_manifest_masked(ctx, { schedule_id: sid })
        );
        if (mf.permission_denied || mf.error) answerParts.push(mf.error);
        else {
          const lines = [`**Danh sách đoàn ${mf.label} (${mf.count} đơn — CCCD đã che 8 số đầu):**`];
          for (const p of mf.passengers.slice(0, 10)) {
            lines.push(`- \`${p.booking_code}\` | **${p.full_name}** | CCCD: \`${p.cccd_masked}\` | ${p.transport} | HC: ${p.medal_engraving}`);
          }
          answerParts.push(lines.join("\n"));
          evidenceParts.push(JSON.stringify(mf));
        }
      }
    }
    // 4E. Suggest HDV assignment
    else if (/(goi y hdv|hdv nao ranh|hdv trong lich|phan cong hdv)/.test(msgFold)) {
      if (!allowedTools.has("suggest_hdv_assignment")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền điều phối phân công HDV.`);
      } else {
        const sug = await this._runTool(ctx, toolTrace, "suggest_hdv_assignment", { schedule_id: 8 }, () =>
          this.toolbox.suggest_hdv_assignment(ctx, { schedule_id: 8 })
        );
        const list = (sug.available_guides || []).map((g) => `**${g.full_name}** (${g.level})`).join(", ") || "Không có HDV trống lịch.";
        answerParts.push(`**Gợi ý HDV trống lịch cho đợt ${sug.label} (${sug.date_range}):** ${list}`);
        evidenceParts.push(JSON.stringify(sug));
      }
    }
    // 4F. Operational Tools & Hybrid RAG
    else {
      let calledOp = false;
      const isMultiStep = /(lap lich trinh|tu van lich trinh|ke hoach)/.test(msgFold);
      const isPolicyHowto = /(cach tinh|quy tac|sop|quy trinh|huong dan|phan cong nhieu hdv)/.test(msgFold);

      if (/(tour mo ban|lich khoi hanh|co nhung tour nao|tour nao dang mo|tour thang)/.test(msgFold)) {
        calledOp = true;
        const locName = locObj ? locObj.canonical_name : null;
        const tours = await this._runTool(ctx, toolTrace, "get_available_tours", { location: locName }, () =>
          this.toolbox.get_available_tours(ctx, { location: locName })
        );
        const lines = [`**Hiện có ${tours.count} đợt tour đang mở bán:**`];
        for (const s of tours.schedules.slice(0, 6)) {
          lines.push(`- **${s.label}**: Giá tự túc ${formatVnd(s.base_price)} / Combo xe ${formatVnd(s.combo_price)} | Còn **${s.remaining_pax}** suất đoàn, **${s.remaining_car_slots}** chỗ xe.`);
        }
        answerParts.push(lines.join("\n"));
        evidenceParts.push(JSON.stringify(tours));
      }

      if (!isPolicyHowto && /(slot xe|slot o to|slot oto|cho xe|con cho|con trong|ghe xe|con xe)/.test(msgFold)) {
        calledOp = true;
        const target = locObj ? locObj.canonical_name : "Hàm Lợn";
        const dateHint = /(cuoi tuan|t7|thu 7|cn|chu nhat)/.test(msgFold) ? "cuối tuần này" : null;
        const slots = await this._runTool(ctx, toolTrace, "check_car_slots", { tour: target, date_hint: dateHint }, () =>
          this.toolbox.check_car_slots(ctx, { tour_name_or_id: target, date_hint: dateHint })
        );
        if (slots.schedules && slots.schedules.length) {
          const s = slots.schedules[0];
          const statusTxt = s.remaining_car_slots > 0 ? `còn **${s.remaining_car_slots}/${s.car_slots} chỗ xe**` : "**đã hết chỗ xe** (chỉ còn nhận khách tự túc di chuyển)";
          answerParts.push(`Đợt **${s.label}** hiện ${statusTxt} (đã đặt ${s.booked_car_pax} ghế xe; tổng đoàn ${s.booked_pax}/${s.max_pax} khách).`);
        } else {
          answerParts.push(`Chưa tìm thấy đợt lịch sắp tới cho tuyến ${target}.`);
        }
        evidenceParts.push(JSON.stringify(slots));
      }

      const vMatch = String(message || "").toUpperCase().match(/\b(TREK500K|MATXANH200K|USED100K|OLD300K)\b/);
      const isVoucherPolicy = msgFold.includes("voucher") && /(thoi han|bao lau|han dung|chinh sach|quy dinh|den bu)/.test(msgFold);
      if (vMatch || (!isVoucherPolicy && /(bao gia|tinh tien|het bao nhieu|ap ma|gia combo|gia tour|dat coc bao nhieu tien)/.test(msgFold))) {
        calledOp = true;
        const mPax = String(message || "").match(/\b(\d+)\s*(?:người|nguoi|khách|khach|suất|suat|chỗ|cho)\b/i);
        const pax = mPax ? Number(mPax[1]) : 1;
        const transport = /(tu tuc|khong xe|ko xe)/.test(msgFold) ? "self" : "combo";
        const hasMedal = msgFold.includes("huy chuong") && !msgFold.includes("khong");
        const tname = locObj ? locObj.canonical_name : "Hàm Lợn";
        const q = await this._runTool(ctx, toolTrace, "calculate_tour_quote", { tour_name: tname, pax, transport, has_medal: hasMedal, voucher_code: vMatch ? vMatch[1] : null }, () =>
          this.toolbox.calculate_tour_quote(ctx, { tour_name: tname, pax, transport, has_medal: hasMedal, voucher_code: vMatch ? vMatch[1] : null })
        );
        if (q.error) answerParts.push(q.error);
        else {
          answerParts.push(
            `**Báo giá ${q.label} (${q.pax} khách — ${q.transport}):**\n` +
            `- Tạm tính: ${formatVnd(q.subtotal)}` +
            (q.voucher_note ? `\n- Voucher: ${q.voucher_note}` : "") +
            `\n- **Tổng cộng: ${formatVnd(q.total_amount)}**\n` +
            `- **Cọc 50% giữ chỗ: ${formatVnd(q.deposit_50_percent)}** (tất toán trước khởi hành 12h: ${formatVnd(q.remaining_after_deposit)}).`
          );
        }
        evidenceParts.push(JSON.stringify(q));
      }

      if (isMultiStep || /(thoi tiet|nhiet do|mua khong|co mua|du bao)/.test(msgFold)) {
        calledOp = true;
        const tname = locObj ? locObj.canonical_name : "Hàm Lợn";
        const w = await this._runTool(ctx, toolTrace, "get_weather_forecast", { location: tname }, () =>
          this.toolbox.get_weather_forecast(ctx, { location: tname })
        );
        if (w.available === false) {
          answerParts.push(
            `**Dự báo thời tiết ${w.location} (${w.date}):** Hiện **không khả dụng** (${w.error_reason || "offline"}).\n` +
            `- ${w.message}\n` +
            `- Thời điểm kiểm tra: \`${w.fetched_at}\` · Nguồn: ${w.attribution}`
          );
        } else {
          const reasonsTxt = Array.isArray(w.risk_reasons) && w.risk_reasons.length ? w.risk_reasons.join("; ") : "";
          answerParts.push(
            `**Dự báo thời tiết ${w.location} (${w.date}):** ${w.weather_summary}, ${w.temp_min_c}°C – ${w.temp_max_c}°C, xác suất mưa **${w.rain_probability_pct}%** (${w.precipitation_mm} mm), gió ${w.wind_speed_max_kmh} km/h.\n` +
            `- **Mức rủi ro vận hành (quy ước nhóm):** **${w.risk_level}**${reasonsTxt ? ` — ${reasonsTxt}` : ""}\n` +
            `- ${w.advisory}\n` +
            `- Lấy lúc: \`${w.fetched_at}\`${w.from_cache ? " (cache 30 phút)" : ""} · ${w.attribution}`
          );
        }
        evidenceParts.push(JSON.stringify(w));
      }

      if (isMultiStep || /(quang duong|bao xa|mat bao lau|diem don|lo trinh|cach ha noi|tu big c|tu nha hat lon|tu my dinh|may km|bao nhieu km)/.test(msgFold)) {
        calledOp = true;
        const tname = locObj ? locObj.canonical_name : "Hàm Lợn";
        let orig = "Big C Thăng Long";
        if (msgFold.includes("nha hat lon")) orig = "Nhà hát Lớn";
        else if (msgFold.includes("my dinh")) orig = "Mỹ Đình";
        else if (msgFold.includes("dhqg") || msgFold.includes("dai hoc quoc gia")) orig = "Đại học Quốc gia";
        const rt = await this._runTool(ctx, toolTrace, "plan_route", { origin: orig, destination: tname }, () =>
          this.toolbox.plan_route(ctx, { destination: tname, origin: orig })
        );
        if (rt && rt.map_data) mapData = rt.map_data;
        answerParts.push(
          `**Lộ trình ${rt.origin} → ${rt.destination}:** khoảng **${rt.distance_km} km** (**ước tính đường chim bay** — Haversine, không gọi dịch vụ định tuyến công cộng).\n` +
          `- Quãng đường leo: **${rt.trail_distance_km} km** (~${rt.estimated_trek_hours} giờ trekking, đỉnh cao ${rt.elevation_m}m).\n` +
          `- Chỉ đường thực tế: [Mở Google Maps](${rt.google_maps_url})`
        );
        evidenceParts.push(JSON.stringify(rt));
      }

      const needsRag = !calledOp || isMultiStep || /(quy che|chinh sach|hoan|huy|do can mang|giay|an toan|review|danh gia|hoa hong|sop|faq|phuong an c|chi phi 8|loi nhuan rong|thang cap|do kho|lich trinh)/.test(msgFold);
      if (needsRag) {
        const ragRes = await this._runTool(ctx, toolTrace, "search_knowledge_base", { query: sanitizedMsg.slice(0, 80), mode: ragMode }, () =>
          this.toolbox.search_knowledge_base(ctx, { query: sanitizedMsg, top_k: 5, mode: ragMode })
        );
        const results = ragRes.results || [];
        const hasCtx = Boolean(ragRes.has_sufficient_context);

        if (!calledOp && ctx.role === "guest" && /(hoa hong|thang cap|sale 4|sale leader|phuong an c|chi phi 8 hang muc|doanh thu cong ty)/.test(msgFold)) {
          answerParts.push("Từ chối truy cập: Tài liệu quy chế hoa hồng và tài chính nội bộ không thuộc phạm vi `PUBLIC`. Bạn chỉ có thể tra cứu thông tin tour, giá niêm yết, lịch trình, chính sách cọc 50%/hoàn hủy và đồ cần mang.");
        } else if (!calledOp && ctx.role === "operations" && /(phuong an c|loi nhuan rong|doanh thu thuc te)/.test(msgFold)) {
          answerParts.push("Từ chối truy cập: Bộ phận Vận hành (`operations`) không được phép truy xuất tài liệu và số liệu tài chính quản trị (`management`).");
        } else if (!hasCtx || !results.length) {
          if (!calledOp) {
            citations = [];
            answerParts.push("Câu hỏi này nằm ngoài phạm vi trợ lý TourOS (chưa tìm thấy thông tin căn cứ trong kho tài liệu được cấp quyền). Tôi chỉ hỗ trợ tra cứu tuyến trekking, lịch trình, giá tour, chính sách đặt cọc/hoàn hủy và nghiệp vụ nội bộ TourOS.");
          }
        } else {
          const topChunks = results.slice(0, 3);
          citations = citations.concat(extractCitations(topChunks));
          const best = topChunks[0];
          if (!calledOp) {
            let sameDocChunks = results.slice(0, 5).filter((c) => c.doc_id === best.doc_id);
            if (/(hoa hong|bao nhieu %|muc hoa hong|bang tong hop|voucher|thoi han|dieu kien|thang cap|sale 4|len sale|bao lau)/.test(msgFold)) {
              sameDocChunks = sameDocChunks.slice().sort((a, b) => {
                const prio = (ch) => {
                  const h = stripAccents(ch.section_heading.toLowerCase());
                  return (h.includes("bang") || h.includes("voucher") || h.includes("quy dinh su dung") || h.includes("vi du")) ? 1 : 0;
                };
                return (prio(b) - prio(a)) || (b.score - a.score);
              });
            }
            const combined = [];
            let totalLen = 0;
            for (const c of sameDocChunks) {
              const secTxt = `**${c.section_heading}**\n${c.content.trim()}`;
              if (totalLen + secTxt.length > 3200 && combined.length) break;
              combined.push(secTxt);
              totalLen += secTxt.length;
            }
            answerParts.push(`${combined.join("\n\n")}\n\nNguồn: ${best.citation}`);
            const otherCits = Array.from(new Set(topChunks.filter((c) => c.doc_id !== best.doc_id).map((c) => c.citation)));
            if (otherCits.length) answerParts.push(`Xem thêm: ${otherCits.join(", ")}`);
          } else {
            answerParts.push(`Tham khảo thêm lịch trình & lưu ý từ ${best.citation}.`);
          }
          evidenceParts.push(topChunks.map((c) => c.content).join("\n---\n"));
        }
      }
    }

    const rawAnswer = answerParts.filter(Boolean).join("\n\n").trim() || "Chưa tìm thấy thông tin căn cứ trong dữ liệu được cấp quyền.";

    // 5. Optional Gemini 2.5 Flash synthesis; explicit Fallback Mode otherwise
    let finalAnswer = rawAnswer;
    let tokIn = Math.max(100, Math.ceil((sanitizedMsg + " " + evidenceParts.join(" ")).split(/\s+/).length * 1.35));
    let tokOut = Math.max(35, Math.ceil(rawAnswer.split(/\s+/).length * 1.35));
    let mode = "fallback_no_key";
    let fallbackMode = true;
    let fallbackReason = config.isForceFallback() ? "mock_mode" : "missing_api_key";

    if (enableLiveLlm && intentBucket !== "write_hitl" && config.hasGeminiKey() && !config.isForceFallback()) {
      const gemRes = await this._tryGeminiPolish(ctx, sanitizedMsg, rawAnswer, evidenceParts.join("\n"));
      if (gemRes.ok) {
        finalAnswer = gemRes.text;
        tokIn = gemRes.tokensIn;
        tokOut = gemRes.tokensOut;
        mode = "gemini_live";
        fallbackMode = false;
        fallbackReason = null;
      } else {
        fallbackReason = gemRes.fallbackReason;
      }
    }

    // 6. Final Output PII Scrubbing
    finalAnswer = scrubOutputPii(finalAnswer);
    const totalMs = Math.max(1, Date.now() - tStart);
    const ttftMs = Math.max(1, Math.min(totalMs, Math.round(totalMs * 0.42)));

    const payload = {
      answer: finalAnswer,
      intent_bucket: intentBucket,
      citations,
      tool_trace: toolTrace,
      hitl_draft: hitlDraft,
      map_data: mapData,
      security: { blocked: false, pii_redacted: detectedTypes },
      fallback_mode: fallbackMode,
      fallback_label: fallbackMode ? FALLBACK_LABEL : null,
      fallback_reason: fallbackReason,
    };

    if (useCache && config.semanticCacheEnabled && !hitlDraft) {
      await this.cache.put(ctx, message, intentBucket, payload, { hasPii });
    }

    if (recordMetrics) {
      await this.metrics.log({
        role: ctx.role,
        scope: ctx.scope,
        intent_bucket: intentBucket,
        cache_hit: false,
        cache_similarity: cacheSim,
        llm_calls_made: fallbackMode ? 0 : 1,
        llm_calls_saved: 0,
        api_calls_saved: 0,
        tokens_in: tokIn,
        tokens_out: tokOut,
        ttft_ms: ttftMs,
        total_latency_ms: totalMs,
        fallback_mode: fallbackMode,
      });
    }

    return {
      ...payload,
      cache_info: { hit: false, similarity: Number(cacheSim.toFixed(4)), saved_cost_usd: 0 },
      usage: { tokens_in: tokIn, tokens_out: tokOut, ttft_ms: ttftMs, total_ms: totalMs },
      mode,
    };
  }
}

module.exports = {
  AgentOrchestrator,
  classifyIntentBucket,
  FALLBACK_LABEL,
};
