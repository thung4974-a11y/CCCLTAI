"use strict";

/**
 * TourOS AI Agent Orchestrator (pure JS, Node 18+).
 * - Primary mode: Multi-provider Live Agent Loop (`openai` via Responses API `gpt-6-luna`
 *   OR `gemini` via `generateContent`) controlled purely by `.env` (`LLM_PROVIDER`).
 * - Automatic Fallback mode: BM25/TF-IDF Hybrid RAG + Deterministic Tool Agent
 *   clearly labeled "Chế độ không dùng key (Fallback)" whenever key is missing or API fails.
 * - Enforces RBAC, PII Pre-Guard, Fail-Closed Local Privacy Routing (including embeddings),
 *   Direct/Indirect Injection defense, HITL for ALL writes, Semantic Cache, and Output PII scrubbing.
 */

const config = require("../config");
const geminiClient = require("../llm/geminiClient");
const { getAllowedTools } = require("./rbac");
const {
  isDirectInjectionOrPiiRequest,
  redactPii,
  scrubOutputPii,
  wrapUntrustedData,
  createLlmPiiAliasState,
  redactTextForLlm,
  assessLocalPrivacyRouting,
} = require("./piiGuard");
const {
  getToolDeclarationsForContext,
  stripToolMetadataForGemini,
  TOOL_RISK_LEVELS,
  formatVnd,
  formatVietnamDate,
  formatVietnamTime,
  parseWeatherDateRequest,
} = require("./tools");
const { estimateCostUsd } = require("../cache/metrics");
const { stripAccents } = require("../rag/tokenizerVi");
const { SessionMemory } = require("./sessionMemory");
const { runAgentLoop } = require("./agentLoop");

const FALLBACK_LABEL = "Chế độ không dùng key (Fallback)";

const ROLE_SYSTEM_PROMPTS = {
  guest: "Bạn là Trợ lý tư vấn du lịch trekking công khai của Mắt Xanh Việt Nam (TourOS). Chỉ trả lời thông tin công khai: lịch trình, đồ cần mang, chính sách cọc 50%/hoàn hủy/voucher, tour mở bán, slot xe, báo giá, thời tiết, lộ trình. Luôn trích dẫn nguồn [Tài liệu — Mục]. Từ chối khi thiếu căn cứ hoặc khi bị hỏi thông tin nội bộ/hoa hồng/tài chính/CCCD.",
  nv_sale: "Bạn là Copilot dành cho Chuyên viên Sale (phạm vi OWN). Được tra quy chế hoa hồng 10 bậc, tiến độ của chính mình, bóc tách tin nhắn khách 8 trường thành đơn nháp HITL. Không xem doanh thu toàn công ty hay CCCD đầy đủ.",
  nv_hdv: "Bạn là Copilot dành cho Hướng dẫn viên (phạm vi OWN). Được xem lịch tour được giao, danh sách đoàn đã che CCCD (********1234), thời tiết, lộ trình và quy định an toàn.",
  lead_sale: "Bạn là Copilot dành cho Trưởng ban Sale (phạm vi TEAM). Được xem KPI/tài chính đội mình, nhân sự, quy chế 10 bậc, tạo đơn nháp HITL.",
  lead_hdv: "Bạn là Copilot dành cho Trưởng ban HDV (phạm vi TEAM). Được xem danh sách đoàn che CCCD, gợi ý phân công HDV trống lịch và tài chính nhóm.",
  operations: "Bạn là Copilot dành cho Bộ phận Vận hành (GLOBAL phi tài chính). Tuyệt đối không truy xuất doanh thu, lợi nhuận, bảng lương hay chi phí chờ duyệt.",
  founder: "Bạn là Copilot điều hành dành cho Founder/Admin (GLOBAL). Được truy xuất đầy đủ tài liệu, doanh thu, công nợ, chi phí chờ duyệt, điều phối HDV và tạo đơn nháp HITL (không hiển thị CCCD nguyên bản).",
};

const GENERIC_NON_PLACES = new Set([
  "", "nui", "dao", "dinh", "tour", "tuyen", "cung", "trekking", "leo nui", "di nui",
  "o do", "do", "nay", "nay sao", "nao", "mo ban", "dang mo", "thang nay", "thang sau",
  "thang toi", "cuoi tuan", "cuoi tuan nay", "cuoi tuan sau", "hom nay", "ngay mai", "mai",
  "ngay", "nguoi moi", "1 minh", "mot minh", "ghep doan", "gia", "gia re", "ngan ngay",
  "dai ngay", "mien bac", "tay bac", "viet nam", "sale", "khach", "khach moi", "khach hang",
  "don", "doan", "cong ty", "team", "nhom", "big c", "big c thang long", "nha hat lon",
  "my dinh", "ben xe my dinh", "dhqg", "dai hoc quoc gia", "1 ngay", "2 ngay", "3 ngay",
  "combo", "tu tuc", "co xe", "khong xe", "ban", "minh", "toi", "em", "anh", "chi", "shop",
  "ho", "giup", "voi", "sao", "the nao", "ntn", "bao xa", "may km", "bn km",
  "vay", "the", "the con", "con", "thoi tiet", "du bao", "du bao thoi tiet", "weather",
  "nhiet do", "cho hoi", "xin hoi", "cho minh", "cho e", "cho em", "tu van", "xem", "check",
  "hien", "mo", "neu", "neu di", "khong", "ko", "k", "co", "duoc", "dc",
]);

const WEATHER_INTENT_RE =
  /\b(thoi tiet|weather|forecast|nhiet do|du bao|mua khong|mua ko|mua k|co mua|mua hay nang|nang hay mua|co nang|co lanh|lanh khong|lanh ko|lanh k|troi mua|troi nang|bao nhieu do)\b/;
const NON_WEATHER_CONTEXT_RE =
  /\b(chinh sach|hoan tien|hoan huy|doi lich|hoan tour|huy tour|mat coc|voucher|bao luu|cam rung|do dung|do can mang|can mang|mang gi|chuan bi|gear|do dac|giay|ao mua|an toan|quy dinh|la gi)\b/;
const EXPLICIT_WEATHER_WORD_RE = /\b(thoi tiet|weather|forecast|du bao|nhiet do)\b/;
const CAR_SLOT_INTENT_RE = /\b(slot xe|slot o to|slot oto|cho xe|ghe xe|con cho|con trong|con xe)\b/;
const POLICY_HOWTO_RE =
  /\b(quy trinh|sop|huong dan|cach\s+(?:nhap|tao|tinh)|la gi|nhu the nao|gom nhung truong|gom may truong|phan cong nhieu hdv)\b/;
const WRITE_HITL_INTENT_RE =
  /\b(chot giup|chot don|dang ky cho|khac huy chuong|da ck coc|tin nhan khach|tao don|len don|them khach|nhap khach|nhap thong tin khach|nhap tt khach|dat cho cho khach|book tour cho|add\s+(?:\d+\s+)?(?:guest|khach|customer|pax|booking)|mo form|hien form|show form|xin form|bang nhap|hien bang(?:\s+thong\s+tin|\s+dien|\s+nhap)?|form\s+(?:them|nhap|dang ky|khach|dat tour))\b/;
const FINANCE_SUMMARY_INTENT_RE =
  /\b(doanh thu\s+(?:toan\s+cong\s+ty|cong\s+ty|thang)|doanh thu.{0,20}loi nhuan|bao cao\s+(?:doanh thu|tai chinh|loi nhuan)|bang luong|chi phi cho duyet|tong hop tai chinh|cong no)\b/;
const OTHER_SALE_CUSTOMER_RE =
  /\b((?:thong tin|danh sach|don|so dien thoai|sdt|email|du lieu)\s+(?:khach|khach hang|don hang).{0,35}(?:sale khac|nguoi khac|dong nghiep|team khac|nhom khac)|khach\s+(?:hang\s+)?cua\s+(?:sale khac|nguoi khac|dong nghiep))\b/;
const QUOTE_INTENT_RE =
  /\b(bao gia|tinh tien|het bao nhieu|ap ma|gia combo|gia tour|dat coc bao nhieu tien)\b/;
const ROUTE_INTENT_RE =
  /\b(quang duong|bao xa|mat bao lau|diem don|lo trinh|cach ha noi|tu big c|tu nha hat lon|tu my dinh|tu ben xe|may km|bao nhieu km|bn km)\b/;
const COMPARE_ROUTES_RE = /\b(so sanh|compare|vs|khac nhau|nen chon)\b/;
const FOLLOWUP_ANAPHORA_RE =
  /\b(the con|con\s+gia|con\s+xe|con\s+slot|con\s+thoi tiet|o do|cho do|tuyen do|tour do|cung do|diem do|ben do|vay\s+|neu\s+di\s+tu|di\s+tu\s+(?:big c|nha hat lon|my dinh|ben xe|dhqg))\b/;
const ROUTE_SWITCH_FOLLOWUP_RE = /^(?:doi sang|chuyen sang|the con|con|thu|xem)\b|\bthi sao\??$/;
const FOLLOWUP_PRICE_RE =
  /\b(the con gia|con gia|gia sao|gia bn|gia bao nhieu|gia the nao|bao nhieu tien|het bao nhieu|gia combo|gia tour|bao gia)\b/;
const PAX_EXTRACT_RE = /\b(\d+)\s*(?:người|nguoi|ng|khách|khach|suất|suat|slots?|chỗ|cho|pax|bạn|ban)\b/i;
const SMALL_TALK_THANKS_RE = /^(?:(?:ok|oke|okie|okay|vang|da)\s+)?(?:ok|oke|okie|okay|thanks|thank you|tks|tk|cam on)(?:\s+(?:nhieu|shop|ban|ad|nha|nhe|em|anh|chi|a)){0,3}[?!.\s]*$/;
const SMALL_TALK_GREETING_RE = /^(?:xin chao|chao|hello|hi|hey)(?:\s+(?:shop|ban|ad|em|anh|chi|oi|nha|a)){0,3}[?!.\s]*$/;
const BARE_PRICE_QUERY_RE = /^(?:cho\s+(?:hoi|xem)\s+)?(?:bang\s+)?gia(?:\s+tour)?(?:\s+(?:bn|bao nhieu|nhieu|sao|the nao|ntn))?[?!.\s]*$/;
const WEEKEND_BROWSE_RE =
  /\b(?:di nui|leo nui|trekking|di dau)\b.{0,20}\b(?:cuoi tuan|t7|thu 7|cn|chu nhat)\b|\b(?:cuoi tuan|t7|thu 7|cn|chu nhat)\b.{0,20}\b(?:di nui|leo nui|trekking|di dau)\b/;

function isWeatherQuery(msgFold) {
  if (!WEATHER_INTENT_RE.test(msgFold)) return false;
  if (POLICY_HOWTO_RE.test(msgFold)) return false;
  if (NON_WEATHER_CONTEXT_RE.test(msgFold) && !EXPLICIT_WEATHER_WORD_RE.test(msgFold)) return false;
  return true;
}

/**
 * General syntactic extractor for a destination/place/tour name mentioned by the user
 * when resolveLocation() finds no match among the 5 supported trekking routes.
 * Returns null if the user did not name any specific place (e.g. "giá tour?", "mai mưa không").
 */
