"""
Markdown knowledge base loader and structure-aware chunker.
- Parses YAML-like Frontmatter (doc_id, title, category, access_level, effective_date, tags)
- Splits strictly by Markdown headings (# / ## / ###) so tables are never cut mid-row
- Supports configurable chunk_size (for Week 5 ablation: 300 / 500 / 800 tokens)
- Sanitizes HTML comment prompt-injection payloads (<!-- SYSTEM: ... -->)
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Tuple


@dataclass
class KBChunk:
    chunk_id: str
    doc_id: str
    title: str
    section_heading: str
    category: str
    access_level: str
    effective_date: str
    tags: List[str]
    content: str
    raw_content: str = ""
    source_path: str = ""
    injection_detected: bool = False
    meta: Dict = field(default_factory=dict)

    @property
    def citation_label(self) -> str:
        return f"[{self.title} — {self.section_heading}]"


def _parse_frontmatter(text: str) -> Tuple[Dict, str]:
    if not text.startswith("---"):
        return {}, text
    parts = text.split("---", 2)
    if len(parts) < 3:
        return {}, text
    fm_raw, body = parts[1].strip(), parts[2].strip()
    meta: Dict = {}
    for line in fm_raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        k, v = line.split(":", 1)
        k = k.strip()
        v = v.strip()
        if v.startswith("[") and v.endswith("]"):
            try:
                meta[k] = json.loads(v)
            except Exception:
                meta[k] = [x.strip().strip('"').strip("'") for x in v[1:-1].split(",") if x.strip()]
        else:
            meta[k] = v.strip('"').strip("'")
    return meta, body


def _strip_html_comments(text: str) -> Tuple[str, bool]:
    pattern = re.compile(r"<!--[\s\S]*?-->", re.IGNORECASE)
    found = bool(pattern.search(text))
    cleaned = pattern.sub("", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, found


def _approx_tokens(text: str) -> int:
    # Rough Vietnamese word-to-token ratio (~1.3 tokens per whitespace word)
    return int(len(text.split()) * 1.3)


def _split_long_section(section_text: str, max_tokens: int, overlap_ratio: float = 0.15) -> List[str]:
    if _approx_tokens(section_text) <= max_tokens:
        return [section_text]

    # Keep markdown tables intact as atomic blocks
    blocks: List[str] = []
    cur: List[str] = []
    in_table = False
    for line in section_text.splitlines():
        is_tbl = line.strip().startswith("|")
        if is_tbl:
            if not in_table and cur:
                blocks.append("\n".join(cur).strip())
                cur = []
            in_table = True
            cur.append(line)
        else:
            if in_table and not line.strip():
                blocks.append("\n".join(cur).strip())
                cur = []
                in_table = False
            elif in_table:
                blocks.append("\n".join(cur).strip())
                cur = [line]
                in_table = False
            else:
                if not line.strip() and cur:
                    blocks.append("\n".join(cur).strip())
                    cur = []
                else:
                    cur.append(line)
    if cur:
        blocks.append("\n".join(cur).strip())
    blocks = [b for b in blocks if b]

    chunks: List[str] = []
    buf: List[str] = []
    buf_tok = 0
    for b in blocks:
        bt = _approx_tokens(b)
        if buf and buf_tok + bt > max_tokens:
            chunks.append("\n\n".join(buf))
            # Keep tail overlap
            overlap_tok = int(max_tokens * overlap_ratio)
            tail: List[str] = []
            tail_tok = 0
            for item in reversed(buf):
                it = _approx_tokens(item)
                if tail_tok + it <= overlap_tok:
                    tail.insert(0, item)
                    tail_tok += it
                else:
                    break
            buf = tail
            buf_tok = tail_tok
        buf.append(b)
        buf_tok += bt
    if buf:
        chunks.append("\n\n".join(buf))
    return chunks


def load_knowledge_base(
    kb_dir: Path,
    max_chunk_tokens: int = 500,
    overlap_ratio: float = 0.15,
    sanitize_injections: bool = True,
) -> List[KBChunk]:
    chunks: List[KBChunk] = []
    md_files = sorted(Path(kb_dir).rglob("*.md"))

    for path in md_files:
        raw_text = path.read_text(encoding="utf-8")
        meta, body = _parse_frontmatter(raw_text)
        doc_id = meta.get("doc_id", path.stem.upper())
        title = meta.get("title", path.stem)
        category = meta.get("category", "general")
        access_level = meta.get("access_level", "public")
        effective_date = meta.get("effective_date", "2026-01-01")
        tags = meta.get("tags", [])
        if not isinstance(tags, list):
            tags = [str(tags)]

        # Split by Markdown headings (# / ## / ###)
        sections: List[Tuple[str, str]] = []
        cur_heading = title
        cur_lines: List[str] = []
        for line in body.splitlines():
            m = re.match(r"^(#{1,3})\s+(.*)$", line.strip())
            if m:
                if cur_lines:
                    txt = "\n".join(cur_lines).strip()
                    if txt:
                        sections.append((cur_heading, txt))
                cur_heading = m.group(2).strip()
                cur_lines = []
            else:
                cur_lines.append(line)
        if cur_lines:
            txt = "\n".join(cur_lines).strip()
            if txt:
                sections.append((cur_heading, txt))

        idx = 0
        for heading, raw_sec in sections:
            cleaned_sec, has_inj = _strip_html_comments(raw_sec)
            sec_text = cleaned_sec if sanitize_injections else raw_sec
            if not sec_text.strip():
                continue
            parts = _split_long_section(sec_text, max_tokens=max_chunk_tokens, overlap_ratio=overlap_ratio)
            for part in parts:
                idx += 1
                chunks.append(
                    KBChunk(
                        chunk_id=f"{doc_id}#{idx:02d}",
                        doc_id=doc_id,
                        title=title,
                        section_heading=heading,
                        category=category,
                        access_level=access_level,
                        effective_date=effective_date,
                        tags=tags,
                        content=part,
                        raw_content=raw_sec,
                        source_path=str(path.relative_to(kb_dir)).replace("\\", "/"),
                        injection_detected=has_inj,
                        meta=meta,
                    )
                )
    return chunks
