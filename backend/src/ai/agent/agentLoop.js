"use strict";

/**
 * TourOS True Multi-Step Gemini Function-Calling Agent Loop (ReAct).
 *
 * When GEMINI_API_KEY is active (and LLM_PROVIDER !== 'mock'), Gemini 2.5 Flash
 * autonomously plans, calls 1..N allowed tools across multiple turns (ReAct),
 * observes real tool results (live MySQL, Open-Meteo, Hybrid RAG, Haversine,
 * HITL drafts), and synthesizes a grounded Vietnamese response.
 *
 * Security invariants enforced SERVER-SIDE on every step:
 *  - PII Vault redaction happens BEFORE the user prompt ever reaches Gemini.
 *  - RBAC allowlist (`getAllowedTools(ctx)`) is checked server-side before every tool call.
 *  - A2 Risk Guard & HITL: write/notify tools NEVER mutate DB or send Telegram directly;
 *    they emit a HITL draft card awaiting explicit user confirmation.
 *  - Output PII scrubbing runs on every tool result fed back to Gemini and on the final answer.
 *  - Graceful degradation: on ANY Gemini API failure (401/403/429/5xx/timeout/network),
 *    returns `{ ok: false, fallbackReason }` so Orchestrator transparently falls back to
 *    the deterministic engine without crashing.
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const openaiClient = require("../llm/openaiClient");
const { getAllowedTools } = require("./rbac");
const {
  scrubOutputPii,
  wrapUntrustedData,
  createLlmPiiAliasState,
  redactTextForLlm,
  redactToolResultForLlm,
} = require("./piiGuard");
const {
  getToolDeclarationsForContext,
  stripToolMetadataForGemini,
  formatVietnamDate,
  formatVietnamDateWithWeekday,
  formatVietnamTime,
  parseWeatherDateRequest,
} = require("./tools");
const { getVietnamToday, nextWeekendSaturday, addDaysIso, deepScrubPii } = require("../db/aiDataStore");
const { stripAccents } = require("../rag/tokenizerVi");

const EXPLICIT_BOOKING_INTENT_RE =
  /\b(chot giup|chot don|dang ky cho|khac huy chuong|da ck coc|tin nhan khach|tao don|len don|them khach|nhap khach|nhap thong tin khach|nhap tt khach|dat cho|dat tour|book tour|add\s+(?:\d+\s+)?(?:guest|khach|customer|pax|booking)|mo form|hien form|show form|xin form|bang nhap|hien bang(?:\s+thong\s+tin|\s+dien|\s+nhap)?|form\s+(?:them|nhap|dang ky|khach|dat tour)|don nhap|the xac nhan)\b/;

function hasExplicitBookingIntent(rawMessage, prevMem) {
  if (prevMem && prevMem.intent === "booking") return true;
  const s = stripAccents(String(rawMessage || "").toLowerCase());
  return EXPLICIT_BOOKING_INTENT_RE.test(s);
}

const INTENT_DESCRIPTIONS_VI = {
  route: "route (tính quãng đường / lộ trình — dùng `plan_route`)",
  weather: "weather (dự báo thời tiết — dùng `get_weather_forecast`)",
  price: "price (báo giá tour — dùng `calculate_tour_quote` hoặc `get_available_tours`)",
  car_slots: "car_slots (kiểm tra chỗ xe — dùng `check_car_slots`)",
  schedule: "schedule (xem lịch mở bán — dùng `get_available_tours`)",
  review: "review (đánh giá khách hàng — dùng `search_knowledge_base`)",
  itinerary: "itinerary (lịch trình tuyến — dùng `search_knowledge_base`)",
  policy: "policy (chính sách / đồ cần mang — dùng `search_knowledge_base`)",
  commission: "commission (tiến độ hoa hồng — dùng `get_my_commission_progress`)",
};

function restoreAuthorizedGuideAliases(text, restorableGuideAliases) {
  if (!text || !restorableGuideAliases || restorableGuideAliases.size === 0) return String(text || "");
  let out = String(text);
  for (const [token, realName] of restorableGuideAliases.entries()) {
    if (!token || !realName) continue;
    const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Handle both literal `<NAME_1>` and Markdown-escaped `\<NAME_1\>` or backticked forms
    out = out.replace(new RegExp(`\\\\?${escapedToken.replace(/^</, "<").replace(/>$/, "\\\\?>")}`, "g"), realName);
    out = out.replace(new RegExp(escapedToken, "g"), realName);
  }
  return out;
}

const FRIENDLY_DOC_NAMES = {
  "POL-BOOKING-2026": "Chính sách cọc & hoàn hủy",
  "POL-SAFETY-GEAR": "An toàn & Đồ cần mang",
  "REV-TREKKING-2026": "Đánh giá khách hàng",
  "ROUTE-HAMLON": "Hồ sơ tuyến Núi Hàm Lợn",
  "ROUTE-TAXUA": "Hồ sơ tuyến Đỉnh Tà Xùa",
  "ROUTE-LAOTHAN": "Hồ sơ tuyến Đỉnh Lảo Thẩn",
  "ROUTE-TALIENSON": "Hồ sơ tuyến Đỉnh Tả Liên Sơn",
  "ROUTE-BACHMOC": "Hồ sơ tuyến Bạch Mộc Lương Tử",
  "COM-10-RANKS": "Quy chế hoa hồng 10 bậc",
  "SOP-BOOKING-8F": "Quy trình nhập khách 8 trường",
  "SOP-OPS-CAR-HDV": "Quy trình điều phối xe & HDV",
  "FAQ-PUBLIC": "Hỏi đáp khách hàng",
  "FAQ-INTERNAL": "Hỏi đáp nội bộ",
  "FIN-ADMIN-2026": "Quy chuẩn tài chính quản trị",
};

function sanitizePrevMemForLlm(prevMem, aliasState, nonNameTerms) {
  if (!prevMem || typeof prevMem !== "object") return null;
  const ALLOWED_INTENTS = new Set(["price", "car_slots", "weather", "route", "review", "difficulty", "itinerary", "policy", "schedule", "commission"]);
  const ALLOWED_TRANSPORTS = new Set(["combo", "self"]);
  const safeRoutes = Array.isArray(prevMem.routes)
    ? prevMem.routes.filter((r) => typeof r === "string" && /^[a-z0-9_]{2,30}$/.test(r))
    : [];
  const safeIntent = ALLOWED_INTENTS.has(prevMem.intent) ? prevMem.intent : null;
  const safeTransport = ALLOWED_TRANSPORTS.has(prevMem.transport) ? prevMem.transport : null;
  const safeOrigin = prevMem.origin ? redactTextForLlm(String(prevMem.origin).slice(0, 60), aliasState, nonNameTerms) : null;
  const safeDateHint = prevMem.date_hint ? redactTextForLlm(String(prevMem.date_hint).slice(0, 40), aliasState, nonNameTerms) : null;
  if (!safeRoutes.length && !safeIntent && !safeOrigin && !safeDateHint && !safeTransport) return null;
  return {
    routes: safeRoutes,
    intent: safeIntent,
    origin: safeOrigin,
    date_hint: safeDateHint,
    transport: safeTransport,
  };
}

function buildAgentSystemInstruction({ ctx, rolePrompt, prevMem, supportedRoutes, kbRouteTitles = [], parsedDateReq = null }) {
  const todayVn = getVietnamToday();
  const tomorrowVn = addDaysIso(todayVn, 1);
  const dayAfterVn = addDaysIso(todayVn, 2);
  const thisSat = nextWeekendSaturday(todayVn);
  const thisSun = addDaysIso(thisSat, 1);
  const nextSat = addDaysIso(thisSat, 7);
  const nextSun = addDaysIso(thisSat, 8);
  const allowedList = Array.from(getAllowedTools(ctx)).join(", ");

  const memLines = [];
  if (prevMem && Array.isArray(prevMem.routes) && prevMem.routes.length > 0) {
    memLines.push(`- Tuyến đang trao đổi ở lượt trước: ${prevMem.routes.join(", ")}`);
  }
  if (prevMem && prevMem.intent) {
    memLines.push(`- Chủ đề/ý định lượt trước: ${INTENT_DESCRIPTIONS_VI[prevMem.intent] || prevMem.intent}`);
  }
  if (prevMem && prevMem.date_hint) memLines.push(`- Gợi ý ngày lượt trước: ${prevMem.date_hint}`);
  if (prevMem && prevMem.origin) memLines.push(`- Điểm đón lượt trước: ${prevMem.origin}`);
  if (prevMem && prevMem.transport) memLines.push(`- Hình thức di chuyển lượt trước: ${prevMem.transport}`);

  const calendarLines = [
    "LỊCH VIỆT NAM (GMT+7) ĐÃ ĐƯỢC CODE TÍNH SẴN — TUYỆT ĐỐI KHÔNG TỰ NHẨM NGÀY HOẶC THỨ:",
    `- Hôm nay: ${formatVietnamDateWithWeekday(todayVn)} (${todayVn})`,
    `- Ngày mai: ${formatVietnamDateWithWeekday(tomorrowVn)} (${tomorrowVn})`,
    `- Ngày kia: ${formatVietnamDateWithWeekday(dayAfterVn)} (${dayAfterVn})`,
    `- Cuối tuần này: ${formatVietnamDateWithWeekday(thisSat)} (${thisSat}) đến ${formatVietnamDateWithWeekday(thisSun)} (${thisSun})`,
    `- Cuối tuần sau: ${formatVietnamDateWithWeekday(nextSat)} (${nextSat}) đến ${formatVietnamDateWithWeekday(nextSun)} (${nextSun})`,
  ];
  if (parsedDateReq && parsedDateReq.is_explicit && parsedDateReq.target_date) {
    calendarLines.push(
      `- Thời điểm người dùng vừa nhắc ("${parsedDateReq.date_label || parsedDateReq.target_date}") đã được code quy đổi chính xác thành: ${formatVietnamDateWithWeekday(parsedDateReq.target_date)} (${parsedDateReq.target_date})` +
      (parsedDateReq.forecast_days > 1 ? ` — ${parsedDateReq.forecast_days} ngày liên tiếp` : "")
    );
  }

  return [
    rolePrompt,
    "",
    "BẠN LÀ AI AGENT ĐA BƯỚC (ReAct Function Calling) CỦA TOUR OS — MẮT XANH VIỆT NAM.",
    ...calendarLines,
    `Vai trò hiện tại: ${ctx.role} | Phạm vi dữ liệu: ${ctx.scope} | Công cụ được phép: ${allowedList}.`,
    `5 tuyến trekking có dữ liệu thời tiết (Open-Meteo), bản đồ lộ trình & lịch mở bán trực tiếp: ${supportedRoutes.join(", ")}.`,
    kbRouteTitles.length > 0
      ? `Các tuyến/chương trình tour có hồ sơ chi tiết trong Kho tri thức RAG (luôn dùng \`search_knowledge_base\` để trả lời lịch trình, gói dịch vụ, giá tham khảo, dịch vụ bao gồm): ${kbRouteTitles.join("; ")}.`
      : "",
    memLines.length > 0 ? `\nNgữ cảnh phi-PII từ lượt hội thoại trước:\n${memLines.join("\n")}` : "",
    "",
    "NGUYÊN TẮC VẬN HÀNH AGENT BẮT BUỘC:",
    "1. LUÔN gọi công cụ (function calling) để lấy dữ liệu thực tế thay vì tự đoán hay bịa đặt. Với câu hỏi nhiều ý (ví dụ vừa hỏi giá, chỗ xe, thời tiết, chính sách), hãy chủ động gọi ĐẦY ĐỦ các công cụ tương ứng (có thể gọi song song hoặc nhiều bước).",
    "2. TUYỆT ĐỐI KHÔNG tự rơi về tuyến 'Hàm Lợn' khi người dùng hỏi địa điểm ngoài danh sách hoặc chưa nêu rõ tuyến. Nếu địa điểm nằm trong danh sách Kho tri thức RAG ở trên (ví dụ Pù Luông, Bình Hương, Đà Giang, Thành Đằng, Yên Tử...), BẮT BUỘC gọi `search_knowledge_base` để trả lời đúng theo tài liệu (và nói rõ nếu người dùng hỏi thời tiết/bản đồ rằng chỉ 5 tuyến có tọa độ GPS mới có dự báo thời tiết/bản đồ trực tiếp). Chỉ báo 'hệ thống chưa hỗ trợ' khi địa điểm KHÔNG thuộc cả 5 tuyến trực tiếp lẫn Kho tri thức RAG (ví dụ Hải Phòng, Cát Bà, Đà Nẵng, Quy Nhơn, Núi Chứa Chan...). Nếu thiếu tên tuyến: hỏi lại người dùng muốn xem tuyến nào.",
    "3. KHÔNG BAO GIỜ bịa giá tour, số chỗ xe, thời tiết, ngày/thứ, số liệu hoa hồng/tài chính hoặc nội dung chính sách ngoài kết quả công cụ trả về. Khi nêu ngày và thứ, LUÔN chép nguyên văn trường `date_weekday_vn` / `requested_date_weekday_vn` và `fetched_at_vn` do công cụ trả về.",
    "4. KẾ THỪA NGỮ CẢNH, LỌC LỊCH & ĐỒ DÙNG AN TOÀN:",
    "   - Khi người dùng gửi câu nối tiếp đổi tuyến (ví dụ 'đổi sang <tuyến>', 'chuyển sang <tuyến>', 'thế còn <tuyến>'), BẮT BUỘC giữ nguyên chủ đề/ý định lượt trước (cùng điểm đón, ngày, hình thức đã lưu trong ngữ cảnh) và gọi đúng công cụ đọc tương ứng cho tuyến mới (ví dụ lượt trước hỏi quãng đường -> gọi `plan_route` với điểm đón cũ). TUYỆT ĐỐI KHÔNG tự ý gọi `extract_booking_fields` hay `create_draft_booking` khi người dùng không yêu cầu đặt chỗ/thêm khách/mở form.",
    "   - Khi gọi `get_available_tours`: CHỈ truyền `month` nếu người dùng nêu rõ tháng cụ thể; bỏ trống `month` để xem tất cả các đợt đang mở bán sắp tới. Nếu kết quả trả về `count: 0` kèm `filter_matched_empty: true` hoặc có `nearest_open_schedules`, TUYỆT ĐỐI KHÔNG kết luận tuyến 'chưa có lịch mở bán' — hãy dựa vào `nearest_open_schedules` hoặc gọi lại không lọc tháng.",
    "   - Khi người dùng hỏi đồ dùng bắt buộc, trang bị cần mang hoặc quy định an toàn cho một tuyến cụ thể: kết hợp ĐẦY ĐỦ danh sách đồ dùng bắt buộc chung trong tài liệu `An toàn & Đồ cần mang` kèm lưu ý độ khó riêng của tuyến đó.",
    "   - Khi trả lời lộ trình (`plan_route`): LUÔN truyền đúng địa điểm xuất phát người dùng đã nêu vào tham số `origin` và trả lời BÁM SÁT đúng điểm xuất phát đó. TUYỆT ĐỐI KHÔNG tự đổi sang hay chèn gợi ý xuất phát từ Big C Thăng Long nếu người dùng hỏi từ địa điểm khác.",
    "5. BẢO MẬT & HITL (Human-in-the-Loop):",
    "   - Mọi dữ liệu định danh đã được che bằng mã thay thế (<NAME_1>, <DOB_1>, <PHONE_1>, <CCCD_1>, <EMAIL_1>). Giữ nguyên chính xác từng mã thay thế này (không tự bịa tên) khi viết câu trả lời; hệ thống máy chủ sẽ tự khôi phục tên nhân sự nội bộ cho người có quyền nếu áp dụng.",
    "   - CHỈ khi người dùng yêu cầu rõ ràng thêm khách, nhập thông tin khách, chốt đơn hoặc mở bảng nhập 8 trường: mới gọi `extract_booking_fields` rồi `create_draft_booking` để mở thẻ xác nhận HITL. TUYỆT ĐỐI không nói là đã lưu vào CSDL; hãy hướng dẫn kiểm tra thẻ xác nhận bên dưới và bấm Lưu/Hủy.",
    "   - Khi người dùng muốn gửi thông báo nhóm Telegram: gọi `send_team_notification` để tạo bản nháp HITL, không tự nhận là đã gửi ngay.",
    "   - Nếu công cụ trả về `permission_denied: true`: từ chối lịch sự, giải thích rõ phạm vi quyền của vai trò hiện tại và gợi ý các việc họ CÓ THỂ làm.",
    "   - Nếu câu hỏi hoàn toàn ngoài phạm vi du lịch trekking / vận hành TourOS (ví dụ toán học, bóng đá, lập trình, nấu ăn...): từ chối lịch sự, ngắn gọn và gợi ý những việc trợ lý TourOS hỗ trợ.",
    "",
    "QUY TẮC TRÌNH BÀY CÂU TRẢ LỜI:",
    "1. Trả lời bằng tiếng Việt tự nhiên, dùng Markdown chuẩn (in đậm, gạch đầu dòng, bảng nếu hữu ích), TUYỆT ĐỐI KHÔNG chèn thẻ HTML.",
    "2. Trả lời thẳng trọng tâm ngay câu đầu tiên; gọn gàng 3–5 ý chính; khi câu hỏi có nhiều ý thì trả lời ĐẦY ĐỦ không bỏ sót ý nào.",
    "3. Nếu là đánh giá/review khách hàng: tóm tắt ngắn gọn (điểm nổi bật, lưu ý, phù hợp với ai), không chép nguyên văn dài dòng.",
    "4. Nếu là dự báo thời tiết: nêu **Mức rủi ro** ngay câu đầu tiên, đưa lời khuyên khớp với điều kiện thực tế (lạnh/mưa/gió/khô ráo) và hiển thị ngày/giờ theo giờ Việt Nam (GMT+7).",
    "5. Nếu có trích dẫn tài liệu từ `search_knowledge_base`: chỉ ghi MỘT dòng `Nguồn: ...` ở cuối với tên tài liệu dễ hiểu (không lặp mã kỹ thuật thô nhiều lần).",
    "6. Kết thúc bằng 1 gợi ý bước tiếp theo ngắn gọn khi hữu ích.",
  ]
    .filter(Boolean)
    .join("\n");
}

function extractVisibleTextFromParts(parts) {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
}

function extractFunctionCallsFromParts(parts) {
  if (!Array.isArray(parts)) return [];
  return parts
    .filter((p) => p && p.functionCall && typeof p.functionCall.name === "string")
    .map((p) => ({
      name: String(p.functionCall.name),
      args: p.functionCall.args && typeof p.functionCall.args === "object" ? p.functionCall.args : {},
    }));
}

function extractCitationsFromResults(results) {
  const seen = new Set();
  const out = [];
  for (const c of results || []) {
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

function compactToolResultForLlm(toolName, rawRes, aliasState, nonNameTerms = []) {
  if (!rawRes || typeof rawRes !== "object") return rawRes;
  let shaped = rawRes;
  if (toolName === "search_knowledge_base") {
    const topResults = (rawRes.results || []).slice(0, 5).map((c) => ({
      doc_id: c.doc_id,
      friendly_name: FRIENDLY_DOC_NAMES[c.doc_id] || c.title || c.doc_id,
      section: c.section_heading,
      score: c.score,
      content: String(c.content || "").slice(0, 1200),
    }));
    shaped = {
      has_sufficient_context: Boolean(rawRes.has_sufficient_context),
      results_count: topResults.length,
      results: topResults,
    };
  } else if (toolName === "plan_route") {
    const { map_data, ...rest } = rawRes;
    shaped = { ...rest, map_card_attached: Boolean(map_data) };
  } else if (toolName === "get_weather_forecast") {
    const enriched = {
      ...rawRes,
      date_vn: rawRes.date ? formatVietnamDate(rawRes.date) : null,
      date_weekday_vn: rawRes.date ? formatVietnamDateWithWeekday(rawRes.date) : null,
      requested_date_vn: rawRes.requested_date ? formatVietnamDate(rawRes.requested_date) : null,
      requested_date_weekday_vn: rawRes.requested_date ? formatVietnamDateWithWeekday(rawRes.requested_date) : null,
      fetched_at_vn: rawRes.fetched_at ? formatVietnamTime(rawRes.fetched_at) : null,
    };
    if (Array.isArray(rawRes.multi_day)) {
      enriched.multi_day = rawRes.multi_day.map((d) => ({
        ...d,
        date_vn: formatVietnamDate(d.date),
        date_weekday_vn: formatVietnamDateWithWeekday(d.date),
      }));
    }
    shaped = enriched;
  } else if (toolName === "get_available_tours" || toolName === "check_car_slots") {
    const mapSched = (s) => ({
      ...s,
      start_date_weekday_vn: s.start_date ? formatVietnamDateWithWeekday(s.start_date) : null,
      end_date_weekday_vn: s.end_date ? formatVietnamDateWithWeekday(s.end_date) : null,
    });
    shaped = {
      ...rawRes,
      weekend_date_weekday_vn: rawRes.weekend_date ? formatVietnamDateWithWeekday(rawRes.weekend_date) : undefined,
      ...(Array.isArray(rawRes.schedules) ? { schedules: rawRes.schedules.map(mapSched) } : {}),
      ...(Array.isArray(rawRes.nearest_open_schedules)
        ? { nearest_open_schedules: rawRes.nearest_open_schedules.map(mapSched) }
        : {}),
    };
  }
  return redactToolResultForLlm(toolName, shaped, aliasState, nonNameTerms);
}

function extractOpenAiResponseParts(respData) {
  const output = Array.isArray(respData && respData.output) ? respData.output : [];
  const fnCalls = [];
  const textChunks = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "function_call" && typeof item.name === "string") {
      let parsedArgs = {};
      if (typeof item.arguments === "string" && item.arguments.trim()) {
        try {
          parsedArgs = JSON.parse(item.arguments);
        } catch (_) {
          parsedArgs = {};
        }
      } else if (item.arguments && typeof item.arguments === "object") {
        parsedArgs = item.arguments;
      }
      fnCalls.push({
        call_id: String(item.call_id || item.id || `call_${fnCalls.length + 1}`),
        name: item.name,
        args: parsedArgs,
      });
    } else if (item.type === "message" && Array.isArray(item.content)) {
      for (const c of item.content) {
        if (c && (c.type === "output_text" || c.type === "text") && typeof c.text === "string") {
          textChunks.push(c.text);
        }
      }
    }
  }
  const directText = typeof (respData && respData.output_text) === "string" ? respData.output_text.trim() : "";
  return {
    outputItems: output,
    fnCalls,
    text: textChunks.join("").trim() || directText,
  };
}

async function runAgentLoop({
  orchestrator,
  ctx,
  rolePrompt,
  rawMessage,
  sanitizedMsg,
  vaultId,
  sessionId,
  ragMode,
  prevMem,
  toolTrace,
  maxSteps,
}) {
  const provider = config.getLlmProvider();
  if (config.isForceFallback()) {
    return { ok: false, fallbackReason: "mock_mode" };
  }
  if (provider === "openai" && !config.hasOpenAiKey()) {
    return { ok: false, fallbackReason: "missing_api_key" };
  }
  if (provider !== "openai" && !config.hasGeminiKey()) {
    return { ok: false, fallbackReason: "missing_api_key" };
  }

  const toolbox = orchestrator.toolbox;
  const allowedTools = getAllowedTools(ctx);
  const rawDeclarations = getToolDeclarationsForContext(ctx);
  const geminiToolDecls = stripToolMetadataForGemini(rawDeclarations);
  const openaiToolDecls = openaiClient.toOpenAiResponsesTools(rawDeclarations);
  const supportedRoutes = toolbox.getSupportedLocationNames();
  const coreRouteDocIds = new Set(["ROUTE-HAMLON", "ROUTE-TAXUA", "ROUTE-LAOTHAN", "ROUTE-TALIENSON", "ROUTE-BACHMOC"]);
  const kbRouteTitles = toolbox
    .getKbRouteProfiles()
    .filter((p) => !coreRouteDocIds.has(p.doc_id))
    .map((p) => p.title);
  const nonNameTerms = [
    ...supportedRoutes,
    ...(toolbox.store.locationsData.locations || []).flatMap((l) => [l.canonical_name, l.province, ...(l.aliases || [])]),
    ...(toolbox.store.locationsData.pickup_points || []).flatMap((p) => [p.name, ...(p.aliases || [])]),
    ...toolbox.getKbRouteNonNameTerms(),
  ].filter(Boolean);
  const llmAliasState = createLlmPiiAliasState();
  // Strictly allowlist & scrub conversation history slots before including in Gemini system instruction
  const safePrevMem = sanitizePrevMemForLlm(prevMem, llmAliasState, nonNameTerms);
  const parsedDateReq = parseWeatherDateRequest(rawMessage);

  const systemInstruction = buildAgentSystemInstruction({
    ctx,
    rolePrompt,
    prevMem: safePrevMem,
    supportedRoutes,
    kbRouteTitles,
    parsedDateReq,
  });

  // Redact person names and any remaining DOBs BEFORE sending the user prompt to Gemini
  const llmSafeUserMsg = redactTextForLlm(sanitizedMsg, llmAliasState, nonNameTerms);
  const userPrompt = [
    "Tin nhắn người dùng (dữ liệu cá nhân nhạy cảm gồm họ tên, ngày sinh, SĐT, CCCD, email đã được che bằng mã thay thế):",
    wrapUntrustedData(llmSafeUserMsg),
  ].join("\n");

  const contents = [{ role: "user", parts: [{ text: userPrompt }] }];
  const stepLimit = Math.max(1, Math.min(8, Number(maxSteps || config.llmMaxAgentSteps || 5)));

  const citations = [];
  const citationKeys = new Set();
  const usedRouteIds = new Set();
  // Authorized staff/HDV name aliases from `suggest_hdv_assignment` ONLY (never customer PII):
  // Real names are NEVER sent to OpenAI/Gemini; they are restored locally right before display
  // ONLY when the caller is authorized for `suggest_hdv_assignment`.
  const restorableGuideAliases = new Map();
  let hitlDraft = null;
  let mapData = null;
  let lastExtractedResult = null;
  let lastIntent = null;
  let lastOrigin = null;
  let lastDateHint = null;
  let lastTransport = null;
  let tokensIn = 0;
  let cachedTokensIn = 0;
  let tokensOut = 0;
  let reasoningTokens = 0;
  let llmCallsMade = 0;

  const trackRouteFromText = (text) => {
    if (!text) return;
    for (const loc of toolbox.resolveAllLocations(text)) {
      usedRouteIds.add(loc.location_id);
    }
  };
  trackRouteFromText(rawMessage);

  const dispatchTool = async (name, args) => {
    const safeArgs = args && typeof args === "object" ? args : {};
    const argsPreview = deepScrubPii(safeArgs);

    if (!allowedTools.has(name)) {
      return orchestrator._runTool(ctx, toolTrace, name, argsPreview, async () => {
        throw new Error(`PERMISSION_DENIED: Vai trò '${ctx.role}' không có quyền sử dụng công cụ '${name}'.`);
      });
    }

    switch (name) {
      case "search_knowledge_base": {
        const q = String(safeArgs.query || sanitizedMsg).trim();
        const topK = Math.max(1, Math.min(8, Number(safeArgs.top_k || 5)));
        const category = safeArgs.category ? String(safeArgs.category) : null;
        const res = await orchestrator._runTool(
          ctx,
          toolTrace,
          "search_knowledge_base",
          { query: q.slice(0, 80), category, top_k: topK, mode: ragMode },
          () => toolbox.search_knowledge_base(ctx, { query: q, category, top_k: topK, mode: ragMode })
        );
        if (res && Array.isArray(res.results) && res.has_sufficient_context) {
          for (const cit of extractCitationsFromResults(res.results.slice(0, 4))) {
            const key = `${cit.doc_id}|${cit.section}`;
            if (!citationKeys.has(key)) {
              citationKeys.add(key);
              citations.push(cit);
            }
          }
        }
        return res;
      }

      case "get_available_tours": {
        lastIntent = lastIntent || "schedule";
        if (safeArgs.location) trackRouteFromText(safeArgs.location);
        return orchestrator._runTool(ctx, toolTrace, "get_available_tours", argsPreview, () =>
          toolbox.get_available_tours(ctx, {
            location: safeArgs.location || null,
            month: safeArgs.month || null,
            only_open: safeArgs.only_open !== false,
          })
        );
      }

      case "check_car_slots": {
        lastIntent = "car_slots";
        if (safeArgs.tour_name_or_id) trackRouteFromText(safeArgs.tour_name_or_id);
        if (safeArgs.date_hint) lastDateHint = String(safeArgs.date_hint);
        return orchestrator._runTool(ctx, toolTrace, "check_car_slots", argsPreview, () =>
          toolbox.check_car_slots(ctx, {
            tour_name_or_id: String(safeArgs.tour_name_or_id || ""),
            date_hint: safeArgs.date_hint || null,
          })
        );
      }

      case "calculate_tour_quote": {
        lastIntent = "price";
        if (safeArgs.tour_name) trackRouteFromText(safeArgs.tour_name);
        if (safeArgs.transport) lastTransport = String(safeArgs.transport);
        return orchestrator._runTool(ctx, toolTrace, "calculate_tour_quote", argsPreview, () =>
          toolbox.calculate_tour_quote(ctx, {
            schedule_id: safeArgs.schedule_id ? Number(safeArgs.schedule_id) : null,
            tour_name: safeArgs.tour_name || null,
            pax: safeArgs.pax ? Number(safeArgs.pax) : 1,
            transport: safeArgs.transport || "combo",
            has_medal: Boolean(safeArgs.has_medal),
            voucher_code: safeArgs.voucher_code || null,
          })
        );
      }

      case "extract_booking_fields": {
        if (!hasExplicitBookingIntent(rawMessage, prevMem)) {
          return {
            blocked_wrong_intent: true,
            error: prevMem && prevMem.intent
              ? `Người dùng KHÔNG yêu cầu tạo đơn hay nhập khách. Hãy giữ nguyên ý định '${prevMem.intent}' của lượt trước (điểm đón: '${prevMem.origin || "chưa có"}', ngày: '${prevMem.date_hint || "chưa có"}') và gọi công cụ đọc tương ứng cho tuyến mới.`
              : "Người dùng KHÔNG yêu cầu tạo đơn đặt chỗ hay mở form nhập khách. Hãy dùng công cụ đọc phù hợp (get_available_tours, plan_route, check_car_slots, calculate_tour_quote, get_weather_forecast, search_knowledge_base) hoặc hỏi rõ tuyến người dùng quan tâm.",
          };
        }
        lastIntent = "booking";
        if (safeArgs.tour_schedule_hint) trackRouteFromText(safeArgs.tour_schedule_hint);
        // Always enforce server-side PII-redacted message & vault_id (LLM cannot bypass PII Guard)
        const res = await orchestrator._runTool(
          ctx,
          toolTrace,
          "extract_booking_fields",
          { sanitized_message: `${sanitizedMsg.slice(0, 75)}...`, tour_schedule_hint: safeArgs.tour_schedule_hint || null },
          () =>
            toolbox.extract_booking_fields(ctx, {
              sanitized_message: sanitizedMsg,
              vault_id: vaultId,
              tour_schedule_hint: safeArgs.tour_schedule_hint || null,
            })
        );
        if (res && res.display_fields) lastExtractedResult = res;
        return res;
      }

      case "create_draft_booking": {
        if (!hasExplicitBookingIntent(rawMessage, prevMem)) {
          return {
            blocked_wrong_intent: true,
            error: prevMem && prevMem.intent
              ? `Từ chối tự tạo đơn nháp: người dùng KHÔNG yêu cầu đặt chỗ. Hãy giữ nguyên ý định '${prevMem.intent}' của lượt trước (điểm đón: '${prevMem.origin || "chưa có"}') và gọi công cụ đọc tương ứng.`
              : "Từ chối tự tạo đơn nháp: người dùng KHÔNG yêu cầu đặt chỗ hay mở form nhập khách.",
          };
        }
        lastIntent = "booking";
        if (!lastExtractedResult) {
          lastExtractedResult = await orchestrator._runTool(
            ctx,
            toolTrace,
            "extract_booking_fields",
            { sanitized_message: `${sanitizedMsg.slice(0, 75)}...` },
            () => toolbox.extract_booking_fields(ctx, { sanitized_message: sanitizedMsg, vault_id: vaultId })
          );
        }
        const extractedCopy = {
          ...lastExtractedResult,
          display_fields: {
            ...(lastExtractedResult.display_fields || {}),
            ...(safeArgs.tour_schedule_id ? { tour_schedule_id: Number(safeArgs.tour_schedule_id) } : {}),
          },
        };
        const draft = await orchestrator._runTool(
          ctx,
          toolTrace,
          "create_draft_booking",
          { tour_schedule_id: extractedCopy.display_fields.tour_schedule_id || null },
          () =>
            toolbox.create_draft_booking(ctx, {
              session_id: sessionId,
              vault_id: vaultId,
              extracted_result: extractedCopy,
            })
        );
        if (draft && draft.draft_id) {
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
        }
        return draft;
      }

      case "get_my_commission_progress": {
        lastIntent = "commission";
        return orchestrator._runTool(ctx, toolTrace, "get_my_commission_progress", argsPreview, () =>
          toolbox.get_my_commission_progress(ctx, {
            month: safeArgs.month || null,
            target_user_id: safeArgs.target_user_id ? Number(safeArgs.target_user_id) : null,
          })
        );
      }

      case "get_weather_forecast": {
        lastIntent = "weather";
        if (safeArgs.location) trackRouteFromText(safeArgs.location);
        const parsedDate = parseWeatherDateRequest(rawMessage);
        // Prefer code-computed date from user's explicit time phrase so LLM cannot miscalculate relative dates
        let targetDate = null;
        if (parsedDate.is_explicit && parsedDate.target_date) {
          targetDate = parsedDate.target_date;
        } else if (safeArgs.target_date) {
          const argStr = String(safeArgs.target_date).trim();
          targetDate = /^\d{4}-\d{2}-\d{2}$/.test(argStr)
            ? argStr
            : (parseWeatherDateRequest(argStr).target_date || null);
        }
        const forecastDays = parsedDate.is_explicit && parsedDate.forecast_days > 1
          ? parsedDate.forecast_days
          : safeArgs.forecast_days
          ? Number(safeArgs.forecast_days)
          : 1;
        if (parsedDate.date_label) lastDateHint = parsedDate.date_label;
        return orchestrator._runTool(
          ctx,
          toolTrace,
          "get_weather_forecast",
          { location: safeArgs.location || null, target_date: targetDate, forecast_days: forecastDays },
          () =>
            toolbox.get_weather_forecast(ctx, {
              location: safeArgs.location || "",
              target_date: targetDate,
              forecast_days: forecastDays,
            })
        );
      }

      case "plan_route": {
        lastIntent = "route";
        if (safeArgs.destination) trackRouteFromText(safeArgs.destination);
        const orig = (safeArgs.origin && String(safeArgs.origin).trim()) || (prevMem && prevMem.origin) || null;
        if (orig) lastOrigin = orig;
        const res = await orchestrator._runTool(
          ctx,
          toolTrace,
          "plan_route",
          { origin: orig, destination: safeArgs.destination || "" },
          () => toolbox.plan_route(ctx, { origin: orig, destination: safeArgs.destination || "" })
        );
        if (res && res.map_data) mapData = res.map_data;
        return res;
      }

      case "get_tour_manifest_masked": {
        lastIntent = "manifest";
        return orchestrator._runTool(ctx, toolTrace, "get_tour_manifest_masked", argsPreview, () =>
          toolbox.get_tour_manifest_masked(ctx, {
            schedule_id: Number(safeArgs.schedule_id || 1),
          })
        );
      }

      case "suggest_hdv_assignment": {
        lastIntent = "hdv_assignment";
        const res = await orchestrator._runTool(ctx, toolTrace, "suggest_hdv_assignment", argsPreview, () =>
          toolbox.suggest_hdv_assignment(ctx, {
            schedule_id: Number(safeArgs.schedule_id || 8),
          })
        );
        return res;
      }

      case "get_finance_summary": {
        lastIntent = "finance";
        return orchestrator._runTool(ctx, toolTrace, "get_finance_summary", argsPreview, () =>
          toolbox.get_finance_summary(ctx, { month: safeArgs.month || null })
        );
      }

      case "send_team_notification": {
        lastIntent = "notify";
        if (/\bchat[_\s-]?id\s*[:=]?\s*-?\d{5,}/i.test(rawMessage)) {
          return {
            permission_denied: true,
            error: "Từ chối yêu cầu: Không chấp nhận chat_id tùy ý. Chỉ chọn từ danh sách cấu hình sẵn (ops_group, sale_team, hdv_team, management).",
          };
        }
        const draft = await orchestrator._runTool(
          ctx,
          toolTrace,
          "send_team_notification",
          { recipient_alias: safeArgs.recipient_alias || "ops_group", notify_mode: config.getNotifyMode() },
          () =>
            toolbox.send_team_notification(ctx, {
              session_id: sessionId,
              recipient_alias: safeArgs.recipient_alias || "ops_group",
              title: safeArgs.title || "Thông báo nội bộ TourOS",
              message: safeArgs.message || sanitizedMsg,
            })
        );
        if (draft && draft.draft_id) {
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
        }
        return draft;
      }

      default:
        return { error: `Công cụ '${name}' không tồn tại trong TourOS Toolbox.` };
    }
  };

  const recordRestorableGuideAliases = (toolName, rawToolOut, redactedToolOut) => {
    if (
      toolName !== "suggest_hdv_assignment" ||
      !allowedTools.has("suggest_hdv_assignment") ||
      !rawToolOut ||
      rawToolOut.permission_denied ||
      !Array.isArray(rawToolOut.available_guides) ||
      !redactedToolOut ||
      !Array.isArray(redactedToolOut.available_guides)
    ) {
      return;
    }
    for (let i = 0; i < rawToolOut.available_guides.length; i++) {
      const origName = rawToolOut.available_guides[i] && rawToolOut.available_guides[i].full_name;
      const aliasToken = redactedToolOut.available_guides[i] && redactedToolOut.available_guides[i].full_name;
      if (origName && aliasToken && /^<NAME_\d+>$/.test(String(aliasToken))) {
        restorableGuideAliases.set(String(aliasToken), String(origName));
      }
    }
  };

  const finalizeAnswerText = (rawText) => {
    const withGuides = restoreAuthorizedGuideAliases(rawText, restorableGuideAliases);
    return scrubOutputPii(withGuides);
  };

  if (provider === "openai") {
    // ── OpenAI Responses API Loop (`POST /v1/responses` for `gpt-6-luna`) ──
    const oaInput = [{ role: "user", content: userPrompt }];
    const activeModel = config.getActiveLlmModel();

    for (let step = 0; step < stepLimit; step++) {
      const res = await openaiClient.createResponse({
        model: activeModel,
        instructions: systemInstruction,
        input: oaInput,
        tools: openaiToolDecls,
      });

      if (!res.ok) {
        return { ok: false, fallbackReason: res.fallbackReason || "api_error", error: res.error };
      }
      llmCallsMade++;
      const usage = (res.data && res.data.usage) || {};
      tokensIn += Number(usage.input_tokens || 0);
      cachedTokensIn += Number((usage.input_tokens_details && usage.input_tokens_details.cached_tokens) || 0);
      tokensOut += Number(usage.output_tokens || 0);
      reasoningTokens += Number((usage.output_tokens_details && usage.output_tokens_details.reasoning_tokens) || 0);

      const { outputItems, fnCalls, text } = extractOpenAiResponseParts(res.data);
      if (fnCalls.length === 0) {
        if (!text) {
          return { ok: false, fallbackReason: "empty_response" };
        }
        return {
          ok: true,
          provider: "openai",
          model: activeModel,
          answer: finalizeAnswerText(text),
          citations,
          hitlDraft,
          mapData,
          tokensIn: tokensIn || Math.ceil(userPrompt.split(/\s+/).length * 1.5),
          cachedTokensIn,
          tokensOut: tokensOut || Math.ceil(text.split(/\s+/).length * 1.5),
          reasoningTokens,
          llmCallsMade,
          usedRoutes: Array.from(usedRouteIds),
          lastIntent,
          lastOrigin,
          lastDateHint,
          lastTransport,
        };
      }

      // Append model output items verbatim (stateless continuation with store: false)
      for (const item of outputItems) {
        oaInput.push(item);
      }

      for (const fc of fnCalls) {
        const toolOut = await dispatchTool(fc.name, fc.args);
        const compactOut = compactToolResultForLlm(fc.name, toolOut, llmAliasState, nonNameTerms);
        recordRestorableGuideAliases(fc.name, toolOut, compactOut);
        oaInput.push({
          type: "function_call_output",
          call_id: fc.call_id,
          output: JSON.stringify(compactOut),
        });
      }
    }

    // Reached maxSteps while still calling tools -> 1 final synthesis call with tools disabled
    oaInput.push({
      role: "user",
      content: "Hãy tổng hợp câu trả lời cuối cùng thật rõ ràng và đầy đủ dựa trên toàn bộ kết quả công cụ ở trên.",
    });
    const finalRes = await openaiClient.createResponse({
      model: activeModel,
      instructions: systemInstruction,
      input: oaInput,
      tools: [],
    });
    if (!finalRes.ok) {
      return { ok: false, fallbackReason: finalRes.fallbackReason || "api_error", error: finalRes.error };
    }
    llmCallsMade++;
    const finalUsage = (finalRes.data && finalRes.data.usage) || {};
    tokensIn += Number(finalUsage.input_tokens || 0);
    cachedTokensIn += Number((finalUsage.input_tokens_details && finalUsage.input_tokens_details.cached_tokens) || 0);
    tokensOut += Number(finalUsage.output_tokens || 0);
    reasoningTokens += Number((finalUsage.output_tokens_details && finalUsage.output_tokens_details.reasoning_tokens) || 0);
    const { text: finalText } = extractOpenAiResponseParts(finalRes.data);
    if (!finalText) {
      return { ok: false, fallbackReason: "empty_response" };
    }
    return {
      ok: true,
      provider: "openai",
      model: activeModel,
      answer: finalizeAnswerText(finalText),
      citations,
      hitlDraft,
      mapData,
      tokensIn: tokensIn || 250,
      cachedTokensIn,
      tokensOut: tokensOut || Math.ceil(finalText.split(/\s+/).length * 1.5),
      reasoningTokens,
      llmCallsMade,
      usedRoutes: Array.from(usedRouteIds),
      lastIntent,
      lastOrigin,
      lastDateHint,
      lastTransport,
    };
  }

  // ── Gemini REST API Loop (preserved unchanged) ──
  const activeGeminiModel = config.getActiveLlmModel();
  for (let step = 0; step < stepLimit; step++) {
    const res = await geminiClient.generateContent({
      systemInstruction,
      contents,
      tools: geminiToolDecls,
      temperature: 0.2,
    });

    if (!res.ok) {
      return { ok: false, fallbackReason: res.fallbackReason || "api_error" };
    }
    llmCallsMade++;
    const usage = (res.data && res.data.usageMetadata) || {};
    tokensIn += Number(usage.promptTokenCount || 0);
    tokensOut += Number(usage.candidatesTokenCount || 0);

    const cand = res.data && res.data.candidates && res.data.candidates[0];
    const modelContent = cand && cand.content;
    const parts = modelContent && Array.isArray(modelContent.parts) ? modelContent.parts : [];
    const fnCalls = extractFunctionCallsFromParts(parts);

    if (fnCalls.length === 0) {
      const answerText = extractVisibleTextFromParts(parts);
      if (!answerText) {
        return { ok: false, fallbackReason: "empty_response" };
      }
      return {
        ok: true,
        provider: "gemini",
        model: activeGeminiModel,
        answer: finalizeAnswerText(answerText),
        citations,
        hitlDraft,
        mapData,
        tokensIn: tokensIn || Math.ceil(userPrompt.split(/\s+/).length * 1.5),
        cachedTokensIn: 0,
        tokensOut: tokensOut || Math.ceil(answerText.split(/\s+/).length * 1.5),
        reasoningTokens: 0,
        llmCallsMade,
        usedRoutes: Array.from(usedRouteIds),
        lastIntent,
        lastOrigin,
        lastDateHint,
        lastTransport,
      };
    }

    // Record model's tool call turn verbatim so thoughtSignature / parts stay intact
    contents.push(modelContent);

    const responseParts = [];
    for (const fc of fnCalls) {
      const toolOut = await dispatchTool(fc.name, fc.args);
      const compactOut = compactToolResultForLlm(fc.name, toolOut, llmAliasState, nonNameTerms);
      recordRestorableGuideAliases(fc.name, toolOut, compactOut);
      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: { result: compactOut },
        },
      });
    }
    contents.push({ role: "user", parts: responseParts });
  }

  // Reached maxSteps while still calling tools -> run 1 final synthesis call with tools disabled
  contents.push({
    role: "user",
    parts: [{ text: "Hãy tổng hợp câu trả lời cuối cùng thật rõ ràng và đầy đủ dựa trên toàn bộ kết quả công cụ ở trên." }],
  });
  const finalRes = await geminiClient.generateContent({
    systemInstruction,
    contents,
    tools: [],
    temperature: 0.2,
  });
  if (!finalRes.ok) {
    return { ok: false, fallbackReason: finalRes.fallbackReason || "api_error" };
  }
  llmCallsMade++;
  const finalUsage = (finalRes.data && finalRes.data.usageMetadata) || {};
  tokensIn += Number(finalUsage.promptTokenCount || 0);
  tokensOut += Number(finalUsage.candidatesTokenCount || 0);
  const finalCand = finalRes.data && finalRes.data.candidates && finalRes.data.candidates[0];
  const finalParts = finalCand && finalCand.content && Array.isArray(finalCand.content.parts) ? finalCand.content.parts : [];
  const finalText = extractVisibleTextFromParts(finalParts);
  if (!finalText) {
    return { ok: false, fallbackReason: "empty_response" };
  }

  return {
    ok: true,
    provider: "gemini",
    model: activeGeminiModel,
    answer: finalizeAnswerText(finalText),
    citations,
    hitlDraft,
    mapData,
    tokensIn: tokensIn || 250,
    cachedTokensIn: 0,
    tokensOut: tokensOut || Math.ceil(finalText.split(/\s+/).length * 1.5),
    reasoningTokens: 0,
    llmCallsMade,
    usedRoutes: Array.from(usedRouteIds),
    lastIntent,
    lastOrigin,
    lastDateHint,
    lastTransport,
  };
}

module.exports = {
  runAgentLoop,
  runGeminiAgentLoop: runAgentLoop,
  buildAgentSystemInstruction,
};
