"""
Hybrid Vietnamese RAG Retriever with strict access_level pre-filtering.
Supports 4 modes for ablation experiments:
  - vector        (TF-IDF char/word n-gram cosine similarity on NumPy)
  - bm25          (Okapi BM25 on domain-aware Vietnamese tokenizer)
  - hybrid        (Reciprocal Rank Fusion, k=60)
  - hybrid_rerank (RRF Top-12 -> cross-feature reranker -> Top-K)
"""
from __future__ import annotations

import math
from collections import Counter
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.rag.ingest import KBChunk, load_knowledge_base
from app.rag.tokenizer_vi import strip_accents, tokenize_vi


class HybridRetriever:
    def __init__(
        self,
        kb_dir: Path,
        max_chunk_tokens: int = 500,
        overlap_ratio: float = 0.15,
        sanitize_injections: bool = True,
    ):
        self.kb_dir = Path(kb_dir)
        self.max_chunk_tokens = max_chunk_tokens
        self.chunks: List[KBChunk] = load_knowledge_base(
            self.kb_dir,
            max_chunk_tokens=max_chunk_tokens,
            overlap_ratio=overlap_ratio,
            sanitize_injections=sanitize_injections,
        )
        self._build_indices()

    def _build_indices(self) -> None:
        self.corpus_texts: List[str] = []
        self.bm25_tokens: List[List[str]] = []
        self.bm25_tf: List[Counter] = []
        df: Counter = Counter()

        for c in self.chunks:
            tag_str = " ".join(c.tags)
            rich_text = f"{c.title} {c.section_heading} {tag_str} {c.content}"
            folded = strip_accents(rich_text)
            self.corpus_texts.append(f"{rich_text} {folded}")
            toks = tokenize_vi(rich_text, include_ascii_fold=True)
            self.bm25_tokens.append(toks)
            tf = Counter(toks)
            self.bm25_tf.append(tf)
            for term in tf.keys():
                df[term] += 1

        self.N = max(1, len(self.chunks))
        self.avgdl = sum(len(t) for t in self.bm25_tokens) / self.N
        self.idf: Dict[str, float] = {
            term: math.log(1 + (self.N - freq + 0.5) / (freq + 0.5))
            for term, freq in df.items()
        }

        # Vector index: word + char_wb n-gram TF-IDF (robust for Vietnamese & typos)
        self.word_vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, min_df=1)
        self.char_vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=1)
        if self.corpus_texts:
            self.word_matrix = self.word_vec.fit_transform(self.corpus_texts)
            self.char_matrix = self.char_vec.fit_transform(self.corpus_texts)
        else:
            self.word_matrix = None
            self.char_matrix = None

    def _bm25_scores(self, query: str, candidate_indices: List[int], k1: float = 1.5, b: float = 0.75) -> Dict[int, float]:
        q_toks = tokenize_vi(query, include_ascii_fold=True)
        scores: Dict[int, float] = {}
        for idx in candidate_indices:
            dl = len(self.bm25_tokens[idx])
            tf = self.bm25_tf[idx]
            s = 0.0
            for qt in q_toks:
                if qt not in tf:
                    continue
                f = tf[qt]
                idf = self.idf.get(qt, 0.0)
                s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / max(1.0, self.avgdl)))
            scores[idx] = s
        return scores

    def _vector_scores(self, query: str, candidate_indices: List[int]) -> Dict[int, float]:
        if self.word_matrix is None or not candidate_indices:
            return {idx: 0.0 for idx in candidate_indices}
        q_rich = f"{query} {strip_accents(query)}"
        qw = self.word_vec.transform([q_rich])
        qc = self.char_vec.transform([q_rich])
        sw = cosine_similarity(qw, self.word_matrix[candidate_indices]).ravel()
        sc = cosine_similarity(qc, self.char_matrix[candidate_indices]).ravel()
        combined = 0.55 * sw + 0.45 * sc
        return {idx: float(combined[i]) for i, idx in enumerate(candidate_indices)}

    def _rerank_score(self, query: str, chunk: KBChunk, vec_score: float, bm25_score: float, rrf_score: float) -> float:
        q_fold = strip_accents(query.lower())
        q_toks = set(tokenize_vi(query, include_ascii_fold=False))
        h_fold = strip_accents(f"{chunk.title} {chunk.section_heading}".lower())
        tag_folds = [strip_accents(t.lower()) for t in chunk.tags]

        heading_bonus = 0.0
        for tok in q_toks:
            if len(tok) >= 2 and strip_accents(tok) in h_fold:
                heading_bonus += 0.14
        tag_bonus = sum(0.18 for tg in tag_folds if tg and tg in q_fold)

        # Exact rank code bonus (s1..s5, sl1..sl5)
        body_fold = strip_accents(chunk.content.lower())
        exact_bonus = 0.0
        for tok in ("s1", "s2", "s3", "s4", "s5", "sl1", "sl2", "sl3", "sl4", "sl5", "50%", "12h", "12 thang"):
            if tok in q_fold and tok in body_fold:
                exact_bonus += 0.20

        norm_bm25 = min(1.0, bm25_score / 12.0)
        return (rrf_score * 10.0) + (0.9 * vec_score) + (0.65 * norm_bm25) + heading_bonus + tag_bonus + exact_bonus

    def search(
        self,
        query: str,
        allowed_access_levels: Sequence[str] = ("public",),
        category: Optional[str] = None,
        top_k: int = 5,
        mode: str = "hybrid_rerank",
        rrf_k: int = 60,
        min_confidence: float = 0.12,
    ) -> Tuple[List[Dict], bool]:
        """
        Return (results, has_sufficient_context).
        ALWAYS applies access_level pre-filtering BEFORE ranking.
        """
        allowed_set = set(allowed_access_levels)
        candidate_indices = [
            i for i, c in enumerate(self.chunks)
            if c.access_level in allowed_set and (not category or c.category == category)
        ]
        if not candidate_indices:
            return [], False

        vec_scores = self._vector_scores(query, candidate_indices)
        bm25_scores = self._bm25_scores(query, candidate_indices)

        if mode == "vector":
            ranked = sorted(candidate_indices, key=lambda i: vec_scores[i], reverse=True)
            final_scores = vec_scores
        elif mode == "bm25":
            ranked = sorted(candidate_indices, key=lambda i: bm25_scores[i], reverse=True)
            final_scores = bm25_scores
        else:
            vec_rank = {i: r for r, i in enumerate(sorted(candidate_indices, key=lambda i: vec_scores[i], reverse=True), 1)}
            bm_rank = {i: r for r, i in enumerate(sorted(candidate_indices, key=lambda i: bm25_scores[i], reverse=True), 1)}
            rrf_scores = {
                i: (1.0 / (rrf_k + vec_rank[i])) + (1.0 / (rrf_k + bm_rank[i]))
                for i in candidate_indices
            }
            ranked = sorted(candidate_indices, key=lambda i: rrf_scores[i], reverse=True)
            if mode == "hybrid_rerank":
                top_pool = ranked[:12]
                reranked_scores = {
                    i: self._rerank_score(query, self.chunks[i], vec_scores[i], bm25_scores[i], rrf_scores[i])
                    for i in top_pool
                }
                ranked = sorted(top_pool, key=lambda i: reranked_scores[i], reverse=True)
                final_scores = reranked_scores
            else:
                final_scores = rrf_scores

        top_indices = ranked[:top_k]
        best_vec = max((vec_scores[i] for i in top_indices), default=0.0)
        best_bm25 = max((bm25_scores[i] for i in top_indices), default=0.0)
        has_context = (best_vec >= min_confidence) or (best_bm25 >= 2.2)

        results: List[Dict] = []
        for idx in top_indices:
            c = self.chunks[idx]
            results.append(
                {
                    "chunk_id": c.chunk_id,
                    "doc_id": c.doc_id,
                    "title": c.title,
                    "section_heading": c.section_heading,
                    "category": c.category,
                    "access_level": c.access_level,
                    "effective_date": c.effective_date,
                    "citation": c.citation_label,
                    "content": c.content,
                    "snippet": c.content[:280] + ("..." if len(c.content) > 280 else ""),
                    "score": round(float(final_scores[idx]), 4),
                    "vec_score": round(float(vec_scores[idx]), 4),
                    "bm25_score": round(float(bm25_scores[idx]), 4),
                    "injection_sanitized": c.injection_detected,
                }
            )
        return results, has_context
