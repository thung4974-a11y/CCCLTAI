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
const {
  maskCitizenIdForAI,
  normalizePhone,
  stripIndirectInjection,
  scrubOutputPii,
  hashCitizenId,
  isSameCitizenIdHash,
} = require("./piiGuard");
const { getVietnamToday, nextWeekendSaturday, addDaysIso, recomputeScheduleCountMemory } = require("../db/aiDataStore");
const { stripAccents } = require("../rag/tokenizerVi");
const { TelegramNotifier, ALLOWED_RECIPIENT_ALIASES, isAllowedRecipientAlias } = require("../notify/telegramNotifier");
const { notifyTourEvent } = require("../../utils/tourTelegramNotify");
const {
  formatTourCode,
  formatEmployeeCode,
  normalizeCode,
  parseTourIdentifier,
  parseEmployeeIdentifier,
  ensureEntityCodeColumns,
} = require("../../utils/entityCode.util");

function getLivePool() {
  try {
    const p = require("../../config/db");
    return p && p.isConfigured ? p : null;
  } catch (_) {
    return null;
  }
}

function formatVnd(val) {
  return `${Math.round(Number(val || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}đ`;
}

function formatVietnamDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) return String(isoDate || "");
  const [y, m, d] = String(isoDate).split("-");
  return `${d}/${m}/${y}`;
}

const VN_WEEKDAYS = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

function getVietnamWeekday(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) return "";
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return "";
  return VN_WEEKDAYS[dt.getUTCDay()] || "";
}

function formatVietnamDateWithWeekday(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) return String(isoDate || "");
  const wd = getVietnamWeekday(isoDate);
  const dm = formatVietnamDate(isoDate);
  return wd ? `${wd}, ${dm}` : dm;
}

function formatVietnamTime(isoStr) {
  try {
    const dt = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(dt.getTime())) return String(isoStr || "");
    const parts = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).formatToParts(dt);
    const get = (t) => (parts.find((p) => p.type === t) || {}).value || "";
    return `${get("hour")}:${get("minute")} ${get("day")}/${get("month")}/${get("year")} (GMT+7)`;
  } catch (_) {
    return String(isoStr || "");
  }
}

function buildWeatherAdvisory({ risk_level, temp_min_c, rain_probability_pct = 0, precipitation_mm = 0, wind_speed_max_kmh = 0, weather_code = 0 } = {}) {
  const th = config.weatherRiskThresholds;
  const tips = [];
  const tMin = Number(temp_min_c);
  const rainProb = Number(rain_probability_pct || 0);
  const rainMm = Number(precipitation_mm || 0);
  const windKmh = Number(wind_speed_max_kmh || 0);
  const wmo = Number(weather_code || 0);
  const isRainy =
    rainProb >= 45 ||
    rainMm >= 2 ||
    th.warningWmoCodes.includes(wmo) ||
    th.cautionWmoCodes.includes(wmo);

  if (!Number.isNaN(tMin) && tMin <= th.warningTempMinC) {
    tips.push("trời rét sâu — mang áo lông vũ/giữ nhiệt nhiều lớp, miếng dán giữ nhiệt, găng tay và mũ len");
  } else if (!Number.isNaN(tMin) && tMin <= th.cautionTempMinC) {
    tips.push("trời lạnh về sáng/đêm — mang áo khoác giữ ấm và lớp áo lót khô nhanh");
  }
  if (isRainy) {
    tips.push("có khả năng mưa/ẩm — chuẩn bị áo mưa bộ, bọc balo chống nước, giày gai bám tốt và tất dự phòng");
  }
  if (windKmh >= th.cautionWindKmh) {
    tips.push("gió khá mạnh — mang áo khoác chắn gió và cẩn trọng tại đoạn đỉnh/sống lưng thoáng");
  }
  if (!tips.length) {
    tips.push("điều kiện khô ráo thuận lợi — chuẩn bị giày trekking bám tốt, đủ 1,5–2 lít nước/điện giải và kem chống nắng");
  }

  let out = tips.map((s, idx) => (idx === 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s)).join("; ") + ".";
  if (risk_level === "Cảnh báo") {
    out += " CẢNH BÁO VẬN HÀNH: Cân nhắc hoãn/đổi lịch hoặc chuẩn bị phương án trú ẩn an toàn theo đánh giá thực địa của HDV trưởng.";
  }
  return out;
}

/**
 * Parse Vietnamese / English weather date intent into ISO YYYY-MM-DD and forecast_days.
 * Returns { target_date, forecast_days, date_label, is_explicit }.
 */