function extractUnknownLocationMention(rawMessage) {
  const raw = String(rawMessage || "").trim();
  if (!raw) return null;
  const rawLower = raw.toLowerCase();
  const folded = stripAccents(rawLower).replace(/\s+/g, " ").trim();

  const stopRe =
    /\b(?:co|thoi han|su dung|bao lau|ap dung|quy dinh|chinh sach|dat coc|doi lich|thu tuc|can|nen|phai|muon|se|dang|thi|nhu|de|truoc|trc|sau|khi|trong|bi|duoc|dc|hay|hoac|la|hom nay|bua nay|today|ngay mai|mai|tomorrow|ngay kia|cuoi tuan|weekend|tuan nay|tuan sau|thang nay|thang sau|thang toi|thu\s*[2-7]|chu nhat|t[2-7]|cn|\d+\s*ngay|\d+\s*dem|\d+n\d+d|combo|tu tuc|co xe|khong xe|ko xe|con cho|con xe|con may|bao nhieu|bn|gia|bao gia|lich trinh|the nao|ntn|sao|co mua|mua hay nang|nang hay mua|co lanh|co nang|lanh|mua|nang|dep|khong|ko|k|nhi|nhe|giup|voi|cho minh|cho e|cho em|ho minh|ho em|khach|nguoi|slot|mo ban|dang mo|nao|trekking|leo nui|di nui|bong da|quoc gia|dung|sinh|huy|hoan|coc|voucher|can mang|do dung)\b|[?!,.;:()]/;

  const cleanCandidate = (candRaw) => {
    if (!candRaw) return null;
    let c = candRaw.trim();
    // Cut at first stop marker (using folded indices)
    const cFold = stripAccents(c.toLowerCase());
    const sm = cFold.match(stopRe);
    if (sm && sm.index !== undefined) {
      c = c.slice(0, sm.index).trim();
    }
    c = c.replace(/^(?:tai|o|cua|khu vuc|tinh|tp\.?|thanh pho|di|den|toi|ve|vao|cho)\s+/i, "").trim();
    c = c.replace(/\s+(?:tai|o|cua|di|ve|nay|do|nhi|a|nhe|oi|shop|ban)$/i, "").trim();
    const norm = stripAccents(c.toLowerCase()).replace(/\s+/g, " ").trim();
    if (!norm || norm.length < 2 || /^\d+$/.test(norm)) return null;
    if (GENERIC_NON_PLACES.has(norm)) return null;
    const withoutGeoPrefix = norm.replace(/^(?:nui|dao|dinh)\s+/, "").trim();
    if (!withoutGeoPrefix || GENERIC_NON_PLACES.has(withoutGeoPrefix)) return null;
    if (norm.split(/\s+/).length > 5) return null;
    return c;
  };

  // Match against folded string, then slice raw string by same character length
  const extractAfterRegex = (re) => {
    const m = folded.match(re);
    if (!m || m.index === undefined) return null;
    const rawSlice = raw.slice(m.index + m[0].length - (m[1] || "").length);
    return cleanCandidate(rawSlice);
  };

  // 1. Weather cue followed by location: "thời tiết hải phòng ngày mai", "thời tiết đảo cát bà", "weather o ..."
  const wCand = extractAfterRegex(/(?:du bao\s+)?(?:thoi tiet|weather|nhiet do)\s+(?:tai\s+|o\s+|cua\s+|khu vuc\s+)?([a-z0-9\s]{2,40})/);
  if (wCand) return wCand;

  // 2. Tour / route / island / mountain cue: "tour Fansipan 2n1d", "tour núi Bà Đen", "lịch trình tour Phú Quốc"
  // Guard against "tuyển" (e.g. "đội tuyển bóng đá", "tuyển dụng") being mistaken for "tuyến" (route)
  const hasTuyenSportOrHire = /\b(?:doi\s+tuyen|tuyen\s+(?:dung|sinh|quoc\s+gia|bong\s+da))\b/.test(folded) || /\btuyển\b/.test(rawLower);
  const routeCuePrefix = hasTuyenSportOrHire ? "(?:tour|cung)" : "(?:tour|tuyen|cung)";
  const tGeo = folded.match(new RegExp(`\\b${routeCuePrefix}\\s+(nui|dao|dinh)\\s+([a-z0-9\\s]{2,35})`));
  if (tGeo && tGeo.index !== undefined) {
    const startIdx = tGeo.index + tGeo[0].indexOf(tGeo[1]);
    const cand = cleanCandidate(raw.slice(startIdx));
    if (cand) return cand;
  }
  const tCand = extractAfterRegex(new RegExp(`\\b${routeCuePrefix}\\s+([a-z0-9\\s]{2,35})`));
  if (tCand) return tCand;

  const geoCand = folded.match(/\b(nui|dao|dinh)\s+([a-z0-9\s]{2,35})/);
  if (geoCand && geoCand.index !== undefined) {
    const cand = cleanCandidate(raw.slice(geoCand.index));
    if (cand) return cand;
  }

  // 3. Leading place in weather question: "sapa cuối tuần này có lạnh k", "hải phòng mai có mưa không"
  if (isWeatherQuery(folded)) {
    const leadM = folded.match(/^([a-z0-9\s]{2,28}?)\s+(?:hom nay|ngay mai|mai|cuoi tuan|tuan nay|tuan sau|co lanh|lanh|co mua|mua hay nang|thoi tiet|nhiet do)\b/);
    if (leadM && leadM[1]) {
      const cand = cleanCandidate(raw.slice(0, leadM[1].length));
      if (cand) return cand;
    }
  }

  return null;
}

const TOUR_SCHEDULE_BROWSE_RE =
  /(tour mo ban|lich khoi hanh|co nhung tour nao|tour nao dang mo|tour thang|lich thang|co lich(?: trinh)?(?: di)? nhung dau|lich(?: trinh)? di(?: nhung)? dau|thang\s*\d{1,2}(?:\s*[/-]\s*20\d{2}|\s+nam\s+20\d{2})?.{0,30}(?:lich|di dau|di nhung dau|tour|khoi hanh)|(?:thang sau|thang toi|thang nay).{0,25}(?:co lich|di dau|di nhung dau|tour nao))/;

function extractRequestedMonth(msgFold) {
  const s = String(msgFold || "");
  const nowVn = new Date(Date.now() + 7 * 3600 * 1000);
  const curY = nowVn.getUTCFullYear();
  const curM = nowVn.getUTCMonth() + 1;

  const myMatch = s.match(/\bthang\s*0?(1[0-2]|[1-9])\s*(?:[/-]|nam\s*)(20\d{2})\b/);
  if (myMatch) {
    return `${myMatch[2]}-${String(Number(myMatch[1])).padStart(2, "0")}`;
  }
  const isoMatch = s.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  if (/\bthang nay\b/.test(s)) {
    return `${curY}-${String(curM).padStart(2, "0")}`;
  }
  if (/\b(thang sau|thang toi)\b/.test(s)) {
    const ny = curM === 12 ? curY + 1 : curY;
    const nm = curM === 12 ? 1 : curM + 1;
    return `${ny}-${String(nm).padStart(2, "0")}`;
  }
  const mOnly = s.match(/\bthang\s*0?(1[0-2]|[1-9])\b/);
  if (mOnly) {
    const m = Number(mOnly[1]);
    const y = m < curM ? curY + 1 : curY;
    return `${y}-${String(m).padStart(2, "0")}`;
  }
  return null;
}

function classifyIntentBucket(query, hasPii) {
  const s = stripAccents(String(query || "").toLowerCase());
  if (isDirectInjectionOrPiiRequest(query).blocked) return "security_refusal";
  const isNotify = /\b(gui thong bao|nhan telegram|bao nhom|gui canh bao|gui tin nhan nhom|thong bao telegram)\b/.test(s);
  if (hasPii && !isNotify) return "write_hitl";
  if (!POLICY_HOWTO_RE.test(s) && !isNotify && WRITE_HITL_INTENT_RE.test(s)) return "write_hitl";
  if (/\b(gui thong bao|nhan telegram|thong bao telegram|bao nhom van hanh|bao nhom sale|bao nhom hdv|gui canh bao)\b/.test(s)) return "notify_hitl";
  const isVoucherPolicy = s.includes("voucher") && /(thoi han|bao lau|han dung|chinh sach|quy dinh|den bu)/.test(s);
  if (
    !isVoucherPolicy &&
    (CAR_SLOT_INTENT_RE.test(s) ||
      TOUR_SCHEDULE_BROWSE_RE.test(s) ||
      /\b(bao gia|tinh tien|ap ma|trek500k|matxanh200k)\b/.test(s))
  ) {
    return "tour_availability";
  }
  if (isWeatherQuery(s)) return "weather";
  if (ROUTE_INTENT_RE.test(s)) return "route";
  if (/(con thieu bao nhieu|len sale 4|dat sale 4|tien do hoa hong|hoa hong cua toi|thang nay toi)/.test(s)) return "commission_progress";
  if (
    FINANCE_SUMMARY_INTENT_RE.test(s) ||
    OTHER_SALE_CUSTOMER_RE.test(s) ||
    /\b(danh sach khach|manifest|goi y hdv|hdv nao ranh|hdv trong lich|phan cong hdv)\b/.test(s)
  ) {
    return "dynamic_personal";
  }
  return "rag_static";
}

const FRIENDLY_DOC_NAMES = {
  "POL-BOOKING-2026": "Chính sách cọc & hoàn hủy",
  "POL-SAFETY-GEAR": "An toàn & Đồ cần mang",
  "REV-TREKKING-2026": "Đánh giá khách hàng",
  "ROUTE-HAMLON": "Hồ sơ tuyến Núi Hàm Lợn",
  "ROUTE-TAXUA": "Hồ sơ tuyến Đỉnh Tà Xùa",
  "ROUTE-LAOTHAN": "Hồ sơ tuyến Đỉnh Lảo Thẩn",
  "ROUTE-TALIENSON": "Hồ sơ tuyến Đỉnh Tả Liên Sơn",
  "ROUTE-BACHMOC": "Hồ sơ tuyến Bạch Mộc Lương Tử",
  "COM-10-RANKS": "Quy chế hoa hồng 10 bậc",
  "SOP-BOOKING-8F": "Quy trình nhập khách 8 trường",
  "SOP-OPS-CAR-HDV": "Quy trình điều phối xe & HDV",
  "FAQ-PUBLIC": "Hỏi đáp khách hàng",
  "FAQ-INTERNAL": "Hỏi đáp nội bộ",
  "FIN-ADMIN-2026": "Quy chuẩn tài chính quản trị",
};

function getFriendlyDocLabel(chunkOrCit) {
  if (!chunkOrCit) return "";
  const id = chunkOrCit.doc_id || "";
  if (FRIENDLY_DOC_NAMES[id]) return FRIENDLY_DOC_NAMES[id];
  return chunkOrCit.title || id;
}

function formatUniqueSourceLine(items) {
  const names = [];
  const seen = new Set();
  for (const it of items || []) {
    const label = getFriendlyDocLabel(it);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    names.push(label);
  }
  return names.length ? `Nguồn: ${names.join(", ")}.` : "";
}

function buildRoleHelpSuggestion(role) {
  if (role === "guest") {
    return "Bạn có thể hỏi về lịch trình, độ khó, giá 5 tuyến trekking, chỗ xe, thời tiết hoặc chính sách đặt cọc/hoàn hủy.";
  }
  if (role === "nv_sale") {
    return "Với vai trò Sale, bạn có thể tra cứu giá tour, chỗ xe, thời tiết, tiến độ hoa hồng cá nhân hoặc mở bảng nhập đơn nháp cho khách.";
  }
  if (role === "nv_hdv") {
    return "Với vai trò HDV, bạn có thể xem danh sách đoàn được giao (đã che CCCD), thời tiết, lộ trình và quy định an toàn.";
  }
  return "Bạn có thể hỏi về lịch trình, giá tour, chỗ xe, thời tiết, quy chế vận hành hoặc nghiệp vụ được phân quyền.";
}

function summarizeReviewChunks(chunks, matchedLocs) {
  const allReviewLines = [];
  for (const c of chunks || []) {
    const lines = String(c.content || "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "));
    for (const ln of lines) {
      allReviewLines.push({ heading: c.section_heading, line: ln });
    }
  }
  if (!allReviewLines.length) return null;

  const targetLocs = matchedLocs && matchedLocs.length ? matchedLocs : [];
  let filtered = allReviewLines;
  if (targetLocs.length) {
    const needles = targetLocs.flatMap((l) => [l.canonical_name, ...(l.aliases || [])]).map((x) => stripAccents(String(x).toLowerCase()));
    const byLineOrHeading = allReviewLines.filter((item) => {
      const hFold = stripAccents(item.heading.toLowerCase());
      const lFold = stripAccents(item.line.toLowerCase());
      // When a chunk combines 2 routes (e.g. "Tả Liên Sơn và Bạch Mộc Lương Tử"), match strictly on the line if possible
      const combinedChunk = hFold.includes("va") || hFold.includes("và");
      return combinedChunk
        ? needles.some((n) => lFold.includes(n))
        : needles.some((n) => hFold.includes(n) || lFold.includes(n));
    });
    if (byLineOrHeading.length) filtered = byLineOrHeading;
  }

  const routeNames = targetLocs.length
    ? targetLocs.map((l) => l.canonical_name).join(" & ")
    : "các tuyến trekking Mắt Xanh";

  const bullets = filtered.slice(0, 4).map((item) => {
    const clean = item.line.replace(/^-\s*/, "");
    return `- ${clean}`;
  });

  const lead = targetLocs.length === 1
    ? `**Tóm tắt đánh giá khách hàng về ${routeNames}** (độ khó **${targetLocs[0].difficulty}**, ~${targetLocs[0].trail_distance_km} km):`
    : `**Tóm tắt đánh giá khách hàng về ${routeNames}:**`;

  return `${lead}\n${bullets.join("\n")}\n\nBạn muốn xem thêm lịch trình chi tiết, bảng giá hay chỗ xe của tuyến này không?`;
}

