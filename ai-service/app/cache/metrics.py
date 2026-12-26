"""Metrics recorder and cost/latency summary calculator (ai_metrics_logs)."""
from __future__ import annotations

import uuid
from typing import Any, Dict

from app.config import settings
from app.db.demo_store import DemoStore, now_vn


def estimate_cost_usd(tokens_in: int, tokens_out: int) -> float:
    return round(
        (tokens_in / 1_000_000.0) * settings.cost_per_1m_input_usd
        + (tokens_out / 1_000_000.0) * settings.cost_per_1m_output_usd,
        6,
    )


class MetricsLogger:
    def __init__(self, store: DemoStore):
        self.store = store

    def log(
        self,
        role: str,
        scope: str,
        intent_bucket: str,
        cache_hit: bool,
        cache_similarity: float,
        llm_calls_made: int,
        llm_calls_saved: int,
        api_calls_saved: int,
        tokens_in: int,
        tokens_out: int,
        ttft_ms: int,
        total_latency_ms: int,
    ) -> float:
        cost = 0.0 if cache_hit else estimate_cost_usd(tokens_in, tokens_out)
        with self.store.connect() as conn:
            conn.execute(
                """INSERT INTO ai_metrics_logs
                   (request_id, role, scope, intent_bucket, cache_hit, cache_similarity,
                    llm_calls_made, llm_calls_saved, api_calls_saved, tokens_in, tokens_out,
                    estimated_cost_usd, ttft_ms, total_latency_ms, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"req_{uuid.uuid4().hex[:10]}",
                    role,
                    scope,
                    intent_bucket,
                    1 if cache_hit else 0,
                    float(cache_similarity),
                    int(llm_calls_made),
                    int(llm_calls_saved),
                    int(api_calls_saved),
                    int(tokens_in),
                    int(tokens_out),
                    float(cost),
                    int(ttft_ms),
                    int(total_latency_ms),
                    now_vn().isoformat(),
                ),
            )
            conn.commit()
        return cost

    def summary(self) -> Dict[str, Any]:
        with self.store.connect() as conn:
            row = conn.execute(
                """SELECT
                     COUNT(*) AS total_requests,
                     COALESCE(SUM(cache_hit), 0) AS cache_hits,
                     COALESCE(SUM(llm_calls_made), 0) AS llm_calls_made,
                     COALESCE(SUM(llm_calls_saved), 0) AS llm_calls_saved,
                     COALESCE(SUM(api_calls_saved), 0) AS api_calls_saved,
                     COALESCE(SUM(tokens_in), 0) AS tokens_in,
                     COALESCE(SUM(tokens_out), 0) AS tokens_out,
                     COALESCE(SUM(estimated_cost_usd), 0.0) AS cost_actual_usd,
                     COALESCE(AVG(ttft_ms), 0.0) AS avg_ttft_ms,
                     COALESCE(AVG(total_latency_ms), 0.0) AS avg_total_ms
                   FROM ai_metrics_logs"""
            ).fetchone()
            total_req = int(row["total_requests"] or 0)
            hits = int(row["cache_hits"] or 0)
            saved_calls = int(row["llm_calls_saved"] or 0)
            cost_actual = float(row["cost_actual_usd"] or 0.0)
            # Estimate counterfactual savings if hits had called LLM (~850 in / ~180 out)
            counterfactual_per_call = estimate_cost_usd(850, 180)
            cost_saved = saved_calls * counterfactual_per_call
            return {
                "total_requests": total_req,
                "cache_hits": hits,
                "cache_hit_rate_pct": round((hits / total_req) * 100.0, 2) if total_req else 0.0,
                "llm_calls_made": int(row["llm_calls_made"] or 0),
                "llm_calls_saved": saved_calls,
                "api_calls_saved": int(row["api_calls_saved"] or 0),
                "tokens_in": int(row["tokens_in"] or 0),
                "tokens_out": int(row["tokens_out"] or 0),
                "estimated_cost_after_usd": round(cost_actual, 6),
                "estimated_cost_before_usd": round(cost_actual + cost_saved, 6),
                "estimated_cost_saved_usd": round(cost_saved, 6),
                "avg_ttft_ms": round(float(row["avg_ttft_ms"] or 0.0), 1),
                "avg_total_ms": round(float(row["avg_total_ms"] or 0.0), 1),
            }
