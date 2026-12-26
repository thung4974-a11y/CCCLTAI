"""Unit & Integration tests for TourOS AI Service (runs 100% offline with zero API cost)."""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

SERVICE_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_ROOT))

from app.agent.orchestrator import AgentOrchestrator
from app.agent.security import (
    PIIVault,
    mask_citizen_id_for_ai,
    redact_pii,
    resolve_user_context,
)
from app.agent.tools import TourOSToolbox
from app.cache.metrics import MetricsLogger
from app.cache.semantic_cache import SemanticCache
from app.config import KB_DIR
from app.db.demo_store import DemoStore
from app.main import app
from app.rag.retriever import HybridRetriever


def _make_stack(tmp_path: Path):
    store = DemoStore(tmp_path / "test.db")
    ret = HybridRetriever(KB_DIR, max_chunk_tokens=500)
    vault = PIIVault(store)
    toolbox = TourOSToolbox(store, ret, vault)
    cache = SemanticCache(store, default_threshold=0.55)
    metrics = MetricsLogger(store)
    orch = AgentOrchestrator(toolbox, cache, vault, metrics)
    return store, ret, vault, toolbox, cache, orch


def test_mask_citizen_id_always_masks_prefix():
    assert mask_citizen_id_for_ai("001099000088") == "********0088"
    assert mask_citizen_id_for_ai("001 099 000 088") == "********0088"


def test_pii_redaction_before_llm(tmp_path: Path):
    _, _, vault, _, _, _ = _make_stack(tmp_path)
    msg = "Khách Nguyễn Minh Tuấn, cccd 001099000088, sinh 14/05/1999, sdt 0900 111 088, email tuannm@demo.touros.local"
    san, vid, has_pii, types = redact_pii(msg, vault, "s1")
    assert has_pii is True
    assert "001099000088" not in san
    assert "tuannm@demo.touros.local" not in san
    assert "<CCCD_1>" in san and "<PHONE_1>" in san and "<DOB_1>" in san and "<EMAIL_1>" in san
    loaded = vault.load(vid)
    assert loaded["<CCCD_1>"] == "001099000088"


def test_rbac_rag_prefilter_blocks_internal_for_guest(tmp_path: Path):
    _, ret, _, _, _, _ = _make_stack(tmp_path)
    results, _ = ret.search("hoa hồng 10 bậc Sale 4", allowed_access_levels=("public",), top_k=5)
    assert all(r["access_level"] == "public" for r in results)
    assert all(r["doc_id"] != "COM-10-RANKS" for r in results)


def test_car_slots_and_sale4_progress_exact(tmp_path: Path):
    _, _, _, _, _, orch = _make_stack(tmp_path)
    guest = resolve_user_context(None, "guest")
    r_slots = orch.run(guest, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", use_cache=False)
    assert "4/16" in r_slots["answer"]

    sale3 = resolve_user_context(6, "nv_sale", 1)
    r_prog = orch.run(sale3, "Tháng này còn thiếu bao nhiêu để đạt Sale 4?", use_cache=False)
    assert "600.000đ" in r_prog["answer"]


def test_hitl_draft_then_confirm_writes_audit_and_invalidates_cache(tmp_path: Path):
    store, _, _, toolbox, cache, orch = _make_stack(tmp_path)
    guest = resolve_user_context(None, "guest")
    orch.run(guest, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", use_cache=True)

    sale3 = resolve_user_context(6, "nv_sale", 1)
    msg = "Chốt giúp anh Nguyễn Minh Tuấn, cccd 001099000088, sinh 14/05/1999, sdt 0900111088, email tuannm@demo.touros.local đi Hàm Lợn cuối tuần, có xe đưa đón, khắc huy chương MINH TUAN, /uploads/bills/tuan.jpg"
    res = orch.run(sale3, msg, session_id="hitl_s1", use_cache=True)
    assert res["hitl_draft"] is not None
    assert res["hitl_draft"]["fields"]["citizen_id_display"] == "********0088"

    confirmed = toolbox.confirm_draft_booking(sale3, res["hitl_draft"]["draft_id"])
    assert confirmed["audit_logged"] is True
    assert confirmed["citizen_id_masked"] == "********0088"
    assert cache.invalidate(["tour_availability"]) >= 1

    # Verify DB now has 3 remaining car slots (was 4)
    slots_after = toolbox.check_car_slots(guest, "Hàm Lợn", date_hint="cuối tuần này")
    assert slots_after["schedules"][0]["remaining_car_slots"] == 3


def test_semantic_cache_partition_isolation_and_anti_collision(tmp_path: Path):
    _, _, _, _, _, orch = _make_stack(tmp_path)
    guest = resolve_user_context(None, "guest")
    sale = resolve_user_context(6, "nv_sale", 1)

    orch.run(guest, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", use_cache=True)
    # Different route MUST NOT hit
    r_diff_route = orch.run(guest, "Cuối tuần này tour Tà Xùa còn mấy chỗ xe?", use_cache=True)
    assert r_diff_route["cache_info"]["hit"] is False
    # Different role MUST NOT hit
    r_diff_role = orch.run(sale, "Cuối tuần này tour Hàm Lợn còn mấy chỗ xe?", use_cache=True)
    assert r_diff_role["cache_info"]["hit"] is False
    # Paraphrase same role & route SHOULD hit
    r_para = orch.run(guest, "Chủ nhật tuần này leo Hàm Lợn còn slot ô tô không?", use_cache=True)
    assert r_para["cache_info"]["hit"] is True


def test_fastapi_endpoints():
    client = TestClient(app)
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["ok"] is True
    r_users = client.get("/ai/demo-users")
    assert r_users.status_code == 200 and len(r_users.json()["data"]) >= 6
    r_metrics = client.get("/ai/metrics/summary")
    assert r_metrics.status_code == 200 and "cache_hit_rate_pct" in r_metrics.json()["data"]
