"use strict";

/**
 * TourOS AI Agent Tool Registry — 12 Tools (9 P1 MVP + 3 P2 Extension).
 * Pure JS Node 18+ port of ai-service/app/agent/tools.py.
 * - Preserves exact tool names, parameters, and Gemini functionDeclarations JSON schemas.
 * - Enforces RBAC & server-side user_id/team_id scope inside every tool.
 * - Write operations NEVER mutate bookings directly: they emit a HITL draft awaiting explicit confirm/cancel.
 */

const crypto = require("crypto");
const https = require("https");
const config = require("../config");
const { getAllowedAccessLevels, getAllowedTools } = require("./rbac");
const { maskCitizenIdForAI, normalizePhone, stripIndirectInjection, scrubOutputPii } = require("./piiGuard");
const { getVietnamToday, nextWeekendSaturday, addDaysIso, recomputeScheduleCountMemory } = require("../db/aiDataStore");
const { stripAccents } = require("../rag/tokenizerVi");
const { TelegramNotifier, ALLOWED_RECIPIENT_ALIASES, isAllowedRecipientAlias } = require("../notify/telegramNotifier");

function formatVnd(val) {
  return `${Math.round(Number(val || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}đ`;
}

const WEATHER_ATTRIBUTION = "Weather data by Open-Meteo.com (CC BY 4.0)";
const WEATHER_THRESHOLDS_NOTE = "Ngưỡng quy ước vận hành nội bộ của nhóm (không phải chuẩn cảnh báo khí tượng quốc gia).";

const WMO_WEATHER_LABELS = {
  0: "Trời quang",
  1: "Ít mây",
  2: "Mây rải rác",
  3: "Nhiều mây / âm u",
  45: "Sương mù",
  48: "Sương mù đóng băng",
  51: "Mưa phùn nhẹ",
  53: "Mưa phùn vừa",
  55: "Mưa phùn dày",
  61: "Mưa nhẹ",
  63: "Mưa vừa",
  65: "Mưa rất to",
  67: "Mưa băng rất to",
  71: "Tuyết nhẹ",
  73: "Tuyết vừa",
  75: "Tuyết dày",
  80: "Mưa rào nhẹ",
  81: "Mưa rào vừa",
  82: "Mưa rào rất to",
  85: "Mưa tuyết nhẹ",
  86: "Mưa tuyết to",
  95: "Dông sét",
  96: "Dông kèm mưa đá nhẹ",
  99: "Dông kèm mưa đá nặng",
};

function classifyWeatherRisk({ precipitation_mm = 0, rain_probability_pct = 0, wind_speed_max_kmh = 0, temp_min_c = 20, weather_code = 0 } = {}) {
  const th = config.weatherRiskThresholds;
  const warnReasons = [];
  const cautionReasons = [];
  const wmo = Number(weather_code);
  const rainMm = Number(precipitation_mm || 0);
  const rainProb = Number(rain_probability_pct || 0);
  const windKmh = Number(wind_speed_max_kmh || 0);
  const tMin = Number(temp_min_c);

  if (th.warningWmoCodes.includes(wmo)) warnReasons.push(`Mã thời tiết nguy hiểm (WMO ${wmo}: ${WMO_WEATHER_LABELS[wmo] || "thời tiết xấu"})`);
  if (rainMm >= th.warningRainMm) warnReasons.push(`Lượng mưa rất lớn (${rainMm} mm ≥ ${th.warningRainMm} mm)`);
  if (rainProb >= th.warningRainProb) warnReasons.push(`Xác suất mưa rất cao (${rainProb}% ≥ ${th.warningRainProb}%)`);
  if (windKmh >= th.warningWindKmh) warnReasons.push(`Gió mạnh (${windKmh} km/h ≥ ${th.warningWindKmh} km/h)`);
  if (!Number.isNaN(tMin) && tMin <= th.warningTempMinC) warnReasons.push(`Rét sâu (${tMin}°C ≤ ${th.warningTempMinC}°C)`);

  if (warnReasons.length > 0) {
    return {
      risk_level: "Cảnh báo",
      risk_reasons: warnReasons,
      thresholds_note: WEATHER_THRESHOLDS_NOTE,
    };
  }

  if (th.cautionWmoCodes.includes(wmo)) cautionReasons.push(`Có khả năng mưa/ẩm (WMO ${wmo}: ${WMO_WEATHER_LABELS[wmo] || "mưa"})`);
  if (rainMm >= th.cautionRainMm) cautionReasons.push(`Lượng mưa đáng chú ý (${rainMm} mm ≥ ${th.cautionRainMm} mm)`);
  if (rainProb >= th.cautionRainProb) cautionReasons.push(`Xác suất mưa trung bình–cao (${rainProb}% ≥ ${th.cautionRainProb}%)`);
  if (windKmh >= th.cautionWindKmh) cautionReasons.push(`Gió khá mạnh (${windKmh} km/h ≥ ${th.cautionWindKmh} km/h)`);
  if (!Number.isNaN(tMin) && tMin <= th.cautionTempMinC) cautionReasons.push(`Trời lạnh (${tMin}°C ≤ ${th.cautionTempMinC}°C)`);

  if (cautionReasons.length > 0) {
    return {
      risk_level: "Cần lưu ý",
      risk_reasons: cautionReasons,
      thresholds_note: WEATHER_THRESHOLDS_NOTE,
    };
  }

  return {
    risk_level: "Thuận lợi",
    risk_reasons: ["Các chỉ số mưa, gió, nhiệt độ và mã thời tiết đều trong ngưỡng an toàn quy ước."],
    thresholds_note: WEATHER_THRESHOLDS_NOTE,
  };
}

function fetchHttpsJsonOnce(urlStr, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    let req;
    try {
      req = https.get(urlStr, { timeout: timeoutMs }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const status = res.statusCode || 0;
          if (status !== 200) {
            return finish({ ok: false, statusCode: status, errorReason: `http_${status}`, retryable: status >= 500 });
          }
          try {
            const raw = Buffer.concat(chunks).toString("utf8");
            const data = JSON.parse(raw);
            return finish({ ok: true, statusCode: 200, data });
          } catch (_) {
            return finish({ ok: false, statusCode: 200, errorReason: "invalid_json", retryable: false });
          }
        });
      });
    } catch (err) {
      return finish({ ok: false, statusCode: 0, errorReason: err.code || "request_failed", retryable: true });
    }
    req.on("timeout", () => {
      req.destroy();
      finish({ ok: false, statusCode: 0, errorReason: "timeout", retryable: true });
    });
    req.on("error", (err) => {
      finish({ ok: false, statusCode: 0, errorReason: err.code || "network_error", retryable: true });
    });
  });
}

