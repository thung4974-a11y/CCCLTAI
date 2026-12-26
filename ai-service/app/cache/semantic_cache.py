"""
Role-partitioned Semantic Cache with Entity Anti-Collision Guard, TTL, and Event Invalidation.
- Partition key: f"{role}:{scope}:{team_id or 'none'}:{intent_bucket}"
- NEVER caches: PII-containing queries, write/HITL actions, or personal user-specific commission queries.
- Uses TF-IDF word+char cosine similarity with entity signature matching (route, time_hint, date, rank)
  so "Hàm Lợn cuối tuần còn chỗ xe?" NEVER collides with "Tà Xùa cuối tuần còn chỗ xe?".
"""
from __future__ import annotations

import json
import time
from typing import Any, Dict, List, Optional, Tuple

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.agent.security import UserContext
from app.db.demo_store import DemoStore
from app.rag.tokenizer_vi import extract_entity_signature, strip_accents, tokenize_vi

TTL_BY_BUCKET: Dict[str, int] = {
    "rag_static": 86400,         # 24h
    "weather": 10800,            # 3h
    "route": 604800,             # 7 days
    "tour_availability": 300,    # 5 min (+ immediate invalidation on booking write)
}


def build_partition_key(ctx: UserContext, intent_bucket: str) -> str:
    team_part = str(ctx.team_id) if ctx.team_id else "none"
    return f"{ctx.role}:{ctx.scope}:{team_part}:{intent_bucket}"


def _entities_compatible(e1: dict, e2: dict) -> bool:
    for field in ("routes", "time_hints", "dates", "ranks"):
        v1 = e1.get(field) or []
        v2 = e2.get(field) or []
        if v1 != v2:
            return False
    return True


def is_cacheable(ctx: UserContext, intent_bucket: str, has_pii: bool) -> bool:
    if has_pii:
        return False
    if intent_bucket in ("write_hitl", "security_refusal", "out_of_scope", "dynamic_personal"):
        return False
    if intent_bucket == "commission_progress" and ctx.scope == "OWN":
        return False
    if intent_bucket not in TTL_BY_BUCKET:
        return False
    return True


