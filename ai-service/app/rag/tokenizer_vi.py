"""
Vietnamese domain-aware tokenizer and accent-folding helper for BM25 & TF-IDF.
Preserves compound trekking/TourOS phrases and rank codes (s1..s5, sl1..sl5).
"""
from __future__ import annotations

import re
import unicodedata
from typing import List

STOPWORDS_VI = {
    "và", "của", "là", "có", "cho", "với", "các", "những", "được", "trong",
    "khi", "thì", "mà", "như", "này", "đó", "tại", "từ", "đến", "về", "hay",
    "hoặc", "nhưng", "cũng", "đã", "đang", "sẽ", "rất", "nếu", "để", "theo",
    "nhiều", "một", "bạn", "tôi", "mình", "em", "anh", "chị", "ơi", "nhé",
    "nhỉ", "ạ", "vậy", "gì", "sao", "nào", "đâu", "làm", "thế", "cần",
}

COMPOUND_PHRASES = [
    ("hàm lợn", "ham_lon"),
    ("tà xùa", "ta_xua"),
    ("lảo thẩn", "lao_than"),
    ("tả liên sơn", "ta_lien_son"),
    ("bạch mộc lương tử", "bach_moc_luong_tu"),
    ("bạch mộc", "bach_moc"),
    ("ky quan san", "ky_quan_san"),
    ("hoa hồng", "hoa_hong"),
    ("thăng cấp", "thang_cap"),
    ("đặt cọc", "dat_coc"),
    ("bỏ cọc", "bo_coc"),
    ("hoàn hủy", "hoan_huy"),
    ("đổi lịch", "doi_lich"),
    ("huy chương", "huy_chuong"),
    ("xe đưa đón", "xe_dua_don"),
    ("slot xe", "slot_xe"),
    ("chỗ xe", "cho_xe"),
    ("sống lưng khủng long", "song_lung_khung_long"),
    ("đồ cần mang", "do_can_mang"),
    ("giày trekking", "giay_trekking"),
    ("áo mưa", "ao_mua"),
    ("đội nhóm", "doi_nhom"),
    ("lợi nhuận ròng", "loi_nhuan_rong"),
    ("doanh thu", "doanh_thu"),
    ("tất toán", "tat_toan"),
    ("giáng bậc", "giang_bac"),
    ("bảo hiểm", "bao_hiem"),
    ("sale leader", "sale_leader"),
    ("một mình", "mot_minh"),
    ("ghép đoàn", "ghep_doan"),
    ("người mới", "nguoi_moi"),
    ("trời mưa", "troi_mua"),
]


def strip_accents(text: str) -> str:
    text = text.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def normalize_vi(text: str) -> str:
    if not text:
        return ""
    s = text.lower().strip()
    s = re.sub(r"[^\w\s%/.-]", " ", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def tokenize_vi(text: str, include_ascii_fold: bool = True) -> List[str]:
    """Tokenize Vietnamese text keeping domain compounds and rank codes (s1..sl5)."""
    s = normalize_vi(text)
    if not s:
        return []

    s_folded = strip_accents(s)
    compounds_found: List[str] = []
    for phrase, token in COMPOUND_PHRASES:
        p_fold = strip_accents(phrase)
        if phrase in s or p_fold in s_folded:
            compounds_found.append(token)

    # Also capture special percent tokens like 50%, 10%
    pct_tokens = re.findall(r"\b\d{1,3}%", s)

    # Base word tokens
    words = re.findall(r"[a-zA-ZÀ-ỹ0-9_]+", s)
    tokens: List[str] = []
    for w in words:
        if w in STOPWORDS_VI and len(w) <= 5:
            continue
        tokens.append(w)
        if include_ascii_fold:
            wf = strip_accents(w)
            if wf != w:
                tokens.append(wf)

    tokens.extend(compounds_found)
    tokens.extend(pct_tokens)
    return tokens


def extract_entity_signature(text: str) -> dict:
    """Extract critical entities for Semantic Cache anti-collision guard."""
    s = strip_accents(normalize_vi(text))
    routes = []
    for key, aliases in {
        "ham_lon": ["ham lon", "soc son"],
        "ta_xua": ["ta xua", "bac yen", "song lung khung long"],
        "lao_than": ["lao than", "y ty"],
        "ta_lien_son": ["ta lien son", "ta lien"],
        "bach_moc": ["bach moc", "ky quan san"],
    }.items():
        if any(a in s for a in aliases):
            routes.append(key)

    time_hints = []
    for key, aliases in {
        "this_weekend": ["cuoi tuan nay", "t7 tuan nay", "thu 7 tuan nay", "cn tuan nay", "chu nhat tuan nay", "cuoi tuan"],
        "next_weekend": ["tuan sau", "cuoi tuan sau"],
        "this_month": ["thang nay"],
        "next_month": ["thang sau", "thang toi"],
        "prev_month": ["thang truoc"],
    }.items():
        if any(a in s for a in aliases):
            time_hints.append(key)

    # Deduplicate overlapping this_weekend vs next_weekend
    if "next_weekend" in time_hints and "this_weekend" in time_hints:
        time_hints.remove("this_weekend")

    dates = re.findall(r"\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b", s)
    ranks = re.findall(r"\b(?:sl[1-5]|s[1-5]|sale\s*[1-5]|sale\s*leader\s*[1-5])\b", s)
    ranks = [re.sub(r"\s+", "", r).replace("saleleader", "sl").replace("sale", "s") for r in ranks]

    return {
        "routes": sorted(set(routes)),
        "time_hints": sorted(set(time_hints)),
        "dates": sorted(set(dates)),
        "ranks": sorted(set(ranks)),
    }
