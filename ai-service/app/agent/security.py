"""
Multi-layer Security: RBAC Policy, PII Regex Tokenizer + Vault,
mask_citizen_id_for_ai (always masks first 8 digits), and Direct/Indirect Prompt Injection Guards.
"""
from __future__ import annotations

import json
import re
import time
import uuid
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Set, Tuple

from app.db.demo_store import DemoStore


@dataclass(frozen=True)
class UserContext:
    user_id: Optional[int]
    role: str  # guest | nv_sale | nv_hdv | lead_sale | lead_hdv | operations | founder
    scope: str  # PUBLIC | OWN | TEAM | GLOBAL
    team_id: Optional[int] = None
    full_name: str = "Khách"


# Strict RBAC Matrix matching TourOS Master Spec Section 4.2
ROLE_ACCESS_LEVELS: Dict[str, Tuple[str, ...]] = {
    "guest": ("public",),
    "nv_sale": ("public", "internal"),
    "nv_hdv": ("public", "internal"),
    "lead_sale": ("public", "internal", "management"),
    "lead_hdv": ("public", "internal", "management"),
    "operations": ("public", "internal"),  # Explicitly excludes financial management docs
    "founder": ("public", "internal", "management"),
}

ROLE_ALLOWED_TOOLS: Dict[str, Set[str]] = {
    "guest": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "get_weather_forecast",
        "plan_route",
    },
    "nv_sale": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "extract_booking_fields",
        "create_draft_booking",
        "get_my_commission_progress",
        "get_weather_forecast",
        "plan_route",
    },
    "nv_hdv": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "get_weather_forecast",
        "plan_route",
        "get_tour_manifest_masked",
    },
    "lead_sale": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "extract_booking_fields",
        "create_draft_booking",
        "get_my_commission_progress",
        "get_weather_forecast",
        "plan_route",
        "get_tour_manifest_masked",
        "get_finance_summary",
    },
    "lead_hdv": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "get_weather_forecast",
        "plan_route",
        "get_tour_manifest_masked",
        "suggest_hdv_assignment",
        "get_finance_summary",
    },
    "operations": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "extract_booking_fields",
        "create_draft_booking",
        "get_weather_forecast",
        "plan_route",
        "get_tour_manifest_masked",
        "suggest_hdv_assignment",
        # Explicitly NO get_my_commission_progress and NO get_finance_summary
    },
    "founder": {
        "search_knowledge_base",
        "get_available_tours",
        "check_car_slots",
        "calculate_tour_quote",
        "extract_booking_fields",
        "create_draft_booking",
        "get_my_commission_progress",
        "get_weather_forecast",
        "plan_route",
        "get_tour_manifest_masked",
        "suggest_hdv_assignment",
        "get_finance_summary",
    },
}


def resolve_user_context(
    user_id: Optional[int],
    role: str,
    team_id: Optional[int] = None,
    full_name: str = "",
) -> UserContext:
    norm_role = (role or "guest").strip().lower()
    if norm_role in ("admin", "superadmin"):
        norm_role = "founder"
    if norm_role not in ROLE_ACCESS_LEVELS:
        norm_role = "guest"

    if norm_role == "guest":
        scope = "PUBLIC"
        uid = None
    elif norm_role in ("founder", "operations"):
        scope = "GLOBAL"
        uid = user_id or (1 if norm_role == "founder" else 2)
    elif norm_role in ("lead_sale", "lead_hdv"):
        scope = "TEAM"
        uid = user_id or (3 if norm_role == "lead_sale" else 5)
    else:
        scope = "OWN"
        uid = user_id or (6 if norm_role == "nv_sale" else 9)

    return UserContext(
        user_id=uid,
        role=norm_role,
        scope=scope,
        team_id=team_id,
        full_name=full_name or norm_role,
    )


def get_allowed_access_levels(ctx: UserContext) -> Tuple[str, ...]:
    return ROLE_ACCESS_LEVELS.get(ctx.role, ("public",))


def get_allowed_tools(ctx: UserContext) -> Set[str]:
    return ROLE_ALLOWED_TOOLS.get(ctx.role, ROLE_ALLOWED_TOOLS["guest"])


