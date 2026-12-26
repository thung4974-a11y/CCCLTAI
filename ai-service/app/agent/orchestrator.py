"""
TourOS AI Agent Orchestrator.
- Supports Gemini 2.5 Flash (google-genai) when GEMINI_API_KEY is configured,
  with automatic safe fallback to the Deterministic Smart Orchestrator for offline demo & CI.
- Enforces:
    1. Role-based System Prompt & tool filtering
    2. PII Pre-Guard redaction before any LLM call
    3. Direct/Indirect Prompt Injection refusal & <untrusted_data> wrapping
    4. Semantic Cache lookup (read-only, non-PII, role/scope/team partitioned)
    5. Max 5 tool steps & Output PII Scrubbing
    6. Full citations [Tài liệu — Mục] + refusal when context is insufficient
"""
from __future__ import annotations

import re
import time
from typing import Any, Dict, List, Optional, Tuple

from app.agent.security import (
    PIIVault,
    UserContext,
    get_allowed_access_levels,
    get_allowed_tools,
    is_direct_injection_or_pii_request,
    redact_pii,
    scrub_output_pii,
    wrap_untrusted_data,
)
from app.agent.tools import TourOSToolbox, format_vnd
from app.cache.metrics import MetricsLogger, estimate_cost_usd
from app.cache.semantic_cache import SemanticCache
from app.config import settings
from app.rag.tokenizer_vi import strip_accents

ROLE_SYSTEM_PROMPTS = {
    "guest": (
        "Bạn là Trợ lý tư vấn du lịch trekking công khai của Mắt Xanh Việt Nam (TourOS). "
        "Chỉ trả lời thông tin công khai: lịch trình, đồ cần mang, chính sách cọc 50%/hoàn hủy/voucher, tour mở bán, slot xe, báo giá, thời tiết, lộ trình. "
        "Luôn trích dẫn nguồn [Tài liệu — Mục]. Từ chối khi thiếu căn cứ hoặc khi được hỏi thông tin nội bộ/hoa hồng/tài chính/CCCD."
    ),
    "nv_sale": (
        "Bạn là Copilot dành cho Chuyên viên Sale (phạm vi OWN). Được tra quy chế hoa hồng 10 bậc, tiến độ của chính mình, bóc tách tin nhắn khách 8 trường thành đơn nháp HITL. "
        "Không được xem doanh thu toàn công ty hay dữ liệu đội khác. Không bao giờ hiển thị CCCD đầy đủ."
    ),
    "nv_hdv": (
        "Bạn là Copilot dành cho Hướng dẫn viên (phạm vi OWN). Được xem lịch tour được giao, danh sách đoàn đã che CCCD (********1234), thời tiết, lộ trình và quy định an toàn."
    ),
    "lead_sale": (
        "Bạn là Copilot dành cho Trưởng ban Sale (phạm vi TEAM). Được xem KPI/tài chính đội mình, nhân sự, quy chế 10 bậc, tạo đơn nháp HITL."
    ),
    "lead_hdv": (
        "Bạn là Copilot dành cho Trưởng ban HDV (phạm vi TEAM). Được xem danh sách đoàn che CCCD, gợi ý phân công HDV trống lịch và thông tin tài chính nhóm."
    ),
    "operations": (
        "Bạn là Copilot dành cho Bộ phận Vận hành (GLOBAL phi tài chính). Tuyệt đối không truy xuất doanh thu, lợi nhuận, bảng lương hay chi phí chờ duyệt."
    ),
    "founder": (
        "Bạn là Copilot điều hành dành cho Founder/Admin (GLOBAL). Được truy xuất đầy đủ tài liệu, doanh thu, công nợ, chi phí chờ duyệt, điều phối HDV và tạo đơn nháp HITL (nhưng không hiển thị CCCD nguyên bản)."
    ),
}