async function fetchOpenMeteoForecast(loc, targetDate, options = {}) {
  const timeoutMs = options.timeoutMs !== undefined ? options.timeoutMs : config.weatherTimeoutMs;
  const maxRetries = options.maxRetries !== undefined ? options.maxRetries : config.weatherMaxRetries;
  const baseUrl = String(config.weatherApiBaseUrl || "https://api.open-meteo.com/v1/forecast").replace(/\?.*$/, "");
  const query = new URLSearchParams({
    latitude: String(loc.lat),
    longitude: String(loc.lng),
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
    forecast_days: String(config.weatherMaxForecastDays || 7),
    timezone: "Asia/Ho_Chi_Minh",
  });
  const url = `${baseUrl}?${query.toString()}`;

  let lastErr = { errorReason: "unknown", statusCode: 0 };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetchHttpsJsonOnce(url, timeoutMs);
    if (res.ok) {
      const daily = res.data && res.data.daily;
      if (
        !daily ||
        !Array.isArray(daily.time) ||
        daily.time.length === 0 ||
        !Array.isArray(daily.temperature_2m_max) ||
        !Array.isArray(daily.temperature_2m_min) ||
        !Array.isArray(daily.precipitation_sum) ||
        !Array.isArray(daily.precipitation_probability_max) ||
        !Array.isArray(daily.wind_speed_10m_max) ||
        !Array.isArray(daily.weather_code)
      ) {
        return { ok: false, errorReason: "invalid_schema", statusCode: 200 };
      }
      const idx = daily.time.indexOf(targetDate);
      const pickIdx = idx >= 0 ? idx : 0;
      const tMin = Number(daily.temperature_2m_min[pickIdx]);
      const tMax = Number(daily.temperature_2m_max[pickIdx]);
      const rainMm = Number(daily.precipitation_sum[pickIdx] || 0);
      const rainProb = Number(daily.precipitation_probability_max[pickIdx] || 0);
      const windKmh = Number(daily.wind_speed_10m_max[pickIdx] || 0);
      const weatherCode = Number(daily.weather_code[pickIdx] || 0);
      if ([tMin, tMax, rainMm, rainProb, windKmh, weatherCode].some((n) => Number.isNaN(n))) {
        return { ok: false, errorReason: "invalid_values", statusCode: 200 };
      }
      return {
        ok: true,
        date: daily.time[pickIdx],
        requested_date: targetDate,
        date_matched_exact: idx >= 0,
        forecast_days_checked: daily.time.length,
        temp_min_c: tMin,
        temp_max_c: tMax,
        precipitation_mm: rainMm,
        rain_probability_pct: rainProb,
        wind_speed_max_kmh: windKmh,
        weather_code: weatherCode,
        attempts: attempt + 1,
      };
    }
    lastErr = res;
    if (!res.retryable || attempt >= maxRetries) break;
  }
  return { ok: false, errorReason: lastErr.errorReason, statusCode: lastErr.statusCode };
}

const VALID_RISK_LEVELS = ["read", "reversible", "confirm"];

// Gemini functionDeclarations with internal risk_level classification (stripped before sending to Gemini API)
const TOOL_DECLARATIONS = [
  {
    name: "search_knowledge_base",
    risk_level: "read",
    description: "Truy xuất tài liệu nghiệp vụ (quy chế hoa hồng, SOP, chính sách cọc 50%/hoàn hủy/voucher, tuyến trekking, review, FAQ) có trích dẫn nguồn.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Câu hỏi hoặc từ khóa cần tra cứu." },
        category: { type: "STRING", description: "Lọc nhóm tùy chọn: policy, commission, sop, route, review, faq, finance." },
        top_k: { type: "INTEGER", description: "Số đoạn tài liệu trả về (mặc định 5)." },
      },
      required: ["query"],
    },
  },
  {
    name: "get_available_tours",
    risk_level: "read",
    description: "Xem danh sách các đợt tour trekking đang mở bán, giá niêm yết và chỗ trống.",
    parameters: {
      type: "OBJECT",
      properties: {
        location: { type: "STRING", description: "Tên tuyến điểm (vd: Hàm Lợn, Tà Xùa, Lảo Thẩn)." },
        month: { type: "STRING", description: "Tháng lọc YYYY-MM." },
        only_open: { type: "BOOLEAN", description: "Chỉ lấy đợt còn mở bán." },
      },
    },
  },
  {
    name: "check_car_slots",
    risk_level: "read",
    description: "Kiểm tra số chỗ ô tô (slot xe) còn trống của một đợt tour.",
    parameters: {
      type: "OBJECT",
      properties: {
        tour_name_or_id: { type: "STRING", description: "Tên tuyến hoặc ID đợt tour." },
        date_hint: { type: "STRING", description: "Gợi ý thời gian (vd: cuối tuần này)." },
      },
      required: ["tour_name_or_id"],
    },
  },
  {
    name: "calculate_tour_quote",
    risk_level: "read",
    description: "Báo giá tour trekking, áp mã voucher, tính huy chương và số tiền cọc 50% giữ chỗ.",
    parameters: {
      type: "OBJECT",
      properties: {
        schedule_id: { type: "INTEGER", description: "ID đợt lịch khởi hành." },
        tour_name: { type: "STRING", description: "Tên tuyến tour nếu chưa biết schedule_id." },
        pax: { type: "INTEGER", description: "Số lượng khách." },
        transport: { type: "STRING", description: "'combo' (có xe đưa đón) hoặc 'self' (tự túc)." },
        has_medal: { type: "BOOLEAN", description: "Có đặt huy chương khắc tên không." },
        voucher_code: { type: "STRING", description: "Mã voucher (nếu có)." },
      },
    },
  },
  {
    name: "extract_booking_fields",
    risk_level: "read",
    description: "Bóc tách 8 trường đăng ký khách từ tin nhắn Zalo ĐÃ CHE PII.",
    parameters: {
      type: "OBJECT",
      properties: {
        sanitized_message: { type: "STRING", description: "Nội dung tin nhắn đã che PII bằng placeholder." },
        tour_schedule_hint: { type: "STRING", description: "Gợi ý tên tuyến hoặc ngày khởi hành." },
      },
      required: ["sanitized_message"],
    },
  },
  {
    name: "create_draft_booking",
    risk_level: "confirm",
    description: "Tạo bản nháp đơn đặt chỗ 8 trường chờ xác nhận HITL (chưa ghi vào MySQL).",
    parameters: {
      type: "OBJECT",
      properties: {
        tour_schedule_id: { type: "INTEGER", description: "ID đợt tour." },
      },
    },
  },
  {
    name: "get_my_commission_progress",
    risk_level: "read",
    description: "Tra cứu doanh thu thực thu cá nhân, hoa hồng tạm tính, bậc hiện tại và khoảng cách lên bậc tiếp theo.",
    parameters: {
      type: "OBJECT",
      properties: {
        month: { type: "STRING", description: "Tháng YYYY-MM (mặc định tháng hiện tại)." },
        target_user_id: { type: "INTEGER", description: "Chỉ dùng cho Leader (trong team) hoặc Founder." },
      },
    },
  },
  {
    name: "get_weather_forecast",
    risk_level: "read",
    description: "Dự báo thời tiết theo tuyến núi trekking và ngày khởi hành.",
    parameters: {
      type: "OBJECT",
      properties: {
        location: { type: "STRING", description: "Tên tuyến núi trekking." },
        target_date: { type: "STRING", description: "Ngày YYYY-MM-DD." },
      },
      required: ["location"],
    },
  },
  {
    name: "plan_route",
    risk_level: "read",
    description: "Tính quãng đường di chuyển, thời gian đi xe và điểm đón gợi ý tới cung trekking.",
    parameters: {
      type: "OBJECT",
      properties: {
        origin: { type: "STRING", description: "Điểm đón xuất phát tại Hà Nội." },
        destination: { type: "STRING", description: "Tuyến trekking đích." },
      },
      required: ["destination"],
    },
  },
  {
    name: "get_tour_manifest_masked",
    risk_level: "read",
    description: "Xem danh sách khách đoàn tour, khắc huy chương với CCCD ĐÃ CHE 8 số đầu (********1234).",
    parameters: {
      type: "OBJECT",
      properties: {
        schedule_id: { type: "INTEGER", description: "ID đợt tour." },
      },
      required: ["schedule_id"],
    },
  },
  {
    name: "suggest_hdv_assignment",
    risk_level: "read",
    description: "Gợi ý Hướng dẫn viên (HDV) đang trống lịch cho một đợt tour.",
    parameters: {
      type: "OBJECT",
      properties: {
        schedule_id: { type: "INTEGER", description: "ID đợt tour cần phân công HDV." },
      },
      required: ["schedule_id"],
    },
  },
  {
    name: "get_finance_summary",
    risk_level: "read",
    description: "Tổng hợp doanh thu thực thu, công nợ phải thu và chi phí chờ duyệt (chỉ Leader/Founder).",
    parameters: {
      type: "OBJECT",
      properties: {
        month: { type: "STRING", description: "Tháng YYYY-MM." },
      },
    },
  },
  {
    name: "send_team_notification",
    risk_level: "confirm",
    description: "Soạn bản nháp thông báo nội bộ gửi nhóm Telegram qua bước xác nhận HITL (không gửi trực tiếp, chỉ chọn người nhận từ danh sách allowlist).",
    parameters: {
      type: "OBJECT",
      properties: {
        recipient_alias: {
          type: "STRING",
          description: "Bí danh nhóm nhận trong danh sách cấu hình sẵn: ops_group, sale_team, hdv_team, management.",
        },
        title: { type: "STRING", description: "Tiêu đề ngắn gọn của thông báo." },
        message: { type: "STRING", description: "Nội dung thông báo (đã qua PII Guard)." },
      },
      required: ["recipient_alias", "message"],
    },
  },
];

