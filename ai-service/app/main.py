"""
TourOS AI Service (FastAPI) — RAG, AI Agent (12 tools), PII Guard, HITL & Semantic Cache.
Standalone 1-Day Ready mode runs out-of-the-box without Docker/Redis/Qdrant.
"""
from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any, AsyncIterator, Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agent.orchestrator import AgentOrchestrator
from app.agent.security import PIIVault, get_allowed_access_levels, get_allowed_tools, resolve_user_context
from app.agent.tools import TourOSToolbox
from app.cache.metrics import MetricsLogger
from app.cache.rate_limiter import PublicRateLimiter
from app.cache.semantic_cache import SemanticCache
from app.config import DEMO_DB_PATH, KB_DIR, settings
from app.db.demo_store import DemoStore
from app.rag.retriever import HybridRetriever

# Initialize singleton core components
store = DemoStore(DEMO_DB_PATH)
retriever = HybridRetriever(KB_DIR, max_chunk_tokens=500, overlap_ratio=0.15, sanitize_injections=True)
vault = PIIVault(store, ttl_seconds=600)
toolbox = TourOSToolbox(store, retriever, vault)
cache = SemanticCache(store, default_threshold=settings.semantic_cache_threshold)
metrics = MetricsLogger(store)
rate_limiter = PublicRateLimiter(rpm=settings.public_widget_rpm, daily_token_cap=settings.public_widget_daily_token_cap)
orchestrator = AgentOrchestrator(toolbox, cache, vault, metrics)