class SemanticCache:
    def __init__(self, store: DemoStore, default_threshold: float = 0.72):
        self.store = store
        self.default_threshold = default_threshold

    def _compute_similarity(self, q1: str, q2: str) -> float:
        def canon(txt: str) -> str:
            s = strip_accents(txt.lower())
            rep = [
                ("chu nhat tuan nay", "cuoi_tuan"),
                ("thu 7 tuan nay", "cuoi_tuan"),
                ("t7 tuan nay", "cuoi_tuan"),
                ("cn tuan nay", "cuoi_tuan"),
                ("cuoi tuan nay", "cuoi_tuan"),
                ("cuoi tuan", "cuoi_tuan"),
                ("slot o to", "cho_xe"),
                ("ghe xe", "cho_xe"),
                ("slot xe", "cho_xe"),
                ("may cho xe", "cho_xe"),
                ("may ghe xe", "cho_xe"),
                ("cho xe", "cho_xe"),
                ("con trong", "con"),
                ("con nao", "con"),
                ("o to", "xe"),
                ("oto", "xe"),
                ("chinh sach", "quy_dinh"),
                ("quy dinh", "quy_dinh"),
                ("tien coc", "coc"),
                ("dat coc", "coc"),
                ("dat tour", "coc"),
                ("phan tram", "%"),
                ("can chuan bi", "can_mang"),
                ("phai mang theo", "can_mang"),
                ("can mang theo", "can_mang"),
                ("can mang", "can_mang"),
                ("do dung", "do"),
                ("leo nui", "trekking"),
                ("du bao thoi tiet", "thoi_tiet"),
                ("thoi tiet", "thoi_tiet"),
                ("co mua khong", "mua"),
                ("gap mua", "mua"),
                ("mua mua", "mua"),
                ("troi mua", "mua"),
                ("bao xa", "quang_duong"),
                ("bao nhieu km", "quang_duong"),
                ("quang duong", "quang_duong"),
                ("lo trinh", "quang_duong"),
                ("mat may tieng", "thoi_gian"),
                ("bao lau", "thoi_gian"),
                ("may thang", "thoi_han"),
                ("thoi han su dung", "thoi_han"),
                ("han dung", "thoi_han"),
                ("thoi han", "thoi_han"),
                ("co han", "thoi_han"),
                ("di le 1 minh", "1_minh"),
                ("di mot minh", "1_minh"),
                ("di 1 minh", "1_minh"),
                ("duoc ghep doan", "ghep_doan"),
                ("co ghep doan", "ghep_doan"),
                ("ghep doan", "ghep_doan"),
                ("chua tung leo nui", "nguoi_moi"),
                ("nguoi moi bat dau", "nguoi_moi"),
                ("nguoi moi", "nguoi_moi"),
                ("duoc huong", "hoa_hong"),
                ("quy che hoa hong", "hoa_hong"),
                ("muc hoa hong", "hoa_hong"),
                ("hoa hong", "hoa_hong"),
                ("doi nhom", "doi_nhom"),
                ("ca nhan", "ca_nhan"),
                ("kiem tra", "con"),
                ("xe dua don", "xe"),
                ("tour", ""),
                ("cung", ""),
                ("leo", ""),
                ("dinh", ""),
                ("nui", ""),
                ("khong", ""),
                ("the nao", ""),
                ("la gi", ""),
                ("nhu the nao", ""),
                ("bao nhieu", ""),
                ("cho hoi", ""),
                ("xem", ""),
                ("em", ""),
                ("minh", ""),
                ("cua", ""),
                ("thi", ""),
                ("co", ""),
                ("va", ""),
                ("di", ""),
            ]
            out = s
            for a, b in rep:
                out = out.replace(a, b)
            # Filter short noise tokens
            toks = [t for t in out.replace("?", " ").replace(",", " ").replace(".", " ").split() if len(t) >= 2 or t == "%"]
            return " ".join(toks)

        c1 = canon(q1)
        c2 = canon(q2)
        if not c1 or not c2:
            return 0.0
        if c1 == c2:
            return 0.99

        # Token Jaccard blended with char TF-IDF cosine
        s1, s2 = set(c1.split()), set(c2.split())
        jaccard = len(s1 & s2) / max(1, len(s1 | s2))

        vec_c = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True)
        mc = vec_c.fit_transform([c1, c2])
        sc = float(cosine_similarity(mc[0:1], mc[1:2])[0][0])

        return round(0.55 * jaccard + 0.45 * sc, 4)

    def lookup(
        self,
        ctx: UserContext,
        query: str,
        intent_bucket: str,
        has_pii: bool = False,
        threshold: Optional[float] = None,
    ) -> Tuple[Optional[Dict[str, Any]], float]:
        if not is_cacheable(ctx, intent_bucket, has_pii):
            return None, 0.0
        th = self.default_threshold if threshold is None else threshold
        pkey = build_partition_key(ctx, intent_bucket)
        now = time.time()
        q_entities = extract_entity_signature(query)

        with self.store.connect() as conn:
            conn.execute("DELETE FROM ai_semantic_cache WHERE expires_at < ?", (now,))
            conn.commit()
            rows = conn.execute(
                "SELECT query_text, entities_json, response_json FROM ai_semantic_cache WHERE partition_key = ?",
                (pkey,),
            ).fetchall()

        best_sim = 0.0
        best_resp: Optional[Dict[str, Any]] = None
        for r in rows:
            c_entities = json.loads(r["entities_json"])
            if not _entities_compatible(q_entities, c_entities):
                continue
            sim = self._compute_similarity(query, r["query_text"])
            if sim > best_sim:
                best_sim = sim
                if sim >= th:
                    best_resp = json.loads(r["response_json"])

        return best_resp, best_sim

    def put(
        self,
        ctx: UserContext,
        query: str,
        intent_bucket: str,
        response_payload: Dict[str, Any],
        has_pii: bool = False,
    ) -> bool:
        if not is_cacheable(ctx, intent_bucket, has_pii):
            return False
        pkey = build_partition_key(ctx, intent_bucket)
        ttl = TTL_BY_BUCKET.get(intent_bucket, 300)
        now = time.time()
        entities = extract_entity_signature(query)
        with self.store.connect() as conn:
            conn.execute(
                """INSERT INTO ai_semantic_cache (partition_key, intent_bucket, query_text, entities_json, response_json, created_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    pkey,
                    intent_bucket,
                    query,
                    json.dumps(entities, ensure_ascii=False),
                    json.dumps(response_payload, ensure_ascii=False),
                    now,
                    now + ttl,
                ),
            )
            conn.commit()
        return True

    def invalidate(self, buckets: Optional[List[str]] = None) -> int:
        with self.store.connect() as conn:
            if not buckets:
                cur = conn.execute("DELETE FROM ai_semantic_cache")
            else:
                placeholders = ",".join("?" for _ in buckets)
                cur = conn.execute(
                    f"DELETE FROM ai_semantic_cache WHERE intent_bucket IN ({placeholders})",
                    buckets,
                )
            conn.commit()
            return int(cur.rowcount or 0)

    def clear_all(self) -> None:
        self.invalidate(None)