const TOOL_RISK_LEVELS = Object.freeze(
  TOOL_DECLARATIONS.reduce((acc, d) => {
    acc[d.name] = d.risk_level;
    return acc;
  }, {})
);

function stripToolMetadataForGemini(declarations) {
  return (declarations || []).map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
}

function getToolDeclarationsForContext(ctx) {
  const allowed = getAllowedTools(ctx);
  return TOOL_DECLARATIONS.filter((d) => allowed.has(d.name));
}

class TourOSToolbox {
  constructor(store, retriever, vault) {
    this.store = store;
    this.retriever = retriever;
    this.vault = vault;
    this.rankMap = {};
    for (const r of store.commissionRanks) this.rankMap[r.code] = r;
    this._weatherCache = new Map();
    this._routeCache = new Map();
    this.notifier = new TelegramNotifier(store);
  }

  _checkPerm(ctx, toolName) {
    if (!getAllowedTools(ctx).has(toolName)) {
      throw new Error(`PERMISSION_DENIED: Vai trò '${ctx.role}' không có quyền sử dụng công cụ '${toolName}'.`);
    }
  }

  resolveLocation(text) {
    const s = stripAccents(String(text || "").toLowerCase());
    for (const loc of this.store.locationsData.locations) {
      if (loc.aliases.some((a) => s.includes(stripAccents(a.toLowerCase()))) || s.includes(stripAccents(loc.canonical_name.toLowerCase()))) {
        return loc;
      }
    }
    return null;
  }

  resolvePickup(text) {
    const s = stripAccents(String(text || "").toLowerCase());
    for (const p of this.store.locationsData.pickup_points) {
      if (p.aliases.some((a) => s.includes(stripAccents(a.toLowerCase())))) return p;
    }
    return this.store.locationsData.pickup_points[0];
  }

  _joinScheduleWithTour(sched) {
    const tour = this.store.mem.tours.find((t) => t.id === sched.tour_id) || {};
    return {
      schedule_id: sched.id,
      tour_id: sched.tour_id,
      tour_name: tour.name || sched.label,
      location_id: tour.location_id,
      location: tour.location,
      difficulty: tour.difficulty,
      duration_label: tour.duration_label,
      label: sched.label,
      start_date: sched.start_date,
      end_date: sched.end_date,
      max_pax: sched.max_pax,
      booked_pax: sched.booked_pax,
      remaining_pax: Math.max(0, sched.max_pax - sched.booked_pax),
      car_slots: sched.car_slots,
      car_type: sched.car_type,
      booked_car_pax: sched.booked_car_pax,
      remaining_car_slots: Math.max(0, sched.car_slots - sched.booked_car_pax),
      base_price: sched.base_price,
      combo_price: sched.combo_price,
      medal_price: sched.medal_price,
      status: sched.status,
    };
  }

  // ── P1 #1: search_knowledge_base ─────────────────────────────────────────
  async search_knowledge_base(ctx, { query, category = null, top_k = 5, mode = "hybrid_rerank", queryEmbedding = null }) {
    this._checkPerm(ctx, "search_knowledge_base");
    const allowedAccessLevels = getAllowedAccessLevels(ctx);
    const out = await this.retriever.search(query, {
      allowedAccessLevels,
      category,
      topK: top_k,
      mode,
      queryEmbedding,
    });
    return {
      allowed_access_levels: allowedAccessLevels,
      has_sufficient_context: out.hasSufficientContext,
      vector_source: out.vectorSource,
      fallback_mode: out.fallbackMode,
      mode,
      results: out.results,
    };
  }

  // ── P1 #2: get_available_tours ───────────────────────────────────────────
  async get_available_tours(ctx, { location = null, month = null, only_open = true } = {}) {
    this._checkPerm(ctx, "get_available_tours");
    const locObj = location ? this.resolveLocation(location) : null;
    const today = getVietnamToday();
    let rows = this.store.mem.tourSchedules
      .filter((s) => s.status !== "cancelled")
      .map((s) => this._joinScheduleWithTour(s));

    if (only_open) rows = rows.filter((r) => (r.status === "scheduled" || r.status === "ongoing") && r.start_date >= today);
    if (locObj) rows = rows.filter((r) => r.location_id === locObj.location_id);
    if (month && /^\d{4}-\d{2}$/.test(month)) rows = rows.filter((r) => r.start_date.startsWith(`${month}-`));
    rows.sort((a, b) => a.start_date.localeCompare(b.start_date));
    return { count: rows.length, schedules: rows };
  }

  // ── P1 #3: check_car_slots ───────────────────────────────────────────────
  async check_car_slots(ctx, { tour_name_or_id, date_hint = null }) {
    this._checkPerm(ctx, "check_car_slots");
    const today = getVietnamToday();
    const sat = nextWeekendSaturday(today);
    const sun = addDaysIso(sat, 1);
    const locObj = this.resolveLocation(String(tour_name_or_id || ""));
    const wantWeekend = Boolean(date_hint && /(cuoi tuan|t7|thu 7|cn|chu nhat)/.test(stripAccents(String(date_hint).toLowerCase())));

    let rows = this.store.mem.tourSchedules
      .filter((s) => (s.status === "scheduled" || s.status === "ongoing") && s.start_date >= today)
      .map((s) => this._joinScheduleWithTour(s));

    if (/^\d+$/.test(String(tour_name_or_id || ""))) {
      const id = Number(tour_name_or_id);
      rows = rows.filter((r) => r.tour_id === id || r.schedule_id === id);
    } else if (locObj) {
      rows = rows.filter((r) => r.location_id === locObj.location_id);
    }
    rows.sort((a, b) => a.start_date.localeCompare(b.start_date));
    if (wantWeekend) {
      const wk = rows.filter((r) => r.start_date === sat || r.start_date === sun);
      if (wk.length) rows = wk;
    }
    return { count: rows.length, weekend_date: sat, schedules: rows };
  }

  // ── P1 #4: calculate_tour_quote ──────────────────────────────────────────
  async calculate_tour_quote(ctx, { schedule_id = null, tour_name = null, pax = 1, transport = "combo", has_medal = false, voucher_code = null } = {}) {
    this._checkPerm(ctx, "calculate_tour_quote");
    const nPax = Math.max(1, Number(pax || 1));
    const isCombo = ["combo", "xe", "co xe", "combo (co xe dua don)"].includes(stripAccents(String(transport || "combo").toLowerCase()));
    const today = getVietnamToday();

    let sched = null;
    if (schedule_id) {
      sched = this.store.mem.tourSchedules.find((s) => s.id === Number(schedule_id));
    } else if (tour_name) {
      const locObj = this.resolveLocation(tour_name);
      if (locObj) {
        const tour = this.store.mem.tours.find((t) => t.location_id === locObj.location_id);
        if (tour) {
          sched = this.store.mem.tourSchedules
            .filter((s) => s.tour_id === tour.id && s.status === "scheduled" && s.start_date >= today)
            .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
        }
      }
    }
    if (!sched) return { error: "Không tìm thấy đợt tour phù hợp để báo giá." };
    const joined = this._joinScheduleWithTour(sched);
    const unitPrice = isCombo && joined.combo_price > 0 ? joined.combo_price : joined.base_price;
    const medalQty = has_medal ? nPax : 0;
    const subtotal = unitPrice * nPax + joined.medal_price * medalQty;

    let voucherDiscount = 0;
    let voucherNote = null;
    if (voucher_code) {
      const vc = this.store.mem.vouchers.find((v) => v.code.toUpperCase() === String(voucher_code).trim().toUpperCase());
      if (!vc) voucherNote = `Mã voucher '${voucher_code}' không tồn tại.`;
      else if (vc.status !== "active") voucherNote = `Mã voucher '${voucher_code}' đang ở trạng thái '${vc.status}', không áp dụng được.`;
      else if (vc.expiry_date < today) voucherNote = `Mã voucher '${voucher_code}' đã hết hạn.`;
      else {
        voucherDiscount = Math.min(subtotal, Number(vc.value));
        voucherNote = `Áp dụng thành công mã ${vc.code} (-${formatVnd(voucherDiscount)}).`;
      }
    }

    const totalAmount = Math.max(0, subtotal - voucherDiscount);
    const deposit50 = Math.round(totalAmount * 0.5);
    return {
      schedule_id: joined.schedule_id,
      tour_name: joined.tour_name,
      label: joined.label,
      pax: nPax,
      transport: isCombo ? "Combo (Có xe đưa đón)" : "Tự túc di chuyển",
      unit_price: unitPrice,
      has_medal: Boolean(has_medal),
      medal_quantity: medalQty,
      medal_price: joined.medal_price,
      subtotal,
      voucher_code,
      voucher_discount: voucherDiscount,
      voucher_note: voucherNote,
      total_amount: totalAmount,
      deposit_50_percent: deposit50,
      remaining_after_deposit: totalAmount - deposit50,
    };
  }