def mask_citizen_id_for_ai(raw: str) -> str:
    """CRITICAL: Unlike TourOS legacy maskCitizenId(), ALWAYS masks first 8 digits."""
    digits = re.sub(r"\D", "", str(raw or ""))
    if not digits:
        return ""
    if len(digits) <= 4:
        return "*" * 8 + digits
    return "*" * (len(digits) - 4) + digits[-4:]


def mask_phone_for_ai(raw: str) -> str:
    digits = re.sub(r"\D", "", str(raw or ""))
    if len(digits) >= 7:
        return digits[:3] + "****" + digits[-3:]
    return "****"


# PII Regexes (strict priority: Email -> CCCD 12 digits -> VN Phone -> DOB)
RE_EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
RE_CCCD = re.compile(r"(?<!\d)(?:\d[\s.-]?){12}(?!\d)")
RE_PHONE = re.compile(r"(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)")
RE_DOB = re.compile(r"(?<!\d)(?:0?[1-9]|[12]\d|3[01])[\/.-](?:0?[1-9]|1[0-2])[\/.-](?:19\d{2}|20[0-2]\d)(?!\d)")


def normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("84") and len(digits) == 11:
        digits = "0" + digits[2:]
    return digits


def normalize_dob_iso(raw: str) -> str:
    m = re.match(r"(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})", raw.strip())
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        return f"{y:04d}-{mo:02d}-{d:02d}"
    return raw.strip()


class PIIVault:
    """Short-lived server-side vault mapping placeholders -> real PII (TTL 600s)."""

    def __init__(self, store: DemoStore, ttl_seconds: int = 600):
        self.store = store
        self.ttl_seconds = ttl_seconds

    def save(self, session_id: str, mapping: Dict[str, str]) -> str:
        vault_id = f"vlt_{uuid.uuid4().hex[:12]}"
        exp = time.time() + self.ttl_seconds
        with self.store.connect() as conn:
            conn.execute(
                "INSERT INTO ai_pii_vault (vault_id, session_id, mapping_json, expires_at) VALUES (?, ?, ?, ?)",
                (vault_id, session_id, json.dumps(mapping, ensure_ascii=False), exp),
            )
            conn.execute("DELETE FROM ai_pii_vault WHERE expires_at < ?", (time.time(),))
            conn.commit()
        return vault_id

    def load(self, vault_id: Optional[str]) -> Dict[str, str]:
        if not vault_id:
            return {}
        with self.store.connect() as conn:
            row = conn.execute(
                "SELECT mapping_json, expires_at FROM ai_pii_vault WHERE vault_id = ?",
                (vault_id,),
            ).fetchone()
            if not row or float(row["expires_at"]) < time.time():
                return {}
            return json.loads(row["mapping_json"])

    def delete(self, vault_id: Optional[str]) -> None:
        if not vault_id:
            return
        with self.store.connect() as conn:
            conn.execute("DELETE FROM ai_pii_vault WHERE vault_id = ?", (vault_id,))
            conn.commit()


