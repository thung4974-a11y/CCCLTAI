"use strict";

/**
 * A1 Test Suite: Real Weather (Open-Meteo), Operational Risk Classification,
 * 30-min Tool Cache, No Fabricated Fallback, Semantic Cache Weather Bypass,
 * and optional Live Smoke Test (auto-skips if offline).
 *
 * Run: node backend/tests/ai_a1_weather.test.js
 */

const assert = require("assert");
const https = require("https");
const { EventEmitter } = require("events");
const config = require("../src/ai/config");
const { AIDataStore, getVietnamToday, addDaysIso } = require("../src/ai/db/aiDataStore");
const { HybridRetriever } = require("../src/ai/rag/retriever");
const { PIIVault } = require("../src/ai/agent/piiGuard");
const { resolveUserContext } = require("../src/ai/agent/rbac");
const { TourOSToolbox, classifyWeatherRisk, WEATHER_ATTRIBUTION } = require("../src/ai/agent/tools");
const { SemanticCache, isCacheable } = require("../src/ai/cache/semanticCache");
const { MetricsLogger } = require("../src/ai/cache/metrics");
const { AgentOrchestrator } = require("../src/ai/agent/orchestrator");

function makeMockHttpsGet(handler) {
  let callCount = 0;
  const stub = (url, opts, cb) => {
    callCount += 1;
    const req = new EventEmitter();
    req.destroy = () => { req.destroyed = true; };
    process.nextTick(() => {
      handler(callCount, url, opts, req, cb);
    });
    return req;
  };
  return { stub, getCalls: () => callCount };
}

function respond(cb, statusCode, bodyStr) {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  cb(res);
  if (bodyStr !== undefined) res.emit("data", Buffer.from(bodyStr, "utf8"));
  res.emit("end");
}