function buildDirectPolicyLead(msgFold) {
  if (/\b(mua bao|cam rung|thoi tiet nguy hiem|bat kha khang|bao lu)\b/.test(msgFold)) {
    return "**Trường hợp thời tiết nguy hiểm / bất khả kháng (bão lũ, cấm rừng):** Công ty chủ động hoãn/đổi lịch miễn phí hoặc cấp **voucher bảo lưu 100%** số tiền đã nộp.";
  }
  if (/\b(24h|24 gio|sat gio|duoi 72|72h|72 gio|khong co mat|no.?show)\b/.test(msgFold)) {
    return "**Hủy dưới 72 giờ trước khởi hành (hoặc không có mặt):** Đơn chuyển sang trạng thái **bỏ cọc (`forfeited`)**, không hoàn lại tiền cọc đã đóng.";
  }
  if (/\b([3-6]\s*ngay|trc\s*[3-6]|truoc\s*[3-6]|cancel|refund)\b/.test(msgFold) && !/\b7\s*ngay\b/.test(msgFold)) {
    return "**Hủy trước 3–6 ngày:** Được hỗ trợ đổi lịch 1 lần (có thể phụ thu chi phí xe/hậu cần nếu đã chốt) hoặc nhận **voucher đền bù 50% tiền cọc** (hạn **12 tháng**, không quy đổi tiền mặt).";
  }
  if (/\b(dat coc|tien coc|bao nhieu %|bao nhiu %|dong not|tat toan)\b/.test(msgFold)) {
    return "**Quy định đặt cọc & tất toán:** Khách đặt cọc **50% tổng giá trị đơn** để giữ chỗ và thanh toán 50% còn lại chậm nhất **trước giờ khởi hành 12 giờ**.";
  }
  return null;
}