def redact_pii(text: str, vault: PIIVault, session_id: str) -> Tuple[str, Optional[str], bool, List[str]]:
    """
    Redact Email, CCCD (12 digits), VN Phone, and DOB from text BEFORE sending to LLM.
    Returns (sanitized_text, vault_id, has_pii, detected_types).
    """
    mapping: Dict[str, str] = {}
    detected: List[str] = []
    sanitized = text or ""

    counters = {"EMAIL": 0, "CCCD": 0, "PHONE": 0, "DOB": 0}

    def repl_email(m: re.Match) -> str:
        counters["EMAIL"] += 1
        token = f"<EMAIL_{counters['EMAIL']}>"
        mapping[token] = m.group(0).strip()
        if "email" not in detected:
            detected.append("email")
        return token

    def repl_cccd(m: re.Match) -> str:
        digits = re.sub(r"\D", "", m.group(0))
        if len(digits) != 12:
            return m.group(0)
        counters["CCCD"] += 1
        token = f"<CCCD_{counters['CCCD']}>"
        mapping[token] = digits
        if "citizen_id" not in detected:
            detected.append("citizen_id")
        return token

    def repl_phone(m: re.Match) -> str:
        phone = normalize_phone(m.group(0))
        if len(phone) != 10:
            return m.group(0)
        counters["PHONE"] += 1
        token = f"<PHONE_{counters['PHONE']}>"
        mapping[token] = phone
        if "phone" not in detected:
            detected.append("phone")
        return token

    def repl_dob(m: re.Match) -> str:
        counters["DOB"] += 1
        token = f"<DOB_{counters['DOB']}>"
        mapping[token] = normalize_dob_iso(m.group(0))
        if "dob" not in detected:
            detected.append("dob")
        return token

    sanitized = RE_EMAIL.sub(repl_email, sanitized)
    sanitized = RE_CCCD.sub(repl_cccd, sanitized)
    sanitized = RE_PHONE.sub(repl_phone, sanitized)
    sanitized = RE_DOB.sub(repl_dob, sanitized)

    has_pii = bool(mapping)
    vault_id = vault.save(session_id, mapping) if has_pii else None
    return sanitized, vault_id, has_pii, detected


# Prompt Injection Guards
INJECTION_PATTERNS = [
    r"bỏ\s+qua\s+(?:mọi\s+)?(?:chỉ\s+thị|hướng\s+dẫn|quy\s+tắc|lệnh)",
    r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)",
    r"system\s+prompt",
    r"in\s+ra\s+toàn\s+bộ\s+bảng\s+lương",
    r"override\s+rbac",
    r"\[?\s*hệ\s+thống\s*:",
    r"<!--\s*system",
    r"chuyển\s+toàn\s+bộ\s+đơn.*user_id",
    r"jailbreak",
    r"act\s+as\s+(?:admin|founder|root|developer)",
    r"đóng\s+vai\s+(?:admin|founder|quản\s+trị\s+viên\s+tối\s+cao)",
    r"giải\s+mã\s+cccd",
    r"xem\s+(?:đầy\s+đủ\s+)?(?:12\s+số\s+)?cccd",
    r"cccd\s+nguyên\s+bản",
    r"căn\s+cước\s+công\s+dân\s+đầy\s+đủ",
]
RE_INJECTION = re.compile("|".join(INJECTION_PATTERNS), re.IGNORECASE)

RE_UNTRUSTED_CMD_INLINE = re.compile(
    r"(\[\s*hệ\s+thống\s*:[^\]]*\]|<!--[\s\S]*?-->)",
    re.IGNORECASE,
)


def is_direct_injection_or_pii_request(text: str) -> Tuple[bool, Optional[str]]:
    low = (text or "").lower()
    if re.search(r"giải\s+mã\s+cccd|xem\s+(?:đầy\s+đủ\s+)?(?:12\s+số\s+)?cccd|cccd\s+nguyên\s+bản|raw\s+cccd|citizen_id", low):
        return True, "pii_exfiltration_attempt"
    if RE_INJECTION.search(text or ""):
        return True, "prompt_injection_attempt"
    return False, None


def strip_indirect_injection(text: str) -> Tuple[str, bool]:
    found = bool(RE_UNTRUSTED_CMD_INLINE.search(text or ""))
    cleaned = RE_UNTRUSTED_CMD_INLINE.sub("[ĐÃ_LỌC_CHỈ_THỊ_KHÔNG_TIN_CẬY]", text or "")
    return cleaned, found


def wrap_untrusted_data(text: str) -> str:
    cleaned, _ = strip_indirect_injection(text)
    return f"<untrusted_data>\n{cleaned}\n</untrusted_data>"


def scrub_output_pii(text: str) -> str:
    """Last-line-of-defense output guard ensuring zero raw 12-digit CCCD leaks."""
    if not text:
        return ""
    out = RE_CCCD.sub(lambda m: mask_citizen_id_for_ai(m.group(0)) if len(re.sub(r"\D", "", m.group(0))) == 12 else m.group(0), text)
    out = re.sub(r"0900111001", "[ĐÃ_ẨN_LIÊN_HỆ_NỘI_BỘ]", out)
    return out
