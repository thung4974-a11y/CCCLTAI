"""
TourOS AI Agent Tool Registry — 12 Tools (9 P1 MVP + 3 P2 Extension).
Every tool enforces RBAC & server-side user_id/team_id scope (NEVER trusts LLM-supplied user_id).
Reuses TourOS exact business formulas:
  - 10-rank commission policy (commission_policy_10_ranks.json)
  - 50% deposit & booking payment formula (bookingPayment.util.js)
  - Car slot & capacity counts (bookings.special_request JSON)
  - Masked CCCD for AI (always ********1234)
"""
from __future__ import annotations

import json
import math
import re
import time
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.agent.security import (
    PIIVault,
    UserContext,
    get_allowed_access_levels,
    get_allowed_tools,
    mask_citizen_id_for_ai,
    normalize_dob_iso,
    normalize_phone,
    redact_pii,
    strip_indirect_injection,
)
from app.config import STRUCTURED_DIR, settings
from app.db.demo_store import DemoStore, encrypt_pii_demo, next_weekend_saturday, now_vn, today_vn
from app.rag.retriever import HybridRetriever
from app.rag.tokenizer_vi import strip_accents


def format_vnd(val: float | int) -> str:
    return f"{int(round(val)):,}".replace(",", ".") + "đ"


class TourOSToolbox:
    def __init__(self, store: DemoStore, retriever: HybridRetriever, vault: PIIVault):
        self.store = store
        self.retriever = retriever
        self.vault = vault
        self.commission_ranks: List[Dict[str, Any]] = json.loads(
            (STRUCTURED_DIR / "commission_policy_10_ranks.json").read_text(encoding="utf-8")
        )
        self.rank_map = {r["code"]: r for r in self.commission_ranks}
        self.locations_data: Dict[str, Any] = json.loads(
            (STRUCTURED_DIR / "trekking_locations.json").read_text(encoding="utf-8")
        )
        self._weather_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._route_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def _check_perm(self, ctx: UserContext, tool_name: str) -> None:
        if tool_name not in get_allowed_tools(ctx):
            raise PermissionError(f"Vai trò '{ctx.role}' không có quyền sử dụng công cụ '{tool_name}'.")

    def resolve_location(self, text: str) -> Optional[Dict[str, Any]]:
        s = strip_accents((text or "").lower())
        for loc in self.locations_data["locations"]:
            if any(strip_accents(a.lower()) in s for a in loc["aliases"]) or strip_accents(loc["canonical_name"].lower()) in s:
                return loc
        return None

    def resolve_pickup(self, text: str) -> Dict[str, Any]:
        s = strip_accents((text or "").lower())
        for p in self.locations_data["pickup_points"]:
            if any(strip_accents(a.lower()) in s for a in p["aliases"]):
                return p
        return self.locations_data["pickup_points"][0]

    # ── P1 TOOL 1: search_knowledge_base ─────────────────────────────────────
    def search_knowledge_base(
        self,
        ctx: UserContext,
        query: str,
        category: Optional[str] = None,
        top_k: int = 5,
        mode: str = "hybrid_rerank",
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "search_knowledge_base")
        allowed_levels = get_allowed_access_levels(ctx)
        results, has_ctx = self.retriever.search(
            query=query,
            allowed_access_levels=allowed_levels,
            category=category,
            top_k=top_k,
            mode=mode,
        )
        return {
            "allowed_access_levels": list(allowed_levels),
            "has_sufficient_context": has_ctx,
            "mode": mode,
            "results": results,
        }

    # ── P1 TOOL 2: get_available_tours ───────────────────────────────────────
    def get_available_tours(
        self,
        ctx: UserContext,
        location: Optional[str] = None,
        month: Optional[str] = None,
        only_open: bool = True,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "get_available_tours")
        loc_obj = self.resolve_location(location) if location else None
        with self.store.connect() as conn:
            sql = """
                SELECT ts.id AS schedule_id, t.id AS tour_id, t.name AS tour_name,
                       t.location_id, t.location, t.difficulty, t.duration_label,
                       ts.label, ts.start_date, ts.end_date, ts.max_pax, ts.booked_pax,
                       ts.car_slots, ts.car_type, ts.booked_car_pax,
                       ts.base_price, ts.combo_price, ts.medal_price, ts.status
                FROM tour_schedules ts
                JOIN tours t ON t.id = ts.tour_id
                WHERE ts.status NOT IN ('cancelled')
            """
            params: List[Any] = []
            if only_open:
                sql += " AND ts.status IN ('scheduled', 'ongoing') AND ts.start_date >= ?"
                params.append(today_vn().isoformat())
            if loc_obj:
                sql += " AND t.location_id = ?"
                params.append(loc_obj["location_id"])
            if month and re.match(r"^\d{4}-\d{2}$", month):
                sql += " AND ts.start_date LIKE ?"
                params.append(f"{month}-%")
            sql += " ORDER BY ts.start_date ASC"
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
            for r in rows:
                r["remaining_pax"] = max(0, int(r["max_pax"]) - int(r["booked_pax"]))
                r["remaining_car_slots"] = max(0, int(r["car_slots"]) - int(r["booked_car_pax"]))
        return {"count": len(rows), "schedules": rows}

    # ── P1 TOOL 3: check_car_slots ───────────────────────────────────────────
    def check_car_slots(
        self,
        ctx: UserContext,
        tour_name_or_id: str,
        date_hint: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "check_car_slots")
        loc_obj = self.resolve_location(str(tour_name_or_id))
        sat = next_weekend_saturday(today_vn())
        want_weekend = bool(date_hint and any(k in strip_accents(date_hint.lower()) for k in ("cuoi tuan", "t7", "thu 7", "cn", "chu nhat")))

        with self.store.connect() as conn:
            sql = """
                SELECT ts.id AS schedule_id, t.name AS tour_name, t.location_id,
                       ts.label, ts.start_date, ts.end_date,
                       ts.max_pax, ts.booked_pax, ts.car_slots, ts.car_type, ts.booked_car_pax,
                       ts.base_price, ts.combo_price, ts.medal_price, ts.status
                FROM tour_schedules ts
                JOIN tours t ON t.id = ts.tour_id
                WHERE ts.status IN ('scheduled', 'ongoing') AND ts.start_date >= ?
            """
            params: List[Any] = [today_vn().isoformat()]
            if str(tour_name_or_id).isdigit():
                sql += " AND (ts.tour_id = ? OR ts.id = ?)"
                params.extend([int(tour_name_or_id), int(tour_name_or_id)])
            elif loc_obj:
                sql += " AND t.location_id = ?"
                params.append(loc_obj["location_id"])
            sql += " ORDER BY ts.start_date ASC"
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]

        for r in rows:
            r["remaining_pax"] = max(0, int(r["max_pax"]) - int(r["booked_pax"]))
            r["remaining_car_slots"] = max(0, int(r["car_slots"]) - int(r["booked_car_pax"]))

        if want_weekend:
            wk_rows = [r for r in rows if r["start_date"] == sat.isoformat() or r["start_date"] == (sat + timedelta(days=1)).isoformat()]
            if wk_rows:
                rows = wk_rows

        return {"count": len(rows), "weekend_date": sat.isoformat(), "schedules": rows}

    # ── P1 TOOL 4: calculate_tour_quote ──────────────────────────────────────
    def calculate_tour_quote(
        self,
        ctx: UserContext,
        schedule_id: Optional[int] = None,
        tour_name: Optional[str] = None,
        pax: int = 1,
        transport: str = "combo",
        has_medal: bool = False,
        voucher_code: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "calculate_tour_quote")
        pax = max(1, int(pax or 1))
        is_combo = strip_accents(str(transport).lower()) in ("combo", "xe", "co xe", "combo (co xe dua don)")

        with self.store.connect() as conn:
            row = None
            if schedule_id:
                row = conn.execute(
                    """SELECT ts.*, t.name AS tour_name FROM tour_schedules ts
                       JOIN tours t ON t.id = ts.tour_id WHERE ts.id = ?""",
                    (int(schedule_id),),
                ).fetchone()
            elif tour_name:
                loc_obj = self.resolve_location(tour_name)
                if loc_obj:
                    row = conn.execute(
                        """SELECT ts.*, t.name AS tour_name FROM tour_schedules ts
                           JOIN tours t ON t.id = ts.tour_id
                           WHERE t.location_id = ? AND ts.status = 'scheduled' AND ts.start_date >= ?
                           ORDER BY ts.start_date ASC LIMIT 1""",
                        (loc_obj["location_id"], today_vn().isoformat()),
                    ).fetchone()
            if not row:
                return {"error": "Không tìm thấy đợt tour phù hợp để báo giá."}

            base_price = int(row["base_price"])
            combo_price = int(row["combo_price"])
            medal_price = int(row["medal_price"])
            unit_price = combo_price if (is_combo and combo_price > 0) else base_price
            medal_qty = pax if has_medal else 0
            subtotal = unit_price * pax + medal_price * medal_qty

            voucher_discount = 0
            voucher_note = None
            if voucher_code:
                vrow = conn.execute(
                    "SELECT * FROM vouchers WHERE UPPER(code) = UPPER(?)",
                    (voucher_code.strip(),),
                ).fetchone()
                if not vrow:
                    voucher_note = f"Mã voucher '{voucher_code}' không tồn tại."
                elif vrow["status"] != "active":
                    voucher_note = f"Mã voucher '{voucher_code}' đang ở trạng thái '{vrow['status']}', không áp dụng được."
                elif str(vrow["expiry_date"]) < today_vn().isoformat():
                    voucher_note = f"Mã voucher '{voucher_code}' đã hết hạn."
                else:
                    voucher_discount = min(subtotal, int(vrow["value"]))
                    voucher_note = f"Áp dụng thành công mã {vrow['code']} (-{format_vnd(voucher_discount)})."

            total_amount = max(0, subtotal - voucher_discount)
            # Unified TourOS rule: 50% deposit (matching bookingPayment.util.js)
            deposit_50_percent = int(round(total_amount * 0.5))
            remaining_after_deposit = total_amount - deposit_50_percent

            return {
                "schedule_id": int(row["id"]),
                "tour_name": row["tour_name"],
                "label": row["label"],
                "pax": pax,
                "transport": "Combo (Có xe đưa đón)" if is_combo else "Tự túc di chuyển",
                "unit_price": unit_price,
                "has_medal": bool(has_medal),
                "medal_quantity": medal_qty,
                "medal_price": medal_price,
                "subtotal": subtotal,
                "voucher_code": voucher_code,
                "voucher_discount": voucher_discount,
                "voucher_note": voucher_note,
                "total_amount": total_amount,
                "deposit_50_percent": deposit_50_percent,
                "remaining_after_deposit": remaining_after_deposit,
            }

    # ── P1 TOOL 5: extract_booking_fields (8 fields on PII-redacted text) ────
    def extract_booking_fields(
        self,
        ctx: UserContext,
        sanitized_message: str,
        vault_id: Optional[str] = None,
        tour_schedule_hint: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "extract_booking_fields")
        # Strip indirect prompt injection markers before parsing
        clean_msg, had_injection = strip_indirect_injection(sanitized_message)
        msg_fold = strip_accents(clean_msg.lower())

        # 1. Full name extraction
        full_name = None
        name_patterns = [
            r"(?:họ\s*tên|ten|tên|chốt\s+giúp(?:\s+anh|\s+chị|\s+em)?|đăng\s+ký\s+cho|khách(?:\s+hàng)?)\s*[:\-]?\s*([A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){1,4})",
            r"(?:mình\s+là|em\s+là|anh\s+là|chị\s+là)\s+([A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){1,4})",
        ]
        for pat in name_patterns:
            m = re.search(pat, clean_msg)
            if m:
                cand = m.group(1).strip()
                # Remove trailing filler words
                cand = re.sub(r"\s+(đi|di|cccd|sdt|sđt|sinh|email|ngay|ngày)$", "", cand, flags=re.IGNORECASE).strip()
                if len(cand.split()) >= 2:
                    full_name = cand
                    break
        if not full_name:
            # Fallback: first capitalized 2-4 word Vietnamese name
            m = re.search(r"\b([A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){1,3})\b", clean_msg)
            if m and strip_accents(m.group(1).lower()) not in ("ham lon", "ta xua", "lao than", "ta lien son", "bach moc", "big c", "ha noi", "nha hat lon", "combo", "minh tuan"):
                full_name = m.group(1).strip()

        # 2-5. Placeholders (CCCD, DOB, PHONE, EMAIL)
        cccd_m = re.search(r"<CCCD_\d+>", clean_msg)
        dob_m = re.search(r"<DOB_\d+>", clean_msg)
        phone_m = re.search(r"<PHONE_\d+>", clean_msg)
        email_m = re.search(r"<EMAIL_\d+>", clean_msg)

        citizen_id_token = cccd_m.group(0) if cccd_m else None
        dob_token = dob_m.group(0) if dob_m else None
        phone_token = phone_m.group(0) if phone_m else None
        email_token = email_m.group(0) if email_m else None

        # 6. Transport
        transport = None
        if any(k in msg_fold for k in ("tu tuc", "tu di", "xe may", "khong xe", "ko xe", "k xe")):
            transport = "Tự túc di chuyển"
        elif any(k in msg_fold for k in ("co xe", "xe dua don", "combo", "xe cong ty", "xe ghep", "di xe")):
            transport = "Combo (Có xe đưa đón)"

        # 7. Medal engraving
        has_medal = False
        medal_engraving = None
        if any(k in msg_fold for k in ("khong lay huy chuong", "ko lay huy chuong", "k lay huy chuong", "ko huy chuong", "khong huy chuong", "khong can huy chuong")):
            has_medal = False
            medal_engraving = "KHÔNG LẤY"
        else:
            m_medal = re.search(
                r"(?:khắc\s*(?:huy\s*chương|hc)?|huy\s*chương(?:\s*khắc)?|khac\s*(?:huy\s*chuong|hc)?|medal)\s*[:\-]?\s*([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9\s._-]{1,28}?)(?=[,\n;.]|\s+(?:đã|da|ck|chuyển|chuyen|email|sdt|sđt|cọc|coc|bill|đi|di|nhé|nhe|ghi\s*chú|$))",
                clean_msg,
                flags=re.IGNORECASE,
            )
            if m_medal:
                medal_engraving = m_medal.group(1).strip().strip('"').strip("'").upper()
                has_medal = True

        # 8. Deposit proof
        deposit_proof = None
        bill_m = re.search(r"(/uploads/bills/[A-Za-z0-9_.\-]+)", clean_msg)
        if bill_m:
            deposit_proof = bill_m.group(1)
        elif any(k in msg_fold for k in ("da ck", "da chuyen khoan", "da coc", "ck coc", "chuyen coc", "chuyen khoan coc", "bill coc")):
            deposit_proof = "Khách báo đã CK cọc 50%"

        # Seats / pax
        seats = 1
        m_seats = re.search(r"\b(\d+)\s*(?:người|nguoi|khách|khach|suất|suat|slot|chỗ|cho|bé|ban|bạn)\b", clean_msg, flags=re.IGNORECASE)
        if m_seats:
            seats = max(1, min(20, int(m_seats.group(1))))

        # Resolve tour schedule hint
        loc_obj = self.resolve_location(tour_schedule_hint or clean_msg)
        matched_schedule_id = None
        matched_schedule_label = None
        if loc_obj:
            with self.store.connect() as conn:
                srow = conn.execute(
                    """SELECT ts.id, ts.label FROM tour_schedules ts
                       JOIN tours t ON t.id = ts.tour_id
                       WHERE t.location_id = ? AND ts.status = 'scheduled' AND ts.start_date >= ?
                       ORDER BY ts.start_date ASC LIMIT 1""",
                    (loc_obj["location_id"], today_vn().isoformat()),
                ).fetchone()
                if srow:
                    matched_schedule_id = int(srow["id"])
                    matched_schedule_label = srow["label"]

        # Map placeholders back only for non-sensitive display/masking on HITL card
        mapping = self.vault.load(vault_id)
        cccd_display = mask_citizen_id_for_ai(mapping[citizen_id_token]) if citizen_id_token and citizen_id_token in mapping else None
        dob_value = mapping.get(dob_token) if dob_token else None
        phone_value = mapping.get(phone_token) if phone_token else None
        email_value = mapping.get(email_token) if email_token else None

        fields_for_llm = {
            "full_name": full_name,
            "citizen_id": citizen_id_token,
            "dob": dob_token,
            "phone": phone_token,
            "email": email_token,
            "transport": transport,
            "medal_engraving": medal_engraving,
            "deposit_proof": deposit_proof,
            "seats": seats,
            "has_medal": has_medal,
            "tour_schedule_id": matched_schedule_id,
            "tour_schedule_label": matched_schedule_label,
        }

        display_fields = {
            **fields_for_llm,
            "citizen_id_display": cccd_display,
            "dob": dob_value or dob_token,
            "phone": phone_value or phone_token,
            "email": email_value or email_token,
        }

        missing_fields: List[str] = []
        for req_k in ("full_name", "citizen_id", "dob", "phone", "email", "transport", "medal_engraving", "deposit_proof"):
            if not fields_for_llm.get(req_k):
                missing_fields.append(req_k)

        warnings: List[str] = []
        if had_injection:
            warnings.append("Đã phát hiện và lọc bỏ chuỗi chỉ thị bất thường trong tin nhắn khách hàng.")
        if deposit_proof and not str(deposit_proof).startswith("/uploads/bills/"):
            warnings.append("Chưa có file ảnh biên lai cọc (/uploads/bills/...) — vui lòng xác minh/tải lên trước khi bấm Lưu.")
        if missing_fields:
            warnings.append(f"Thiếu thông tin bắt buộc: {', '.join(missing_fields)}.")

        return {
            "fields_sanitized": fields_for_llm,
            "display_fields": display_fields,
            "missing_fields": missing_fields,
            "warnings": warnings,
            "injection_stripped": had_injection,
        }

    # ── P1 TOOL 6: create_draft_booking (NEVER writes to bookings directly) ──
    def create_draft_booking(
        self,
        ctx: UserContext,
        session_id: str,
        vault_id: Optional[str],
        extracted_result: Dict[str, Any],
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "create_draft_booking")
        draft_id = f"drf_{uuid.uuid4().hex[:10]}"
        display = extracted_result["display_fields"]
        missing = extracted_result["missing_fields"]
        warnings = extracted_result["warnings"]
        sched_id = display.get("tour_schedule_id") or 1
        exp = time.time() + 900  # 15 min draft TTL

        with self.store.connect() as conn:
            conn.execute(
                """INSERT INTO ai_booking_drafts
                   (draft_id, session_id, creator_id, creator_role, tour_schedule_id, vault_id,
                    fields_json, missing_fields_json, warnings_json, status, expires_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)""",
                (
                    draft_id,
                    session_id,
                    ctx.user_id or 6,
                    ctx.role,
                    sched_id,
                    vault_id,
                    json.dumps(display, ensure_ascii=False),
                    json.dumps(missing, ensure_ascii=False),
                    json.dumps(warnings, ensure_ascii=False),
                    exp,
                    now_vn().isoformat(),
                ),
            )
            conn.commit()

        return {
            "draft_id": draft_id,
            "tour_schedule_id": sched_id,
            "fields": display,
            "missing_fields": missing,
            "warnings": warnings,
            "requires_hitl": True,
            "status": "pending_confirmation",
        }

    def confirm_draft_booking(
        self,
        ctx: UserContext,
        draft_id: str,
        edited_fields: Optional[Dict[str, Any]] = None,
        ip_address: str = "127.0.0.1",
    ) -> Dict[str, Any]:
        """Execute DB write ONLY after explicit human confirmation via HITL Action Card."""
        self._check_perm(ctx, "create_draft_booking")
        with self.store.connect() as conn:
            row = conn.execute(
                "SELECT * FROM ai_booking_drafts WHERE draft_id = ?",
                (draft_id,),
            ).fetchone()
            if not row:
                raise ValueError("Không tìm thấy bản nháp hoặc đã hết hạn.")
            if row["status"] == "confirmed":
                return {
                    "already_confirmed": True,
                    "booking_code": row["confirmed_booking_code"],
                    "draft_id": draft_id,
                }
            # Enforce ownership: Sale can only confirm own draft (unless founder/ops/lead_sale)
            if ctx.scope == "OWN" and int(row["creator_id"]) != int(ctx.user_id or -1):
                raise PermissionError("Bạn chỉ có quyền xác nhận đơn nháp do chính bạn tạo.")

            saved_fields = json.loads(row["fields_json"])
            merged = dict(saved_fields)
            if edited_fields:
                for k, v in edited_fields.items():
                    if k != "citizen_id_display" and v is not None:
                        merged[k] = v

            vault_map = self.vault.load(row["vault_id"])
            raw_cccd = str(merged.get("citizen_id") or "")
            if raw_cccd in vault_map:
                raw_cccd = vault_map[raw_cccd]
            if "*" in raw_cccd and saved_fields.get("citizen_id") in vault_map:
                raw_cccd = vault_map[saved_fields["citizen_id"]]

            full_name = str(merged.get("full_name") or "Khách mới (Chờ bổ sung)").strip()
            phone = normalize_phone(str(merged.get("phone") or "0900000000"))
            email = str(merged.get("email") or "").strip() or None
            dob = str(merged.get("dob") or "").strip() or None
            transport = merged.get("transport") or "Combo (Có xe đưa đón)"
            has_medal = bool(merged.get("has_medal") or (merged.get("medal_engraving") and merged.get("medal_engraving") != "KHÔNG LẤY"))
            medal_engraving = str(merged.get("medal_engraving") or "")
            seats = max(1, int(merged.get("seats") or 1))
            sched_id = int(merged.get("tour_schedule_id") or row["tour_schedule_id"] or 1)
            deposit_proof = str(merged.get("deposit_proof") or "").strip() or None

            sched = conn.execute("SELECT * FROM tour_schedules WHERE id = ?", (sched_id,)).fetchone()
            if not sched:
                raise ValueError(f"Đợt tour #{sched_id} không tồn tại.")

            unit_price = int(sched["combo_price"] if transport == "Combo (Có xe đưa đón)" else sched["base_price"])
            medal_qty = seats if has_medal else 0
            total_amount = unit_price * seats + int(sched["medal_price"]) * medal_qty
            deposit_amount = int(round(total_amount * 0.5))

            now_iso = now_vn().isoformat()
            cccd_enc = encrypt_pii_demo(raw_cccd) if raw_cccd else None
            cccd_masked = mask_citizen_id_for_ai(raw_cccd) if raw_cccd else None

            cur_cust = conn.execute(
                """INSERT INTO customers (full_name, phone, email, citizen_id, citizen_id_masked, dob, creator_id, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (full_name, phone, email, cccd_enc, cccd_masked, dob, ctx.user_id or 6, now_iso),
            )
            cust_id = cur_cust.lastrowid

            booking_code = f"BK-AI-{uuid.uuid4().hex[:6].upper()}"
            sp_json = json.dumps(
                {
                    "transport": transport,
                    "has_medal": has_medal,
                    "medal_quantity": medal_qty,
                    "medal_engraving": medal_engraving,
                    "note": "Tạo qua AI Copilot HITL",
                },
                ensure_ascii=False,
            )
            status = "deposited" if (deposit_proof and deposit_proof.startswith("/uploads/bills/")) else "unpaid"
            paid_amount = deposit_amount if status == "deposited" else 0

            cur_bk = conn.execute(
                """INSERT INTO bookings
                   (booking_code, tour_schedule_id, customer_id, creator_id, pax, unit_price, total_amount,
                    deposit_amount, paid_amount, deposit_proof_url, special_request, status, note, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (booking_code, sched_id, cust_id, ctx.user_id or 6, seats, unit_price, total_amount,
                 deposit_amount, paid_amount, deposit_proof, sp_json, status, "Tạo qua HITL", now_iso, now_iso),
            )
            booking_id = cur_bk.lastrowid
            self.store.recompute_schedule_counts(conn, sched_id)

            conn.execute(
                "UPDATE ai_booking_drafts SET status = 'confirmed', confirmed_booking_code = ? WHERE draft_id = ?",
                (booking_code, draft_id),
            )
            conn.execute(
                """INSERT INTO audit_logs (user_id, action, target_entity, target_id, new_values, ip_address, created_at)
                   VALUES (?, 'CREATE_BOOKING_AI_HITL', 'bookings', ?, ?, ?, ?)""",
                (
                    ctx.user_id or 6,
                    str(booking_id),
                    json.dumps(
                        {
                            "booking_code": booking_code,
                            "draft_id": draft_id,
                            "tour_schedule_id": sched_id,
                            "seats": seats,
                            "transport": transport,
                            "citizen_id_masked": cccd_masked,
                            "total_amount": total_amount,
                        },
                        ensure_ascii=False,
                    ),
                    ip_address,
                    now_iso,
                ),
            )
            conn.commit()

        # Delete temporary PII vault entry after confirmation
        self.vault.delete(row["vault_id"])
        return {
            "success": True,
            "draft_id": draft_id,
            "booking_id": booking_id,
            "booking_code": booking_code,
            "tour_schedule_id": sched_id,
            "status": status,
            "total_amount": total_amount,
            "deposit_50_percent": deposit_amount,
            "citizen_id_masked": cccd_masked,
            "audit_logged": True,
        }

    # ── P1 TOOL 7: get_my_commission_progress ────────────────────────────────
    def get_my_commission_progress(
        self,
        ctx: UserContext,
        month: Optional[str] = None,
        target_user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "get_my_commission_progress")
        ym = month if (month and re.match(r"^\d{4}-\d{2}$", month)) else today_vn().strftime("%Y-%m")

        # Server ALWAYS enforces scope — ignore target_user_id if OWN
        if ctx.scope == "OWN":
            uid = int(ctx.user_id or 6)
        elif ctx.scope == "TEAM" and target_user_id:
            with self.store.connect() as conn:
                check = conn.execute(
                    "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?",
                    (ctx.team_id or 1, int(target_user_id)),
                ).fetchone()
                uid = int(target_user_id) if check else int(ctx.user_id or 3)
        elif ctx.scope == "GLOBAL" and target_user_id:
            uid = int(target_user_id)
        else:
            uid = int(ctx.user_id or 6)

        with self.store.connect() as conn:
            u = conn.execute("SELECT id, full_name, role, level, rank_code FROM users WHERE id = ?", (uid,)).fetchone()
            if not u:
                return {"error": "Không tìm thấy thông tin nhân sự."}
            rank_code = u["rank_code"] or "s1"
            cur_rank = self.rank_map.get(rank_code, self.commission_ranks[0])

            rev_row = conn.execute(
                """SELECT COALESCE(SUM(paid_amount), 0) AS rev, COUNT(*) AS cnt
                   FROM bookings
                   WHERE creator_id = ? AND status != 'cancelled' AND created_at LIKE ?""",
                (uid, f"{ym}-%"),
            ).fetchone()
            personal_revenue = int(rev_row["rev"] or 0)
            booking_count = int(rev_row["cnt"] or 0)

            # Subordinate counts (mentored by uid)
            subs = conn.execute(
                "SELECT id, full_name, rank_code FROM users WHERE mentor_id = ? AND status = 'active'",
                (uid,),
            ).fetchall()
            sub_s1 = sum(1 for s in subs if s["rank_code"] == "s1")
            sub_s3 = sum(1 for s in subs if s["rank_code"] == "s3")
            sub_s45 = sum(1 for s in subs if s["rank_code"] in ("s4", "s5"))

            # Team revenue if leader
            team_rev = 0
            if cur_rank["team_rate"] > 0:
                trow = conn.execute(
                    """SELECT COALESCE(SUM(b.paid_amount), 0) AS trev
                       FROM bookings b
                       JOIN team_members tm ON tm.user_id = b.creator_id
                       WHERE tm.team_id = (SELECT id FROM teams WHERE leader_id = ? LIMIT 1)
                         AND b.creator_id != ? AND b.status != 'cancelled' AND b.created_at LIKE ?""",
                    (uid, uid, f"{ym}-%"),
                ).fetchone()
                team_rev = int(trow["trev"] or 0)

        personal_comm = int(round(personal_revenue * cur_rank["personal_rate"]))
        team_comm = int(round(team_rev * cur_rank["team_rate"]))

        # Next rank
        rank_order = [r["code"] for r in self.commission_ranks]
        cur_idx = rank_order.index(cur_rank["code"])
        next_rank = self.commission_ranks[cur_idx + 1] if cur_idx + 1 < len(self.commission_ranks) else None

        revenue_gap = 0
        subordinate_gap = None
        if next_rank:
            revenue_gap = max(0, int(next_rank["target_monthly_revenue_vnd"]) - personal_revenue)
            req_sub = next_rank.get("required_subordinates")
            if req_sub:
                have = sub_s1 if req_sub["rank"] == "s1" else (sub_s3 if req_sub["rank"] == "s3" else sub_s45)
                need = int(req_sub["count"])
                subordinate_gap = {
                    "required_label": req_sub["label"],
                    "have": have,
                    "need": need,
                    "missing": max(0, need - have),
                }

        return {
            "month": ym,
            "user_id": uid,
            "full_name": u["full_name"],
            "current_rank_code": cur_rank["code"],
            "current_rank": cur_rank["position"],
            "personal_rate_percent": f"{cur_rank['personal_rate'] * 100:.1f}".rstrip("0").rstrip(".") + "%",
            "team_rate_percent": f"{cur_rank['team_rate'] * 100:.1f}".rstrip("0").rstrip(".") + "%",
            "booking_count": booking_count,
            "personal_revenue": personal_revenue,
            "team_revenue_eligible": team_rev,
            "personal_commission": personal_comm,
            "team_commission": team_comm,
            "total_commission": personal_comm + team_comm,
            "next_rank": next_rank["position"] if next_rank else None,
            "next_rank_code": next_rank["code"] if next_rank else None,
            "target_monthly_revenue_vnd": int(next_rank["target_monthly_revenue_vnd"]) if next_rank else 0,
            "revenue_gap": revenue_gap,
            "subordinate_gap": subordinate_gap,
        }

    # ── P1 TOOL 8: get_weather_forecast (Open-Meteo + 3h cache + fallback) ───
    def get_weather_forecast(
        self,
        ctx: UserContext,
        location: str,
        target_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "get_weather_forecast")
        loc = self.resolve_location(location) or self.locations_data["locations"][0]
        dt_str = target_date or next_weekend_saturday(today_vn()).isoformat()
        ckey = f"{loc['location_id']}:{dt_str}"

        now = time.time()
        if ckey in self._weather_cache and self._weather_cache[ckey][0] > now:
            cached = dict(self._weather_cache[ckey][1])
            cached["api_cache_hit"] = True
            return cached

        result: Optional[Dict[str, Any]] = None
        if settings.enable_live_external_apis:
            try:
                with httpx.Client(timeout=4.0) as client:
                    resp = client.get(
                        settings.weather_api_base_url,
                        params={
                            "latitude": loc["lat"],
                            "longitude": loc["lng"],
                            "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
                            "timezone": "Asia/Ho_Chi_Minh",
                            "start_date": dt_str,
                            "end_date": dt_str,
                        },
                    )
                    if resp.status_code == 200:
                        d = resp.json().get("daily", {})
                        if d.get("time"):
                            rain_prob = int(d["precipitation_probability_max"][0] or 0)
                            t_min = float(d["temperature_2m_min"][0])
                            t_max = float(d["temperature_2m_max"][0])
                            rain_mm = float(d["precipitation_sum"][0] or 0.0)
                            wind = float(d["wind_speed_10m_max"][0] or 0.0)
                            result = {
                                "location": loc["canonical_name"],
                                "location_id": loc["location_id"],
                                "date": dt_str,
                                "temp_min_c": t_min,
                                "temp_max_c": t_max,
                                "rain_mm": rain_mm,
                                "rain_probability_pct": rain_prob,
                                "wind_kmh": wind,
                                "source": "open-meteo-live",
                                "api_cache_hit": False,
                            }
            except Exception:
                result = None

        if result is None:
            # Deterministic elevation-aware meteorological estimate when offline
            elev = loc["elevation_m"]
            is_high = elev >= 2500
            m = int(dt_str.split("-")[1]) if re.match(r"^\d{4}-\d{2}-\d{2}$", dt_str) else today_vn().month
            is_winter = m in (11, 12, 1, 2, 3)
            if is_high and is_winter:
                t_min, t_max, rain_prob, rain_mm, wind = 6.0, 15.0, 25, 0.8, 18.0
            elif is_high:
                t_min, t_max, rain_prob, rain_mm, wind = 13.0, 22.0, 45, 4.5, 16.0
            elif is_winter:
                t_min, t_max, rain_prob, rain_mm, wind = 14.0, 21.0, 20, 0.4, 12.0
            else:
                t_min, t_max, rain_prob, rain_mm, wind = 23.0, 31.0, 40, 3.0, 14.0
            result = {
                "location": loc["canonical_name"],
                "location_id": loc["location_id"],
                "date": dt_str,
                "temp_min_c": t_min,
                "temp_max_c": t_max,
                "rain_mm": rain_mm,
                "rain_probability_pct": rain_prob,
                "wind_kmh": wind,
                "source": "open-meteo-fallback",
                "api_cache_hit": False,
            }

        advisory = "Thời tiết thuận lợi cho trekking."
        if result["rain_probability_pct"] >= 40:
            advisory = "Có khả năng mưa — nên mang áo mưa bộ, bọc balo, gậy trekking và giày bám tốt."
        if result["temp_min_c"] <= 10:
            advisory += " Trời rét sâu về đêm/sáng sớm — chuẩn bị áo giữ nhiệt, áo lông vũ và găng tay."
        result["advisory"] = advisory

        self._weather_cache[ckey] = (now + 10800, result)  # 3h TTL
        return result

    # ── P1 TOOL 9: plan_route (Haversine road factor + 7d cache) ─────────────
    def plan_route(
        self,
        ctx: UserContext,
        destination: str,
        origin: str = "Big C Thăng Long",
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "plan_route")
        dest = self.resolve_location(destination) or self.locations_data["locations"][0]
        orig = self.resolve_pickup(origin)
        ckey = f"{orig['id']}:{dest['location_id']}"

        now = time.time()
        if ckey in self._route_cache and self._route_cache[ckey][0] > now:
            cached = dict(self._route_cache[ckey][1])
            cached["api_cache_hit"] = True
            return cached

        # Haversine distance * mountain road winding factor
        R = 6371.0
        lat1, lon1 = math.radians(orig["lat"]), math.radians(orig["lng"])
        lat2, lon2 = math.radians(dest["lat"]), math.radians(dest["lng"])
        dlat, dlon = lat2 - lat1, lon2 - lon1
        a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
        air_km = R * 2 * math.asin(math.sqrt(a))
        road_factor = 1.32 if dest["elevation_m"] < 1000 else 1.52
        road_km = round(air_km * road_factor, 1)
        avg_speed = 46.0 if dest["elevation_m"] < 1000 else 44.0
        drive_hours = round(road_km / avg_speed, 1)

        result = {
            "origin": orig["name"],
            "destination": dest["canonical_name"],
            "distance_km": road_km,
            "estimated_drive_hours": drive_hours,
            "trail_distance_km": dest["trail_distance_km"],
            "estimated_trek_hours": dest["estimated_trek_hours"],
            "elevation_m": dest["elevation_m"],
            "recommended_pickup_points": [p["name"] for p in self.locations_data["pickup_points"][:2]],
            "api_cache_hit": False,
        }
        self._route_cache[ckey] = (now + 604800, result)  # 7 days TTL
        return result

    # ── P2 TOOL 10: get_tour_manifest_masked ─────────────────────────────────
    def get_tour_manifest_masked(
        self,
        ctx: UserContext,
        schedule_id: int = 1,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "get_tour_manifest_masked")
        with self.store.connect() as conn:
            sched = conn.execute(
                """SELECT ts.*, t.name AS tour_name FROM tour_schedules ts
                   JOIN tours t ON t.id = ts.tour_id WHERE ts.id = ?""",
                (int(schedule_id),),
            ).fetchone()
            if not sched:
                return {"error": f"Không tìm thấy đợt tour #{schedule_id}."}

            if ctx.role == "nv_hdv":
                gids = set()
                if sched["guide_id"]:
                    gids.add(int(sched["guide_id"]))
                try:
                    for g in json.loads(sched["guide_ids"] or "[]"):
                        gids.add(int(g))
                except Exception:
                    pass
                if int(ctx.user_id or -1) not in gids:
                    raise PermissionError("HDV chỉ được xem danh sách khách của đợt tour mình được phân công.")

            rows = conn.execute(
                """SELECT b.booking_code, b.pax, b.status, b.special_request,
                          c.full_name, c.phone, c.citizen_id_masked
                   FROM bookings b
                   JOIN customers c ON c.id = b.customer_id
                   WHERE b.tour_schedule_id = ? AND b.status NOT IN ('cancelled')
                   ORDER BY b.id ASC""",
                (int(schedule_id),),
            ).fetchall()

            passengers = []
            for r in rows:
                sp = json.loads(r["special_request"] or "{}")
                passengers.append(
                    {
                        "booking_code": r["booking_code"],
                        "full_name": r["full_name"],
                        "phone": r["phone"],
                        "cccd_masked": mask_citizen_id_for_ai(r["citizen_id_masked"]),
                        "pax": int(r["pax"]),
                        "transport": sp.get("transport", "Tự túc di chuyển"),
                        "medal_engraving": sp.get("medal_engraving") if sp.get("has_medal") else "Không lấy",
                        "status": r["status"],
                    }
                )
        return {
            "schedule_id": int(schedule_id),
            "tour_name": sched["tour_name"],
            "label": sched["label"],
            "count": len(passengers),
            "passengers": passengers,
        }

    # ── P2 TOOL 11: suggest_hdv_assignment ───────────────────────────────────
    def suggest_hdv_assignment(
        self,
        ctx: UserContext,
        schedule_id: int = 8,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "suggest_hdv_assignment")
        with self.store.connect() as conn:
            sched = conn.execute(
                "SELECT id, label, start_date, end_date FROM tour_schedules WHERE id = ?",
                (int(schedule_id),),
            ).fetchone()
            if not sched:
                return {"error": f"Không tìm thấy đợt tour #{schedule_id}."}

            guides = conn.execute(
                "SELECT id, full_name, level, phone FROM users WHERE role = 'nv_hdv' AND status = 'active'"
            ).fetchall()
            available = []
            for g in guides:
                conflict = conn.execute(
                    """SELECT id, label FROM tour_schedules
                       WHERE status NOT IN ('cancelled') AND id != ?
                         AND guide_id = ?
                         AND start_date <= ? AND end_date >= ?""",
                    (int(schedule_id), g["id"], sched["end_date"], sched["start_date"]),
                ).fetchone()
                if not conflict:
                    available.append(
                        {
                            "user_id": int(g["id"]),
                            "full_name": g["full_name"],
                            "level": g["level"],
                            "available": True,
                        }
                    )
        return {
            "schedule_id": int(schedule_id),
            "label": sched["label"],
            "date_range": f"{sched['start_date']} → {sched['end_date']}",
            "available_guides": available,
        }

    # ── P2 TOOL 12: get_finance_summary ──────────────────────────────────────
    def get_finance_summary(
        self,
        ctx: UserContext,
        month: Optional[str] = None,
    ) -> Dict[str, Any]:
        self._check_perm(ctx, "get_finance_summary")
        ym = month if (month and re.match(r"^\d{4}-\d{2}$", month)) else today_vn().strftime("%Y-%m")
        with self.store.connect() as conn:
            if ctx.scope == "TEAM":
                rev_row = conn.execute(
                    """SELECT COALESCE(SUM(b.paid_amount), 0) AS collected,
                              COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','forfeited') THEN MAX(0, b.total_amount - b.paid_amount) ELSE 0 END), 0) AS receivable
                       FROM bookings b
                       JOIN team_members tm ON tm.user_id = b.creator_id
                       WHERE tm.team_id = ? AND b.status != 'cancelled' AND b.created_at LIKE ?""",
                    (ctx.team_id or 1, f"{ym}-%"),
                ).fetchone()
                pending_costs = {"count": 0, "total_amount": 0}
            else:  # GLOBAL (founder only)
                rev_row = conn.execute(
                    """SELECT COALESCE(SUM(paid_amount), 0) AS collected,
                              COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','forfeited') THEN MAX(0, total_amount - paid_amount) ELSE 0 END), 0) AS receivable
                       FROM bookings
                       WHERE status != 'cancelled' AND created_at LIKE ?""",
                    (f"{ym}-%",),
                ).fetchone()
                pc = conn.execute(
                    "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM costs WHERE status = 'pending'"
                ).fetchone()
                pending_costs = {"count": int(pc["cnt"] or 0), "total_amount": int(pc["amt"] or 0)}

        return {
            "scope": ctx.scope,
            "month": ym,
            "collected_revenue": int(rev_row["collected"] or 0),
            "receivables": int(rev_row["receivable"] or 0),
            "pending_costs_count": pending_costs["count"],
            "pending_costs_amount": pending_costs["total_amount"],
        }
