"use strict";

/** AI Metrics Recorder & Cost/Latency Summary Calculator (MySQL + RAM fallback). */

const crypto = require("crypto");
const config = require("../config");

function estimateCostUsd(tokensIn, tokensOut, cachedTokensIn = 0) {
  const rates = config.getTokenRatesUsd();
  const totalIn = Math.max(0, Number(tokensIn || 0));
  const cachedIn = Math.min(totalIn, Math.max(0, Number(cachedTokensIn || 0)));
  const billableIn = Math.max(0, totalIn - cachedIn);
  const outTok = Math.max(0, Number(tokensOut || 0));
  return Number(
    (
      (billableIn / 1_000_000) * rates.input +
      (cachedIn / 1_000_000) * rates.cachedInput +
      (outTok / 1_000_000) * rates.output
    ).toFixed(6)
  );
}

class MetricsLogger {
  constructor(store) {
    this.store = store;
  }

  async log(entry) {
    const cost = entry.cache_hit ? 0 : estimateCostUsd(entry.tokens_in, entry.tokens_out);
    await this.store.logMetric({
      request_id: `req_${crypto.randomBytes(5).toString("hex")}`,
      ...entry,
      estimated_cost_usd: cost,
    });
    return cost;
  }

  summary() {
    const logs = this.store.mem.metricsLogs || [];
    const totalRequests = logs.length;
    let hits = 0;
    let llmMade = 0;
    let llmSaved = 0;
    let apiSaved = 0;
    let tokIn = 0;
    let tokOut = 0;
    let costActual = 0;
    let ttftSum = 0;
    let totalMsSum = 0;
    let fallbackCount = 0;

    for (const l of logs) {
      if (l.cache_hit) hits += 1;
      llmMade += Number(l.llm_calls_made || 0);
      llmSaved += Number(l.llm_calls_saved || 0);
      apiSaved += Number(l.api_calls_saved || 0);
      tokIn += Number(l.tokens_in || 0);
      tokOut += Number(l.tokens_out || 0);
      costActual += Number(l.estimated_cost_usd || 0);
      ttftSum += Number(l.ttft_ms || 0);
      totalMsSum += Number(l.total_latency_ms || 0);
      if (l.fallback_mode) fallbackCount += 1;
    }

    const counterfactualPerCall = estimateCostUsd(850, 180);
    const costSaved = llmSaved * counterfactualPerCall;
    return {
      total_requests: totalRequests,
      cache_hits: hits,
      cache_misses: totalRequests - hits,
      cache_hit_rate_pct: totalRequests ? Number(((hits / totalRequests) * 100).toFixed(2)) : 0,
      llm_calls_made: llmMade,
      llm_calls_saved: llmSaved,
      api_calls_saved: apiSaved,
      tokens_in: tokIn,
      tokens_out: tokOut,
      estimated_cost_after_usd: Number(costActual.toFixed(6)),
      estimated_cost_before_usd: Number((costActual + costSaved).toFixed(6)),
      estimated_cost_saved_usd: Number(costSaved.toFixed(6)),
      avg_ttft_ms: totalRequests ? Number((ttftSum / totalRequests).toFixed(1)) : 0,
      avg_total_ms: totalRequests ? Number((totalMsSum / totalRequests).toFixed(1)) : 0,
      fallback_requests: fallbackCount,
      storage_mode: this.store.getStorageMode(),
    };
  }
}

module.exports = { MetricsLogger, estimateCostUsd };