function parseWeatherDateRequest(message, refToday = null) {
  const today = refToday || getVietnamToday();
  const s = stripAccents(String(message || "").toLowerCase());
  const [ty, tm, td] = today.split("-").map(Number);
  const todayDow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay(); // 0=Sun..6=Sat

  // 1. Multi-day window: "3 ngay toi", "5 ngay tiep theo", "3 days"
  const multiM = s.match(/\b(\d+)\s*(?:ngay|days?)\s*(?:toi|tiep\s*theo|nua|sap\s*toi|next)\b/);
  if (multiM) {
    const reqDays = Math.max(1, Number(multiM[1]) || 1);
    const capped = Math.min(config.weatherMaxForecastDays || 7, reqDays);
    return {
      target_date: today,
      forecast_days: capped,
      requested_days: reqDays,
      date_label: `${reqDays} ngày tới`,
      is_explicit: true,
    };
  }

  // 2. Explicit ISO YYYY-MM-DD
  const isoM = s.match(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/);
  if (isoM) {
    const iso = `${isoM[1]}-${String(Number(isoM[2])).padStart(2, "0")}-${String(Number(isoM[3])).padStart(2, "0")}`;
    return { target_date: iso, forecast_days: 1, date_label: iso, is_explicit: true };
  }

  // 3. Explicit DD/MM(/YYYY) or DD-MM(-YYYY)
  const dmM = s.match(/\b(?:ngay\s+)?(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])(?:[/-](20\d{2}))?\b/);
  if (dmM) {
    const day = Number(dmM[1]);
    const month = Number(dmM[2]);
    let year = dmM[3] ? Number(dmM[3]) : ty;
    let iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!dmM[3] && iso < addDaysIso(today, -30)) {
      year = ty + 1;
      iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return { target_date: iso, forecast_days: 1, date_label: `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`, is_explicit: true };
  }

  // 4. Relative days
  if (/\b(hom nay|bua nay|today)\b/.test(s)) {
    return { target_date: today, forecast_days: 1, date_label: "hôm nay", is_explicit: true };
  }
  if (/\b(ngay mai|mai|tomorrow)\b/.test(s)) {
    return { target_date: addDaysIso(today, 1), forecast_days: 1, date_label: "ngày mai", is_explicit: true };
  }
  if (/\b(ngay kia|ngay mot)\b/.test(s)) {
    return { target_date: addDaysIso(today, 2), forecast_days: 1, date_label: "ngày kia", is_explicit: true };
  }

  // 5. Explicit weekday
  const isNextWeek = /\b(tuan sau|next week)\b/.test(s);
  if (/\b(chu nhat|cn|sunday)\b/.test(s)) {
    let ahead = todayDow === 0 ? 0 : 7 - todayDow;
    if (isNextWeek) ahead += 7;
    return { target_date: addDaysIso(today, ahead), forecast_days: 1, date_label: isNextWeek ? "Chủ nhật tuần sau" : "Chủ nhật này", is_explicit: true };
  }
  if (/\b(thu 7|thu bay|t7|saturday)\b/.test(s)) {
    const sat = nextWeekendSaturday(today);
    const dt = isNextWeek ? addDaysIso(sat, 7) : sat;
    return { target_date: dt, forecast_days: 1, date_label: isNextWeek ? "Thứ 7 tuần sau" : "Thứ 7 này", is_explicit: true };
  }
  const wdM = s.match(/\b(?:thu\s*([2-6])|t([2-6]))\b/);
  if (wdM) {
    const vnNum = Number(wdM[1] || wdM[2]); // 2=Mon(1)..6=Fri(5)
    const targetDow = vnNum - 1;
    let ahead = (targetDow - todayDow + 7) % 7;
    if (isNextWeek) ahead += 7;
    return { target_date: addDaysIso(today, ahead), forecast_days: 1, date_label: `Thứ ${vnNum}`, is_explicit: true };
  }
  if (/\b(cuoi tuan sau|next weekend)\b/.test(s)) {
    return { target_date: addDaysIso(nextWeekendSaturday(today), 7), forecast_days: 1, date_label: "cuối tuần sau", is_explicit: true };
  }
  if (/\b(cuoi tuan|weekend)\b/.test(s)) {
    return { target_date: nextWeekendSaturday(today), forecast_days: 1, date_label: "cuối tuần này", is_explicit: true };
  }

  return { target_date: null, forecast_days: 1, date_label: null, is_explicit: false };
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
      const dailySeries = daily.time.map((dt, i) => ({
        date: dt,
        temp_min_c: Number(daily.temperature_2m_min[i]),
        temp_max_c: Number(daily.temperature_2m_max[i]),
        precipitation_mm: Number(daily.precipitation_sum[i] || 0),
        rain_probability_pct: Number(daily.precipitation_probability_max[i] || 0),
        wind_speed_max_kmh: Number(daily.wind_speed_10m_max[i] || 0),
        weather_code: Number(daily.weather_code[i] || 0),
      }));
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
        daily_series: dailySeries,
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
    description: "Truy xuất tài liệu nghiệp vụ (quy chế hoa hồng, SOP, chính sách cọc 50%/hoàn hủy/voucher, quy định an toàn & đồ dùng bắt buộc, tuyến trekking, review, FAQ) có trích dẫn nguồn.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "Câu hỏi hoặc từ khóa cần tra cứu." },
        category: { type: "STRING", description: "Lọc nhóm tùy chọn: policy, commission, sop, route, review, faq, finance. Bỏ trống nếu câu hỏi liên quan cả tuyến tour lẫn quy định chung (ví dụ đồ cần mang, an toàn, hoàn hủy)." },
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
        month: { type: "STRING", description: "Tháng lọc YYYY-MM. CHỈ truyền khi người dùng nêu rõ tháng cụ thể; bỏ trống để lấy toàn bộ các đợt đang mở bán sắp tới." },
        only_open: { type: "BOOLEAN", description: "Chỉ lấy đợt còn mở bán (mặc định true)." },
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
    description: "CHỈ dùng khi người dùng yêu cầu rõ ràng việc thêm khách, nhập thông tin khách, tạo đơn hoặc mở form đặt chỗ: bóc tách 8 trường đăng ký từ tin nhắn ĐÃ CHE PII.",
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
    description: "CHỈ dùng khi người dùng yêu cầu rõ ràng việc đặt chỗ / thêm khách / mở form nhập khách: tạo bản nháp đơn 8 trường chờ xác nhận HITL (chưa ghi vào MySQL).",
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
    description: "Dự báo thời tiết theo tuyến núi trekking và ngày khởi hành (hỗ trợ 1 ngày hoặc nhiều ngày, tối đa 7 ngày).",
    parameters: {
      type: "OBJECT",
      properties: {
        location: { type: "STRING", description: "Tên tuyến núi trekking." },
        target_date: { type: "STRING", description: "Ngày YYYY-MM-DD." },
        forecast_days: { type: "INTEGER", description: "Số ngày dự báo liên tiếp (1 đến 7, mặc định 1)." },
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
  {
    name: "lookup_by_code",
    risk_level: "read",
    description: "Tra cứu nhanh Tour theo mã ID riêng (ví dụ: T001, T002) hoặc Nhân viên theo mã ID riêng (ví dụ: NV001, NV002 — chỉ dành cho nhân sự nội bộ).",
    parameters: {
      type: "OBJECT",
      properties: {
        code: {
          type: "STRING",
          description: "Mã ID cần tra cứu: mã Tour (T001, T002...) hoặc mã Nhân viên (NV001, NV002...).",
        },
      },
      required: ["code"],
    },
  },
  {
    name: "manage_tour_draft",
    risk_level: "confirm",
    description: "Chỉ dành cho Founder (chức vụ cao nhất): Tạo bản nháp HITL để Thêm tour mới (create), Sửa/đổi thông tin tour (update), hoặc Xóa tour (delete). Luôn cần Founder bấm Xác nhận mới ghi vào DB.",
    parameters: {
      type: "OBJECT",
      properties: {
        operation: {
          type: "STRING",
          description: "Thao tác: 'create' (thêm tour), 'update' (sửa/đổi tour), hoặc 'delete' (xóa tour).",
        },
        tour_code: { type: "STRING", description: "Mã tour cần sửa/xóa (ví dụ T001) hoặc mã tùy chỉnh khi tạo mới." },
        name: { type: "STRING", description: "Tên tour." },
        location: { type: "STRING", description: "Địa điểm tuyến tour." },
        type: { type: "STRING", description: "Loại tour (mặc định Trekking)." },
        base_price: { type: "NUMBER", description: "Giá tự túc (VNĐ)." },
        combo_price: { type: "NUMBER", description: "Giá combo có xe đưa đón (VNĐ)." },
        medal_price: { type: "NUMBER", description: "Phụ phí huy chương (VNĐ)." },
        max_pax: { type: "NUMBER", description: "Số lượng khách tối đa mỗi đợt." },
        status: { type: "STRING", description: "Trạng thái tour (scheduled, completed, cancelled)." },
        description: { type: "STRING", description: "Mô tả ngắn về tour." },
      },
      required: ["operation"],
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
    const all = this.resolveAllLocations(text);
    return all.length ? all[0] : null;
  }

  resolveAllLocations(text) {
    const s = stripAccents(String(text || "").toLowerCase());
    const found = [];
    const seenCoords = new Set();
    for (const loc of this.store.locationsData.locations) {
      let bestPos = -1;
      const candidates = [loc.canonical_name, ...(loc.aliases || [])];
      for (const a of candidates) {
        const needle = stripAccents(String(a || "").toLowerCase());
        if (!needle) continue;
        const pos = s.indexOf(needle);
        if (pos >= 0 && (bestPos < 0 || pos < bestPos)) {
          bestPos = pos;
        }
      }
      if (bestPos >= 0) {
        const coordKey = `${Number(loc.lat).toFixed(3)},${Number(loc.lng).toFixed(3)}`;
        if (seenCoords.has(coordKey)) continue;
        seenCoords.add(coordKey);
        found.push({ loc, pos: bestPos });
      }
    }
    found.sort((a, b) => a.pos - b.pos);
    return found.map((x) => x.loc);
  }

  resolveLocationById(locationId) {
    if (!locationId) return null;
    return this.store.locationsData.locations.find((l) => l.location_id === locationId) || null;
  }

  getSupportedLocationNames() {
    const seen = new Set();
    const out = [];
    for (const loc of this.store.locationsData.locations) {
      const coordKey = `${Number(loc.lat).toFixed(3)},${Number(loc.lng).toFixed(3)}`;
      if (seen.has(coordKey)) continue;
      seen.add(coordKey);
      out.push(loc.canonical_name);
    }
    return out;
  }

  getKbRouteProfiles() {
    return this.retriever && typeof this.retriever.getKbRouteProfiles === "function"
      ? this.retriever.getKbRouteProfiles()
      : [];
  }

  getKbRouteNonNameTerms() {
    return this.retriever && typeof this.retriever.getKbRouteNonNameTerms === "function"
      ? this.retriever.getKbRouteNonNameTerms()
      : [];
  }

  matchKbRouteDocs(text) {
    return this.retriever && typeof this.retriever.hasKbRouteMatch === "function"
      ? this.retriever.hasKbRouteMatch(text)
      : [];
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

    let mergedResults = Array.isArray(out.results) ? out.results.slice() : [];
    let hasSufficientContext = out.hasSufficientContext;
    let includedGeneralSafetyPolicy = false;

    // General safety/gear cross-policy enrichment:
    // Whenever a user asks about mandatory equipment, preparation, or safety rules (even for a specific route
    // or when category="route" was passed), ensure general safety & mandatory gear policy chunks are included.
    const qFold = stripAccents(String(query || "").toLowerCase());
    const asksGearOrSafety =
      /\b(do dung|do dac|do can mang|can mang|mang gi|chuan bi|bat buoc|trang bi|hanh ly|gear|an toan|giay\s*(?:trekking|leo\s*nui|the\s*thao|chong\s*tron)|ao mua|bao hiem|quy dinh an toan)\b/.test(qFold);
    const hasRouteOrTrekContext =
      out.hasSufficientContext ||
      Boolean(this.resolveLocation(query)) ||
      this.matchKbRouteDocs(query).length > 0 ||
      /\b(trekking|leo nui|di nui|tour|tuyen|cung|hdv|matxanh|touros)\b/.test(qFold);
    const alreadyHasSafetyDoc = mergedResults.some((c) => c.doc_id === "POL-SAFETY-GEAR");

    if (asksGearOrSafety && hasRouteOrTrekContext && !alreadyHasSafetyDoc && allowedAccessLevels.includes("public")) {
      const policyOut = await this.retriever.search("đồ dùng bắt buộc chuẩn bị trang bị quy định an toàn trekking", {
        allowedAccessLevels,
        category: "policy",
        topK: 3,
        mode,
      });
      const safetyChunks = (policyOut.results || []).filter((c) => c.doc_id === "POL-SAFETY-GEAR").slice(0, 2);
      if (safetyChunks.length > 0) {
        const seenIds = new Set(mergedResults.map((c) => c.chunk_id));
        const additions = safetyChunks.filter((c) => !seenIds.has(c.chunk_id));
        if (additions.length > 0) {
          // Reserve room within top_k so general mandatory gear policy is always visible to caller/LLM
          const maxOut = Math.max(top_k, 5);
          const keepCount = Math.max(1, maxOut - additions.length);
          mergedResults = [...mergedResults.slice(0, keepCount), ...additions];
          includedGeneralSafetyPolicy = true;
          hasSufficientContext = true;
        }
      }
    }

    return {
      allowed_access_levels: allowedAccessLevels,
      has_sufficient_context: hasSufficientContext,
      vector_source: out.vectorSource,
      fallback_mode: out.fallbackMode,
      mode,
      included_general_safety_policy: includedGeneralSafetyPolicy,
      results: mergedResults,
    };
  }

  // ── P1 #2: get_available_tours ───────────────────────────────────────────
  async get_available_tours(ctx, { location = null, month = null, only_open = true } = {}) {
    this._checkPerm(ctx, "get_available_tours");
    const locObj = location ? this.resolveLocation(location) : null;
    const today = getVietnamToday();
    const validMonth = month && /^\d{4}-\d{2}$/.test(String(month).trim()) ? String(month).trim() : null;
    const appliedFilters = {
      location: location || null,
      resolved_location: locObj ? locObj.canonical_name : null,
      month: validMonth,
      only_open: Boolean(only_open),
    };

    const filterByLocationText = (rows) => {
      if (!location || locObj) return rows;
      const needle = stripAccents(String(location).toLowerCase());
      return rows.filter((r) =>
        stripAccents(`${r.tour_name || ""} ${r.label || ""} ${r.location || ""}`.toLowerCase()).includes(needle)
      );
    };

    if (this.store.shouldUseLiveDb(ctx)) {
      const liveRows = await this.store.queryLiveSchedules({
        locationId: locObj ? locObj.location_id : null,
        month: validMonth,
        onlyOpen: only_open,
        today,
      });
      if (Array.isArray(liveRows)) {
        const filtered = filterByLocationText(liveRows);
        if (filtered.length > 0) {
          return {
            count: filtered.length,
            applied_filters: appliedFilters,
            filter_matched_empty: false,
            schedules: filtered,
            data_source: "mysql_live",
          };
        }
        // Filter matched 0 rows -> check whether open schedules exist without the month/only_open restriction
        // so the agent NEVER wrongly concludes "tuyến chưa có lịch mở bán".
        let nearestOpen = [];
        if (validMonth) {
          const broader = await this.store.queryLiveSchedules({
            locationId: locObj ? locObj.location_id : null,
            month: null,
            onlyOpen: true,
            today,
          });
          if (Array.isArray(broader)) nearestOpen = filterByLocationText(broader);
        }
        const availableMonths = Array.from(
          new Set(nearestOpen.map((r) => String(r.start_date || "").slice(0, 7)).filter(Boolean))
        );
        return {
          count: 0,
          applied_filters: appliedFilters,
          filter_matched_empty: true,
          schedules: [],
          other_open_schedules_count: nearestOpen.length,
          available_months: availableMonths,
          nearest_open_schedules: nearestOpen.slice(0, 6),
          note: nearestOpen.length > 0
            ? `Không có đợt khởi hành trong tháng ${validMonth}, nhưng tuyến vẫn có ${nearestOpen.length} đợt đang mở bán ở tháng khác (${availableMonths.join(", ")}). Xem nearest_open_schedules và KHÔNG kết luận tuyến chưa có lịch mở bán.`
            : "Không tìm thấy đợt phù hợp với bộ lọc hiện tại; không tự suy đoán giá hoặc kết luận tuyến không tồn tại nếu chỉ lọc theo thời gian/trạng thái.",
          data_source: "mysql_live",
        };
      }
    }

    const getMemRows = (filterMonth, filterOnlyOpen) => {
      let rows = this.store.mem.tourSchedules
        .filter((s) => s.status !== "cancelled")
        .map((s) => this._joinScheduleWithTour(s));
      if (filterOnlyOpen) rows = rows.filter((r) => (r.status === "scheduled" || r.status === "ongoing") && r.start_date >= today);
      if (locObj) rows = rows.filter((r) => r.location_id === locObj.location_id);
      else rows = filterByLocationText(rows);
      if (filterMonth) rows = rows.filter((r) => r.start_date.startsWith(`${filterMonth}-`));
      rows.sort((a, b) => a.start_date.localeCompare(b.start_date));
      return rows;
    };

    const rows = getMemRows(validMonth, only_open);
    if (rows.length > 0) {
      return {
        count: rows.length,
        applied_filters: appliedFilters,
        filter_matched_empty: false,
        schedules: rows,
        data_source: "demo_memory",
      };
    }

    const nearestOpen = validMonth ? getMemRows(null, true) : [];
    const availableMonths = Array.from(
      new Set(nearestOpen.map((r) => String(r.start_date || "").slice(0, 7)).filter(Boolean))
    );
    return {
      count: 0,
      applied_filters: appliedFilters,
      filter_matched_empty: true,
      schedules: [],
      other_open_schedules_count: nearestOpen.length,
      available_months: availableMonths,
      nearest_open_schedules: nearestOpen.slice(0, 6),
      note: nearestOpen.length > 0
        ? `Không có đợt khởi hành trong tháng ${validMonth}, nhưng tuyến vẫn có ${nearestOpen.length} đợt đang mở bán ở tháng khác (${availableMonths.join(", ")}). Xem nearest_open_schedules và KHÔNG kết luận tuyến chưa có lịch mở bán.`
        : "Không tìm thấy đợt phù hợp với bộ lọc hiện tại; không tự suy đoán giá hoặc kết luận tuyến không tồn tại nếu chỉ lọc theo thời gian/trạng thái.",
      data_source: "demo_memory",
    };
  }

  // ── P1 #3: check_car_slots ───────────────────────────────────────────────
  async check_car_slots(ctx, { tour_name_or_id, date_hint = null }) {
    this._checkPerm(ctx, "check_car_slots");
    const today = getVietnamToday();
    const sat = nextWeekendSaturday(today);
    const sun = addDaysIso(sat, 1);
    const locObj = this.resolveLocation(String(tour_name_or_id || ""));
    const wantWeekend = Boolean(date_hint && /(cuoi tuan|t7|thu 7|cn|chu nhat)/.test(stripAccents(String(date_hint).toLowerCase())));

    let rows = null;
    let dataSource = "demo_memory";
    if (this.store.shouldUseLiveDb(ctx)) {
      const isNumeric = /^\d+$/.test(String(tour_name_or_id || ""));
      const liveRows = await this.store.queryLiveSchedules({
        locationId: !isNumeric && locObj ? locObj.location_id : null,
        onlyOpen: true,
        today,
      });
      if (Array.isArray(liveRows)) {
        rows = liveRows;
        dataSource = "mysql_live";
      }
    }

    if (!rows) {
      rows = this.store.mem.tourSchedules
        .filter((s) => (s.status === "scheduled" || s.status === "ongoing") && s.start_date >= today)
        .map((s) => this._joinScheduleWithTour(s));
    }

    if (/^\d+$/.test(String(tour_name_or_id || ""))) {
      const id = Number(tour_name_or_id);
      rows = rows.filter((r) => r.tour_id === id || r.schedule_id === id);
    } else if (locObj) {
      rows = rows.filter((r) => r.location_id === locObj.location_id);
    } else if (tour_name_or_id && dataSource === "mysql_live") {
      const needle = stripAccents(String(tour_name_or_id).toLowerCase());
      rows = rows.filter((r) =>
        stripAccents(`${r.tour_name || ""} ${r.label || ""}`.toLowerCase()).includes(needle)
      );
    }
    rows.sort((a, b) => a.start_date.localeCompare(b.start_date));
    let weekendMatched = true;
    if (wantWeekend) {
      const wk = rows.filter((r) => r.start_date === sat || r.start_date === sun);
      if (wk.length) {
        rows = wk;
      } else {
        weekendMatched = false;
      }
    }
    return { count: rows.length, weekend_date: sat, weekend_matched: weekendMatched, schedules: rows, data_source: dataSource };
  }

  // ── P1 #4: calculate_tour_quote ──────────────────────────────────────────
  async calculate_tour_quote(ctx, { schedule_id = null, tour_name = null, pax = 1, transport = "combo", has_medal = false, voucher_code = null } = {}) {
    this._checkPerm(ctx, "calculate_tour_quote");
    const nPax = Math.max(1, Number(pax || 1));
    const isCombo = ["combo", "xe", "co xe", "combo (co xe dua don)"].includes(stripAccents(String(transport || "combo").toLowerCase()));
    const today = getVietnamToday();

    let joined = null;
    let dataSource = "demo_memory";

    if (this.store.shouldUseLiveDb(ctx)) {
      let liveRows = null;
      if (schedule_id) {
        liveRows = await this.store.queryLiveSchedules({ scheduleId: Number(schedule_id) });
      } else if (tour_name) {
        const locObj = this.resolveLocation(tour_name);
        liveRows = await this.store.queryLiveSchedules({
          locationId: locObj ? locObj.location_id : null,
          onlyOpen: true,
          today,
        });
        if (Array.isArray(liveRows) && !locObj) {
          const needle = stripAccents(String(tour_name).toLowerCase());
          liveRows = liveRows.filter((r) =>
            stripAccents(`${r.tour_name || ""} ${r.label || ""}`.toLowerCase()).includes(needle)
          );
        }
      }
      if (Array.isArray(liveRows)) {
        dataSource = "mysql_live";
        joined = liveRows[0] || null;
      }
    }

    if (!joined && dataSource !== "mysql_live") {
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
      if (sched) joined = this._joinScheduleWithTour(sched);
    }

    if (!joined) return { error: "Không tìm thấy đợt tour phù hợp để báo giá.", data_source: dataSource };
    const unitPrice = isCombo && joined.combo_price > 0 ? joined.combo_price : joined.base_price;
    const medalQty = has_medal ? nPax : 0;
    const subtotal = unitPrice * nPax + joined.medal_price * medalQty;

    let voucherDiscount = 0;
    let voucherNote = null;
    let voucherBlockedForGuest = false;
    let safeVoucherCode = voucher_code;
    if (voucher_code) {
      // Security: unauthenticated guests (/public/chat) MUST NOT probe or verify vouchers
      if (ctx && (ctx.role === "guest" || ctx.scope === "PUBLIC")) {
        voucherBlockedForGuest = true;
        safeVoucherCode = null;
        voucherNote = "Khách chưa đăng nhập không thể kiểm tra hoặc áp mã voucher trên khung chat công khai. Vui lòng liên hệ nhân viên Sale hoặc đăng nhập để áp dụng ưu đãi.";
      } else {
        let vc = null;
        let checkedLiveVoucher = false;
        if (dataSource === "mysql_live" && this.store.shouldUseLiveDb(ctx)) {
          const liveV = await this.store.queryLiveVoucherByCode(voucher_code);
          if (liveV !== null) {
            checkedLiveVoucher = true;
            vc = liveV.voucher;
          }
        }
        if (!checkedLiveVoucher) {
          vc = this.store.mem.vouchers.find((v) => v.code.toUpperCase() === String(voucher_code).trim().toUpperCase());
        }
        if (!vc) voucherNote = `Mã voucher '${voucher_code}' không tồn tại.`;
        else if (vc.status !== "active") voucherNote = `Mã voucher '${voucher_code}' đang ở trạng thái '${vc.status}', không áp dụng được.`;
        else if (vc.expiry_date && vc.expiry_date < today) voucherNote = `Mã voucher '${voucher_code}' đã hết hạn.`;
        else {
          voucherDiscount = Math.min(subtotal, Number(vc.value));
          voucherNote = `Áp dụng thành công mã ${vc.code} (-${formatVnd(voucherDiscount)}).`;
        }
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
      base_price: joined.base_price,
      combo_price: joined.combo_price,
      has_medal: Boolean(has_medal),
      medal_quantity: medalQty,
      medal_price: joined.medal_price,
      subtotal,
      voucher_code: safeVoucherCode,
      voucher_discount: voucherDiscount,
      voucher_note: voucherNote,
      voucher_blocked_for_guest: voucherBlockedForGuest,
      total_amount: totalAmount,
      deposit_50_percent: deposit50,
      remaining_after_deposit: totalAmount - deposit50,
      data_source: dataSource,
    };
  }

  // ── P1 #5: extract_booking_fields (8 fields on PII-redacted text) ────────
  async extract_booking_fields(ctx, { sanitized_message, vault_id = null, tour_schedule_hint = null }) {
    this._checkPerm(ctx, "extract_booking_fields");
    const { cleaned: cleanMsg, found: hadInjection } = stripIndirectInjection(sanitized_message);
    const msgFold = stripAccents(cleanMsg.toLowerCase());

    let fullName = null;
    // Match booking cue prefix case-insensitively, then match capitalized full name case-sensitively
    // (supporting trailing single-letter initials like "Nguyen Van A", "Trần Thị B").
    const honorific = "(?:\\s+(?:anh|chi|chị|em|ban|bạn|chu|chú|co|cô|bac|bác|khach|khách|khach\\s+hang|khách\\s+hàng)){0,2}";
    const prefixPatterns = [
      new RegExp(`(?:họ\\s*tên|ho\\s*ten|tên|ten|chốt\\s+giúp|chot\\s+giup|chốt\\s+đơn(?:\\s+cho)?|chot\\s+don(?:\\s+cho)?|lên\\s+đơn(?:\\s+cho)?|len\\s+don(?:\\s+cho)?|tạo\\s+đơn(?:\\s+cho)?|tao\\s+don(?:\\s+cho)?|đăng\\s+ký\\s+cho|dang\\s+ky\\s+cho|thêm\\s+khách|them\\s+khach|khách(?:\\s+hàng)?|khach(?:\\s+hang)?)${honorific}\\s*[:\\-]?\\s+`, "giu"),
      /(?:mình\s+là|minh\s+la|em\s+là|em\s+la|anh\s+là|anh\s+la|chị\s+là|chi\s+la)\s+/giu,
    ];
    const strictCapNameRe = /^(\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){1,4})/u;
    for (const preRe of prefixPatterns) {
      let pm;
      while ((pm = preRe.exec(cleanMsg)) !== null) {
        const tail = cleanMsg.slice(pm.index + pm[0].length);
        const nm = tail.match(strictCapNameRe);
        if (nm) {
          let cand = nm[1].trim().replace(/\s+(đi|di|cccd|sdt|sđt|sinh|email|ngay|ngày|combo|tu|tự)$/i, "").trim();
          const words = cand.split(/\s+/).filter(Boolean);
          if (words.length >= 2 && !this.resolveLocation(cand)) {
            fullName = cand;
            break;
          }
        }
      }
      if (fullName) break;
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
      // Require explicit medal keyword with word boundary so "khac" NEVER matches inside "khach"
      const mm = cleanMsg.match(
        /(?:(?:^|[\s,.;:])khắc\s*(?:huy\s*chương|hc|tên)|(?:^|[\s,.;:])huy\s*chương(?:\s*khắc)?|(?:^|[\s,.;:])khac\s+(?:huy\s*chuong|hc|ten)|\bmedal)\s*[:\-]?\s*([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9\s._-]{1,28}?)(?=[,\n;.]|\s+(?:đã|da|ck|chuyển|chuyen|email|sdt|sđt|cọc|coc|bill|đi|di|nhé|nhe|ghi\s*chú|$))/iu
      );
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
    const sm = cleanMsg.match(/\b(\d+)\s*(?:người|nguoi|ng|khách|khach|suất|suat|slots?|chỗ|cho|pax|bạn|ban)\b/i);
    if (sm) seats = Math.max(1, Math.min(20, Number(sm[1])));

    const locObj = this.resolveLocation(tour_schedule_hint || cleanMsg);
    let matchedScheduleId = null;
    let matchedScheduleLabel = null;
    if (locObj) {
      if (this.store.shouldUseLiveDb(ctx)) {
        const liveScheds = await this.store.queryLiveSchedules({
          locationId: locObj.location_id,
          onlyOpen: true,
          today: getVietnamToday(),
        });
        if (Array.isArray(liveScheds) && liveScheds[0]) {
          matchedScheduleId = liveScheds[0].schedule_id;
          matchedScheduleLabel = liveScheds[0].label;
        }
      }
      if (!matchedScheduleId) {
        const tour = this.store.mem.tours.find((t) => t.location_id === locObj.location_id);
        if (tour) {
          const srow = this.store.mem.tourSchedules
            .filter((s) => s.tour_id === tour.id && s.status === "scheduled" && s.start_date >= getVietnamToday())
            .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
          if (srow) { matchedScheduleId = srow.id; matchedScheduleLabel = srow.label; }
        }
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
    const warnings = [...(extracted_result.warnings || [])];
    if (!display.tour_schedule_id) {
      warnings.unshift("Chưa xác định tuyến/đợt tour từ câu yêu cầu (tạm gắn đợt mặc định — vui lòng kiểm tra và chọn đúng tuyến tour trước khi bấm Lưu).");
    }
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
      warnings,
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
    const isManageTour = existing.action_type === "manage_tour";
    this._checkPerm(
      ctx,
      isManageTour ? "manage_tour_draft" : isNotif ? "send_team_notification" : "create_draft_booking"
    );

    return this.store.confirmDraftAtomic(draftId, async (draft, sharedConn = null) => {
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

      if (draft.action_type === "manage_tour") {
        if (ctx.role !== "founder") {
          throw new Error("PERMISSION_DENIED: Chỉ chức vụ cao nhất (Founder) mới được xác nhận thêm/sửa/xóa Tour.");
        }
        const f = { ...(draft.fields || {}), ...(editedFields || {}) };
        const op = String(f.operation || "create").toLowerCase();
        const pool = getLivePool();
        if (this.store.shouldUseLiveDb(ctx) && pool) {
          await ensureEntityCodeColumns(pool);
          if (op === "create") {
            const name = String(f.name || "").trim();
            const location = String(f.location || name).trim();
            if (!name) throw new Error("VALIDATION_ERROR: Tên tour là bắt buộc.");
            const [ins] = await pool.query(
              `INSERT INTO tours (name, type, location, description, base_price, combo_price, medal_price, max_pax, created_by, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
              [
                name,
                f.type || "Trekking",
                location,
                f.description || null,
                Number(f.base_price) || 2500000,
                Number(f.combo_price) || 0,
                Number(f.medal_price) || 0,
                Number(f.max_pax) || 20,
                ctx.user_id || 1,
              ]
            );
            const newId = ins.insertId;
            const code = f.tour_code ? normalizeCode(f.tour_code) : formatTourCode(newId);
            try {
              await pool.query("UPDATE tours SET code = ? WHERE id = ?", [code, newId]);
            } catch (_) {}
            await this.store.writeAuditLog({
              userId: ctx.user_id || null,
              action: "CREATE_TOUR_AI_HITL",
              targetEntity: "tours",
              targetId: newId,
              newValues: { code, name, location, base_price: Number(f.base_price) || 2500000 },
              ipAddress,
            });
            const telegramNotification = await notifyTourEvent({
              action: "created",
              tourCode: code,
              tourName: name,
              location,
              basePrice: Number(f.base_price) || 2500000,
              comboPrice: Number(f.combo_price) || 0,
              actorName: ctx.full_name || "Founder",
              actorRole: ctx.role || "founder",
              userId: ctx.user_id || 1,
            });
            return {
              success: true,
              action_type: "manage_tour",
              operation: "create",
              tour_id: newId,
              tour_code: code,
              tour_name: name,
              telegram_notification: telegramNotification,
              message: `Đã tạo tour mới "${name}" (Mã: ${code}) thành công!`,
            };
          }
          if (op === "update") {
            const parsed = parseTourIdentifier(f.tour_code || f.tour_id);
            const [[existingTour]] = await pool.query(
              `SELECT id, code, name FROM tours WHERE id = ? OR UPPER(COALESCE(code, '')) = ? LIMIT 1`,
              [parsed.numericId || -1, parsed.code || ""]
            );
            if (!existingTour) throw new Error(`NOT_FOUND: Không tìm thấy tour "${f.tour_code || f.tour_id}".`);
            await pool.query(
              `UPDATE tours
               SET name = COALESCE(?, name),
                   location = COALESCE(?, location),
                   type = COALESCE(?, type),
                   description = COALESCE(?, description),
                   base_price = COALESCE(?, base_price),
                   combo_price = COALESCE(?, combo_price),
                   medal_price = COALESCE(?, medal_price),
                   max_pax = COALESCE(?, max_pax),
                   status = COALESCE(?, status)
               WHERE id = ?`,
              [
                f.name || null,
                f.location || null,
                f.type || null,
                f.description || null,
                f.base_price !== undefined && f.base_price !== "" ? Number(f.base_price) : null,
                f.combo_price !== undefined && f.combo_price !== "" ? Number(f.combo_price) : null,
                f.medal_price !== undefined && f.medal_price !== "" ? Number(f.medal_price) : null,
                f.max_pax !== undefined && f.max_pax !== "" ? Number(f.max_pax) : null,
                f.status || null,
                existingTour.id,
              ]
            );
            const code = existingTour.code || formatTourCode(existingTour.id);
            await this.store.writeAuditLog({
              userId: ctx.user_id || null,
              action: "UPDATE_TOUR_AI_HITL",
              targetEntity: "tours",
              targetId: existingTour.id,
              newValues: f,
              ipAddress,
            });
            return {
              success: true,
              action_type: "manage_tour",
              operation: "update",
              tour_id: existingTour.id,
              tour_code: code,
              tour_name: f.name || existingTour.name,
              message: `Đã cập nhật tour ${f.name || existingTour.name} (Mã: ${code}) thành công!`,
            };
          }
          if (op === "delete") {
            const parsed = parseTourIdentifier(f.tour_code || f.tour_id);
            const [[existingTour]] = await pool.query(
              `SELECT id, code, name FROM tours WHERE id = ? OR UPPER(COALESCE(code, '')) = ? LIMIT 1`,
              [parsed.numericId || -1, parsed.code || ""]
            );
            if (!existingTour) throw new Error(`NOT_FOUND: Không tìm thấy tour "${f.tour_code || f.tour_id}".`);
            const code = existingTour.code || formatTourCode(existingTour.id);
            const [[bCnt]] = await pool.query(
              `SELECT COUNT(*) as cnt FROM bookings b JOIN tour_schedules ts ON b.tour_schedule_id = ts.id WHERE ts.tour_id = ? AND b.status != 'cancelled'`,
              [existingTour.id]
            );
            let softDeleted = false;
            if (Number(bCnt?.cnt || 0) > 0) {
              softDeleted = true;
              await pool.query("UPDATE tours SET status = 'cancelled' WHERE id = ?", [existingTour.id]);
              await pool.query("UPDATE tour_schedules SET status = 'cancelled' WHERE tour_id = ?", [existingTour.id]);
            } else {
              await pool.query("DELETE FROM tour_schedules WHERE tour_id = ?", [existingTour.id]);
              await pool.query("DELETE FROM tours WHERE id = ?", [existingTour.id]);
            }
            await this.store.writeAuditLog({
              userId: ctx.user_id || null,
              action: "DELETE_TOUR_AI_HITL",
              targetEntity: "tours",
              targetId: existingTour.id,
              newValues: { code, soft_deleted: softDeleted },
              ipAddress,
            });
            const telegramNotification = await notifyTourEvent({
              action: "deleted",
              tourCode: code,
              tourName: existingTour.name,
              softDeleted,
              actorName: ctx.full_name || "Founder",
              actorRole: ctx.role || "founder",
              userId: ctx.user_id || 1,
            });
            return {
              success: true,
              action_type: "manage_tour",
              operation: "delete",
              tour_id: existingTour.id,
              tour_code: code,
              tour_name: existingTour.name,
              soft_deleted: softDeleted,
              telegram_notification: telegramNotification,
              message: softDeleted
                ? `Tour ${existingTour.name} (${code}) đã có đơn đặt chỗ nên đã chuyển sang trạng thái đã hủy/lưu trữ.`
                : `Đã xóa tour ${existingTour.name} (${code}) thành công!`,
            };
          }
          throw new Error(`VALIDATION_ERROR: Thao tác tour không hợp lệ (${op}).`);
        }

        // Demo memory fallback
        return {
          success: true,
          action_type: "manage_tour",
          operation: op,
          tour_code: f.tour_code || "T999",
          tour_name: f.name || "Tour Demo",
          message: `[Demo] Đã thực thi thao tác ${op} tour ${f.name || f.tour_code || ""} thành công!`,
        };
      }

      const { merged, ignoredFields } = this._validateAndMergeBookingArgs(draft.fields, editedFields);
      const vaultMap = this.vault.load(draft.vault_id);
      let rawCccd = String(merged.citizen_id || "");
      if (vaultMap[rawCccd]) rawCccd = vaultMap[rawCccd];
      if (rawCccd.includes("*") && vaultMap[draft.fields.citizen_id]) rawCccd = vaultMap[draft.fields.citizen_id];

      const schedId = Number(merged.tour_schedule_id || draft.tour_schedule_id || 1);
      const transport = merged.transport;
      const seats = merged.seats;
      const hasMedal = Boolean(merged.has_medal || (merged.medal_engraving && merged.medal_engraving !== "KHÔNG LẤY"));
      const medalQty = hasMedal ? seats : 0;
      const bookingCode = `BK-AI-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const depositProof = merged.deposit_proof || null;
      const status = depositProof && String(depositProof).startsWith("/uploads/bills/") ? "deposited" : "unpaid";

      // Live MySQL commit path — executes inside the SAME single transaction (`sharedConn`) with FOR UPDATE lock
      if (this.store.shouldUseLiveDb(ctx)) {
        const liveInsert = await this.store.insertConfirmedBookingLive({
          ctx,
          merged: { ...merged, phone: normalizePhone(merged.phone || "0900000000") },
          rawCccd,
          schedId,
          bookingCode,
          transport,
          seats,
          hasMedal,
          medalQty,
          depositProof,
          status,
          conn: sharedConn,
        });
        if (liveInsert) {
          await this.store.writeAuditLog({
            userId: ctx.user_id || null,
            action: "CREATE_BOOKING_AI_HITL",
            targetEntity: "bookings",
            targetId: liveInsert.booking_id,
            newValues: {
              booking_code: bookingCode,
              draft_id: draftId,
              tour_schedule_id: schedId,
              seats,
              transport,
              citizen_id_masked: liveInsert.cccd_masked,
              total_amount: liveInsert.total_amount,
              ignored_fields: ignoredFields,
              data_source: "mysql_live",
            },
            ipAddress,
          });
          this.vault.delete(draft.vault_id);
          return {
            success: true,
            draft_id: draftId,
            booking_id: liveInsert.booking_id,
            booking_code: bookingCode,
            tour_schedule_id: schedId,
            seats,
            transport,
            status,
            total_amount: liveInsert.total_amount,
            deposit_50_percent: liveInsert.deposit_amount,
            citizen_id_masked: liveInsert.cccd_masked,
            ignored_fields: ignoredFields,
            audit_logged: true,
            idempotent_replay: false,
            data_source: "mysql_live",
            single_transaction: liveInsert.single_transaction,
          };
        }
      }

      // RAM fallback path — serialized per tour_schedule_id to prevent last-seat race conditions
      return this.store.withScheduleLock(schedId, async () => {
        const sched = this.store.mem.tourSchedules.find((s) => s.id === schedId);
        if (!sched) throw new Error(`NOT_FOUND: Đợt tour #${schedId} không tồn tại.`);
        if (sched.status === "cancelled" || sched.status === "completed") {
          throw new Error(`INVALID_STATE: Đợt tour #${schedId} đã ${sched.status === "cancelled" ? "bị hủy" : "hoàn thành"}, không thể nhận thêm khách.`);
        }

        recomputeScheduleCountMemory(this.store.mem, schedId);
        const isCombo = transport === "Combo (Có xe đưa đón)";
        const normPhone = normalizePhone(merged.phone || "0900000000");
        const cccdMasked = rawCccd ? maskCitizenIdForAI(rawCccd) : null;
        const newCccdHash = hashCitizenId(rawCccd);
        const normName = stripAccents(String(merged.full_name || "").toLowerCase()).replace(/\s+/g, " ").trim();

        // Duplicate customer check on same tour_schedule_id:
        // Match ONLY when (normalized phone + normalized full_name) OR full CCCD hash matches.
        // NEVER matches by last 4 digits, and ALLOWS two different people sharing 1 phone number.
        for (const b of this.store.mem.bookings) {
          if (Number(b.tour_schedule_id) !== Number(schedId)) continue;
          if (b.status === "cancelled" || b.status === "forfeited") continue;
          const existingCust = this.store.mem.customers.find((c) => c.id === b.customer_id);
          if (!existingCust) continue;
          const existingPhone = normalizePhone(existingCust.phone || "");
          const existingName = stripAccents(String(existingCust.full_name || "").toLowerCase()).replace(/\s+/g, " ").trim();
          const samePhoneAndName = Boolean(
            normPhone &&
            normPhone !== "0900000000" &&
            existingPhone &&
            existingPhone === normPhone &&
            normName &&
            existingName &&
            existingName === normName
          );
          const sameFullCccdHash = Boolean(
            newCccdHash &&
            existingCust.citizen_id_hash &&
            isSameCitizenIdHash(existingCust.citizen_id_hash, newCccdHash)
          );
          if (samePhoneAndName || sameFullCccdHash) {
            throw new Error(`DUPLICATE_BOOKING: Khách hàng '${merged.full_name}' đã có đơn đặt chỗ đang hoạt động trên đợt tour #${schedId}.`);
          }
        }

        // Capacity checks: max_pax AND car_slots
        const maxPax = Number(sched.max_pax || 20);
        const carSlots = Number(sched.car_slots || 16);
        const currentTotalPax = Number(sched.booked_pax || 0);
        const currentCarPax = Number(sched.booked_car_pax || 0);
        if (currentTotalPax + seats > maxPax) {
          throw new Error(
            `CAPACITY_EXCEEDED: Đợt tour #${schedId} chỉ còn ${Math.max(0, maxPax - currentTotalPax)}/${maxPax} chỗ đoàn (yêu cầu ${seats} khách).`
          );
        }
        if (isCombo && currentCarPax + seats > carSlots) {
          throw new Error(
            `CAPACITY_EXCEEDED: Đợt tour #${schedId} chỉ còn ${Math.max(0, carSlots - currentCarPax)}/${carSlots} chỗ xe ô tô (yêu cầu ${seats} ghế xe).`
          );
        }

        const unitPrice = isCombo ? sched.combo_price : sched.base_price;
        const totalAmount = unitPrice * seats + sched.medal_price * medalQty;
        const depositAmount = Math.round(totalAmount * 0.5);

        const newCustId = this.store.mem.customers.length + 1;
        this.store.mem.customers.push({
          id: newCustId,
          full_name: merged.full_name,
          phone: normPhone,
          email: merged.email || null,
          citizen_id_masked: cccdMasked,
          citizen_id_hash: newCccdHash,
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
      if (this.store.shouldUseLiveDb(ctx)) {
        uid = Number(target_user_id); // Verified inside queryLiveCommissionData
      } else {
        const inTeam = this.store.mem.teamMembers.some((m) => m.team_id === (ctx.team_id || 1) && m.user_id === Number(target_user_id));
        uid = inTeam ? Number(target_user_id) : (ctx.user_id || 3);
      }
    } else if (ctx.scope === "GLOBAL" && target_user_id) {
      uid = Number(target_user_id);
    }

    let u = null;
    let rankCode = "s1";
    let personalRevenue = 0;
    let bookingCount = 0;
    let teamRev = 0;
    let subS1 = 0;
    let subS3 = 0;
    let subS45 = 0;
    let dataSource = "demo_memory";

    if (this.store.shouldUseLiveDb(ctx)) {
      const liveComm = await this.store.queryLiveCommissionData(uid, ym, ctx);
      if (liveComm && liveComm.user) {
        u = liveComm.user;
        uid = Number(u.id);
        rankCode = liveComm.rankCode;
        personalRevenue = liveComm.personalRevenue;
        bookingCount = liveComm.bookingCount;
        teamRev = liveComm.teamRev;
        subS1 = liveComm.subCounts.s1;
        subS3 = liveComm.subCounts.s3;
        subS45 = liveComm.subCounts.s45;
        dataSource = "mysql_live";
      }
    }

    if (!u) {
      u = this.store.mem.users.find((x) => x.id === Number(uid));
      if (!u) return { error: "Không tìm thấy thông tin nhân sự." };
      rankCode = u.rank_code || "s1";
      const myBookings = this.store.mem.bookings.filter(
        (b) => Number(b.creator_id) === Number(uid) && b.status !== "cancelled" && String(b.created_at || "").startsWith(`${ym}-`)
      );
      personalRevenue = myBookings.reduce((s, b) => s + Number(b.paid_amount || 0), 0);
      bookingCount = myBookings.length;

      const subs = this.store.mem.users.filter((x) => Number(x.mentor_id) === Number(uid) && x.status === "active");
      subS1 = subs.filter((x) => x.rank_code === "s1").length;
      subS3 = subs.filter((x) => x.rank_code === "s3").length;
      subS45 = subs.filter((x) => x.rank_code === "s4" || x.rank_code === "s5").length;

      const curRankTmp = this.rankMap[rankCode] || this.store.commissionRanks[0];
      if (curRankTmp.team_rate > 0) {
        const ledTeam = this.store.mem.teams.find((t) => Number(t.leader_id) === Number(uid));
        if (ledTeam) {
          const memIds = new Set(this.store.mem.teamMembers.filter((m) => m.team_id === ledTeam.id && m.user_id !== uid).map((m) => m.user_id));
          teamRev = this.store.mem.bookings
            .filter((b) => memIds.has(Number(b.creator_id)) && b.status !== "cancelled" && String(b.created_at || "").startsWith(`${ym}-`))
            .reduce((s, b) => s + Number(b.paid_amount || 0), 0);
        }
      }
    }

    const curRank = this.rankMap[rankCode] || this.store.commissionRanks[0];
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
      booking_count: bookingCount,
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
      data_source: dataSource,
    };
  }

  clearWeatherCache() {
    this._weatherCache.clear();
  }

  // ── P1 #8: get_weather_forecast (A1: Open-Meteo live, NO fabricated fallback, NO silent Hàm Lợn fallback) ──
  async get_weather_forecast(ctx, { location, target_date = null, forecast_days = 1 }) {
    this._checkPerm(ctx, "get_weather_forecast");
    const loc = location ? this.resolveLocation(location) : null;
    if (!loc) {
      const supported = this.getSupportedLocationNames();
      return {
        available: false,
        status: "unsupported_location",
        requested_location: location || null,
        supported_locations: supported,
        message: location
          ? `Hiện TourOS chưa hỗ trợ dự báo thời tiết cho "${location}". Hệ thống chỉ hỗ trợ dự báo thời tiết cho 5 tuyến trekking: ${supported.join(", ")}.`
          : `Bạn muốn xem thời tiết tuyến trekking nào? Hiện TourOS hỗ trợ 5 tuyến: ${supported.join(", ")}.`,
      };
    }
    const dtStr = target_date || nextWeekendSaturday(getVietnamToday());
    const daysCount = Math.min(config.weatherMaxForecastDays || 7, Math.max(1, Number(forecast_days || 1)));
    const ckey = `${Number(loc.lat).toFixed(4)},${Number(loc.lng).toFixed(4)}:${dtStr}:d${daysCount}`;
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

    let multiDay = null;
    if (daysCount > 1 && Array.isArray(live.daily_series) && live.daily_series.length > 0) {
      const startIdx = Math.max(0, live.daily_series.findIndex((d) => d.date >= dtStr));
      multiDay = live.daily_series.slice(startIdx, startIdx + daysCount).map((d) => {
        const dr = classifyWeatherRisk(d);
        return {
          ...d,
          weather_summary: WMO_WEATHER_LABELS[d.weather_code] || `Mã WMO ${d.weather_code}`,
          risk_level: dr.risk_level,
          risk_reasons: dr.risk_reasons,
        };
      });
    }

    let advisory = buildWeatherAdvisory({
      risk_level: risk.risk_level,
      temp_min_c: live.temp_min_c,
      rain_probability_pct: live.rain_probability_pct,
      precipitation_mm: live.precipitation_mm,
      wind_speed_max_kmh: live.wind_speed_max_kmh,
      weather_code: live.weather_code,
    });
    if (!live.date_matched_exact && daysCount === 1) {
      advisory += ` (Lưu ý: Ngày ${formatVietnamDate(dtStr)} nằm ngoài cửa sổ dự báo 7 ngày; hiển thị ngày gần nhất ${formatVietnamDate(live.date)}.)`;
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
      multi_day: multiDay,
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
    const dest = destination ? this.resolveLocation(destination) : null;
    if (!dest) {
      const supported = this.getSupportedLocationNames();
      return {
        available: false,
        status: "unsupported_location",
        requested_location: destination || null,
        supported_locations: supported,
        message: destination
          ? `Hiện TourOS chưa có tuyến trekking "${destination}". Hệ thống chỉ hỗ trợ tra lộ trình tới 5 tuyến: ${supported.join(", ")}.`
          : `Bạn muốn xem lộ trình đi tới tuyến trekking nào? Hiện TourOS có 5 tuyến: ${supported.join(", ")}.`,
      };
    }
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
    if (this.store.shouldUseLiveDb(ctx)) {
      const liveMf = await this.store.queryLiveTourManifestMasked(schedule_id, ctx);
      if (liveMf) return liveMf;
    }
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
    return { schedule_id: Number(schedule_id), tour_name: tour.name || sched.label, label: sched.label, count: passengers.length, passengers, data_source: "demo_memory" };
  }

  // ── P2 #11: suggest_hdv_assignment ───────────────────────────────────────
  async suggest_hdv_assignment(ctx, { schedule_id = 8 }) {
    this._checkPerm(ctx, "suggest_hdv_assignment");
    if (this.store.shouldUseLiveDb(ctx)) {
      const liveSug = await this.store.queryLiveAvailableGuides(schedule_id);
      if (liveSug) return liveSug;
    }
    const sched = this.store.mem.tourSchedules.find((s) => s.id === Number(schedule_id));
    if (!sched) return { error: `Không tìm thấy đợt tour #${schedule_id}.` };
    const guides = this.store.mem.users.filter((u) => u.role === "nv_hdv" && u.status === "active");
    const available = guides
      .filter((g) => !this.store.mem.tourSchedules.some(
        (s) => s.id !== sched.id && s.status !== "cancelled" && Number(s.guide_id) === Number(g.id) && s.start_date <= sched.end_date && s.end_date >= sched.start_date
      ))
      .map((g) => ({ user_id: g.id, full_name: g.full_name, level: g.level, available: true }));
    return { schedule_id: sched.id, label: sched.label, date_range: `${sched.start_date} → ${sched.end_date}`, available_guides: available, data_source: "demo_memory" };
  }

  // ── P2 #12: get_finance_summary ──────────────────────────────────────────
  async get_finance_summary(ctx, { month = null } = {}) {
    this._checkPerm(ctx, "get_finance_summary");
    const ym = month && /^\d{4}-\d{2}$/.test(month) ? month : getVietnamToday().slice(0, 7);
    if (this.store.shouldUseLiveDb(ctx)) {
      const liveFin = await this.store.queryLiveFinanceSummary(ctx, ym);
      if (liveFin) return liveFin;
    }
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
      data_source: "demo_memory",
    };
  }

  // ── P3 #14: lookup_by_code (Tra cứu nhanh Tour T001 / Nhân viên NV001) ───
  async lookup_by_code(ctx, { code }) {
    this._checkPerm(ctx, "lookup_by_code");
    const raw = normalizeCode(code);
    if (!raw) return { found: false, message: "Vui lòng cung cấp mã Tour (ví dụ T001) hoặc mã Nhân viên (ví dụ NV001)." };

    const isEmployeeCode = /^NV\d+$/i.test(raw);
    if (isEmployeeCode) {
      if (ctx.role === "guest") {
        throw new Error("PERMISSION_DENIED: Khách vãng lai không có quyền tra cứu mã nhân viên nội bộ.");
      }
      const parsedEmp = parseEmployeeIdentifier(raw);
      const pool = getLivePool();
      if (this.store.shouldUseLiveDb(ctx) && pool) {
        await ensureEntityCodeColumns(pool);
        const [[emp]] = await pool.query(
          `SELECT id, employee_code, full_name, email, phone, role, level, department, status
           FROM users WHERE id = ? OR UPPER(COALESCE(employee_code, '')) = ? LIMIT 1`,
          [parsedEmp.numericId || -1, parsedEmp.code || ""]
        );
        if (!emp) return { found: false, entity: "employee", code: raw, message: `Không tìm thấy nhân viên với mã ${raw}.` };
        return {
          found: true,
          entity: "employee",
          employee: {
            id: emp.id,
            employee_code: emp.employee_code || formatEmployeeCode(emp.id),
            full_name: emp.full_name,
            role: emp.role,
            level: emp.level,
            department: emp.department,
            status: emp.status,
            phone: emp.phone,
            email: emp.email,
          },
          data_source: "live_mysql",
        };
      }
      const emp = this.store.mem.users.find(
        (u) => Number(u.id) === Number(parsedEmp.numericId) || formatEmployeeCode(u.id) === raw
      );
      if (!emp) return { found: false, entity: "employee", code: raw, message: `Không tìm thấy nhân viên với mã ${raw}.` };
      return {
        found: true,
        entity: "employee",
        employee: {
          id: emp.id,
          employee_code: formatEmployeeCode(emp.id),
          full_name: emp.full_name,
          role: emp.role,
          level: emp.level,
          department: emp.department,
          status: emp.status,
        },
        data_source: "demo_memory",
      };
    }

    // Tour lookup by T001 or numeric ID
    const parsedTour = parseTourIdentifier(raw);
    const pool = getLivePool();
    if (this.store.shouldUseLiveDb(ctx) && pool) {
      await ensureEntityCodeColumns(pool);
      const [[tour]] = await pool.query(
        `SELECT id, code, name, type, location, description, status, base_price, combo_price, medal_price, max_pax
         FROM tours WHERE id = ? OR UPPER(COALESCE(code, '')) = ? LIMIT 1`,
        [parsedTour.numericId || -1, parsedTour.code || ""]
      );
      if (!tour) return { found: false, entity: "tour", code: raw, message: `Không tìm thấy tour với mã ${raw}.` };
      const [schedules] = await pool.query(
        `SELECT id, label, DATE_FORMAT(start_date, '%Y-%m-%d') as start_date, DATE_FORMAT(end_date, '%Y-%m-%d') as end_date,
                max_pax, booked_pax, car_slots, booked_car_pax, base_price, combo_price, status
         FROM tour_schedules WHERE tour_id = ? AND status != 'cancelled' ORDER BY start_date ASC LIMIT 5`,
        [tour.id]
      );
      return {
        found: true,
        entity: "tour",
        tour: {
          id: tour.id,
          code: tour.code || formatTourCode(tour.id),
          name: tour.name,
          type: tour.type,
          location: tour.location,
          status: tour.status,
          base_price: Number(tour.base_price) || 0,
          combo_price: Number(tour.combo_price) || 0,
          medal_price: Number(tour.medal_price) || 0,
          max_pax: Number(tour.max_pax) || 20,
          schedules,
        },
        data_source: "live_mysql",
      };
    }

    const tour = this.store.mem.tours.find(
      (t) => Number(t.id) === Number(parsedTour.numericId) || formatTourCode(t.id) === raw
    );
    if (!tour) return { found: false, entity: "tour", code: raw, message: `Không tìm thấy tour với mã ${raw}.` };
    return {
      found: true,
      entity: "tour",
      tour: {
        id: tour.id,
        code: formatTourCode(tour.id),
        name: tour.name,
        location: tour.location,
        status: tour.status,
        base_price: Number(tour.base_price) || 0,
        combo_price: Number(tour.combo_price) || 0,
      },
      data_source: "demo_memory",
    };
  }

  // ── P3 #15: manage_tour_draft (Founder-only HITL Create / Update / Delete Tour) ──
  async manage_tour_draft(ctx, args = {}) {
    this._checkPerm(ctx, "manage_tour_draft");
    if (ctx.role !== "founder") {
      throw new Error("PERMISSION_DENIED: Chỉ chức vụ cao nhất (Founder) mới được phép thêm, sửa hoặc xóa Tour.");
    }
    const operation = String(args.operation || "").trim().toLowerCase();
    if (!["create", "update", "delete"].includes(operation)) {
      return { error: "Thao tác không hợp lệ. Chỉ hỗ trợ 'create' (thêm), 'update' (sửa/đổi) hoặc 'delete' (xóa)." };
    }

    const fields = {
      operation,
      tour_code: args.tour_code ? normalizeCode(args.tour_code) : "",
      name: args.name ? String(args.name).trim() : "",
      location: args.location ? String(args.location).trim() : "",
      type: args.type || "Trekking",
      base_price: args.base_price !== undefined ? Number(args.base_price) : undefined,
      combo_price: args.combo_price !== undefined ? Number(args.combo_price) : undefined,
      medal_price: args.medal_price !== undefined ? Number(args.medal_price) : undefined,
      max_pax: args.max_pax !== undefined ? Number(args.max_pax) : undefined,
      status: args.status || undefined,
      description: args.description || undefined,
    };

    let existingTour = null;
    const pool = getLivePool();
    if ((operation === "update" || operation === "delete") && this.store.shouldUseLiveDb(ctx) && pool) {
      await ensureEntityCodeColumns(pool);
      const parsed = parseTourIdentifier(fields.tour_code);
      const [rows] = await pool.query(
        `SELECT id, code, name, location, base_price, combo_price, max_pax, status
         FROM tours
         WHERE id = ? OR UPPER(COALESCE(code, '')) = ? OR LOWER(name) LIKE ?
         LIMIT 1`,
        [parsed.numericId || -1, parsed.code || "", fields.name ? `%${fields.name.toLowerCase()}%` : "__none__"]
      );
      existingTour = rows[0] || null;
      if (!existingTour) {
        return { error: `Không tìm thấy tour "${fields.tour_code || fields.name}" để thực hiện thao tác ${operation}.` };
      }
      fields.tour_id = existingTour.id;
      fields.tour_code = existingTour.code || formatTourCode(existingTour.id);
      if (!fields.name) fields.name = existingTour.name;
      if (!fields.location) fields.location = existingTour.location;
    }

    const draftId = `draft_tour_${crypto.randomBytes(5).toString("hex")}`;
    const expiresAt = Date.now() + (config.hitlDraftTtlMinutes || 10) * 60 * 1000;
    const opLabel = operation === "create" ? "THÊM TOUR MỚI" : operation === "update" ? "CẬP NHẬT TOUR" : "XÓA TOUR";
    const summary = `${opLabel}: ${fields.name || fields.tour_code || "(Chưa có tên)"}${fields.tour_code ? ` [${fields.tour_code}]` : ""}`;

    const draftPayload = {
      draft_id: draftId,
      action_type: "manage_tour",
      status: "pending",
      created_by: ctx.user_id || 1,
      created_by_role: ctx.role,
      expires_at: expiresAt,
      fields,
      existing_tour: existingTour,
      summary,
      hitl_required: true,
    };

    await this.store.saveDraft(draftPayload);
    return {
      draft_id: draftId,
      action_type: "manage_tour",
      operation,
      summary,
      fields,
      hitl_draft: draftPayload,
      message: `Đã tạo bản nháp [${summary}]. Vui lòng kiểm tra và bấm "Xác nhận" trên thẻ bên dưới để áp dụng ngay.`,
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
  formatVietnamDate,
  getVietnamWeekday,
  formatVietnamDateWithWeekday,
  formatVietnamTime,
  buildWeatherAdvisory,
  parseWeatherDateRequest,
  classifyWeatherRisk,
  fetchOpenMeteoForecast,
  WEATHER_ATTRIBUTION,
};