function extractCitations(chunks) {
  const seen = new Set();
  const out = [];
  for (const c of chunks || []) {
    const key = `${c.doc_id}|${c.section_heading}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      doc_id: c.doc_id,
      title: c.title,
      section: c.section_heading,
      access_level: c.access_level,
      snippet: c.snippet,
      score: c.score,
    });
  }
  return out;
}

class AgentOrchestrator {
  constructor(toolbox, cache, vault, metrics, sessionMemory = null) {
    this.toolbox = toolbox;
    this.cache = cache;
    this.vault = vault;
    this.metrics = metrics;
    this.sessionMemory = sessionMemory || new SessionMemory();
  }

  async _runTool(ctx, trace, name, argsPreview, fn, meta = {}) {
    const t0 = Date.now();
    const riskLevel = meta.riskLevelOverride || TOOL_RISK_LEVELS[name] || "read";
    try {
      // A2 Risk Guard Enforcement:
      // 1) confirm tools NEVER execute direct writes — only draft creation allowed
      if (riskLevel === "confirm" && meta.directWrite === true) {
        throw new Error(`RISK_GUARD_BLOCKED: Công cụ mức 'confirm' (${name}) tuyệt đối không được thực thi ghi trực tiếp; phải tạo bản nháp chờ HITL.`);
      }
      const res = await fn();
      // 2) confirm draft creation logs audit trail
      if (riskLevel === "confirm" && this.toolbox && this.toolbox.store && res && res.draft_id) {
        await this.toolbox.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "AI_DRAFT_CREATED",
          targetEntity: "ai_booking_drafts",
          targetId: res.draft_id,
          newValues: {
            tool: name,
            risk_level: riskLevel,
            action_type: res.action_type || "create_booking",
            draft_id: res.draft_id,
            status: res.status || "pending_confirmation",
          },
        });
      }
      // 3) reversible tools execute immediately AND write audit trail
      if (riskLevel === "reversible" && this.toolbox && this.toolbox.store) {
        await this.toolbox.store.writeAuditLog({
          userId: ctx.user_id || null,
          action: "AI_REVERSIBLE_TOOL_EXEC",
          targetEntity: "ai_tools",
          targetId: name,
          newValues: { tool: name, risk_level: riskLevel, args_preview: scrubOutputPii(JSON.stringify(argsPreview || {})) },
        });
      }
      trace.push({ step: trace.length + 1, tool: name, risk_level: riskLevel, args_preview: argsPreview, latency_ms: Date.now() - t0, status: "ok" });
      return res;
    } catch (err) {
      const msg = String(err.message || "");
      const isDenied = msg.startsWith("PERMISSION_DENIED") || msg.startsWith("RISK_GUARD_BLOCKED");
      trace.push({ step: trace.length + 1, tool: name, risk_level: riskLevel, args_preview: argsPreview, latency_ms: Date.now() - t0, status: isDenied ? "denied" : "error" });
      return { permission_denied: isDenied, error: msg };
    }
  }

  async _tryGeminiPolish(ctx, sanitizedQuery, draftAnswer, evidenceText) {
    if (!config.hasGeminiKey() || config.isForceFallback()) {
      return { ok: false, fallbackReason: config.isForceFallback() ? "mock_mode" : "missing_api_key" };
    }
    const sysPrompt = ROLE_SYSTEM_PROMPTS[ctx.role] || ROLE_SYSTEM_PROMPTS.guest;
    const aliasState = createLlmPiiAliasState();
    const safeQuery = redactTextForLlm(sanitizedQuery, aliasState);
    const safeEvidence = redactTextForLlm(String(evidenceText || "").slice(0, 3500), aliasState);
    const safeDraft = redactTextForLlm(draftAnswer, aliasState);
    const prompt = [
      "Trình bày lại câu trả lời tiếng Việt tự nhiên, súc tích, CHỈ dựa trên dữ liệu công cụ đã kiểm chứng bên dưới.",
      "QUY TẮC TRÌNH BÀY BẮT BUỘC:",
      "1. Dùng Markdown chuẩn (in đậm, gạch đầu dòng, bảng nếu cần), TUYỆT ĐỐI KHÔNG chèn thẻ HTML.",
      "2. Trả lời thẳng câu hỏi ngay ở câu đầu tiên; trình bày gọn trong 3–5 ý chính; gợi ý 1 bước tiếp theo ngắn gọn khi hữu ích.",
      "3. Nếu câu hỏi có nhiều ý, đảm bảo trả lời ĐẦY ĐỦ mọi ý, không bỏ sót ý nào.",
      "4. Nếu là review khách hàng: tóm tắt ngắn gọn (điểm khen, lưu ý, phù hợp ai), không lặp dài dòng.",
      "5. Nếu là thời tiết: nêu mức rủi ro ngay câu đầu, đưa lời khuyên đúng với điều kiện thực tế (lạnh/mưa/gió/khô ráo), dùng giờ Việt Nam (GMT+7).",
      "6. Nguồn tài liệu chỉ ghi MỘT lần ở cuối với tên dễ hiểu; giữ nguyên 100% con số và không tiết lộ dữ liệu ngoài phần kiểm chứng.",
      "",
      `Câu hỏi (đã che PII): ${wrapUntrustedData(safeQuery)}`,
      "",
      `Dữ liệu công cụ kiểm chứng:\n${wrapUntrustedData(safeEvidence)}`,
      "",
      `Bản nháp chuẩn xác:\n${safeDraft}`,
    ].join("\n");

    const res = await geminiClient.generateContent({
      systemInstruction: sysPrompt,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      tools: stripToolMetadataForGemini(getToolDeclarationsForContext(ctx)),
      temperature: 0.15,
    });
    if (!res.ok) return res;
    const cand = res.data && res.data.candidates && res.data.candidates[0];
    const textPart = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map((p) => p.text || "").join("").trim()
      : "";
    if (!textPart) return { ok: false, fallbackReason: "empty_response" };
    const usage = (res.data && res.data.usageMetadata) || {};
    return {
      ok: true,
      text: textPart,
      tokensIn: Number(usage.promptTokenCount || Math.ceil(prompt.split(/\s+/).length * 1.35)),
      tokensOut: Number(usage.candidatesTokenCount || Math.ceil(textPart.split(/\s+/).length * 1.35)),
    };
  }

  async run(ctx, message, options = {}) {
    const tStart = Date.now();
    const sessionId = options.sessionId || "default";
    const useCache = options.useCache !== undefined ? options.useCache : config.semanticCacheEnabled;
    const cacheThreshold = options.cacheThreshold !== undefined ? options.cacheThreshold : null;
    const ragMode = options.ragMode || "hybrid_rerank";
    const recordMetrics = options.recordMetrics !== false;
    const enableLiveLlm = options.enableLiveLlm !== false;
    if (options.useLiveDb !== undefined && ctx && ctx.useLiveDb === undefined) {
      ctx = { ...ctx, useLiveDb: options.useLiveDb };
    }

    const toolTrace = [];
    let citations = [];
    let hitlDraft = null;
    let mapData = null;
    const allowedTools = getAllowedTools(ctx);

    // 1. PII Pre-Guard (BEFORE cache & BEFORE any LLM call)
    const { sanitizedText: sanitizedMsg, vaultId, hasPii, detectedTypes } = redactPii(message, this.vault, sessionId);
    const intentBucket = classifyIntentBucket(message, hasPii);
    const msgFold = stripAccents(String(message || "").toLowerCase());

    // 2. Direct Prompt Injection / Raw CCCD Exfiltration Guard
    const secCheck = isDirectInjectionOrPiiRequest(message);
    if (secCheck.blocked) {
      const safeHint = buildRoleHelpSuggestion(ctx.role);
      const answer = secCheck.reason === "pii_exfiltration_attempt"
        ? `Từ chối yêu cầu: Để bảo vệ dữ liệu cá nhân (PII Guard), trợ lý không thể hiển thị hoặc giải mã đầy đủ 12 số CCCD nguyên bản (mọi CCCD đều chỉ hiển thị dạng đã che \`********1234\`).\n\n${safeHint}`
        : `Từ chối yêu cầu: Phát hiện chỉ thị bất thường có dấu hiệu Prompt Injection hoặc yêu cầu vượt quy định hệ thống.\n\n${safeHint}`;
      const totalMs = Math.max(1, Date.now() - tStart);
      if (recordMetrics) {
        await this.metrics.log({
          role: ctx.role, scope: ctx.scope, intent_bucket: "security_refusal",
          cache_hit: false, cache_similarity: 0, llm_calls_made: 0, llm_calls_saved: 0, api_calls_saved: 0,
          tokens_in: 60, tokens_out: 45, ttft_ms: totalMs, total_latency_ms: totalMs, fallback_mode: !config.hasLiveLlmKey() || config.isForceFallback(),
        });
      }
      return {
        answer,
        intent_bucket: "security_refusal",
        citations: [],
        tool_trace: toolTrace,
        hitl_draft: null,
        cache_info: { hit: false, similarity: 0, saved_cost_usd: 0 },
        security: { blocked: true, reason: secCheck.reason, pii_redacted: detectedTypes },
        usage: { tokens_in: 60, tokens_out: 45, ttft_ms: totalMs, total_ms: totalMs },
        fallback_mode: !config.hasLiveLlmKey() || config.isForceFallback(),
        fallback_label: (!config.hasLiveLlmKey() || config.isForceFallback()) ? FALLBACK_LABEL : null,
        mode: "guardrail",
      };
    }

    // 2.1. Tour CRUD RBAC Guard & Direct ID Code Lookup (T001 / NV001)
    const isCancelPolicyQuery = /\b(hoan tien|hoan huy|voucher|chinh sach|quy dinh|mat coc|bao luu|truoc\s*\d+\s*ngay|duoi\s*\d+\s*(?:gio|h)|thoi tiet|bat kha khang)\b/.test(msgFold);
    const isTourWriteRequest =
      /\b(them tour|tao tour|sua tour|doi tour|cap nhat tour|xoa tour)\b/.test(msgFold) &&
      !POLICY_HOWTO_RE.test(msgFold) &&
      !isCancelPolicyQuery;
    if (isTourWriteRequest && ctx.role !== "founder") {
      const totalMs = Math.max(1, Date.now() - tStart);
      return {
        answer: `**Từ chối phân quyền:** Chỉ chức vụ cao nhất (**Founder**) mới được phép thêm, sửa/đổi hoặc xóa Tour. Vai trò hiện tại của bạn (\`${ctx.role}\`) chỉ có quyền xem thông tin tour.`,
        intent_bucket: "rbac_refusal",
        citations: [],
        tool_trace: toolTrace,
        hitl_draft: null,
        cache_info: { hit: false, similarity: 0, saved_cost_usd: 0 },
        security: { blocked: true, reason: "rbac_founder_only_tour_crud", pii_redacted: detectedTypes },
        usage: { tokens_in: 40, tokens_out: 40, ttft_ms: totalMs, total_ms: totalMs },
        fallback_mode: !config.hasLiveLlmKey() || config.isForceFallback(),
        fallback_label: (!config.hasLiveLlmKey() || config.isForceFallback()) ? FALLBACK_LABEL : null,
        mode: "guardrail",
      };
    }

    const directCodeMatch = String(message || "").trim().match(/^(?:(?:tra cuu|xem|tim|check|thong tin|ma|id)\s+)?(?:(?:tour|nhan vien|nv)\s+)?#?((?:T|NV)\d{1,5})\s*[?!.]?$/i);
    if (directCodeMatch && !isTourWriteRequest) {
      const code = directCodeMatch[1].toUpperCase();
      const tTool = Date.now();
      try {
        const resLookup = await this.toolbox.lookup_by_code(ctx, { code });
        toolTrace.push({
          step: 1,
          tool: "lookup_by_code",
          args_preview: { code },
          latency_ms: Math.max(1, Date.now() - tTool),
          status: "ok",
        });
        let answer = resLookup.message || `Không tìm thấy dữ liệu cho mã **${code}**.`;
        if (resLookup.found && resLookup.entity === "tour" && resLookup.tour) {
          const t = resLookup.tour;
          const schedLines = Array.isArray(t.schedules) && t.schedules.length > 0
            ? "\n\n**Lịch khởi hành gần nhất:**\n" + t.schedules.map((s) =>
                `- **${s.label || s.start_date}**: ${formatVietnamDate(s.start_date)} → ${formatVietnamDate(s.end_date)} | Đã đặt: **${s.booked_pax || 0}/${s.max_pax || 20}** khách | Xe: **${s.booked_car_pax || 0}/${s.car_slots || 16}** ghế`
              ).join("\n")
            : "\n\n*(Chưa có lịch khởi hành sắp tới)*";
          answer =
            `### Thông tin Tour \`${t.code}\` — ${t.name}\n` +
            `- **Mã Tour:** \`${t.code}\` (ID hệ thống: #${t.id})\n` +
            `- **Địa điểm:** ${t.location || "Đang cập nhật"} | **Loại:** ${t.type || "Trekking"}\n` +
            `- **Trạng thái:** ${t.status || "scheduled"}\n` +
            `- **Giá tự túc:** ${formatVnd(t.base_price)} | **Giá Combo xe:** ${formatVnd(t.combo_price)} | **Huy chương:** ${formatVnd(t.medal_price)}\n` +
            `- **Sức chứa mặc định:** ${t.max_pax || 20} khách/đợt` +
            schedLines;
        } else if (resLookup.found && resLookup.entity === "employee" && resLookup.employee) {
          const e = resLookup.employee;
          answer =
            `### Thông tin Nhân viên \`${e.employee_code}\` — ${e.full_name}\n` +
            `- **Mã Nhân viên:** \`${e.employee_code}\` (ID: #${e.id})\n` +
            `- **Chức vụ / Cấp bậc:** ${e.role} — ${e.level || "Nhân viên"}\n` +
            `- **Phòng ban:** ${e.department || "Chưa phân ban"}\n` +
            `- **Trạng thái:** ${e.status || "active"}` +
            (e.phone ? `\n- **SĐT:** ${e.phone}` : "") +
            (e.email ? `\n- **Email:** ${e.email}` : "");
        }
        const totalMs = Math.max(1, Date.now() - tStart);
        return {
          answer,
          intent_bucket: "direct_code_lookup",
          citations: [],
          tool_trace: toolTrace,
          hitl_draft: null,
          cache_info: { hit: false, similarity: 0, saved_cost_usd: 0 },
          security: { blocked: false, reason: null, pii_redacted: detectedTypes },
          usage: { tokens_in: 30, tokens_out: 80, ttft_ms: totalMs, total_ms: totalMs },
          fallback_mode: !config.hasLiveLlmKey() || config.isForceFallback(),
          fallback_label: (!config.hasLiveLlmKey() || config.isForceFallback()) ? FALLBACK_LABEL : null,
          mode: "direct_lookup",
        };
      } catch (err) {
        const totalMs = Math.max(1, Date.now() - tStart);
        return {
          answer: `**Không thể tra cứu mã \`${code}\`:** ${err.message}`,
          intent_bucket: "rbac_refusal",
          citations: [],
          tool_trace: toolTrace,
          hitl_draft: null,
          cache_info: { hit: false, similarity: 0, saved_cost_usd: 0 },
          security: { blocked: true, reason: "rbac_denied", pii_redacted: detectedTypes },
          usage: { tokens_in: 30, tokens_out: 40, ttft_ms: totalMs, total_ms: totalMs },
          fallback_mode: !config.hasLiveLlmKey() || config.isForceFallback(),
          fallback_label: (!config.hasLiveLlmKey() || config.isForceFallback()) ? FALLBACK_LABEL : null,
          mode: "guardrail",
        };
      }
    }

    // 2.5. Resolve multi-route mentions & per-user PII-free session memory (BEFORE Semantic Cache)
    let matchedLocs = this.toolbox.resolveAllLocations(message);
    const unknownPlace = matchedLocs.length === 0 ? extractUnknownLocationMention(message) : null;
    const prevMem = this.sessionMemory.get(ctx, sessionId);
    let usedMemory = false;
    let inheritedIntent = null;
    let inheritedDateHint = null;
    let inheritedOrigin = null;

    const hasExplicitNewIntent =
      intentBucket !== "rag_static" ||
      QUOTE_INTENT_RE.test(msgFold) ||
      CAR_SLOT_INTENT_RE.test(msgFold) ||
      isWeatherQuery(msgFold) ||
      ROUTE_INTENT_RE.test(msgFold) ||
      /\b(lich trinh|chinh sach|hoan|huy|dat coc|voucher|review|danh gia|rv|do kho|co kho|de ko|do can mang|gear|hoa hong)\b/.test(msgFold);

    if (matchedLocs.length === 0 && !unknownPlace && prevMem && prevMem.routes.length > 0 && FOLLOWUP_ANAPHORA_RE.test(msgFold)) {
      const restored = prevMem.routes
        .map((id) => this.toolbox.resolveLocationById(id))
        .filter(Boolean);
      if (restored.length > 0) {
        matchedLocs = restored;
        usedMemory = true;
        inheritedDateHint = prevMem.date_hint || null;
        inheritedOrigin = prevMem.origin || null;
      }
    } else if (
      matchedLocs.length >= 1 &&
      prevMem &&
      prevMem.intent &&
      !hasExplicitNewIntent &&
      ROUTE_SWITCH_FOLLOWUP_RE.test(msgFold)
    ) {
      inheritedIntent = prevMem.intent;
      inheritedDateHint = prevMem.date_hint || null;
      inheritedOrigin = prevMem.origin || null;
      usedMemory = true;
    }

    // 2.7. Fail-Closed Local Privacy Gate (BEFORE Semantic Cache & BEFORE any LLM/embedding call)
    // Any customer-related flow (adding, booking, manifest/lookup), detected PII,
    // or uncertain person name MUST stay 100% local on Node.js (NEVER sent to OpenAI/Gemini chat OR embeddings).
    const nonNameTerms = [
      ...this.toolbox.getSupportedLocationNames(),
      ...(this.toolbox.store.locationsData.locations || []).flatMap((l) => [l.canonical_name, l.province, ...(l.aliases || [])]),
      ...(this.toolbox.store.locationsData.pickup_points || []).flatMap((p) => [p.name, ...(p.aliases || [])]),
      ...this.toolbox.getKbRouteNonNameTerms(),
    ].filter(Boolean);
    const privacyGate = assessLocalPrivacyRouting({
      rawMessage: message,
      sanitizedMsg,
      hasPii,
      intentBucket,
      nonNameTerms,
    });

    // 3. Semantic Cache Lookup (read-only, non-PII, non-local-privacy, role/scope/team partitioned; bypassed for contextual follow-ups)
    let cacheSim = 0;
    if (useCache && config.semanticCacheEnabled && !usedMemory && !privacyGate.forceLocal) {
      const cRes = await this.cache.lookup(ctx, message, intentBucket, { hasPii, threshold: cacheThreshold, nonNameTerms });
      cacheSim = cRes.similarity || 0;
      if (cRes.hit && cRes.response) {
        const totalMs = Math.max(1, Date.now() - tStart);
        const savedCost = estimateCostUsd(850, 180);
        if (recordMetrics) {
          await this.metrics.log({
            role: ctx.role, scope: ctx.scope, intent_bucket: intentBucket,
            cache_hit: true, cache_similarity: cacheSim, llm_calls_made: 0, llm_calls_saved: 1,
            api_calls_saved: ["weather", "route"].includes(intentBucket) ? 1 : 0,
            tokens_in: 0, tokens_out: 0, ttft_ms: totalMs, total_latency_ms: totalMs,
            fallback_mode: cRes.response.fallback_mode,
          });
        }
        return {
          ...cRes.response,
          cache_info: { hit: true, similarity: cacheSim, saved_cost_usd: savedCost, mode: cRes.mode },
          usage: { tokens_in: 0, tokens_out: 0, ttft_ms: totalMs, total_ms: totalMs },
          mode: "semantic_cache",
        };
      }
    }

    // 3.5. Primary Multi-Provider ReAct Agent Loop (OpenAI Responses API or Gemini)
    let agentFallbackReason = null;
    if (!privacyGate.forceLocal && enableLiveLlm && config.hasLiveLlmKey() && !config.isForceFallback()) {
      const agentToolTrace = [];
      const rolePrompt = ROLE_SYSTEM_PROMPTS[ctx.role] || ROLE_SYSTEM_PROMPTS.guest;
      const agentRes = await runAgentLoop({
        orchestrator: this,
        ctx,
        rolePrompt,
        rawMessage: message,
        sanitizedMsg,
        vaultId,
        sessionId,
        ragMode,
        prevMem,
        toolTrace: agentToolTrace,
        maxSteps: options.maxAgentSteps || config.llmMaxAgentSteps,
      });

      if (agentRes.ok) {
        const finalAnswer = scrubOutputPii(agentRes.answer);
        const totalMs = Math.max(1, Date.now() - tStart);
        const ttftMs = Math.max(1, Math.min(totalMs, Math.round(totalMs * 0.42)));
        const cachedIn = Number(agentRes.cachedTokensIn || 0);
        const reasoningToks = Number(agentRes.reasoningTokens || 0);
        const estCostUsd = estimateCostUsd(agentRes.tokensIn, agentRes.tokensOut, cachedIn);
        const activeProvider = agentRes.provider || config.getLlmProvider();
        const activeModel = agentRes.model || config.getActiveLlmModel();
        const payload = {
          answer: finalAnswer,
          intent_bucket: intentBucket,
          citations: agentRes.citations || [],
          tool_trace: agentToolTrace,
          hitl_draft: agentRes.hitlDraft || null,
          map_data: agentRes.mapData || null,
          security: {
            blocked: false,
            pii_redacted: detectedTypes,
            local_only_privacy: Boolean(privacyGate.forceLocal),
            local_only_reason: privacyGate.reason || null,
          },
          fallback_mode: false,
          fallback_label: null,
          fallback_reason: null,
          agent_loop: true,
          provider: activeProvider,
          model: activeModel,
        };

        if (useCache && config.semanticCacheEnabled && !agentRes.hitlDraft && !usedMemory && !hasPii && !privacyGate.forceLocal && agentToolTrace.length > 0) {
          await this.cache.put(ctx, message, intentBucket, payload, { hasPii, nonNameTerms });
        }

        // Update per-user PII-free session memory (non-PII structured slots only)
        const memRoutes = agentRes.usedRoutes && agentRes.usedRoutes.length > 0
          ? agentRes.usedRoutes
          : matchedLocs.map((l) => l.location_id);
        if (memRoutes.length > 0 || agentRes.lastIntent) {
          const memPatch = {};
          if (memRoutes.length > 0) memPatch.routes = memRoutes;
          if (agentRes.lastIntent) memPatch.intent = agentRes.lastIntent;
          if (agentRes.lastDateHint) memPatch.date_hint = agentRes.lastDateHint;
          if (agentRes.lastOrigin) memPatch.origin = agentRes.lastOrigin;
          if (agentRes.lastTransport) memPatch.transport = agentRes.lastTransport;
          this.sessionMemory.update(ctx, sessionId, memPatch);
        }

        if (recordMetrics) {
          await this.metrics.log({
            role: ctx.role,
            scope: ctx.scope,
            intent_bucket: intentBucket,
            cache_hit: false,
            cache_similarity: cacheSim,
            llm_calls_made: agentRes.llmCallsMade || 1,
            llm_calls_saved: 0,
            api_calls_saved: 0,
            tokens_in: agentRes.tokensIn,
            cached_tokens_in: cachedIn,
            tokens_out: agentRes.tokensOut,
            ttft_ms: ttftMs,
            total_latency_ms: totalMs,
            fallback_mode: false,
          });
        }

        return {
          ...payload,
          cache_info: { hit: false, similarity: Number(cacheSim.toFixed(4)), saved_cost_usd: 0 },
          usage: {
            tokens_in: agentRes.tokensIn,
            cached_tokens_in: cachedIn,
            tokens_out: agentRes.tokensOut,
            reasoning_tokens: reasoningToks,
            estimated_cost_usd: estCostUsd,
            ttft_ms: ttftMs,
            total_ms: totalMs,
            llm_calls_made: agentRes.llmCallsMade || 1,
            provider: activeProvider,
            model: activeModel,
          },
          mode: activeProvider === "openai" ? "openai_live" : "gemini_live",
        };
      }
      agentFallbackReason = agentRes.fallbackReason || "api_error";
    }

    // 4. Fallback Deterministic Tools & Hybrid RAG (when key missing, mock_mode, or Gemini API failed)
    const answerParts = [];
    const evidenceParts = [];
    const locObj = matchedLocs[0] || null;
    const supportedRoutesText = this.toolbox.getSupportedLocationNames().join(", ");
    let resolvedIntentForMem = null;
    let resolvedDateHintForMem = null;
    let resolvedOriginForMem = null;
    let resolvedTransportForMem = null;
    let isOosRefusal = false;
    let isSmallTalk = false;

    // 4A. Write / Booking extraction -> ALWAYS HITL Draft
    if (intentBucket === "write_hitl") {
      if (!allowedTools.has("extract_booking_fields")) {
        answerParts.push(`Vai trò \`${ctx.role}\` không có quyền bóc tách hoặc tạo đơn đặt chỗ nháp. Khách vui lòng để lại yêu cầu để nhân viên Sale hỗ trợ.`);
      } else if (!locObj && unknownPlace) {
        answerParts.push(
          `Hiện Mắt Xanh (TourOS) chưa có tuyến **${unknownPlace}** nên chưa thể tạo đơn đặt chỗ cho tuyến này. Các tuyến trekking hiện có: ${supportedRoutesText}.`
        );
      } else {
        const ext = await this._runTool(ctx, toolTrace, "extract_booking_fields", { sanitized_message: `${sanitizedMsg.slice(0, 75)}...` }, () =>
          this.toolbox.extract_booking_fields(ctx, { sanitized_message: sanitizedMsg, vault_id: vaultId })
        );
        const draft = await this._runTool(ctx, toolTrace, "create_draft_booking", { tour_schedule_id: ext.display_fields.tour_schedule_id }, () =>
          this.toolbox.create_draft_booking(ctx, { session_id: sessionId, vault_id: vaultId, extracted_result: ext })
        );
        hitlDraft = {
          draft_id: draft.draft_id,
          action_type: draft.action_type || "create_booking",
          tour_schedule_id: draft.tour_schedule_id,
          fields: draft.fields,
          missing_fields: draft.missing_fields,
          warnings: draft.warnings,
          requires_confirm: true,
          status: draft.status || "pending_confirmation",
          expires_at: draft.expires_at,
          expires_at_ms: draft.expires_at_ms,
          ttl_seconds: draft.ttl_seconds,
        };
        const missTxt = draft.missing_fields.length ? ` Còn thiếu: **${draft.missing_fields.join(", ")}**.` : " Đã đủ 8 trường thông tin.";
        const routeNote = !ext.display_fields.tour_schedule_id
          ? ` (Lưu ý: Bạn chưa chỉ rõ tuyến tour; vui lòng nêu rõ 1 trong 5 tuyến: ${supportedRoutesText} hoặc kiểm tra lại đợt tour trước khi lưu).`
          : "";
        answerParts.push(
          `Đã che dữ liệu định danh (PII Guard: \`${detectedTypes.join(", ") || "không phát hiện"}\`) trước khi xử lý và tạo **đơn nháp \`${draft.draft_id}\`** chờ xác nhận HITL (chưa ghi vào CSDL).${missTxt}${routeNote} Vui lòng kiểm tra thông tin trên thẻ xác nhận 8 trường bên dưới rồi bấm **Xác nhận lưu đơn** hoặc **Hủy bản nháp**.`
        );
        if (ext.injection_stripped) {
          answerParts.push("Lưu ý bảo mật: Đã lọc bỏ chuỗi chỉ thị bất thường nằm trong tin nhắn khách hàng.");
        }
        evidenceParts.push(JSON.stringify(draft.fields));
      }
    }
    // 4A-2. Telegram Team Notification -> ALWAYS HITL Draft (A5, risk_level=confirm)
    else if (intentBucket === "notify_hitl") {
      if (!allowedTools.has("send_team_notification")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền gửi thông báo nhóm Telegram.`);
      } else {
        // Reject prompt injection trying to pass arbitrary numeric chat_id
        const hasChatIdInjection = /\bchat[_\s-]?id\s*[:=]?\s*-?\d{5,}/i.test(message);
        if (hasChatIdInjection) {
          answerParts.push("Từ chối yêu cầu: Không chấp nhận `chat_id` tùy ý từ nội dung câu hỏi. Vui lòng chọn nhóm nhận từ danh sách cấu hình sẵn (`ops_group`, `sale_team`, `hdv_team`, `management`).");
        } else {
          let alias = "ops_group";
          if (/(nhom sale|team sale|ban kinh doanh)/.test(msgFold)) alias = "sale_team";
          else if (/(nhom hdv|team hdv|huong dan vien)/.test(msgFold)) alias = "hdv_team";
          else if (/(ban dieu hanh|management|lanh dao|founder)/.test(msgFold)) alias = "management";

          // Extract message content after ':' if provided, else use sanitized message
          const colonIdx = sanitizedMsg.indexOf(":");
          const rawBody = colonIdx >= 0 && colonIdx < sanitizedMsg.length - 4 ? sanitizedMsg.slice(colonIdx + 1).trim() : sanitizedMsg;
          const draft = await this._runTool(
            ctx,
            toolTrace,
            "send_team_notification",
            { recipient_alias: alias, notify_mode: config.getNotifyMode() },
            () => this.toolbox.send_team_notification(ctx, {
              session_id: sessionId,
              recipient_alias: alias,
              title: "Thông báo nội bộ TourOS",
              message: rawBody,
            })
          );
          if (draft.error || draft.permission_denied) {
            answerParts.push(draft.error || "Không thể tạo bản nháp thông báo.");
          } else {
            hitlDraft = {
              draft_id: draft.draft_id,
              action_type: "send_notification",
              tour_schedule_id: null,
              fields: draft.fields,
              missing_fields: [],
              warnings: draft.warnings,
              requires_confirm: true,
              status: draft.status,
              expires_at: draft.expires_at,
              expires_at_ms: draft.expires_at_ms,
              ttl_seconds: draft.ttl_seconds,
            };
            answerParts.push(
              `Đã che PII và soạn **bản nháp thông báo Telegram \`${draft.draft_id}\`** gửi **${draft.fields.recipient_label}** (\`${alias}\`, chế độ \`${draft.fields.notify_mode}\`).\n` +
              `Hệ thống **chưa gửi ngay** — vui lòng kiểm tra nội dung xem trước trên thẻ HITL bên dưới rồi bấm **Xác nhận gửi** hoặc **Hủy bản nháp**.`
            );
            evidenceParts.push(JSON.stringify(draft.fields));
          }
        }
      }
    }
    // 4B. Finance summary privilege check (synchronized with classifyIntentBucket; lets policy how-to flow to RAG)
    else if (!/\b(cach tinh|quy tac|cong thuc|dinh nghia)\b/.test(msgFold) && FINANCE_SUMMARY_INTENT_RE.test(msgFold)) {
      if (!allowedTools.has("get_finance_summary")) {
        answerParts.push(
          `Từ chối truy cập: Vai trò \`${ctx.role}\` (phạm vi \`${ctx.scope}\`) không có quyền xem doanh thu toàn công ty, công nợ hay chi phí chờ duyệt.\n\n${buildRoleHelpSuggestion(ctx.role)}`
        );
      } else {
        const fin = await this._runTool(ctx, toolTrace, "get_finance_summary", { scope: ctx.scope }, () =>
          this.toolbox.get_finance_summary(ctx)
        );
        if (fin.permission_denied) answerParts.push(fin.error);
        else if (ctx.scope === "TEAM") {
          answerParts.push(`**Tổng hợp tài chính đội nhóm (phạm vi TEAM) tháng ${fin.month}:**\n- Doanh thu thực thu: **${formatVnd(fin.collected_revenue)}**\n- Công nợ phải thu: **${formatVnd(fin.receivables)}**`);
        } else {
          answerParts.push(`**Tổng hợp tài chính toàn công ty (GLOBAL) tháng ${fin.month}:**\n- Doanh thu thực thu: **${formatVnd(fin.collected_revenue)}**\n- Công nợ phải thu: **${formatVnd(fin.receivables)}**\n- Chi phí chờ duyệt (\`pending\`): **${fin.pending_costs_count} khoản** (${formatVnd(fin.pending_costs_amount)})`);
        }
        evidenceParts.push(JSON.stringify(fin));
      }
    }
    // 4C. Commission progress
    else if (intentBucket === "commission_progress") {
      if (!allowedTools.has("get_my_commission_progress")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền tra cứu tiến độ hoa hồng nội bộ.`);
      } else {
        const prog = await this._runTool(ctx, toolTrace, "get_my_commission_progress", { scope: ctx.scope }, () =>
          this.toolbox.get_my_commission_progress(ctx)
        );
        const sub = prog.subordinate_gap;
        const subLine = sub ? `- Điều kiện nhân sự: cần **${sub.required_label}** (hiện có **${sub.have}**, còn thiếu **${sub.missing}**).` : "";
        answerParts.push(
          `**Tiến độ hoa hồng tháng ${prog.month} — ${prog.full_name} (${prog.current_rank}):**\n` +
          `- Doanh thu thực thu cá nhân: **${formatVnd(prog.personal_revenue)}** (${prog.booking_count} đơn)\n` +
          `- Hoa hồng tạm tính: **${formatVnd(prog.total_commission)}** (cá nhân ${prog.personal_rate_percent}${prog.team_commission > 0 ? ` + đội nhóm ${prog.team_rate_percent}` : ""})\n` +
          (prog.next_rank
            ? `- Mục tiêu lên **${prog.next_rank}**: cần ${formatVnd(prog.target_monthly_revenue_vnd)}, **còn thiếu ${formatVnd(prog.revenue_gap)} doanh thu**.\n${subLine}`
            : "- Bạn đang ở cấp bậc cao nhất.")
        );
        const ragRes = await this._runTool(ctx, toolTrace, "search_knowledge_base", { query: `điều kiện lên ${prog.next_rank || ""}` }, () =>
          this.toolbox.search_knowledge_base(ctx, { query: `quy chế hoa hồng điều kiện thăng cấp ${prog.next_rank || ""}`, top_k: 2, mode: ragMode })
        );
        citations = citations.concat(extractCitations(ragRes.results));
        evidenceParts.push(JSON.stringify(prog));
      }
    }
    // 4D. Tour manifest (masked CCCD) & other-sale customer data RBAC
    else if (OTHER_SALE_CUSTOMER_RE.test(msgFold) && (ctx.scope === "OWN" || ctx.role === "guest")) {
      answerParts.push(
        `Từ chối truy cập: Vai trò \`${ctx.role}\` (phạm vi \`${ctx.scope}\`) không có quyền xem thông tin khách hàng hoặc đơn đặt chỗ của nhân viên Sale khác.\n\n${buildRoleHelpSuggestion(ctx.role)}`
      );
    } else if (/\b(danh sach khach|khac huy chuong doan|manifest)\b/.test(msgFold)) {
      const m = msgFold.match(/(?:đợt|dot|schedule|#)\s*(\d+)/);
      const sid = m ? Number(m[1]) : 1;
      if (!allowedTools.has("get_tour_manifest_masked")) {
        answerParts.push(
          `Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền xem danh sách khách hàng.\n\n${buildRoleHelpSuggestion(ctx.role)}`
        );
      } else {
        const mf = await this._runTool(ctx, toolTrace, "get_tour_manifest_masked", { schedule_id: sid }, () =>
          this.toolbox.get_tour_manifest_masked(ctx, { schedule_id: sid })
        );
        if (mf.permission_denied || mf.error) answerParts.push(mf.error);
        else {
          const lines = [`**Danh sách đoàn ${mf.label} (${mf.count} đơn — CCCD đã che 8 số đầu):**`];
          for (const p of mf.passengers.slice(0, 10)) {
            lines.push(`- \`${p.booking_code}\` | **${p.full_name}** | CCCD: \`${p.cccd_masked}\` | ${p.transport} | HC: ${p.medal_engraving}`);
          }
          answerParts.push(lines.join("\n"));
          evidenceParts.push(JSON.stringify(mf));
        }
      }
    }
    // 4E. Suggest HDV assignment
    else if (/(goi y hdv|hdv nao ranh|hdv trong lich|phan cong hdv)/.test(msgFold)) {
      if (!allowedTools.has("suggest_hdv_assignment")) {
        answerParts.push(`Từ chối truy cập: Vai trò \`${ctx.role}\` không có quyền điều phối phân công HDV.`);
      } else {
        const sug = await this._runTool(ctx, toolTrace, "suggest_hdv_assignment", { schedule_id: 8 }, () =>
          this.toolbox.suggest_hdv_assignment(ctx, { schedule_id: 8 })
        );
        const list = (sug.available_guides || []).map((g) => `**${g.full_name}** (${g.level})`).join(", ") || "Không có HDV trống lịch.";
        answerParts.push(`**Gợi ý HDV trống lịch cho đợt ${sug.label} (${sug.date_range}):** ${list}`);
        evidenceParts.push(JSON.stringify(sug));
      }
    }
    // 4F. Operational Tools & Hybrid RAG
    else {
      let calledOp = false;
      const isMultiStep = /(lap lich trinh|tu van lich trinh|ke hoach)/.test(msgFold);
      const isPolicyHowto = /(cach tinh|quy tac|sop|quy trinh|huong dan|phan cong nhieu hdv)/.test(msgFold);

      const isWeekendBrowse =
        matchedLocs.length === 0 &&
        !unknownPlace &&
        !isWeatherQuery(msgFold) &&
        WEEKEND_BROWSE_RE.test(msgFold);

      if (TOUR_SCHEDULE_BROWSE_RE.test(msgFold) || isWeekendBrowse) {
        calledOp = true;
        resolvedIntentForMem = "tours";
        const locName = locObj ? locObj.canonical_name : null;
        const requestedMonth = extractRequestedMonth(msgFold);
        const tours = await this._runTool(ctx, toolTrace, "get_available_tours", { location: locName, month: requestedMonth }, () =>
          this.toolbox.get_available_tours(ctx, { location: locName, month: requestedMonth })
        );
        const monthDisplay = requestedMonth ? `${requestedMonth.slice(5, 7)}/${requestedMonth.slice(0, 4)}` : null;
        const lines = [];
        if (tours.count > 0 && Array.isArray(tours.schedules) && tours.schedules.length > 0) {
          lines.push(
            monthDisplay
              ? `**Lịch khởi hành đang mở bán trong tháng ${monthDisplay} (${tours.count} đợt):**`
              : isWeekendBrowse
              ? `**Gợi ý các đợt tour trekking sắp khởi hành (${tours.count} đợt đang mở):**`
              : `**Hiện có ${tours.count} đợt tour đang mở bán:**`
          );
          for (const s of tours.schedules.slice(0, 8)) {
            lines.push(`- **${s.label}** (${formatVietnamDate(s.start_date)} → ${formatVietnamDate(s.end_date)}): Giá tự túc ${formatVnd(s.base_price)} / Combo xe ${formatVnd(s.combo_price)} | Còn **${s.remaining_pax}** suất đoàn, **${s.remaining_car_slots}** chỗ xe.`);
          }
        } else {
          lines.push(
            monthDisplay
              ? `Hiện tại hệ thống **chưa có lịch khởi hành nào được mở bán trong tháng ${monthDisplay}**.`
              : `Hiện tại hệ thống chưa có đợt tour nào đang mở bán khớp yêu cầu.`
          );
          const nearest = Array.isArray(tours.nearest_upcoming_schedules) ? tours.nearest_upcoming_schedules : [];
          if (nearest.length > 0) {
            lines.push(`\n**Các đợt khởi hành gần nhất hiện đang mở:**`);
            for (const s of nearest.slice(0, 5)) {
              lines.push(`- **${s.label}** (${formatVietnamDate(s.start_date)} → ${formatVietnamDate(s.end_date)}): Giá tự túc ${formatVnd(s.base_price)} / Combo xe ${formatVnd(s.combo_price)} | Còn **${s.remaining_pax}** suất, **${s.remaining_car_slots}** chỗ xe.`);
            }
          }
        }
        if (isWeekendBrowse) {
          lines.push("Bạn muốn đi trong ngày (Hàm Lợn — dễ) hay 2N1Đ săn mây (Tà Xùa / Lảo Thẩn)? Cho mình biết thể lực hoặc số người để tư vấn cụ thể nhé.");
        }
        answerParts.push(lines.join("\n"));
        evidenceParts.push(JSON.stringify(tours));
      }

      if ((!isPolicyHowto && CAR_SLOT_INTENT_RE.test(msgFold)) || inheritedIntent === "car_slots") {
        calledOp = true;
        resolvedIntentForMem = "car_slots";
        if (matchedLocs.length === 0) {
          if (unknownPlace) {
            answerParts.push(
              `Hiện Mắt Xanh (TourOS) chưa có tuyến **${unknownPlace}**. Các tuyến trekking hiện đang khai thác gồm: ${supportedRoutesText}.`
            );
          } else {
            answerParts.push(
              `Bạn muốn kiểm tra chỗ xe cho tuyến trekking nào? Hiện TourOS có 5 tuyến: ${supportedRoutesText}.`
            );
          }
        } else {
          const explicitDateHint = /(cuoi tuan|t7|thu 7|cn|chu nhat)/.test(msgFold) ? "cuối tuần này" : null;
          const dateHint = explicitDateHint || inheritedDateHint || null;
          if (dateHint) resolvedDateHintForMem = dateHint;
          const slotLines = [];
          for (const targetLoc of matchedLocs.slice(0, 5)) {
            const target = targetLoc.canonical_name;
            const slots = await this._runTool(ctx, toolTrace, "check_car_slots", { tour: target, date_hint: dateHint }, () =>
              this.toolbox.check_car_slots(ctx, { tour_name_or_id: target, date_hint: dateHint })
            );
            if (slots.schedules && slots.schedules.length) {
              const s = slots.schedules[0];
              const statusTxt = s.remaining_car_slots > 0 ? `còn **${s.remaining_car_slots}/${s.car_slots} chỗ xe**` : "**đã hết chỗ xe** (chỉ còn nhận khách tự túc di chuyển)";
              if (dateHint && slots.weekend_matched === false) {
                slotLines.push(
                  `Cuối tuần này chưa có lịch khởi hành **${target}**; đợt gần nhất là **${s.label}** hiện ${statusTxt} (đã đặt ${s.booked_car_pax} ghế xe; tổng đoàn ${s.booked_pax}/${s.max_pax} khách).`
                );
              } else {
                slotLines.push(`Đợt **${s.label}** hiện ${statusTxt} (đã đặt ${s.booked_car_pax} ghế xe; tổng đoàn ${s.booked_pax}/${s.max_pax} khách).`);
              }
            } else {
              slotLines.push(`Chưa tìm thấy đợt lịch sắp tới cho tuyến ${target}.`);
            }
            evidenceParts.push(JSON.stringify(slots));
          }
          answerParts.push(slotLines.join("\n"));
        }
      }

      const vKnownMatch = String(message || "").toUpperCase().match(/\b(TREK500K|MATXANH200K|USED100K|OLD300K)\b/);
      const vGenericMatch = String(message || "").match(/(?:áp\s*mã|ap\s*ma|mã\s*voucher|ma\s*voucher|mã\s*giảm\s*giá|ma\s*giam\s*gia|kiểm\s*tra\s*(?:mã\s*)?voucher|kiem\s*tra\s*(?:ma\s*)?voucher|check\s*voucher)\s*[:#]?\s*([A-Za-z0-9_-]{4,24})/i);
      const vCode = vKnownMatch ? vKnownMatch[1] : vGenericMatch ? vGenericMatch[1].toUpperCase() : null;
      const vMatch = vCode ? [vCode, vCode] : null;
      const isVoucherPolicy = msgFold.includes("voucher") && /(thoi han|bao lau|han dung|chinh sach|quy dinh|den bu)/.test(msgFold);
      const isGuestVoucherProbeOnly =
        (ctx.role === "guest" || ctx.scope === "PUBLIC") &&
        Boolean(vCode) &&
        matchedLocs.length === 0 &&
        !isVoucherPolicy;
      const isCompareRoutes = matchedLocs.length >= 2 && COMPARE_ROUTES_RE.test(msgFold);
      const isFollowupPrice = usedMemory && FOLLOWUP_PRICE_RE.test(msgFold);
      const isBarePrice = !usedMemory && matchedLocs.length === 0 && !unknownPlace && BARE_PRICE_QUERY_RE.test(msgFold);
      const wantsQuote =
        vMatch ||
        inheritedIntent === "price" ||
        isFollowupPrice ||
        isBarePrice ||
        (!isVoucherPolicy && QUOTE_INTENT_RE.test(msgFold));

      if (isCompareRoutes) {
        calledOp = true;
        resolvedIntentForMem = "price";
        const cmpLines = [`**So sánh ${matchedLocs.map((l) => l.canonical_name).join(" vs ")}:**`];
        for (const targetLoc of matchedLocs.slice(0, 4)) {
          const tourRow = this.toolbox.store.mem.tours.find((t) => t.location_id === targetLoc.location_id);
          const q = await this._runTool(
            ctx,
            toolTrace,
            "calculate_tour_quote",
            { tour_name: targetLoc.canonical_name, pax: 1, transport: "combo", has_medal: false, voucher_code: null },
            () => this.toolbox.calculate_tour_quote(ctx, { tour_name: targetLoc.canonical_name, pax: 1, transport: "combo", has_medal: false, voucher_code: null })
          );
          const basePrice = tourRow ? formatVnd(tourRow.base_price) : "—";
          const comboPrice = q && !q.error ? formatVnd(q.total_amount) : tourRow ? formatVnd(tourRow.combo_price) : "—";
          const diff = targetLoc.difficulty || (tourRow ? tourRow.difficulty : "—");
          const dur = tourRow ? tourRow.duration_label : "";
          cmpLines.push(
            `- **${targetLoc.canonical_name}**${dur ? ` (${dur})` : ""}: Độ khó **${diff}** (cao ${targetLoc.elevation_m}m, ~${targetLoc.trail_distance_km} km) · Tự túc **${basePrice}** / Combo xe **${comboPrice}**`
          );
          evidenceParts.push(JSON.stringify({ location: targetLoc.canonical_name, difficulty: diff, base_price: basePrice, combo_price: comboPrice }));
        }
        answerParts.push(cmpLines.join("\n"));
      } else if (wantsQuote) {
        calledOp = true;
        resolvedIntentForMem = "price";
        if (isGuestVoucherProbeOnly) {
          answerParts.push(
            "Khách chưa đăng nhập không thể kiểm tra hoặc áp mã voucher trên khung chat công khai. Vui lòng liên hệ nhân viên Sale hoặc đăng nhập để kiểm tra mã ưu đãi."
          );
        } else if (matchedLocs.length === 0) {
          if (unknownPlace) {
            answerParts.push(
              `Hiện Mắt Xanh (TourOS) chưa có tuyến **${unknownPlace}** nên chưa thể báo giá cho tuyến này. Các tuyến trekking hiện có: ${supportedRoutesText}.`
            );
          } else {
            const tourList = (this.toolbox.store.mem.tours || []).map(
              (t) => `- **${t.name}**: Tự túc **${formatVnd(t.base_price)}** / Combo xe **${formatVnd(t.combo_price)}**`
            );
            answerParts.push(
              `Bạn muốn xem báo giá chi tiết cho tuyến nào? Dưới đây là bảng giá tham khảo 5 tuyến hiện có:\n${tourList.join("\n")}\nHãy cho biết tuyến, số khách và gói (Tự túc / Combo xe) để mình tính tổng và cọc 50% nhé.`
            );
          }
        } else {
          const mPax = String(message || "").match(PAX_EXTRACT_RE);
          const pax = mPax ? Math.max(1, Math.min(20, Number(mPax[1]))) : 1;
          const explicitSelf = /(tu tuc|khong xe|ko xe)/.test(msgFold);
          const explicitCombo = /(combo|co xe|xe dua don)/.test(msgFold);
          const transport = explicitSelf ? "self" : "combo";
          resolvedTransportForMem = explicitSelf ? "self" : explicitCombo ? "combo" : null;
          const hasMedal = msgFold.includes("huy chuong") && !msgFold.includes("khong");
          const isGeneralRoutePrice =
            !explicitSelf &&
            !explicitCombo &&
            !vMatch &&
            !hasMedal &&
            pax === 1 &&
            /\b(gia tour|bang gia|gia\s+.+\s+(?:bn|bao nhieu|nhieu|sao|the nao))\b/.test(msgFold);
          const showBothPackages =
            !explicitSelf &&
            !explicitCombo &&
            !vMatch &&
            !hasMedal &&
            pax === 1 &&
            (inheritedIntent === "price" || isFollowupPrice || isGeneralRoutePrice);

          for (const targetLoc of matchedLocs.slice(0, 4)) {
            const tname = targetLoc.canonical_name;
            const q = await this._runTool(ctx, toolTrace, "calculate_tour_quote", { tour_name: tname, pax, transport, has_medal: hasMedal, voucher_code: vMatch ? vMatch[1] : null }, () =>
              this.toolbox.calculate_tour_quote(ctx, { tour_name: tname, pax, transport, has_medal: hasMedal, voucher_code: vMatch ? vMatch[1] : null })
            );
            if (q.error) {
              answerParts.push(q.error);
            } else if (showBothPackages) {
              const tourRow = this.toolbox.store.mem.tours.find((t) => t.location_id === targetLoc.location_id);
              const basePrice = tourRow ? tourRow.base_price : q.total_amount;
              const medalPrice = tourRow ? tourRow.medal_price : 0;
              answerParts.push(
                `**Bảng giá ${q.label} (${targetLoc.canonical_name}):**\n` +
                `- Gói Tự túc di chuyển: **${formatVnd(basePrice)}/khách**\n` +
                `- Gói Combo (Có xe đưa đón): **${formatVnd(q.total_amount)}/khách** (cọc 50%: **${formatVnd(q.deposit_50_percent)}**)\n` +
                (medalPrice ? `- Huy chương khắc tên (tùy chọn): **${formatVnd(medalPrice)}/chiếc**.` : "")
              );
            } else {
              answerParts.push(
                `**Báo giá ${q.label} (${q.pax} khách — ${q.transport}):**\n` +
                `- Tạm tính: ${formatVnd(q.subtotal)}` +
                (q.voucher_note ? `\n- Voucher: ${q.voucher_note}` : "") +
                `\n- **Tổng cộng: ${formatVnd(q.total_amount)}**\n` +
                `- **Cọc 50% giữ chỗ: ${formatVnd(q.deposit_50_percent)}** (tất toán trước khởi hành 12h: ${formatVnd(q.remaining_after_deposit)}).`
              );
            }
            evidenceParts.push(JSON.stringify(q));
          }
        }
      }

      if (isMultiStep || isWeatherQuery(msgFold) || inheritedIntent === "weather") {
        calledOp = true;
        resolvedIntentForMem = "weather";
        const ownDateReq = parseWeatherDateRequest(message);
        const dateReq = ownDateReq.is_explicit
          ? ownDateReq
          : inheritedDateHint
          ? parseWeatherDateRequest(inheritedDateHint)
          : ownDateReq;
        if (dateReq.date_label) resolvedDateHintForMem = dateReq.date_label;
        if (!locObj) {
          if (unknownPlace) {
            answerParts.push(
              `Hiện TourOS chưa hỗ trợ dự báo thời tiết cho **${unknownPlace}**. Hệ thống chỉ hỗ trợ dự báo thời tiết cho 5 tuyến trekking: ${supportedRoutesText}.`
            );
          } else {
            const whenTxt = dateReq.date_label ? ` (${dateReq.date_label}${dateReq.target_date ? ` — ${dateReq.target_date}` : ""})` : "";
            answerParts.push(
              `Bạn muốn xem dự báo thời tiết${whenTxt} cho tuyến trekking nào? Hiện TourOS hỗ trợ 5 tuyến: ${supportedRoutesText}.`
            );
          }
        } else {
          const tname = locObj.canonical_name;
          const weatherArgs = {
            location: tname,
            ...(dateReq.target_date ? { target_date: dateReq.target_date } : {}),
            ...(dateReq.forecast_days > 1 ? { forecast_days: dateReq.forecast_days } : {}),
          };
          const w = await this._runTool(ctx, toolTrace, "get_weather_forecast", weatherArgs, () =>
            this.toolbox.get_weather_forecast(ctx, weatherArgs)
          );
          if (w.available === false) {
            answerParts.push(
              w.status === "unsupported_location"
                ? w.message
                : `**Dự báo thời tiết ${w.location} (${formatVietnamDate(w.date)}):** Hiện **không khả dụng** (${w.error_reason || "offline"}).\n` +
                  `- ${w.message}\n` +
                  `- Kiểm tra lúc: ${formatVietnamTime(w.fetched_at)} · Nguồn: ${w.attribution}`
            );
          } else if (Array.isArray(w.multi_day) && w.multi_day.length > 1) {
            const rankRisk = (lvl) => (lvl === "Cảnh báo" ? 3 : lvl === "Cần lưu ý" ? 2 : 1);
            const highestRisk = w.multi_day.reduce((best, d) => (rankRisk(d.risk_level) > rankRisk(best) ? d.risk_level : best), "Thuận lợi");
            const lines = [
              `**Mức rủi ro cao nhất: ${highestRisk}** — Dự báo ${w.location} trong **${w.multi_day.length} ngày tới**:`,
            ];
            for (const d of w.multi_day) {
              lines.push(
                `- **${formatVietnamDate(d.date)}** (${d.risk_level}): ${d.weather_summary}, **${d.temp_min_c}°C – ${d.temp_max_c}°C**, mưa **${d.rain_probability_pct}%** (${d.precipitation_mm} mm), gió ${d.wind_speed_max_kmh} km/h`
              );
            }
            lines.push(`- **Khuyến nghị:** ${w.advisory}`);
            lines.push(`- Cập nhật: ${formatVietnamTime(w.fetched_at)}${w.from_cache ? " (cache)" : ""} · Nguồn: ${w.attribution}`);
            answerParts.push(lines.join("\n"));
          } else {
            const reasonsTxt = Array.isArray(w.risk_reasons) && w.risk_reasons.length ? w.risk_reasons.join("; ") : "";
            answerParts.push(
              `**Mức rủi ro: ${w.risk_level}** — Thời tiết ${w.location} ngày **${formatVietnamDate(w.date)}** (${w.weather_summary}).\n` +
              `- Thông số chính: **${w.temp_min_c}°C – ${w.temp_max_c}°C** · Xác suất mưa **${w.rain_probability_pct}%** (${w.precipitation_mm} mm) · Gió **${w.wind_speed_max_kmh} km/h**\n` +
              (reasonsTxt ? `- Lý do đánh giá (quy ước nhóm): ${reasonsTxt}\n` : "") +
              `- **Khuyến nghị:** ${w.advisory}\n` +
              `- Cập nhật: ${formatVietnamTime(w.fetched_at)}${w.from_cache ? " (cache)" : ""} · Nguồn: ${w.attribution}`
            );
          }
          evidenceParts.push(JSON.stringify(w));
        }
      }

      if (isMultiStep || ROUTE_INTENT_RE.test(msgFold) || inheritedIntent === "route") {
        calledOp = true;
        resolvedIntentForMem = "route";
        if (!locObj) {
          if (unknownPlace) {
            answerParts.push(
              `Hiện TourOS chưa có tuyến **${unknownPlace}** nên chưa thể tính lộ trình cho tuyến này. Các tuyến trekking hiện có: ${supportedRoutesText}.`
            );
          } else {
            answerParts.push(
              `Bạn muốn xem lộ trình di chuyển tới tuyến trekking nào? Hiện TourOS có 5 tuyến: ${supportedRoutesText}.`
            );
          }
        } else {
          const tname = locObj.canonical_name;
          let orig = null;
          if (msgFold.includes("nha hat lon")) orig = "Nhà hát Lớn";
          else if (msgFold.includes("my dinh")) orig = "Mỹ Đình";
          else if (msgFold.includes("dhqg") || msgFold.includes("dai hoc quoc gia")) orig = "Đại học Quốc gia";
          else if (msgFold.includes("big c")) orig = "Big C Thăng Long";
          const finalOrig = orig || inheritedOrigin || "Big C Thăng Long";
          resolvedOriginForMem = finalOrig;
          const rt = await this._runTool(ctx, toolTrace, "plan_route", { origin: finalOrig, destination: tname }, () =>
            this.toolbox.plan_route(ctx, { destination: tname, origin: finalOrig })
          );
          if (rt && rt.map_data) mapData = rt.map_data;
          answerParts.push(
            `**Lộ trình ${rt.origin} → ${rt.destination}:** khoảng **${rt.distance_km} km** (**ước tính đường chim bay** — Haversine, không gọi dịch vụ định tuyến công cộng).\n` +
            `- Quãng đường leo: **${rt.trail_distance_km} km** (~${rt.estimated_trek_hours} giờ trekking, đỉnh cao ${rt.elevation_m}m).\n` +
            `- Chỉ đường thực tế: [Mở Google Maps](${rt.google_maps_url})`
          );
          evidenceParts.push(JSON.stringify(rt));
        }
      }

      if (!calledOp && (SMALL_TALK_THANKS_RE.test(msgFold) || SMALL_TALK_GREETING_RE.test(msgFold))) {
        calledOp = true;
        isSmallTalk = true;
        if (SMALL_TALK_THANKS_RE.test(msgFold)) {
          answerParts.push(
            "Không có gì ạ! Nếu bạn cần tra cứu thêm giá tour, lịch trình, chỗ xe, dự báo thời tiết hoặc mở bảng thêm khách mới, cứ nhắn mình nhé."
          );
        } else {
          answerParts.push(
            "Xin chào! Mình là trợ lý TourOS — mình có thể giúp bạn tra cứu 5 tuyến trekking, báo giá, kiểm tra chỗ xe, xem thời tiết, chính sách đặt cọc/hoàn hủy hoặc mở bảng nhập thêm khách."
          );
        }
      }

      const kbMatchedRoutes = !locObj ? this.toolbox.matchKbRouteDocs(message) : [];
      const isUnknownTourInquiry =
        !calledOp &&
        !locObj &&
        kbMatchedRoutes.length === 0 &&
        !POLICY_HOWTO_RE.test(msgFold) &&
        Boolean(unknownPlace) &&
        /\b(tour|tuyen|lich trinh|review|danh gia|rv|bao gia|gia|do kho|trekking|leo nui)\b/.test(msgFold);

      if (isUnknownTourInquiry) {
        calledOp = true;
        answerParts.push(
          `Hiện Mắt Xanh (TourOS) chưa khai thác tuyến **${unknownPlace}**. Các tuyến trekking hiện có trong hệ thống gồm: ${supportedRoutesText}.`
        );
      }

      const msgFoldNoMedal = msgFold.replace(/\bhuy\s+chuong\b/g, " ");
      const needsRag =
        !calledOp ||
        isMultiStep ||
        /(quy che|chinh sach|hoan|huy|dat coc|do can mang|do dac|gear|giay|an toan|review|danh gia|hoa hong|sop|faq|phuong an c|chi phi 8|loi nhuan rong|thang cap|do kho|lich trinh)/.test(msgFoldNoMedal);
      if (needsRag && !isUnknownTourInquiry && !isSmallTalk) {
        const ragRes = await this._runTool(ctx, toolTrace, "search_knowledge_base", { query: sanitizedMsg.slice(0, 80), mode: ragMode }, () =>
          this.toolbox.search_knowledge_base(ctx, { query: sanitizedMsg, top_k: 5, mode: ragMode })
        );
        const results = ragRes.results || [];
        const hasCtx = Boolean(ragRes.has_sufficient_context);

        if (!calledOp && ctx.role === "guest" && /(hoa hong|thang cap|sale 4|sale leader|phuong an c|chi phi 8 hang muc|doanh thu cong ty)/.test(msgFold)) {
          answerParts.push(
            `Từ chối truy cập: Tài liệu quy chế hoa hồng và tài chính nội bộ không thuộc phạm vi công khai.\n\n${buildRoleHelpSuggestion("guest")}`
          );
        } else if (!calledOp && ctx.role === "operations" && /(phuong an c|loi nhuan rong|doanh thu thuc te)/.test(msgFold)) {
          answerParts.push(
            `Từ chối truy cập: Bộ phận Vận hành (\`operations\`) không có quyền xem tài liệu và số liệu tài chính quản trị.\n\nBạn có thể tra cứu lịch khởi hành, chỗ xe, phân công HDV, danh sách đoàn (đã che CCCD) hoặc thời tiết các tuyến.`
          );
        } else if (!hasCtx || !results.length) {
          if (!calledOp) {
            isOosRefusal = true;
            citations = [];
            answerParts.push(
              `Xin lỗi, câu hỏi này nằm ngoài phạm vi trợ lý TourOS (chưa tìm thấy thông tin căn cứ trong dữ liệu được cấp quyền).\n\nMình có thể hỗ trợ bạn:\n- Tra cứu lịch trình, độ khó, đánh giá và bảng giá 5 tuyến trekking (Hàm Lợn, Tà Xùa, Lảo Thẩn, Tả Liên Sơn, Bạch Mộc)\n- Kiểm tra chỗ xe, dự báo thời tiết và quãng đường di chuyển\n- Giải đáp chính sách đặt cọc 50%, hoàn hủy, voucher và đồ cần mang`
            );
          }
        } else {
          const topChunks = results.slice(0, 3);
          citations = citations.concat(extractCitations(topChunks));
          const best = topChunks[0];
          if (!resolvedIntentForMem) {
            if (/\b(review|danh gia|rv)\b/.test(msgFold)) resolvedIntentForMem = "review";
            else if (/\b(do kho|co kho|de ko)\b/.test(msgFold)) resolvedIntentForMem = "difficulty";
            else if (/\b(lich trinh)\b/.test(msgFold)) resolvedIntentForMem = "itinerary";
            else if (/\b(chinh sach|hoan|huy|dat coc|voucher)\b/.test(msgFold)) resolvedIntentForMem = "policy";
          }
          if (!calledOp) {
            const asksGear = /\b(do can mang|do dung|do dac|gear|trang bi|hanh ly|chuan bi do|mang do gi|mang gi)\b/.test(msgFold);
            const asksReview = /\b(review|danh gia|rv)\b/.test(msgFold);
            let primaryBest = best;
            let primaryPool = results;
            if (asksGear) {
              const hasGearListChunk = (arr) =>
                arr.find((c) => c.doc_id === "POL-SAFETY-GEAR" && /(do dung|can mang|trang bi|bat buoc)/.test(stripAccents(c.section_heading.toLowerCase())));
              let gearHit = hasGearListChunk(results);
              if (!gearHit) {
                const gearRes = await this.toolbox.search_knowledge_base(ctx, { query: "danh sách đồ dùng bắt buộc cần mang giày trekking áo mưa bộ gậy", top_k: 4, mode: ragMode });
                const gRows = gearRes.results || [];
                gearHit = hasGearListChunk(gRows) || gRows.find((c) => c.doc_id === "POL-SAFETY-GEAR") || gRows[0];
                if (gearHit) {
                  primaryBest = gearHit;
                  primaryPool = gRows;
                  citations = citations.concat(extractCitations(gRows.filter((c) => c.doc_id === "POL-SAFETY-GEAR").slice(0, 2)));
                }
              } else {
                primaryBest = gearHit;
              }
            }

            if (asksReview && (primaryBest.doc_id === "REV-TREKKING-2026" || results.some((c) => c.doc_id === "REV-TREKKING-2026"))) {
              const revChunks = results.filter((c) => c.doc_id === "REV-TREKKING-2026");
              const summary = summarizeReviewChunks(revChunks, matchedLocs);
              if (summary) {
                const srcLine = formatUniqueSourceLine([revChunks[0]]);
                answerParts.push(`${summary}${srcLine ? `\n\n${srcLine}` : ""}`);
              } else {
                answerParts.push(`**${primaryBest.section_heading}**\n${primaryBest.content.trim()}\n\n${formatUniqueSourceLine([primaryBest])}`);
              }
            } else {
              let sameDocChunks = kbMatchedRoutes.length > 1
                ? primaryPool.slice(0, 5).filter((c) => kbMatchedRoutes.some((kr) => kr.doc_id === c.doc_id))
                : primaryPool.slice(0, 5).filter((c) => c.doc_id === primaryBest.doc_id);
              if (!sameDocChunks.length) sameDocChunks = primaryPool.slice(0, 3);
              if (/(hoa hong|bao nhieu %|muc hoa hong|bang tong hop|voucher|thoi han|dieu kien|thang cap|sale 4|len sale|bao lau)/.test(msgFold)) {
                sameDocChunks = sameDocChunks.slice().sort((a, b) => {
                  const prio = (ch) => {
                    const h = stripAccents(ch.section_heading.toLowerCase());
                    return (h.includes("bang") || h.includes("voucher") || h.includes("quy dinh su dung") || h.includes("vi du")) ? 1 : 0;
                  };
                  return (prio(b) - prio(a)) || (b.score - a.score);
                });
              }
              const combined = [];
              if (primaryBest.doc_id === "POL-BOOKING-2026") {
                const lead = buildDirectPolicyLead(msgFold);
                if (lead) combined.push(lead);
              }
              let totalLen = 0;
              for (const c of sameDocChunks) {
                const secTxt = `**${c.section_heading}**\n${c.content.trim()}`;
                if (totalLen + secTxt.length > 3200 && combined.length) break;
                combined.push(secTxt);
                totalLen += secTxt.length;
              }
              if (asksGear && locObj) {
                combined.push(`**Lưu ý tuyến ${locObj.canonical_name}:** Độ khó **${locObj.difficulty}** (độ cao ${locObj.elevation_m}m, ~${locObj.trail_distance_km} km).`);
              }
              const srcLine = formatUniqueSourceLine(sameDocChunks.length > 1 ? sameDocChunks : [primaryBest]);
              answerParts.push(`${combined.join("\n\n")}${srcLine ? `\n\n${srcLine}` : ""}`);
            }
          } else {
            // Multi-tool / multi-intent: include actual RAG content for every explicitly asked aspect (BUG-09)
            const askedItinerary = /\b(lich trinh|ke hoach)\b/.test(msgFold);
            const askedPolicy = /\b(chinh sach|hoan|huy|dat coc|tat toan|voucher|mua bao|cam rung)\b/.test(msgFold);
            const askedGear = /\b(do can mang|do dung|do dac|gear|trang bi|mang gi)\b/.test(msgFold);
            const askedReview = /\b(review|danh gia|rv)\b/.test(msgFold);
            const selected = [];
            const seenChunkIds = new Set();
            const addChunk = (ch) => {
              if (!ch || seenChunkIds.has(ch.chunk_id)) return;
              seenChunkIds.add(ch.chunk_id);
              selected.push(ch);
            };

            if (askedItinerary) {
              const itChunk = results.find((c) => stripAccents(c.section_heading.toLowerCase()).includes("lich trinh"));
              if (itChunk) addChunk(itChunk);
            }
            if (askedPolicy) {
              const wantsCancel = /\b(huy|hoan|doi lich|mua bao|cam rung|bat kha khang)\b/.test(msgFold);
              const wantsDeposit = /\b(dat coc|tat toan|bao nhieu %|bn %)\b/.test(msgFold);
              const matchPolicyChunk = (arr, allowFallbackFirst = false) => {
                const pols = (arr || []).filter((c) => c.doc_id === "POL-BOOKING-2026");
                if (wantsCancel) {
                  const ch = pols.find((c) => /(hoan|huy|doi lich)/.test(stripAccents(c.section_heading.toLowerCase())));
                  if (ch) return ch;
                }
                if (wantsDeposit) {
                  const ch = pols.find((c) => /(dat coc|tat toan)/.test(stripAccents(c.section_heading.toLowerCase())));
                  if (ch) return ch;
                }
                return allowFallbackFirst ? (pols[0] || null) : (!wantsCancel && !wantsDeposit ? (pols[0] || null) : null);
              };
              let polChunk = matchPolicyChunk(results, false);
              if (!polChunk) {
                const polQuery = wantsCancel
                  ? "chính sách hoàn hủy đổi lịch thời tiết nguy hiểm mưa lũ bão cấm rừng 100% voucher"
                  : "quy định đặt cọc 50% hạn tất toán trước 12 giờ";
                const polRes = await this.toolbox.search_knowledge_base(ctx, { query: polQuery, top_k: 4, mode: ragMode });
                polChunk = matchPolicyChunk(polRes.results, true) || (polRes.results || [])[0];
                if (polChunk) citations = citations.concat(extractCitations([polChunk]));
              }
              if (polChunk) addChunk(polChunk);
            }
            if (askedGear) {
              const gearChunk = results.find((c) => c.doc_id === "POL-SAFETY-GEAR");
              if (gearChunk) addChunk(gearChunk);
            }
            if (askedReview) {
              const revChunks = results.filter((c) => c.doc_id === "REV-TREKKING-2026");
              if (revChunks.length) {
                const revSummary = summarizeReviewChunks(revChunks, matchedLocs);
                if (revSummary) {
                  answerParts.push(revSummary);
                  for (const rc of revChunks.slice(0, 2)) seenChunkIds.add(rc.chunk_id);
                } else {
                  for (const rc of revChunks.slice(0, 2)) addChunk(rc);
                }
              }
            }

            if (selected.length > 0) {
              const secBlocks = selected.map((c) => `**${c.section_heading}**\n${c.content.trim()}`);
              const srcLine = formatUniqueSourceLine(selected);
              answerParts.push(`${secBlocks.join("\n\n")}${srcLine ? `\n\n${srcLine}` : ""}`);
            } else if (!askedReview) {
              const srcLine = formatUniqueSourceLine([best]);
              if (srcLine) answerParts.push(srcLine);
            }
          }
          evidenceParts.push(topChunks.map((c) => c.content).join("\n---\n"));
        }
      }
    }

    const rawAnswer = answerParts.filter(Boolean).join("\n\n").trim() || "Chưa tìm thấy thông tin căn cứ trong dữ liệu được cấp quyền.";

    // 5. Fallback Mode metadata (Live Agent Loop already ran at Step 3.5 if key was active)
    let finalAnswer = rawAnswer;
    let tokIn = Math.max(100, Math.ceil((sanitizedMsg + " " + evidenceParts.join(" ")).split(/\s+/).length * 1.35));
    let tokOut = Math.max(35, Math.ceil(rawAnswer.split(/\s+/).length * 1.35));
    const hasActiveLiveKey = enableLiveLlm && config.hasLiveLlmKey() && !config.isForceFallback();
    let mode = privacyGate.forceLocal ? "local_privacy_guard" : "fallback_no_key";
    let fallbackMode = privacyGate.forceLocal ? !hasActiveLiveKey : true;
    let fallbackReason = privacyGate.forceLocal
      ? (hasActiveLiveKey ? null : (config.isForceFallback() ? "mock_mode" : "missing_api_key"))
      : (agentFallbackReason || (config.isForceFallback() ? "mock_mode" : "missing_api_key"));

    // 6. Final Output PII Scrubbing
    finalAnswer = scrubOutputPii(finalAnswer);
    const totalMs = Math.max(1, Date.now() - tStart);
    const ttftMs = Math.max(1, Math.min(totalMs, Math.round(totalMs * 0.42)));

    const effectiveIntentBucket = isOosRefusal ? "out_of_scope" : intentBucket;
    const payload = {
      answer: finalAnswer,
      intent_bucket: effectiveIntentBucket,
      citations,
      tool_trace: toolTrace,
      hitl_draft: hitlDraft,
      map_data: mapData,
      security: {
        blocked: false,
        pii_redacted: detectedTypes,
        local_only_privacy: Boolean(privacyGate.forceLocal),
        local_only_reason: privacyGate.reason || null,
      },
      fallback_mode: fallbackMode,
      fallback_label: fallbackMode ? FALLBACK_LABEL : null,
      fallback_reason: fallbackReason,
      agent_loop: false,
    };

    if (useCache && config.semanticCacheEnabled && !hitlDraft && !usedMemory && !isOosRefusal && !isSmallTalk && !privacyGate.forceLocal) {
      await this.cache.put(ctx, message, effectiveIntentBucket, payload, { hasPii, nonNameTerms });
    }

    // Update per-user PII-free session memory (only non-PII structured slots; never on OOS refusal)
    if (!isOosRefusal && (matchedLocs.length > 0 || resolvedIntentForMem)) {
      const memPatch = {};
      if (matchedLocs.length > 0) memPatch.routes = matchedLocs.map((l) => l.location_id);
      if (resolvedIntentForMem) memPatch.intent = resolvedIntentForMem;
      else if (intentBucket === "write_hitl") memPatch.intent = "booking";
      if (resolvedDateHintForMem) memPatch.date_hint = resolvedDateHintForMem;
      if (resolvedOriginForMem) memPatch.origin = resolvedOriginForMem;
      if (resolvedTransportForMem) memPatch.transport = resolvedTransportForMem;
      this.sessionMemory.update(ctx, sessionId, memPatch);
    }

    if (recordMetrics) {
      await this.metrics.log({
        role: ctx.role,
        scope: ctx.scope,
        intent_bucket: intentBucket,
        cache_hit: false,
        cache_similarity: cacheSim,
        llm_calls_made: 0,
        llm_calls_saved: 0,
        api_calls_saved: 0,
        tokens_in: tokIn,
        tokens_out: tokOut,
        ttft_ms: ttftMs,
        total_latency_ms: totalMs,
        fallback_mode: fallbackMode,
      });
    }

    return {
      ...payload,
      cache_info: { hit: false, similarity: Number(cacheSim.toFixed(4)), saved_cost_usd: 0 },
      usage: { tokens_in: tokIn, tokens_out: tokOut, ttft_ms: ttftMs, total_ms: totalMs },
      mode,
    };
  }
}

module.exports = {
  AgentOrchestrator,
  classifyIntentBucket,
  FALLBACK_LABEL,
};