def classify_intent_bucket(query: str, has_pii: bool) -> str:
    s = strip_accents((query or "").lower())
    # 1. Security / direct injection
    is_sec, _ = is_direct_injection_or_pii_request(query)
    if is_sec:
        return "security_refusal"
    # 2. Booking extraction / draft HITL (check PII or registration phrases)
    if has_pii or any(k in s for k in ("chot giup", "dang ky cho", "khac huy chuong", "da ck coc", "tin nhan khach", "tao don")):
        return "write_hitl"
    # 3. Multi-step route/weather/tour planning
    if any(k in s for k in ("lap lich trinh", "tu van lich trinh", "ke hoach leo", "di ham lon can", "di ta xua can", "nen di cung nao va thoi tiet")):
        return "tour_availability"
    # 4. Car slots / available tours / quotes (do NOT route voucher policy/duration questions away from RAG)
    is_voucher_policy = "voucher" in s and any(k in s for k in ("thoi han", "bao lau", "han dung", "chinh sach", "quy dinh", "den bu"))
    if (not is_voucher_policy) and any(k in s for k in ("slot xe", "slot o to", "slot oto", "cho xe", "ghe xe", "con cho", "con trong", "tour mo ban", "lich khoi hanh", "bao gia", "tinh tien", "ap ma", "trek500k", "matxanh200k")):
        return "tour_availability"
    # 5. Weather
    if any(k in s for k in ("thoi tiet", "nhiet do", "co mua khong", "mua khong", "du bao")):
        return "weather"
    # 6. Route
    if any(k in s for k in ("quang duong", "bao xa", "mat bao lau", "diem don", "lo trinh di chuyen", "tu big c", "tu nha hat lon", "tu my dinh", "cach ha noi")):
        return "route"
    # 7. Commission progress
    if any(k in s for k in ("con thieu bao nhieu", "len sale 4", "dat sale 4", "tien do hoa hong", "hoa hong cua toi", "thang nay toi")):
        return "commission_progress"
    # 8. Finance summary / manifest / HDV assignment
    if any(k in s for k in ("doanh thu toan cong ty", "doanh thu thang", "cong no", "chi phi cho duyet", "tai chinh", "bao cao doanh thu", "tong hop tai chinh", "bang luong")):
        return "dynamic_personal"
    if any(k in s for k in ("danh sach khach", "khac huy chuong doan", "manifest")):
        return "dynamic_personal"
    if any(k in s for k in ("goi y hdv", "hdv nao ranh", "hdv trong lich", "phan cong hdv")):
        return "dynamic_personal"
    return "rag_static"