app = FastAPI(title="TourOS AI Service", docs_url="/docs", redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    session_id: Optional[str] = Field(default_factory=lambda: f"sess_{uuid.uuid4().hex[:8]}")
    message: str = Field(..., min_length=1, max_length=4000)
    role: Optional[str] = None
    user_id: Optional[int] = None
    team_id: Optional[int] = None
    use_cache: bool = True
    rag_mode: str = "hybrid_rerank"
    context: Optional[Dict[str, Any]] = None


class ConfirmDraftRequest(BaseModel):
    edited_fields: Optional[Dict[str, Any]] = None
    role: Optional[str] = None
    user_id: Optional[int] = None


class InvalidateCacheRequest(BaseModel):
    buckets: Optional[List[str]] = None


def _sse_event(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _resolve_ctx_from_headers_or_body(
    body_role: Optional[str],
    body_user_id: Optional[int],
    body_team_id: Optional[int],
    x_role: Optional[str],
    x_user_id: Optional[str],
    x_team_id: Optional[str],
    force_guest: bool = False,
):
    if force_guest:
        return resolve_user_context(None, "guest", None, "Khách vãng lai")
    role = x_role or body_role or "nv_sale"
    uid = int(x_user_id) if (x_user_id and str(x_user_id).isdigit()) else body_user_id
    tid = int(x_team_id) if (x_team_id and str(x_team_id).isdigit()) else body_team_id
    return resolve_user_context(uid, role, tid)


async def _stream_response(result: Dict[str, Any]) -> AsyncIterator[str]:
    # 1. Cache info
    yield _sse_event("cache_info", result["cache_info"])
    # 2. Tool trace events
    for step in result.get("tool_trace", []):
        yield _sse_event("tool_start", {"step": step["step"], "tool": step["tool"], "args_preview": step["args_preview"]})
        yield _sse_event("tool_result", {"step": step["step"], "tool": step["tool"], "latency_ms": step["latency_ms"], "status": step["status"]})
    # 3. Citations
    for cit in result.get("citations", []):
        yield _sse_event("citation", cit)
    # 4. Token streaming (chunked smoothly)
    answer = result.get("answer", "")
    words = answer.split(" ")
    buf = []
    for i, w in enumerate(words):
        buf.append(w)
        if len(buf) >= 4 or i == len(words) - 1:
            delta = " ".join(buf) + ("" if i == len(words) - 1 else " ")
            yield _sse_event("token", {"delta": delta})
            buf = []
            await asyncio.sleep(0.008)
    # 5. HITL Action Card
    if result.get("hitl_draft"):
        yield _sse_event("hitl_draft", result["hitl_draft"])
    # 6. Done metadata
    yield _sse_event(
        "done",
        {
            **result.get("usage", {}),
            "mode": result.get("mode"),
            "intent_bucket": result.get("intent_bucket"),
            "security": result.get("security"),
        },
    )


@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "touros-ai-service",
        "kb_chunks": len(retriever.chunks),
        "llm_mode": "gemini_live" if orchestrator._gemini_client else "deterministic_fallback",
        "semantic_cache_enabled": settings.semantic_cache_enabled,
        "demo_db": str(DEMO_DB_PATH.name),
    }


@app.get("/ai/demo-users")
def list_demo_users():
    users = store.get_demo_users()
    items = [
        {
            "id": None,
            "full_name": "Khách vãng lai (Guest)",
            "role": "guest",
            "scope": "PUBLIC",
            "team_id": None,
            "level": "Public Widget",
            "allowed_access_levels": list(get_allowed_access_levels(resolve_user_context(None, "guest"))),
            "allowed_tools_count": len(get_allowed_tools(resolve_user_context(None, "guest"))),
        }
    ]
    for u in users:
        ctx = resolve_user_context(u["id"], u["role"], u.get("team_id"), u["full_name"])
        items.append(
            {
                **u,
                "scope": ctx.scope,
                "allowed_access_levels": list(get_allowed_access_levels(ctx)),
                "allowed_tools_count": len(get_allowed_tools(ctx)),
            }
        )
    return {"success": True, "data": items}


@app.post("/ai/chat")
async def ai_chat(
    req: ChatRequest,
    x_touros_role: Optional[str] = Header(default=None),
    x_touros_user_id: Optional[str] = Header(default=None),
    x_touros_team_id: Optional[str] = Header(default=None),
):
    ctx = _resolve_ctx_from_headers_or_body(
        req.role, req.user_id, req.team_id,
        x_touros_role, x_touros_user_id, x_touros_team_id,
        force_guest=False,
    )
    result = orchestrator.run(
        ctx=ctx,
        message=req.message,
        session_id=req.session_id or "default",
        use_cache=req.use_cache,
        rag_mode=req.rag_mode,
    )
    return StreamingResponse(
        _stream_response(result),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/ai/public/chat")
async def ai_public_chat(req: ChatRequest, request: Request):
    client_ip = request.client.host if request.client else "unknown"
    allowed, msg = rate_limiter.check_allowed(client_ip)
    if not allowed:
        async def err_stream():
            yield _sse_event("error", {"code": "RATE_LIMITED", "message": msg})
        return StreamingResponse(err_stream(), media_type="text/event-stream", status_code=429)

    ctx = resolve_user_context(None, "guest", None, "Khách vãng lai")
    result = orchestrator.run(
        ctx=ctx,
        message=req.message,
        session_id=req.session_id or f"pub_{client_ip}",
        use_cache=req.use_cache,
        rag_mode=req.rag_mode,
    )
    usage = result.get("usage", {})
    rate_limiter.record_tokens(client_ip, int(usage.get("tokens_in", 0)) + int(usage.get("tokens_out", 0)))
    return StreamingResponse(
        _stream_response(result),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/ai/drafts/{draft_id}/confirm")
def confirm_draft(
    draft_id: str,
    req: ConfirmDraftRequest,
    request: Request,
    x_touros_role: Optional[str] = Header(default=None),
    x_touros_user_id: Optional[str] = Header(default=None),
    x_touros_team_id: Optional[str] = Header(default=None),
):
    ctx = _resolve_ctx_from_headers_or_body(
        req.role, req.user_id, None,
        x_touros_role, x_touros_user_id, x_touros_team_id,
    )
    try:
        res = toolbox.confirm_draft_booking(
            ctx=ctx,
            draft_id=draft_id,
            edited_fields=req.edited_fields,
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        # Event-based cache invalidation immediately after booking write
        invalidated = cache.invalidate(["tour_availability"])
        res["cache_invalidated_entries"] = invalidated
        return {"success": True, "data": res}
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))


@app.post("/ai/cache/invalidate")
def invalidate_cache(req: InvalidateCacheRequest):
    count = cache.invalidate(req.buckets)
    return {"success": True, "invalidated": count}


@app.get("/ai/metrics/summary")
def get_metrics_summary():
    return {"success": True, "data": metrics.summary()}


@app.get("/ai/audit-logs")
def get_ai_audit_logs():
    with store.connect() as conn:
        rows = conn.execute(
            "SELECT id, user_id, action, target_entity, target_id, new_values, ip_address, created_at FROM audit_logs ORDER BY id DESC LIMIT 30"
        ).fetchall()
        return {"success": True, "data": [dict(r) for r in rows]}