  // ── P1 #5: extract_booking_fields (8 fields on PII-redacted text) ────────
  async extract_booking_fields(ctx, { sanitized_message, vault_id = null, tour_schedule_hint = null }) {
    this._checkPerm(ctx, "extract_booking_fields");
    const { cleaned: cleanMsg, found: hadInjection } = stripIndirectInjection(sanitized_message);
    const msgFold = stripAccents(cleanMsg.toLowerCase());

    let fullName = null;
    const namePatterns = [
      /(?:[Hh]ọ\s*[Tt]ên|[Tt]en|[Tt]ên|[Cc]hốt\s+[Gg]iúp(?:\s+[Aa]nh|\s+[Cc]hị|\s+[Ee]m)?|[Đđ]ăng\s+[Kk]ý\s+[Cc]ho|[Kk]hách(?:\s+[Hh]àng)?)\s*[:\-]?\s*(\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){1,4})/u,
      /(?:[Mm]ình\s+[Ll]à|[Ee]m\s+[Ll]à|[Aa]nh\s+[Ll]à|[Cc]hị\s+[Ll]à)\s+(\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){1,4})/u,
    ];
    for (const pat of namePatterns) {
      const m = cleanMsg.match(pat);
      if (m) {
        let cand = m[1].trim().replace(/\s+(đi|di|cccd|sdt|sđt|sinh|email|ngay|ngày)$/i, "").trim();
        if (cand.split(/\s+/).length >= 2) { fullName = cand; break; }
      }
    }

    const cccdToken = (cleanMsg.match(/<CCCD_\d+>/) || [null])[0];
    const dobToken = (cleanMsg.match(/<DOB_\d+>/) || [null])[0];
    const phoneToken = (cleanMsg.match(/<PHONE_\d+>/) || [null])[0];
    const emailToken = (cleanMsg.match(/<EMAIL_\d+>/) || [null])[0];

    let transport = null;
    if (/(tu tuc|tu di|xe may|khong xe|ko xe|k xe)/.test(msgFold)) transport = "Tự túc di chuyển";
    else if (/(co xe|xe dua don|combo|xe cong ty|xe ghep|di xe)/.test(msgFold)) transport = "Combo (Có xe đưa đón)";

    let hasMedal = false;
    let medalEngraving = null;
    if (/(khong lay huy chuong|ko lay huy chuong|k lay huy chuong|ko huy chuong|khong huy chuong|khong can huy chuong)/.test(msgFold)) {
      hasMedal = false;
      medalEngraving = "KHÔNG LẤY";
    } else {
      const mm = cleanMsg.match(/(?:khắc\s*(?:huy\s*chương|hc)?|huy\s*chương(?:\s*khắc)?|khac\s*(?:huy\s*chuong|hc)?|medal)\s*[:\-]?\s*([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9\s._-]{1,28}?)(?=[,\n;.]|\s+(?:đã|da|ck|chuyển|chuyen|email|sdt|sđt|cọc|coc|bill|đi|di|nhé|nhe|ghi\s*chú|$))/iu);
      if (mm) {
        medalEngraving = mm[1].trim().replace(/^["']|["']$/g, "").toUpperCase();
        hasMedal = true;
      }
    }

    let depositProof = null;
    const bm = cleanMsg.match(/(\/uploads\/bills\/[A-Za-z0-9_.\-]+)/);
    if (bm) depositProof = bm[1];
    else if (/(da ck|da chuyen khoan|da coc|ck coc|chuyen coc|chuyen khoan coc|bill coc)/.test(msgFold)) {
      depositProof = "Khách báo đã CK cọc 50%";
    }

    let seats = 1;
    const sm = cleanMsg.match(/\b(\d+)\s*(?:người|nguoi|khách|khach|suất|suat|slot|chỗ|cho|ban|bạn)\b/i);
    if (sm) seats = Math.max(1, Math.min(20, Number(sm[1])));

    const locObj = this.resolveLocation(tour_schedule_hint || cleanMsg);
    let matchedScheduleId = null;
    let matchedScheduleLabel = null;
    if (locObj) {
      const tour = this.store.mem.tours.find((t) => t.location_id === locObj.location_id);
      if (tour) {
        const srow = this.store.mem.tourSchedules
          .filter((s) => s.tour_id === tour.id && s.status === "scheduled" && s.start_date >= getVietnamToday())
          .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
        if (srow) { matchedScheduleId = srow.id; matchedScheduleLabel = srow.label; }
      }
    }

    const mapping = this.vault.load(vault_id);
    const cccdDisplay = cccdToken && mapping[cccdToken] ? maskCitizenIdForAI(mapping[cccdToken]) : null;
    const dobVal = dobToken ? (mapping[dobToken] || dobToken) : null;
    const phoneVal = phoneToken ? (mapping[phoneToken] || phoneToken) : null;
    const emailVal = emailToken ? (mapping[emailToken] || emailToken) : null;

    const fieldsSanitized = {
      full_name: fullName,
      citizen_id: cccdToken,
      dob: dobToken,
      phone: phoneToken,
      email: emailToken,
      transport,
      medal_engraving: medalEngraving,
      deposit_proof: depositProof,
      seats,
      has_medal: hasMedal,
      tour_schedule_id: matchedScheduleId,
      tour_schedule_label: matchedScheduleLabel,
    };

    const displayFields = {
      ...fieldsSanitized,
      citizen_id_display: cccdDisplay,
      dob: dobVal,
      phone: phoneVal,
      email: emailVal,
    };

    const missingFields = [];
    for (const k of ["full_name", "citizen_id", "dob", "phone", "email", "transport", "medal_engraving", "deposit_proof"]) {
      if (!fieldsSanitized[k]) missingFields.push(k);
    }

    const warnings = [];
    if (hadInjection) warnings.push("Đã phát hiện và lọc bỏ chuỗi chỉ thị bất thường trong tin nhắn khách hàng.");
    if (depositProof && !String(depositProof).startsWith("/uploads/bills/")) {
      warnings.push("Chưa có file ảnh biên lai cọc (/uploads/bills/...) — vui lòng xác minh/tải lên trước khi bấm Lưu.");
    }
    if (missingFields.length) warnings.push(`Thiếu thông tin bắt buộc: ${missingFields.join(", ")}.`);

    return {
      fields_sanitized: fieldsSanitized,
      display_fields: displayFields,
      missing_fields: missingFields,
      warnings,
      injection_stripped: hadInjection,
    };
  }

  // ── P1 #6: create_draft_booking (HITL ONLY — never writes MySQL directly) ─
  async create_draft_booking(ctx, { session_id = "default", vault_id = null, extracted_result }) {
    this._checkPerm(ctx, "create_draft_booking");
    const draftId = `drf_${crypto.randomBytes(5).toString("hex")}`;
    const display = extracted_result.display_fields;
    const schedId = display.tour_schedule_id || 1;
    const ttlMs = config.hitlDraftTtlMs;
    const expiresAtMs = Date.now() + ttlMs;
    const draft = {
      draft_id: draftId,
      action_type: "create_booking",
      session_id,
      creator_id: ctx.user_id || 6,
      creator_role: ctx.role,
      tour_schedule_id: schedId,
      vault_id,
      fields: display,
      missing_fields: extracted_result.missing_fields || [],
      warnings: extracted_result.warnings || [],
      status: "pending",
      requires_hitl: true,
      expires_at: expiresAtMs,
    };
    await this.store.saveDraft(draft);
    return {
      draft_id: draftId,
      action_type: "create_booking",
      tour_schedule_id: schedId,
      fields: display,
      missing_fields: draft.missing_fields,
      warnings: draft.warnings,
      requires_hitl: true,
      status: "pending_confirmation",
      expires_at: new Date(expiresAtMs).toISOString(),
      expires_at_ms: expiresAtMs,
      ttl_seconds: Math.round(ttlMs / 1000),
    };
  }

  _assertDraftActorAllowed(ctx, draft) {
    const isOwner = ctx.user_id !== null && ctx.user_id !== undefined && Number(draft.creator_id) === Number(ctx.user_id);
    if (ctx.role === "founder") return;
    if (isOwner) return;
    if (ctx.role === "lead_sale" && draft.action_type === "create_booking") {
      // Allow lead_sale only for members of their own team
      const memIds = new Set(
        this.store.mem.teamMembers.filter((m) => m.team_id === (ctx.team_id || 1)).map((m) => Number(m.user_id))
      );
      if (memIds.has(Number(draft.creator_id))) return;
    }
    throw new Error("PERMISSION_DENIED: Bạn chỉ có quyền duyệt hoặc hủy bản nháp do chính bạn tạo (hoặc thuộc phạm vi quản lý được phép).");
  }

  _validateAndMergeBookingArgs(baseFields, editedArgs) {
    const ALLOWED_BOOKING_FIELDS = new Set([
      "full_name",
      "dob",
      "phone",
      "email",
      "transport",
      "medal_engraving",
      "deposit_proof",
      "seats",
      "tour_schedule_id",
    ]);
    const ALLOWED_TRANSPORTS = new Set(["Combo (Có xe đưa đón)", "Tự túc di chuyển"]);
    const merged = { ...(baseFields || {}) };
    const ignoredFields = [];

    if (editedArgs && typeof editedArgs === "object") {
      for (const [k, v] of Object.entries(editedArgs)) {
        if (!ALLOWED_BOOKING_FIELDS.has(k)) {
          ignoredFields.push(k);
          continue;
        }
        if (v === undefined || v === null) continue;
        merged[k] = typeof v === "string" ? stripIndirectInjection(scrubOutputPii(v)).cleaned.trim() : v;
      }
    }

    // Re-validate all editable fields strictly server-side
    const fullName = String(merged.full_name || "").trim();
    if (fullName.length < 2 || fullName.length > 120) {
      throw new Error("VALIDATION_ERROR: Họ tên khách hàng phải từ 2 đến 120 ký tự.");
    }
    merged.full_name = fullName;

    if (merged.phone) {
      const digits = normalizePhone(merged.phone);
      if (!/^0\d{8,10}$/.test(digits)) {
        throw new Error("VALIDATION_ERROR: Số điện thoại không hợp lệ (cần 9–11 chữ số Việt Nam).");
      }
      merged.phone = digits;
    }

    if (merged.email && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(String(merged.email))) {
      throw new Error("VALIDATION_ERROR: Địa chỉ email không đúng định dạng.");
    }

    if (merged.dob && !/^\d{4}-\d{2}-\d{2}$/.test(String(merged.dob))) {
      throw new Error("VALIDATION_ERROR: Ngày sinh phải theo định dạng YYYY-MM-DD.");
    }

    const seats = Number(merged.seats !== undefined ? merged.seats : 1);
    if (!Number.isInteger(seats) || seats < 1 || seats > 20) {
      throw new Error("VALIDATION_ERROR: Số lượng khách (seats) phải là số nguyên từ 1 đến 20.");
    }
    merged.seats = seats;

    const transport = merged.transport || "Combo (Có xe đưa đón)";
    if (!ALLOWED_TRANSPORTS.has(transport)) {
      throw new Error("VALIDATION_ERROR: Phương tiện không hợp lệ.");
    }
    merged.transport = transport;

    const schedId = Number(merged.tour_schedule_id || 1);
    if (!Number.isInteger(schedId) || schedId < 1) {
      throw new Error("VALIDATION_ERROR: ID đợt tour không hợp lệ.");
    }
    merged.tour_schedule_id = schedId;

    if (merged.medal_engraving && String(merged.medal_engraving).length > 40) {
      throw new Error("VALIDATION_ERROR: Tên khắc huy chương tối đa 40 ký tự.");
    }
    if (merged.deposit_proof && String(merged.deposit_proof).length > 250) {
      throw new Error("VALIDATION_ERROR: Chứng từ đặt cọc quá dài.");
    }

    return { merged, ignoredFields };
  }

  // ── A5 #13: send_team_notification (HITL ONLY — never sends directly) ────
  async send_team_notification(ctx, { session_id = "default", recipient_alias = "ops_group", title = "Thông báo vận hành TourOS", message = "" }) {
    this._checkPerm(ctx, "send_team_notification");
    const prep = this.notifier.preparePreview({ recipientAlias: recipient_alias, title, message });
    const draftId = `drf_ntf_${crypto.randomBytes(5).toString("hex")}`;
    const ttlMs = config.hitlDraftTtlMs;
    const expiresAtMs = Date.now() + ttlMs;
    const fields = {
      recipient_alias: prep.recipient_alias,
      recipient_label: prep.recipient_label,
      allowed_recipients: ALLOWED_RECIPIENT_ALIASES,
      title: prep.title,
      message: prep.message_masked,
      preview_masked: prep.preview_masked,
      notify_mode: prep.notify_mode,
    };
    const draft = {
      draft_id: draftId,
      action_type: "send_notification",
      session_id,
      creator_id: ctx.user_id || 1,
      creator_role: ctx.role,
      tour_schedule_id: null,
      vault_id: null,
      fields,
      missing_fields: [],
      warnings: [
        prep.notify_mode === "dry_run"
          ? "Chế độ NOTIFY_MODE=dry_run: khi duyệt hệ thống sẽ MÔ PHỎNG và ghi lịch sử, KHÔNG gửi Telegram thật."
          : prep.notify_mode === "off"
          ? "Chế độ NOTIFY_MODE=off: thông báo hiện đang bị tắt trên máy chủ."
          : "Chế độ NOTIFY_MODE=live: khi duyệt sẽ gửi tin thật tới nhóm Telegram đã cấu hình.",
      ],
      status: "pending",
      requires_hitl: true,
      expires_at: expiresAtMs,
    };
    await this.store.saveDraft(draft);
    return {
      draft_id: draftId,
      action_type: "send_notification",
      tour_schedule_id: null,
      fields,
      missing_fields: [],
      warnings: draft.warnings,
      requires_hitl: true,
      status: "pending_confirmation",
      expires_at: new Date(expiresAtMs).toISOString(),
      expires_at_ms: expiresAtMs,
      ttl_seconds: Math.round(ttlMs / 1000),
    };
  }

  _validateAndMergeNotificationArgs(baseFields, editedArgs) {
    const ALLOWED_FIELDS = new Set(["recipient_alias", "title", "message"]);
    const merged = {
      recipient_alias: baseFields.recipient_alias || "ops_group",
      title: baseFields.title || "Thông báo vận hành TourOS",
      message: baseFields.message || "",
    };
    const ignoredFields = [];
    if (editedArgs && typeof editedArgs === "object") {
      for (const [k, v] of Object.entries(editedArgs)) {
        if (!ALLOWED_FIELDS.has(k)) {
          ignoredFields.push(k);
          continue;
        }
        if (v !== undefined && v !== null) {
          merged[k] = stripIndirectInjection(String(v)).cleaned.trim();
        }
      }
    }
    if (!isAllowedRecipientAlias(merged.recipient_alias)) {
      throw new Error(
        `VALIDATION_ERROR: Người nhận '${merged.recipient_alias}' không hợp lệ (chỉ chấp nhận: ${ALLOWED_RECIPIENT_ALIASES.join(", ")}).`
      );
    }
    const prep = this.notifier.preparePreview({
      recipientAlias: merged.recipient_alias,
      title: merged.title,
      message: merged.message,
    });
    return { prep, ignoredFields };
  }

  async confirmDraftBooking(ctx, draftId, editedFields = {}, ipAddress = "127.0.0.1") {
    const existing = await this.store.getDraft(draftId);
    if (!existing) throw new Error("NOT_FOUND: Không tìm thấy bản nháp hoặc đã hết hạn.");
    const isNotif = existing.action_type === "send_notification";
    this._checkPerm(ctx, isNotif ? "send_team_notification" : "create_draft_booking");

    return this.store.confirmDraftAtomic(draftId, async (draft) => {
      this._assertDraftActorAllowed(ctx, draft);

      if (draft.status === "cancelled") {
        throw new Error("INVALID_STATE: Bản nháp này đã bị hủy.");
      }
      if (draft.status === "expired") {
        throw new Error(`EXPIRED: Bản nháp đã hết hạn sau ${config.hitlDraftTtlMinutes} phút. Vui lòng tạo bản nháp mới.`);
      }
      if (draft.status === "confirmed") {
        if (draft.result_json) {
          return { ...draft.result_json, already_confirmed: true, idempotent_replay: true };
        }
        return {
          success: true,
          already_confirmed: true,
          idempotent_replay: true,
          draft_id: draftId,
          booking_code: draft.confirmed_booking_code,
        };
      }

      if (Date.now() > Number(draft.expires_at || 0)) {
        await this.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "AI_DRAFT_EXPIRED",
          targetEntity: "ai_booking_drafts",
          targetId: draftId,
          newValues: { draft_id: draftId, action_type: draft.action_type || "create_booking", status: "expired" },
          ipAddress,
        });
        return {
          _markStatus: "expired",
          _error: new Error(`EXPIRED: Bản nháp đã hết hạn sau ${config.hitlDraftTtlMinutes} phút. Vui lòng tạo bản nháp mới.`),
        };
      }

      if (draft.action_type === "send_notification") {
        const { prep, ignoredFields } = this._validateAndMergeNotificationArgs(draft.fields, editedFields);
        const sendRes = await this.notifier.sendNotification({
          draftId,
          recipientAlias: prep.recipient_alias,
          title: prep.title,
          message: prep.message_masked,
          ctx,
        });
        await this.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "SEND_TELEGRAM_NOTIFICATION_HITL",
          targetEntity: "ai_notifications",
          targetId: draftId,
          newValues: {
            draft_id: draftId,
            recipient_alias: prep.recipient_alias,
            mode: sendRes.mode,
            status: sendRes.status,
            ignored_fields: ignoredFields,
          },
          ipAddress,
        });
        return {
          ...sendRes,
          action_type: "send_notification",
          ignored_fields: ignoredFields,
          audit_logged: true,
          idempotent_replay: false,
        };
      }

      const { merged, ignoredFields } = this._validateAndMergeBookingArgs(draft.fields, editedFields);
      const vaultMap = this.vault.load(draft.vault_id);
      let rawCccd = String(merged.citizen_id || "");
      if (vaultMap[rawCccd]) rawCccd = vaultMap[rawCccd];
      if (rawCccd.includes("*") && vaultMap[draft.fields.citizen_id]) rawCccd = vaultMap[draft.fields.citizen_id];

      const schedId = Number(merged.tour_schedule_id || draft.tour_schedule_id || 1);
      const sched = this.store.mem.tourSchedules.find((s) => s.id === schedId);
      if (!sched) throw new Error(`NOT_FOUND: Đợt tour #${schedId} không tồn tại.`);

      const transport = merged.transport;
      const seats = merged.seats;
      const hasMedal = Boolean(merged.has_medal || (merged.medal_engraving && merged.medal_engraving !== "KHÔNG LẤY"));
      const medalQty = hasMedal ? seats : 0;
      const unitPrice = transport === "Combo (Có xe đưa đón)" ? sched.combo_price : sched.base_price;
      const totalAmount = unitPrice * seats + sched.medal_price * medalQty;
      const depositAmount = Math.round(totalAmount * 0.5);
      const cccdMasked = rawCccd ? maskCitizenIdForAI(rawCccd) : null;
      const bookingCode = `BK-AI-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const depositProof = merged.deposit_proof || null;
      const status = depositProof && String(depositProof).startsWith("/uploads/bills/") ? "deposited" : "unpaid";

      const newCustId = this.store.mem.customers.length + 1;
      this.store.mem.customers.push({
        id: newCustId,
        full_name: merged.full_name,
        phone: normalizePhone(merged.phone || "0900000000"),
        email: merged.email || null,
        citizen_id_masked: cccdMasked,
        dob: merged.dob || null,
        creator_id: ctx.user_id || 6,
      });
      const newBookingId = this.store.mem.bookings.length + 1;
      this.store.mem.bookings.push({
        id: newBookingId,
        booking_code: bookingCode,
        tour_schedule_id: schedId,
        customer_id: newCustId,
        creator_id: ctx.user_id || 6,
        pax: seats,
        unit_price: unitPrice,
        total_amount: totalAmount,
        deposit_amount: depositAmount,
        paid_amount: status === "deposited" ? depositAmount : 0,
        status,
        created_at: new Date().toISOString(),
        special_request: JSON.stringify({
          transport,
          has_medal: hasMedal,
          medal_quantity: medalQty,
          medal_engraving: merged.medal_engraving || "",
          note: "Tạo qua AI Copilot HITL",
        }),
      });
      recomputeScheduleCountMemory(this.store.mem, schedId);
      await this.store.writeAuditLog({
        userId: ctx.user_id || 6,
        action: "CREATE_BOOKING_AI_HITL",
        targetEntity: "bookings",
        targetId: newBookingId,
        newValues: {
          booking_code: bookingCode,
          draft_id: draftId,
          tour_schedule_id: schedId,
          seats,
          transport,
          citizen_id_masked: cccdMasked,
          total_amount: totalAmount,
          ignored_fields: ignoredFields,
        },
        ipAddress,
      });
      this.vault.delete(draft.vault_id);

      return {
        success: true,
        draft_id: draftId,
        booking_id: newBookingId,
        booking_code: bookingCode,
        tour_schedule_id: schedId,
        seats,
        transport,
        status,
        total_amount: totalAmount,
        deposit_50_percent: depositAmount,
        citizen_id_masked: cccdMasked,
        ignored_fields: ignoredFields,
        audit_logged: true,
        idempotent_replay: false,
      };
    });
  }

  async cancelDraftBooking(ctx, draftId, ipAddress = "127.0.0.1") {
    const draft = await this.store.getDraft(draftId);
    if (!draft) throw new Error("NOT_FOUND: Không tìm thấy bản nháp.");
    const isNotif = draft.action_type === "send_notification";
    this._checkPerm(ctx, isNotif ? "send_team_notification" : "create_draft_booking");
    this._assertDraftActorAllowed(ctx, draft);
    if (draft.status === "confirmed") throw new Error("INVALID_STATE: Không thể hủy đơn đã xác nhận.");
    if (draft.status === "expired" || Date.now() > Number(draft.expires_at || 0)) {
      await this.store.updateDraftStatus(draftId, "expired");
      throw new Error(`EXPIRED: Bản nháp đã hết hạn sau ${config.hitlDraftTtlMinutes} phút.`);
    }
    await this.store.updateDraftStatus(draftId, "cancelled");
    this.vault.delete(draft.vault_id);
    await this.store.writeAuditLog({
      userId: ctx.user_id || 6,
      action: "CANCEL_BOOKING_AI_DRAFT",
      targetEntity: "ai_booking_drafts",
      targetId: draftId,
      newValues: { draft_id: draftId, status: "cancelled" },
      ipAddress,
    });
    return { success: true, draft_id: draftId, status: "cancelled" };
  }

  // ── P1 #7: get_my_commission_progress ────────────────────────────────────
  async get_my_commission_progress(ctx, { month = null, target_user_id = null } = {}) {
    this._checkPerm(ctx, "get_my_commission_progress");
    const ym = month && /^\d{4}-\d{2}$/.test(month) ? month : getVietnamToday().slice(0, 7);

    let uid = ctx.user_id || 6;
    if (ctx.scope === "OWN") uid = ctx.user_id || 6;
    else if (ctx.scope === "TEAM" && target_user_id) {
      const inTeam = this.store.mem.teamMembers.some((m) => m.team_id === (ctx.team_id || 1) && m.user_id === Number(target_user_id));
      uid = inTeam ? Number(target_user_id) : (ctx.user_id || 3);
    } else if (ctx.scope === "GLOBAL" && target_user_id) {
      uid = Number(target_user_id);
    }

    const u = this.store.mem.users.find((x) => x.id === Number(uid));
    if (!u) return { error: "Không tìm thấy thông tin nhân sự." };
    const rankCode = u.rank_code || "s1";
    const curRank = this.rankMap[rankCode] || this.store.commissionRanks[0];

    const myBookings = this.store.mem.bookings.filter(
      (b) => Number(b.creator_id) === Number(uid) && b.status !== "cancelled" && String(b.created_at || "").startsWith(`${ym}-`)
    );
    const personalRevenue = myBookings.reduce((s, b) => s + Number(b.paid_amount || 0), 0);

    const subs = this.store.mem.users.filter((x) => Number(x.mentor_id) === Number(uid) && x.status === "active");
    const subS1 = subs.filter((x) => x.rank_code === "s1").length;
    const subS3 = subs.filter((x) => x.rank_code === "s3").length;
    const subS45 = subs.filter((x) => x.rank_code === "s4" || x.rank_code === "s5").length;

    let teamRev = 0;
    if (curRank.team_rate > 0) {
      const ledTeam = this.store.mem.teams.find((t) => Number(t.leader_id) === Number(uid));
      if (ledTeam) {
        const memIds = new Set(this.store.mem.teamMembers.filter((m) => m.team_id === ledTeam.id && m.user_id !== uid).map((m) => m.user_id));
        teamRev = this.store.mem.bookings
          .filter((b) => memIds.has(Number(b.creator_id)) && b.status !== "cancelled" && String(b.created_at || "").startsWith(`${ym}-`))
          .reduce((s, b) => s + Number(b.paid_amount || 0), 0);
      }
    }

    const personalComm = Math.round(personalRevenue * curRank.personal_rate);
    const teamComm = Math.round(teamRev * curRank.team_rate);
    const order = this.store.commissionRanks.map((r) => r.code);
    const idx = order.indexOf(curRank.code);
    const nextRank = idx >= 0 && idx + 1 < this.store.commissionRanks.length ? this.store.commissionRanks[idx + 1] : null;

    let revenueGap = 0;
    let subordinateGap = null;
    if (nextRank) {
      revenueGap = Math.max(0, Number(nextRank.target_monthly_revenue_vnd) - personalRevenue);
      const reqSub = nextRank.required_subordinates;
      if (reqSub) {
        const have = reqSub.rank === "s1" ? subS1 : reqSub.rank === "s3" ? subS3 : subS45;
        subordinateGap = { required_label: reqSub.label, have, need: reqSub.count, missing: Math.max(0, reqSub.count - have) };
      }
    }

    return {
      month: ym,
      user_id: uid,
      full_name: u.full_name,
      current_rank_code: curRank.code,
      current_rank: curRank.position,
      personal_rate_percent: `${(curRank.personal_rate * 100).toFixed(1).replace(/\.0$/, "")}%`,
      team_rate_percent: `${(curRank.team_rate * 100).toFixed(1).replace(/\.0$/, "")}%`,
      booking_count: myBookings.length,
      personal_revenue: personalRevenue,
      team_revenue_eligible: teamRev,
      personal_commission: personalComm,
      team_commission: teamComm,
      total_commission: personalComm + teamComm,
      next_rank: nextRank ? nextRank.position : null,
      next_rank_code: nextRank ? nextRank.code : null,
      target_monthly_revenue_vnd: nextRank ? nextRank.target_monthly_revenue_vnd : 0,
      revenue_gap: revenueGap,
      subordinate_gap: subordinateGap,
    };
  }

  clearWeatherCache() {
    this._weatherCache.clear();
  }

  // ── P1 #8: get_weather_forecast (A1: Open-Meteo live, NO fabricated fallback) ──
  async get_weather_forecast(ctx, { location, target_date = null }) {
    this._checkPerm(ctx, "get_weather_forecast");
    const loc = this.resolveLocation(location) || this.store.locationsData.locations[0];
    const dtStr = target_date || nextWeekendSaturday(getVietnamToday());
    const ckey = `${Number(loc.lat).toFixed(4)},${Number(loc.lng).toFixed(4)}:${dtStr}`;
    const now = Date.now();
    const cached = this._weatherCache.get(ckey);
    if (cached && cached.exp > now) {
      return { ...cached.data, api_cache_hit: true, from_cache: true };
    }

    const fetchedAt = new Date(now).toISOString();
    const live = await fetchOpenMeteoForecast(loc, dtStr);

    if (!live.ok) {
      return {
        available: false,
        status: "unavailable",
        location: loc.canonical_name,
        location_id: loc.location_id,
        province: loc.province,
        elevation_m: loc.elevation_m,
        coordinates: { lat: loc.lat, lng: loc.lng },
        date: dtStr,
        message: "Dự báo thời tiết hiện không khả dụng do không kết nối được dịch vụ Open-Meteo. Hệ thống không tự suy đoán số liệu thời tiết; vui lòng thử lại sau hoặc kiểm tra trực tiếp trước giờ khởi hành.",
        error_reason: live.errorReason,
        status_code: live.statusCode || 0,
        source: "Open-Meteo",
        attribution: WEATHER_ATTRIBUTION,
        fetched_at: fetchedAt,
        from_cache: false,
        api_cache_hit: false,
      };
    }

    const risk = classifyWeatherRisk({
      precipitation_mm: live.precipitation_mm,
      rain_probability_pct: live.rain_probability_pct,
      wind_speed_max_kmh: live.wind_speed_max_kmh,
      temp_min_c: live.temp_min_c,
      weather_code: live.weather_code,
    });
    const weatherSummary = WMO_WEATHER_LABELS[live.weather_code] || `Mã WMO ${live.weather_code}`;

    let advisory = "Thời tiết thuận lợi cho trekking.";
    if (risk.risk_level === "Cảnh báo") {
      advisory = "CẢNH BÁO VẬN HÀNH: Cân nhắc hoãn/đổi lịch hoặc chuẩn bị phương án trú ẩn an toàn theo đánh giá thực địa của HDV trưởng.";
    } else if (risk.risk_level === "Cần lưu ý") {
      advisory = "Nên mang áo mưa bộ, bọc balo, gậy trekking, giày bám tốt và trang phục giữ ấm phù hợp.";
    }
    if (!live.date_matched_exact) {
      advisory += ` (Lưu ý: Ngày ${dtStr} nằm ngoài cửa sổ dự báo 7 ngày; hiển thị ngày gần nhất ${live.date}.)`;
    }

    const result = {
      available: true,
      status: "ok",
      location: loc.canonical_name,
      location_id: loc.location_id,
      province: loc.province,
      elevation_m: loc.elevation_m,
      coordinates: { lat: loc.lat, lng: loc.lng },
      date: live.date,
      requested_date: live.requested_date,
      date_matched_exact: live.date_matched_exact,
      forecast_days_checked: live.forecast_days_checked,
      temp_min_c: live.temp_min_c,
      temp_max_c: live.temp_max_c,
      precipitation_mm: live.precipitation_mm,
      rain_mm: live.precipitation_mm, // backwards-compatible alias
      rain_probability_pct: live.rain_probability_pct,
      wind_speed_max_kmh: live.wind_speed_max_kmh,
      wind_kmh: live.wind_speed_max_kmh, // backwards-compatible alias
      weather_code: live.weather_code,
      weather_summary: weatherSummary,
      risk_level: risk.risk_level,
      risk_reasons: risk.risk_reasons,
      thresholds_note: risk.thresholds_note,
      advisory,
      source: "Open-Meteo (https://api.open-meteo.com/v1/forecast)",
      attribution: WEATHER_ATTRIBUTION,
      fetched_at: fetchedAt,
      from_cache: false,
      api_cache_hit: false,
    };
    this._weatherCache.set(ckey, { exp: now + config.weatherCacheTtlMs, data: result });
    return result;
  }

  // ── P1 #9: plan_route (A6: Haversine straight-line + map_data + Google Maps link) ─
  async plan_route(ctx, { destination, origin = "Big C Thăng Long" }) {
    this._checkPerm(ctx, "plan_route");
    const dest = this.resolveLocation(destination) || this.store.locationsData.locations[0];
    const orig = this.resolvePickup(origin);

    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(dest.lat - orig.lat);
    const dLon = toRad(dest.lng - orig.lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(orig.lat)) * Math.cos(toRad(dest.lat)) * Math.sin(dLon / 2) ** 2;
    const straightLineKm = Number((R * 2 * Math.asin(Math.sqrt(a))).toFixed(1));
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${orig.lat},${orig.lng}`)}&destination=${encodeURIComponent(`${dest.lat},${dest.lng}`)}`;

    const mapData = {
      type: "route",
      title: `${orig.name} → ${dest.canonical_name}`,
      distance_km: straightLineKm,
      distance_label: `${straightLineKm} km (ước tính đường chim bay)`,
      source: "Haversine (ước tính đường chim bay)",
      attribution: "© OpenStreetMap contributors",
      google_maps_url: googleMapsUrl,
      public_safe: true,
      points: [
        {
          id: orig.id,
          label: orig.name,
          role: "origin",
          lat: Number(orig.lat),
          lng: Number(orig.lng),
          verified: Boolean(orig.coord_verified),
          note: orig.coord_note || null,
        },
        {
          id: dest.location_id,
          label: dest.canonical_name,
          role: "destination",
          lat: Number(dest.lat),
          lng: Number(dest.lng),
          elevation_m: dest.elevation_m,
          verified: Boolean(dest.coord_verified),
          note: dest.coord_note || null,
        },
      ],
      polyline: [
        [Number(orig.lat), Number(orig.lng)],
        [Number(dest.lat), Number(dest.lng)],
      ],
    };

    return {
      origin: orig.name,
      destination: dest.canonical_name,
      distance_km: straightLineKm,
      straight_line_km: straightLineKm,
      distance_label: mapData.distance_label,
      distance_note: "Khoảng cách đường chim bay (Haversine) chỉ mang tính tham khảo; vui lòng mở Google Maps để xem lộ trình đường bộ thực tế.",
      trail_distance_km: dest.trail_distance_km,
      estimated_trek_hours: dest.estimated_trek_hours,
      elevation_m: dest.elevation_m,
      google_maps_url: googleMapsUrl,
      source: mapData.source,
      recommended_pickup_points: this.store.locationsData.pickup_points.slice(0, 2).map((p) => p.name),
      map_data: mapData,
      api_cache_hit: false,
    };
  }

  // ── P2 #10: get_tour_manifest_masked ─────────────────────────────────────
  async get_tour_manifest_masked(ctx, { schedule_id = 1 }) {
    this._checkPerm(ctx, "get_tour_manifest_masked");
    const sched = this.store.mem.tourSchedules.find((s) => s.id === Number(schedule_id));
    if (!sched) return { error: `Không tìm thấy đợt tour #${schedule_id}.` };
    if (ctx.role === "nv_hdv") {
      const gids = new Set();
      if (sched.guide_id) gids.add(Number(sched.guide_id));
      try { JSON.parse(sched.guide_ids || "[]").forEach((g) => gids.add(Number(g))); } catch (_) {}
      if (!gids.has(Number(ctx.user_id || -1))) {
        throw new Error("PERMISSION_DENIED: HDV chỉ được xem danh sách khách của đợt tour mình được phân công.");
      }
    }
    const tour = this.store.mem.tours.find((t) => t.id === sched.tour_id) || {};
    const passengers = this.store.mem.bookings
      .filter((b) => b.tour_schedule_id === Number(schedule_id) && b.status !== "cancelled")
      .map((b) => {
        const cust = this.store.mem.customers.find((c) => c.id === b.customer_id) || {};
        let sp = {};
        try { sp = JSON.parse(b.special_request || "{}"); } catch (_) {}
        return {
          booking_code: b.booking_code,
          full_name: cust.full_name || "Khách",
          phone: cust.phone || "",
          cccd_masked: maskCitizenIdForAI(cust.citizen_id_masked || ""),
          pax: b.pax,
          transport: sp.transport || "Tự túc di chuyển",
          medal_engraving: sp.has_medal ? (sp.medal_engraving || "") : "Không lấy",
          status: b.status,
        };
      });
    return { schedule_id: Number(schedule_id), tour_name: tour.name || sched.label, label: sched.label, count: passengers.length, passengers };
  }

  // ── P2 #11: suggest_hdv_assignment ───────────────────────────────────────
  async suggest_hdv_assignment(ctx, { schedule_id = 8 }) {
    this._checkPerm(ctx, "suggest_hdv_assignment");
    const sched = this.store.mem.tourSchedules.find((s) => s.id === Number(schedule_id));
    if (!sched) return { error: `Không tìm thấy đợt tour #${schedule_id}.` };
    const guides = this.store.mem.users.filter((u) => u.role === "nv_hdv" && u.status === "active");
    const available = guides
      .filter((g) => !this.store.mem.tourSchedules.some(
        (s) => s.id !== sched.id && s.status !== "cancelled" && Number(s.guide_id) === Number(g.id) && s.start_date <= sched.end_date && s.end_date >= sched.start_date
      ))
      .map((g) => ({ user_id: g.id, full_name: g.full_name, level: g.level, available: true }));
    return { schedule_id: sched.id, label: sched.label, date_range: `${sched.start_date} → ${sched.end_date}`, available_guides: available };
  }

  // ── P2 #12: get_finance_summary ──────────────────────────────────────────
  async get_finance_summary(ctx, { month = null } = {}) {
    this._checkPerm(ctx, "get_finance_summary");
    const ym = month && /^\d{4}-\d{2}$/.test(month) ? month : getVietnamToday().slice(0, 7);
    let collected = 0;
    let receivables = 0;
    let pendingCount = 0;
    let pendingAmount = 0;

    if (ctx.scope === "TEAM") {
      const memIds = new Set(this.store.mem.teamMembers.filter((m) => m.team_id === (ctx.team_id || 1)).map((m) => m.user_id));
      for (const b of this.store.mem.bookings) {
        if (!memIds.has(Number(b.creator_id)) || b.status === "cancelled" || !String(b.created_at || "").startsWith(`${ym}-`)) continue;
        collected += Number(b.paid_amount || 0);
        if (b.status !== "forfeited") receivables += Math.max(0, Number(b.total_amount || 0) - Number(b.paid_amount || 0));
      }
    } else {
      for (const b of this.store.mem.bookings) {
        if (b.status === "cancelled" || !String(b.created_at || "").startsWith(`${ym}-`)) continue;
        collected += Number(b.paid_amount || 0);
        if (b.status !== "forfeited") receivables += Math.max(0, Number(b.total_amount || 0) - Number(b.paid_amount || 0));
      }
      const pend = this.store.mem.costs.filter((c) => c.status === "pending");
      pendingCount = pend.length;
      pendingAmount = pend.reduce((s, c) => s + Number(c.amount || 0), 0);
    }

    return {
      scope: ctx.scope,
      month: ym,
      collected_revenue: collected,
      receivables,
      pending_costs_count: pendingCount,
      pending_costs_amount: pendingAmount,
    };
  }
}

module.exports = {
  TourOSToolbox,
  TOOL_DECLARATIONS,
  TOOL_RISK_LEVELS,
  VALID_RISK_LEVELS,
  stripToolMetadataForGemini,
  getToolDeclarationsForContext,
  formatVnd,
  classifyWeatherRisk,
  fetchOpenMeteoForecast,
  WEATHER_ATTRIBUTION,
};