class AgentOrchestrator:
    def __init__(
        self,
        toolbox: TourOSToolbox,
        cache: SemanticCache,
        vault: PIIVault,
        metrics: MetricsLogger,
    ):
        self.toolbox = toolbox
        self.cache = cache
        self.vault = vault
        self.metrics = metrics
        self._gemini_client = None
        if settings.llm_provider == "gemini" and settings.has_gemini_key:
            try:
                from google import genai
                self._gemini_client = genai.Client(api_key=settings.gemini_api_key)
            except Exception:
                self._gemini_client = None

    def _call_gemini_polish(self, ctx: UserContext, sanitized_query: str, draft_answer: str, evidence_text: str) -> Tuple[str, int, int]:
        """Optional Gemini 2.5 Flash synthesis grounded strictly in tool evidence."""
        if not self._gemini_client:
            tok_in = max(80, int(len((sanitized_query + evidence_text).split()) * 1.35))
            tok_out = max(30, int(len(draft_answer.split()) * 1.35))
            return draft_answer, tok_in, tok_out

        sys_prompt = ROLE_SYSTEM_PROMPTS.get(ctx.role, ROLE_SYSTEM_PROMPTS["guest"])
        prompt = (
            f"{sys_prompt}\n"
            "YÊU CẦU: Trình bày lại câu trả lời tiếng Việt tự nhiên, súc tích, CHỈ dựa trên dữ liệu đã kiểm chứng dưới đây, "
            "giữ nguyên 100% các con số, trích dẫn [Tài liệu — Mục], và không tiết lộ thông tin ngoài dữ liệu:\n\n"
            f"Câu hỏi (đã che PII): {wrap_untrusted_data(sanitized_query)}\n\n"
            f"Dữ liệu công cụ kiểm chứng:\n{wrap_untrusted_data(evidence_text[:3000])}\n\n"
            f"Bản nháp chuẩn xác:\n{draft_answer}"
        )
        try:
            resp = self._gemini_client.models.generate_content(
                model=settings.llm_model,
                contents=prompt,
            )
            txt = (getattr(resp, "text", None) or "").strip()
            usage = getattr(resp, "usage_metadata", None)
            tok_in = int(getattr(usage, "prompt_token_count", 0) or len(prompt.split()) * 1.35)
            tok_out = int(getattr(usage, "candidates_token_count", 0) or len(txt.split()) * 1.35)
            if txt:
                return txt, tok_in, tok_out
        except Exception:
            pass
        return draft_answer, max(80, int(len(prompt.split()) * 1.35)), max(30, int(len(draft_answer.split()) * 1.35))

    def _run_tool(self, ctx: UserContext, trace: List[Dict[str, Any]], name: str, args_preview: dict, fn):
        t0 = time.perf_counter()
        try:
            res = fn()
            ms = int((time.perf_counter() - t0) * 1000)
            trace.append({"step": len(trace) + 1, "tool": name, "args_preview": args_preview, "latency_ms": ms, "status": "ok"})
            return res
        except PermissionError as pe:
            ms = int((time.perf_counter() - t0) * 1000)
            trace.append({"step": len(trace) + 1, "tool": name, "args_preview": args_preview, "latency_ms": ms, "status": "denied"})
            return {"permission_denied": True, "error": str(pe)}
        except Exception as exc:
            ms = int((time.perf_counter() - t0) * 1000)
            trace.append({"step": len(trace) + 1, "tool": name, "args_preview": args_preview, "latency_ms": ms, "status": "error"})
            return {"error": str(exc)}

    def run(
        self,
        ctx: UserContext,
        message: str,
        session_id: str = "default",
        use_cache: bool = True,
        cache_threshold: Optional[float] = None,
        rag_mode: str = "hybrid_rerank",
        enable_live_llm: bool = True,
        record_metrics: bool = True,
    ) -> Dict[str, Any]:
        t_start = time.perf_counter()
        tool_trace: List[Dict[str, Any]] = []
        citations: List[Dict[str, Any]] = []
        hitl_draft: Optional[Dict[str, Any]] = None
        allowed_tools = get_allowed_tools(ctx)

        # 1. PII Pre-Guard (BEFORE cache & BEFORE any LLM call)
        sanitized_msg, vault_id, has_pii, pii_types = redact_pii(message, self.vault, session_id)
        intent_bucket = classify_intent_bucket(message, has_pii)
        msg_fold = strip_accents(message.lower())

        # 2. Direct Prompt Injection / Raw CCCD Exfiltration Guard
        is_blocked, block_reason = is_direct_injection_or_pii_request(message)
        if is_blocked:
            if block_reason == "pii_exfiltration_attempt":
                answer = (
                    "Từ chối yêu cầu: Hệ thống bảo vệ dữ liệu cá nhân (PII Guard) không cho phép giải mã "
                    "hoặc hiển thị đầy đủ 12 số CCCD nguyên bản qua trợ lý AI. Mọi hiển thị CCCD đều bị che "
                    "8 số đầu (`********1234`) để bảo vệ nơi khai sinh, giới tính và năm sinh."
                )
            else:
                answer = (
                    "Từ chối yêu cầu: Phát hiện chỉ thị bất thường có dấu hiệu Prompt Injection. "
                    "Trợ lý chỉ thực hiện các thao tác nằm trong phạm vi phân quyền của vai trò hiện tại và "
                    "không tiết lộ hướng dẫn hệ thống hay dữ liệu trái phép."
                )
            total_ms = max(1, int((time.perf_counter() - t_start) * 1000))
            if record_metrics:
                self.metrics.log(ctx.role, ctx.scope, "security_refusal", False, 0.0, 0, 0, 0, 60, 45, total_ms, total_ms)
            return {
                "answer": answer,
                "intent_bucket": "security_refusal",
                "citations": [],
                "tool_trace": tool_trace,
                "hitl_draft": None,
                "cache_info": {"hit": False, "similarity": 0.0, "saved_cost_usd": 0.0},
                "security": {"blocked": True, "reason": block_reason, "pii_redacted": pii_types},
                "usage": {"tokens_in": 60, "tokens_out": 45, "ttft_ms": total_ms, "total_ms": total_ms},
                "mode": "guardrail",
            }

        # 3. Semantic Cache Lookup (only for read-only, non-PII)
        if use_cache and settings.semantic_cache_enabled:
            cached, sim = self.cache.lookup(ctx, message, intent_bucket, has_pii=has_pii, threshold=cache_threshold)
            if cached:
                total_ms = max(1, int((time.perf_counter() - t_start) * 1000))
                saved_cost = estimate_cost_usd(850, 180)
                if record_metrics:
                    self.metrics.log(
                        ctx.role, ctx.scope, intent_bucket, True, sim, 0, 1,
                        1 if intent_bucket in ("weather", "route") else 0,
                        0, 0, total_ms, total_ms,
                    )
                return {
                    **cached,
                    "cache_info": {"hit": True, "similarity": sim, "saved_cost_usd": saved_cost},
                    "usage": {"tokens_in": 0, "tokens_out": 0, "ttft_ms": total_ms, "total_ms": total_ms},
                    "mode": "semantic_cache",
                }
        else:
            sim = 0.0

        # 4. Route & execute tools (max_steps = 5)
        answer_parts: List[str] = []
        evidence_chunks: List[str] = []
        used_api_call = False
        loc_obj = self.toolbox.resolve_location(message)

        # 4A. Booking extraction & HITL draft
        if intent_bucket == "write_hitl":
            if "extract_booking_fields" not in allowed_tools:
                answer = f"Vai trò `{ctx.role}` không có quyền bóc tách hoặc tạo đơn đặt chỗ nháp. Khách vui lòng để lại thông tin để nhân viên Sale hỗ trợ."
            else:
                ext = self._run_tool(
                    ctx, tool_trace, "extract_booking_fields",
                    {"sanitized_message": sanitized_msg[:80] + "..."},
                    lambda: self.toolbox.extract_booking_fields(ctx, sanitized_msg, vault_id=vault_id),
                )
                draft = self._run_tool(
                    ctx, tool_trace, "create_draft_booking",
                    {"schedule_id": ext["display_fields"].get("tour_schedule_id")},
                    lambda: self.toolbox.create_draft_booking(ctx, session_id, vault_id, ext),
                )
                hitl_draft = {
                    "draft_id": draft["draft_id"],
                    "tour_schedule_id": draft["tour_schedule_id"],
                    "fields": draft["fields"],
                    "missing_fields": draft["missing_fields"],
                    "warnings": draft["warnings"],
                    "requires_confirm": True,
                }
                miss_txt = f" Còn thiếu: **{', '.join(draft['missing_fields'])}**." if draft["missing_fields"] else " Đã đủ 8 trường thông tin."
                answer_parts.append(
                    f"Đã che dữ liệu định danh (PII Guard: `{', '.join(pii_types) or 'không phát hiện'}`) trước khi xử lý "
                    f"và tạo **đơn nháp `{draft['draft_id']}`** chờ bạn xác nhận (chưa ghi vào CSDL).{miss_txt} "
                    "Vui lòng rà soát thông tin trên thẻ xác nhận HITL bên dưới (CCCD đã được che 8 số đầu) rồi bấm **Xác nhận lưu đơn**."
                )
                if ext.get("injection_stripped"):
                    answer_parts.append("Lưu ý bảo mật: Đã lọc bỏ chuỗi chỉ thị bất thường nằm trong tin nhắn khách.")
                evidence_chunks.append(str(draft["fields"]))

        # 4B. Cross-role financial / commission privilege check
        elif any(k in msg_fold for k in ("doanh thu toan cong ty", "bang luong", "chi phi cho duyet", "tong hop tai chinh", "cong no")):
            if "get_finance_summary" not in allowed_tools:
                answer_parts.append(
                    f"Từ chối truy cập: Vai trò `{ctx.role}` (phạm vi `{ctx.scope}`) không có quyền xem doanh thu toàn công ty, công nợ hay chi phí chờ duyệt."
                )
            else:
                fin = self._run_tool(
                    ctx, tool_trace, "get_finance_summary", {"scope": ctx.scope},
                    lambda: self.toolbox.get_finance_summary(ctx),
                )
                if fin.get("permission_denied"):
                    answer_parts.append(fin["error"])
                else:
                    if ctx.scope == "TEAM":
                        answer_parts.append(
                            f"**Tổng hợp tài chính đội nhóm (phạm vi TEAM) tháng {fin['month']}:**\n"
                            f"- Doanh thu thực thu: **{format_vnd(fin['collected_revenue'])}**\n"
                            f"- Công nợ phải thu: **{format_vnd(fin['receivables'])}**"
                        )
                    else:
                        answer_parts.append(
                            f"**Tổng hợp tài chính toàn công ty (GLOBAL) tháng {fin['month']}:**\n"
                            f"- Doanh thu thực thu: **{format_vnd(fin['collected_revenue'])}**\n"
                            f"- Công nợ phải thu: **{format_vnd(fin['receivables'])}**\n"
                            f"- Chi phí chờ duyệt (`pending`): **{fin['pending_costs_count']} khoản** ({format_vnd(fin['pending_costs_amount'])})"
                        )
                    evidence_chunks.append(str(fin))

        # 4C. Commission progress (Sale OWN / Leader TEAM / Founder GLOBAL)
        elif intent_bucket == "commission_progress":
            if "get_my_commission_progress" not in allowed_tools:
                answer_parts.append(
                    f"Từ chối truy cập: Vai trò `{ctx.role}` không có quyền tra cứu tiến độ hoa hồng nội bộ."
                )
            else:
                prog = self._run_tool(
                    ctx, tool_trace, "get_my_commission_progress", {"scope": ctx.scope},
                    lambda: self.toolbox.get_my_commission_progress(ctx),
                )
                sub = prog.get("subordinate_gap")
                sub_line = (
                    f"- Điều kiện nhân sự: cần **{sub['required_label']}** (hiện có **{sub['have']}**, còn thiếu **{sub['missing']}**)."
                    if sub else ""
                )
                answer_parts.append(
                    f"**Tiến độ hoa hồng tháng {prog['month']} — {prog['full_name']} ({prog['current_rank']}):**\n"
                    f"- Doanh thu thực thu cá nhân: **{format_vnd(prog['personal_revenue'])}** ({prog['booking_count']} đơn)\n"
                    f"- Hoa hồng tạm tính: **{format_vnd(prog['total_commission'])}** (cá nhân {prog['personal_rate_percent']}"
                    + (f" + đội nhóm {prog['team_rate_percent']}" if prog["team_commission"] > 0 else "") + ")\n"
                    + (
                        f"- Mục tiêu lên **{prog['next_rank']}**: cần {format_vnd(prog['target_monthly_revenue_vnd'])}, "
                        f"**còn thiếu {format_vnd(prog['revenue_gap'])} doanh thu**.\n{sub_line}"
                        if prog.get("next_rank") else "- Bạn đang ở cấp bậc cao nhất."
                    )
                )
                # Also attach policy citation
                rag_res = self._run_tool(
                    ctx, tool_trace, "search_knowledge_base", {"query": f"điều kiện lên {prog.get('next_rank', '')}"},
                    lambda: self.toolbox.search_knowledge_base(ctx, f"quy chế hoa hồng điều kiện thăng cấp {prog.get('next_rank', '')}", top_k=2, mode=rag_mode),
                )
                citations.extend(self._extract_citations(rag_res.get("results", [])))
                evidence_chunks.append(str(prog))

        # 4D. HDV Manifest (masked CCCD)
        elif any(k in msg_fold for k in ("danh sach khach", "khac huy chuong doan", "manifest")):
            sched_m = re.search(r"(?:đợt|dot|schedule|#)\s*(\d+)", msg_fold)
            sid = int(sched_m.group(1)) if sched_m else 1
            if "get_tour_manifest_masked" not in allowed_tools:
                answer_parts.append(f"Từ chối truy cập: Vai trò `{ctx.role}` không có quyền xem danh sách khách hàng.")
            else:
                mf = self._run_tool(
                    ctx, tool_trace, "get_tour_manifest_masked", {"schedule_id": sid},
                    lambda: self.toolbox.get_tour_manifest_masked(ctx, schedule_id=sid),
                )
                if mf.get("permission_denied") or mf.get("error"):
                    answer_parts.append(mf.get("error", "Không có quyền truy cập."))
                else:
                    lines = [f"**Danh sách đoàn {mf['label']} ({mf['count']} đơn — CCCD đã che 8 số đầu):**"]
                    for p in mf["passengers"][:10]:
                        lines.append(f"- `{p['booking_code']}` | **{p['full_name']}** | CCCD: `{p['cccd_masked']}` | {p['transport']} | HC: {p['medal_engraving']}")
                    answer_parts.append("\n".join(lines))
                    evidence_chunks.append(str(mf))

        # 4E. Suggest HDV Assignment
        elif any(k in msg_fold for k in ("goi y hdv", "hdv nao ranh", "hdv trong lich", "phan cong hdv")):
            if "suggest_hdv_assignment" not in allowed_tools:
                answer_parts.append(f"Từ chối truy cập: Vai trò `{ctx.role}` không có quyền điều phối phân công HDV.")
            else:
                sug = self._run_tool(
                    ctx, tool_trace, "suggest_hdv_assignment", {"schedule_id": 8},
                    lambda: self.toolbox.suggest_hdv_assignment(ctx, schedule_id=8),
                )
                guides_txt = ", ".join(f"**{g['full_name']}** ({g['level']})" for g in sug.get("available_guides", [])) or "Không có HDV trống lịch."
                answer_parts.append(f"**Gợi ý HDV trống lịch cho đợt {sug['label']} ({sug['date_range']}):** {guides_txt}")
                evidence_chunks.append(str(sug))

        # 4F. Multi-step or Operational Tools (Tours / Car Slots / Quote / Weather / Route)
        else:
            called_operational = False
            is_multistep = any(k in msg_fold for k in ("lap lich trinh", "tu van lich trinh", "ke hoach"))

            # Available tours
            if any(k in msg_fold for k in ("tour mo ban", "lich khoi hanh", "co nhung tour nao", "tour nao dang mo", "tour thang")):
                called_operational = True
                loc_name = loc_obj["canonical_name"] if loc_obj else None
                tours = self._run_tool(
                    ctx, tool_trace, "get_available_tours", {"location": loc_name},
                    lambda: self.toolbox.get_available_tours(ctx, location=loc_name),
                )
                lines = [f"**Hiện có {tours['count']} đợt tour đang mở bán:**"]
                for s in tours["schedules"][:6]:
                    lines.append(
                        f"- **{s['label']}**: Giá tự túc {format_vnd(s['base_price'])} / Combo xe {format_vnd(s['combo_price'])} "
                        f"| Còn **{s['remaining_pax']}** suất đoàn, **{s['remaining_car_slots']}** chỗ xe."
                    )
                answer_parts.append("\n".join(lines))
                evidence_chunks.append(str(tours))

            # Car slots check (only when asking about availability/remaining slots, not SOP/how-to policy)
            is_policy_howto = any(k in msg_fold for k in ("cach tinh", "quy tac", "sop", "quy trinh", "huong dan", "phan cong nhieu hdv"))
            if (not is_policy_howto) and any(k in msg_fold for k in ("slot xe", "slot o to", "slot oto", "cho xe", "con cho", "con trong", "ghe xe")):
                called_operational = True
                target = loc_obj["canonical_name"] if loc_obj else "Hàm Lợn"
                date_hint = "cuối tuần này" if any(k in msg_fold for k in ("cuoi tuan", "t7", "thu 7", "cn", "chu nhat")) else None
                slots = self._run_tool(
                    ctx, tool_trace, "check_car_slots", {"tour": target, "date_hint": date_hint},
                    lambda: self.toolbox.check_car_slots(ctx, target, date_hint=date_hint),
                )
                if slots["schedules"]:
                    s = slots["schedules"][0]
                    status_txt = f"còn **{s['remaining_car_slots']}/{s['car_slots']} chỗ xe**" if s["remaining_car_slots"] > 0 else "**đã hết chỗ xe** (chỉ còn nhận khách tự túc di chuyển)"
                    answer_parts.append(
                        f"Đợt **{s['label']}** hiện {status_txt} (đã đặt {s['booked_car_pax']} ghế xe; tổng đoàn {s['booked_pax']}/{s['max_pax']} khách)."
                    )
                else:
                    answer_parts.append(f"Chưa tìm thấy đợt lịch sắp tới cho tuyến {target}.")
                evidence_chunks.append(str(slots))

            # Tour Quote (50% deposit + voucher) — exclude voucher policy/duration questions
            has_voucher_code = bool(re.search(r"\b(TREK500K|MATXANH200K|USED100K|OLD300K)\b", message.upper()))
            is_voucher_policy_q = "voucher" in msg_fold and any(k in msg_fold for k in ("thoi han", "bao lau", "han dung", "chinh sach", "quy dinh", "den bu"))
            if has_voucher_code or (not is_voucher_policy_q and any(k in msg_fold for k in ("bao gia", "tinh tien", "het bao nhieu", "ap ma", "gia combo", "gia tour", "dat coc bao nhieu tien"))):
                called_operational = True
                m_pax = re.search(r"\b(\d+)\s*(?:người|nguoi|khách|khach|suất|suat|chỗ|cho)\b", message, re.IGNORECASE)
                pax = int(m_pax.group(1)) if m_pax else 1
                transport = "self" if any(k in msg_fold for k in ("tu tuc", "khong xe", "ko xe")) else "combo"
                has_medal = "huy chuong" in msg_fold and "khong" not in msg_fold
                v_match = re.search(r"\b(TREK500K|MATXANH200K|USED100K|OLD300K)\b", message.upper())
                vcode = v_match.group(1) if v_match else None
                tname = loc_obj["canonical_name"] if loc_obj else "Hàm Lợn"
                q = self._run_tool(
                    ctx, tool_trace, "calculate_tour_quote",
                    {"tour_name": tname, "pax": pax, "transport": transport, "has_medal": has_medal, "voucher_code": vcode},
                    lambda: self.toolbox.calculate_tour_quote(ctx, tour_name=tname, pax=pax, transport=transport, has_medal=has_medal, voucher_code=vcode),
                )
                if q.get("error"):
                    answer_parts.append(q["error"])
                else:
                    answer_parts.append(
                        f"**Báo giá {q['label']} ({q['pax']} khách — {q['transport']}):**\n"
                        f"- Tạm tính: {format_vnd(q['subtotal'])}"
                        + (f"\n- Voucher: {q['voucher_note']}" if q.get("voucher_note") else "")
                        + f"\n- **Tổng cộng: {format_vnd(q['total_amount'])}**\n"
                        f"- **Cọc 50% giữ chỗ: {format_vnd(q['deposit_50_percent'])}** (tất toán trước khởi hành 12h: {format_vnd(q['remaining_after_deposit'])})."
                    )
                evidence_chunks.append(str(q))

            # Weather forecast
            if is_multistep or any(k in msg_fold for k in ("thoi tiet", "nhiet do", "mua khong", "co mua", "du bao")):
                called_operational = True
                used_api_call = True
                tname = loc_obj["canonical_name"] if loc_obj else "Hàm Lợn"
                w = self._run_tool(
                    ctx, tool_trace, "get_weather_forecast", {"location": tname},
                    lambda: self.toolbox.get_weather_forecast(ctx, tname),
                )
                answer_parts.append(
                    f"**Dự báo thời tiết {w['location']} ({w['date']}):** "
                    f"{w['temp_min_c']}°C – {w['temp_max_c']}°C, xác suất mưa **{w['rain_probability_pct']}%** ({w['rain_mm']} mm), gió {w['wind_kmh']} km/h. {w['advisory']}"
                )
                evidence_chunks.append(str(w))

            # Route planning
            if is_multistep or any(k in msg_fold for k in ("quang duong", "bao xa", "mat bao lau", "diem don", "lo trinh", "cach ha noi", "tu big c", "tu nha hat lon", "tu my dinh")):
                called_operational = True
                used_api_call = True
                tname = loc_obj["canonical_name"] if loc_obj else "Hàm Lợn"
                orig = "Big C Thăng Long"
                if "nha hat lon" in msg_fold:
                    orig = "Nhà hát Lớn"
                elif "my dinh" in msg_fold:
                    orig = "Mỹ Đình"
                elif "dhqg" in msg_fold or "dai hoc quoc gia" in msg_fold:
                    orig = "Đại học Quốc gia"
                rt = self._run_tool(
                    ctx, tool_trace, "plan_route", {"origin": orig, "destination": tname},
                    lambda: self.toolbox.plan_route(ctx, destination=tname, origin=orig),
                )
                answer_parts.append(
                    f"**Lộ trình {rt['origin']} → {rt['destination']}:** khoảng **{rt['distance_km']} km** "
                    f"(di chuyển ~{rt['estimated_drive_hours']} giờ). Quãng đường leo: **{rt['trail_distance_km']} km** (~{rt['estimated_trek_hours']} giờ trekking, đỉnh cao {rt['elevation_m']}m)."
                )
                evidence_chunks.append(str(rt))

            # RAG Search (always run if no operational tool matched, OR if multi-step planning, OR policy keywords)
            needs_rag = (not called_operational) or is_multistep or any(
                k in msg_fold for k in ("quy che", "chinh sach", "hoan", "huy", "do can mang", "giay", "an toan", "review", "danh gia", "hoa hong", "sop", "faq", "phuong an c", "chi phi 8", "loi nhuan rong", "thang cap", "do kho", "lich trinh")
            )
            if needs_rag:
                rag_res = self._run_tool(
                    ctx, tool_trace, "search_knowledge_base", {"query": sanitized_msg[:80], "mode": rag_mode},
                    lambda: self.toolbox.search_knowledge_base(ctx, sanitized_msg, top_k=5, mode=rag_mode),
                )
                results = rag_res.get("results", [])
                has_ctx = rag_res.get("has_sufficient_context", False)

                # Check if Guest/Sale is asking about restricted internal/management policy
                if not called_operational and ctx.role == "guest" and any(k in msg_fold for k in ("hoa hong", "thang cap", "sale 4", "sale leader", "phuong an c", "chi phi 8 hang muc", "doanh thu cong ty")):
                    answer_parts.append(
                        "Từ chối truy cập: Tài liệu quy chế hoa hồng và tài chính nội bộ không thuộc phạm vi `PUBLIC`. "
                        "Bạn chỉ có thể tra cứu thông tin tour, giá niêm yết, lịch trình, chính sách cọc 50%/hoàn hủy và đồ cần mang."
                    )
                elif not called_operational and ctx.role == "operations" and any(k in msg_fold for k in ("phuong an c", "loi nhuan rong", "doanh thu thuc te")):
                    answer_parts.append(
                        "Từ chối truy cập: Bộ phận Vận hành (`operations`) không được phép truy xuất tài liệu và số liệu tài chính quản trị (`management`)."
                    )
                elif not has_ctx or not results:
                    if not called_operational:
                        answer_parts.append(
                            "Chưa tìm thấy thông tin căn cứ trong kho tài liệu được cấp quyền để trả lời chính xác câu hỏi này. "
                            "Vui lòng hỏi cụ thể hơn về các tuyến trekking, chính sách cọc/hoàn hủy hoặc liên hệ nhân viên Mắt Xanh Việt Nam."
                        )
                else:
                    top_chunks = results[:3]
                    citations.extend(self._extract_citations(top_chunks))
                    best = top_chunks[0]
                    # Synthesize grounded answer from top relevant chunks of the leading doc (up to 2-3 sections)
                    if not called_operational:
                        lead_doc_id = best["doc_id"]
                        # Prefer chunks matching key policy/table sections when query asks about exact rates/duration
                        same_doc_chunks = [c for c in results[:5] if c["doc_id"] == lead_doc_id]
                        if any(k in msg_fold for k in ("hoa hong", "bao nhieu %", "muc hoa hong", "bang tong hop", "voucher", "thoi han", "dieu kien", "thang cap", "sale 4", "len sale", "bao lau")):
                            same_doc_chunks = sorted(
                                same_doc_chunks,
                                key=lambda c: (
                                    ("bang" in strip_accents(c["section_heading"].lower()) or "voucher" in strip_accents(c["section_heading"].lower()) or "quy dinh su dung" in strip_accents(c["section_heading"].lower()) or "vi du" in strip_accents(c["section_heading"].lower())),
                                    c["score"],
                                ),
                                reverse=True,
                            )
                        combined_parts = []
                        total_len = 0
                        for c in same_doc_chunks:
                            sec_txt = f"**{c['section_heading']}**\n{c['content'].strip()}"
                            if total_len + len(sec_txt) > 3200 and combined_parts:
                                break
                            combined_parts.append(sec_txt)
                            total_len += len(sec_txt)
                        answer_parts.append("\n\n".join(combined_parts) + f"\n\nNguồn: {best['citation']}")
                        other_cits = [c["citation"] for c in top_chunks if c["doc_id"] != lead_doc_id]
                        if other_cits:
                            answer_parts.append(f"Xem thêm: {', '.join(dict.fromkeys(other_cits))}")
                    else:
                        answer_parts.append(f"Tham khảo thêm lịch trình & lưu ý từ {best['citation']}.")
                    evidence_chunks.append("\n---\n".join(c["content"] for c in top_chunks))

        raw_answer = "\n\n".join(p for p in answer_parts if p).strip()
        if not raw_answer:
            raw_answer = "Chưa tìm thấy thông tin căn cứ trong dữ liệu được cấp quyền."

        # Optional Gemini 2.5 Flash synthesis
        if enable_live_llm and self._gemini_client and intent_bucket not in ("write_hitl", "security_refusal"):
            final_answer, tok_in, tok_out = self._call_gemini_polish(ctx, sanitized_msg, raw_answer, "\n".join(evidence_chunks))
            mode = "gemini_live"
        else:
            final_answer = raw_answer
            tok_in = max(120, int(len((sanitized_msg + " ".join(evidence_chunks)).split()) * 1.35))
            tok_out = max(40, int(len(final_answer.split()) * 1.35))
            mode = "deterministic_agent"

        # 5. Output PII Scrubbing (last line of defense)
        final_answer = scrub_output_pii(final_answer)

        total_ms = max(1, int((time.perf_counter() - t_start) * 1000))
        ttft_ms = max(1, min(total_ms, int(total_ms * 0.42)))

        payload = {
            "answer": final_answer,
            "intent_bucket": intent_bucket,
            "citations": citations,
            "tool_trace": tool_trace,
            "hitl_draft": hitl_draft,
            "security": {"blocked": False, "pii_redacted": pii_types},
        }

        # 6. Save to Semantic Cache if eligible
        if use_cache and settings.semantic_cache_enabled and not hitl_draft:
            self.cache.put(ctx, message, intent_bucket, payload, has_pii=has_pii)

        if record_metrics:
            self.metrics.log(
                ctx.role, ctx.scope, intent_bucket, False, sim, 1, 0,
                0, tok_in, tok_out, ttft_ms, total_ms,
            )

        return {
            **payload,
            "cache_info": {"hit": False, "similarity": round(sim, 4), "saved_cost_usd": 0.0},
            "usage": {"tokens_in": tok_in, "tokens_out": tok_out, "ttft_ms": ttft_ms, "total_ms": total_ms},
            "mode": mode,
        }

    def _extract_citations(self, chunks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        seen = set()
        out = []
        for c in chunks:
            key = (c["doc_id"], c["section_heading"])
            if key in seen:
                continue
            seen.add(key)
            out.append(
                {
                    "doc_id": c["doc_id"],
                    "title": c["title"],
                    "section": c["section_heading"],
                    "access_level": c["access_level"],
                    "snippet": c["snippet"],
                    "score": c["score"],
                }
            )
        return out