async function main() {
  console.log("==================================================================");
  console.log("   TOUR OS AI - A1 WEATHER (OPEN-METEO) & RISK TEST SUITE         ");
  console.log("==================================================================");

  const store = new AIDataStore();
  const retriever = new HybridRetriever(config.kbDir);
  const vault = new PIIVault();
  const toolbox = new TourOSToolbox(store, retriever, vault);
  const cache = new SemanticCache();
  const metrics = new MetricsLogger(store);
  const orchestrator = new AgentOrchestrator(toolbox, cache, vault, metrics);
  const guest = resolveUserContext({ role: "guest" });
  const targetDate = addDaysIso(getVietnamToday(), 2);

  // 1. Unit tests for classifyWeatherRisk (team convention thresholds)
  {
    const rOk = classifyWeatherRisk({ precipitation_mm: 0.2, rain_probability_pct: 15, wind_speed_max_kmh: 12, temp_min_c: 18, weather_code: 1 });
    assert.strictEqual(rOk.risk_level, "Thuận lợi");

    const rCaution = classifyWeatherRisk({ precipitation_mm: 10, rain_probability_pct: 55, wind_speed_max_kmh: 28, temp_min_c: 9, weather_code: 61 });
    assert.strictEqual(rCaution.risk_level, "Cần lưu ý");
    assert.ok(rCaution.risk_reasons.length >= 2);

    const rWarn = classifyWeatherRisk({ precipitation_mm: 35, rain_probability_pct: 90, wind_speed_max_kmh: 45, temp_min_c: 3, weather_code: 95 });
    assert.strictEqual(rWarn.risk_level, "Cảnh báo");
    assert.ok(rWarn.risk_reasons.some((x) => x.includes("WMO 95")));

    assert.ok(rWarn.thresholds_note.includes("quy ước"));
    console.log("  ✓ PASS [1/7]: Phân loại rủi ro 3 mức (Thuận lợi / Cần lưu ý / Cảnh báo) đúng ngưỡng quy ước");
  }

  const origGet = https.get;
  try {
    // 2. Mock 200 OK + 30-min cache hit
    {
      toolbox.clearWeatherCache();
      const payload = JSON.stringify({
        daily: {
          time: [targetDate],
          weather_code: [1],
          temperature_2m_min: [15],
          temperature_2m_max: [24],
          precipitation_sum: [0.0],
          precipitation_probability_max: [10],
          wind_speed_10m_max: [12],
        },
      });
      const mock = makeMockHttpsGet((_n, _url, _opts, _req, cb) => respond(cb, 200, payload));
      https.get = mock.stub;

      const w1 = await toolbox.get_weather_forecast(guest, { location: "Hàm Lợn", target_date: targetDate });
      assert.strictEqual(w1.available, true);
      assert.strictEqual(w1.status, "ok");
      assert.strictEqual(w1.temp_min_c, 15);
      assert.strictEqual(w1.temp_max_c, 24);
      assert.strictEqual(w1.risk_level, "Thuận lợi");
      assert.strictEqual(w1.attribution, WEATHER_ATTRIBUTION);
      assert.ok(w1.fetched_at && w1.from_cache === false);
      assert.strictEqual(mock.getCalls(), 1);

      const w2 = await toolbox.get_weather_forecast(guest, { location: "Hàm Lợn", target_date: targetDate });
      assert.strictEqual(w2.from_cache, true);
      assert.strictEqual(w2.fetched_at, w1.fetched_at);
      assert.strictEqual(mock.getCalls(), 1, "Cache 30 phút phải chặn gọi lại Open-Meteo");
      console.log("  ✓ PASS [2/7]: Open-Meteo 200 OK + attribution CC BY 4.0 + cache 30 phút hoạt động đúng");
    }

    // 3. Mock 429 rate limit -> unavailable, NO fabricated numbers
    {
      toolbox.clearWeatherCache();
      const mock = makeMockHttpsGet((_n, _url, _opts, _req, cb) => respond(cb, 429, '{"error":true}'));
      https.get = mock.stub;

      const w = await toolbox.get_weather_forecast(guest, { location: "Tà Xùa", target_date: targetDate });
      assert.strictEqual(w.available, false);
      assert.strictEqual(w.status, "unavailable");
      assert.strictEqual(w.error_reason, "http_429");
      assert.strictEqual(w.temp_min_c, undefined, "Không được bịa nhiệt độ khi 429");
      assert.strictEqual(mock.getCalls(), 1, "Không retry với 429");
      console.log("  ✓ PASS [3/7]: HTTP 429 trả 'không khả dụng', không bịa số liệu, không retry");
    }

    // 4. Mock 500 -> retry exactly 1 time (total 2 calls) -> unavailable
    {
      toolbox.clearWeatherCache();
      const mock = makeMockHttpsGet((_n, _url, _opts, _req, cb) => respond(cb, 500, "Server Error"));
      https.get = mock.stub;

      const w = await toolbox.get_weather_forecast(guest, { location: "Tà Xùa", target_date: targetDate });
      assert.strictEqual(w.available, false);
      assert.strictEqual(w.error_reason, "http_500");
      assert.strictEqual(mock.getCalls(), 2, "5xx phải thử lại tối đa 1 lần (tổng 2 lượt)");
      console.log("  ✓ PASS [4/7]: HTTP 500 thử lại đúng 1 lần rồi trả 'không khả dụng'");
    }

    // 5. Mock timeout -> retry 1 time -> unavailable
    {
      toolbox.clearWeatherCache();
      const mock = makeMockHttpsGet((_n, _url, _opts, req) => {
        req.emit("timeout");
      });
      https.get = mock.stub;

      const w = await toolbox.get_weather_forecast(guest, { location: "Lảo Thẩn", target_date: targetDate });
      assert.strictEqual(w.available, false);
      assert.strictEqual(w.error_reason, "timeout");
      assert.strictEqual(w.temp_max_c, undefined);
      assert.strictEqual(mock.getCalls(), 2);
      console.log("  ✓ PASS [5/7]: Timeout trả 'không khả dụng' sau 1 lần thử lại");
    }

    // 6. Mock malformed JSON -> unavailable
    {
      toolbox.clearWeatherCache();
      const mock = makeMockHttpsGet((_n, _url, _opts, _req, cb) => respond(cb, 200, "{broken-json"));
      https.get = mock.stub;

      const w = await toolbox.get_weather_forecast(guest, { location: "Lảo Thẩn", target_date: targetDate });
      assert.strictEqual(w.available, false);
      assert.strictEqual(w.error_reason, "invalid_json");
      assert.strictEqual(mock.getCalls(), 1);
      console.log("  ✓ PASS [6/7]: JSON lỗi trả 'không khả dụng', không bịa số liệu");
    }

    // 7. Semantic Cache weather bypass: paraphrase MUST NOT return stale weather after data changes
    {
      assert.strictEqual(isCacheable(guest, "weather", false), false);
      assert.strictEqual(isCacheable(guest, "route", false), false);

      cache.clearAll();
      toolbox.clearWeatherCache();
      const goodWeather = JSON.stringify({
        daily: { time: [targetDate], weather_code: [0], temperature_2m_min: [16], temperature_2m_max: [25], precipitation_sum: [0], precipitation_probability_max: [5], wind_speed_10m_max: [10] },
      });
      const badWeather = JSON.stringify({
        daily: { time: [targetDate], weather_code: [95], temperature_2m_min: [4], temperature_2m_max: [11], precipitation_sum: [45], precipitation_probability_max: [95], wind_speed_10m_max: [48] },
      });

      https.get = makeMockHttpsGet((_n, _u, _o, _r, cb) => respond(cb, 200, goodWeather)).stub;
      const r1 = await orchestrator.run(guest, "Dự báo thời tiết Tà Xùa cuối tuần này?", { useCache: true, enableLiveLlm: false, recordMetrics: false });
      assert.strictEqual(r1.cache_info.hit, false);
      assert.ok(r1.answer.includes("Thuận lợi"), `Lần 1 phải là Thuận lợi, thực tế: ${r1.answer}`);

      // Weather changes drastically & tool cache refreshed
      toolbox.clearWeatherCache();
      https.get = makeMockHttpsGet((_n, _u, _o, _r, cb) => respond(cb, 200, badWeather)).stub;
      const r2 = await orchestrator.run(guest, "Cuối tuần này Tà Xùa có mưa không, thời tiết sao?", { useCache: true, enableLiveLlm: false, recordMetrics: false });
      assert.strictEqual(r2.cache_info.hit, false, "Ý định weather phải bypass Semantic Cache");
      assert.ok(r2.answer.includes("Cảnh báo"), `Lần 2 phải phản ánh thời tiết mới Cảnh báo, thực tế: ${r2.answer}`);
      assert.ok(r2.answer.includes("45 mm"), "Phải hiển thị lượng mưa mới 45 mm");
      console.log("  ✓ PASS [7/7]: Semantic Cache bypass thời tiết — câu paraphrase nhận dữ liệu mới, không trả số cũ");
    }
  } finally {
    https.get = origGet;
  }

  // Optional Live Smoke Test (auto-skips if offline)
  toolbox.clearWeatherCache();
  const live = await toolbox.get_weather_forecast(guest, { location: "Hàm Lợn" });
  if (live.available) {
    assert.ok(typeof live.temp_min_c === "number" && typeof live.temp_max_c === "number");
    assert.ok(["Thuận lợi", "Cần lưu ý", "Cảnh báo"].includes(live.risk_level));
    assert.strictEqual(live.attribution, WEATHER_ATTRIBUTION);
    console.log(`  ✓ PASS [LIVE SMOKE]: Open-Meteo thật trả ${live.location} (${live.date}): ${live.temp_min_c}–${live.temp_max_c}°C, rủi ro=${live.risk_level}`);
  } else {
    console.log(`  ⊘ [SKIP - OFFLINE]: Live smoke test Open-Meteo bỏ qua do không kết nối được (${live.error_reason}).`);
  }

  console.log("\n==================================================================");
  console.log("  KẾT QUẢ A1: PASS 7/7 OFFLINE TESTS!");
  console.log("==================================================================");
}

main().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
