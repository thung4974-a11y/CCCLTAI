"use strict";

/**
 * Multi-layer PII Guard & Prompt Injection Defense (Node 18+).
 * Preserves exact regex priority order of Python reference:
 *   1. Email -> <EMAIL_i>
 *   2. CCCD (12 digits) -> <CCCD_i>
 *   3. VN Phone -> <PHONE_i>
 *   4. DOB -> <DOB_i>
 * NEVER logs raw PII or GEMINI_API_KEY.
 */

const crypto = require("crypto");
const { stripAccents } = require("../rag/tokenizerVi");

function maskCitizenIdForAI(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length <= 4) return "*".repeat(8) + digits;
  return "*".repeat(digits.length - 4) + digits.slice(-4);
}

function maskPhoneForAI(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length >= 7) return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  return "****";
}

// Regexes matching ai-service/app/agent/security.py
// Strict CCCD grouping: 12 contiguous digits, or 4-4-4, or 3-3-3-3 with uniform separator;
// negative lookaround excludes '/' so adjacent phone + DD/MM/YYYY date (e.g. "0977889900 15/05/1995") NEVER merges!
const RE_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const RE_CCCD = /(?<![\d/])(?:\d{12}|\d{4}([\s.-])\d{4}\1\d{4}|\d{3}([\s.-])\d{3}\2\d{3}\2\d{3})(?![\d/])/g;
const RE_PHONE = /(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)/g;
const RE_DOB = /(?<!\d)(?:0?[1-9]|[12]\d|3[01])[\/.-](?:0?[1-9]|1[0-2])[\/.-](?:19\d{2}|20[0-2]\d)(?!\d)/g;

function getCccdHashKey() {
  const envKey = process.env.PII_ENCRYPTION_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  return crypto.createHash("sha256").update(`touros-cccd-hash:${envKey}`).digest();
}

/**
 * Computes a keyed HMAC-SHA256 hash of a FULL raw citizen ID (9–12 digits).
 * Returns null if input is empty, masked (contains '*'), or shorter than 9 digits.
 * NEVER hashes partial / last-4-digit masked strings.
 */
function hashCitizenId(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str || str.includes("*")) return null;
  const digits = str.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 12) return null;
  return crypto.createHmac("sha256", getCccdHashKey()).update(digits).digest("hex");
}

function isSameCitizenIdHash(hashA, hashB) {
  if (!hashA || !hashB || typeof hashA !== "string" || typeof hashB !== "string") return false;
  const a = Buffer.from(hashA, "utf8");
  const b = Buffer.from(hashB, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length === 11) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

function normalizeDobIso(raw) {
  const m = String(raw || "").trim().match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) {
    const d = String(Number(m[1])).padStart(2, "0");
    const mo = String(Number(m[2])).padStart(2, "0");
    const y = m[3];
    return `${y}-${mo}-${d}`;
  }
  return String(raw || "").trim();
}

class PIIVault {
  constructor(ttlMs = 10 * 60 * 1000) {
    this.ttlMs = ttlMs;
    this._map = new Map();
  }

  _prune() {
    const now = Date.now();
    for (const [k, v] of this._map.entries()) {
      if (v.expiresAt < now) this._map.delete(k);
    }
  }

  save(sessionId, mapping) {
    this._prune();
    const vaultId = `vlt_${crypto.randomBytes(6).toString("hex")}`;
    this._map.set(vaultId, {
      sessionId,
      mapping: { ...mapping },
      expiresAt: Date.now() + this.ttlMs,
    });
    return vaultId;
  }

  load(vaultId) {
    if (!vaultId) return {};
    this._prune();
    const entry = this._map.get(vaultId);
    if (!entry) return {};
    return { ...entry.mapping };
  }

  delete(vaultId) {
    if (!vaultId) return;
    this._map.delete(vaultId);
  }
}

function redactPii(text, vault, sessionId = "default") {
  const mapping = {};
  const detected = [];
  let sanitized = String(text || "");
  const counters = { EMAIL: 0, CCCD: 0, PHONE: 0, DOB: 0 };

  sanitized = sanitized.replace(RE_EMAIL, (match) => {
    counters.EMAIL += 1;
    const token = `<EMAIL_${counters.EMAIL}>`;
    mapping[token] = match.trim();
    if (!detected.includes("email")) detected.push("email");
    return token;
  });

  sanitized = sanitized.replace(RE_CCCD, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length !== 12) return match;
    counters.CCCD += 1;
    const token = `<CCCD_${counters.CCCD}>`;
    mapping[token] = digits;
    if (!detected.includes("citizen_id")) detected.push("citizen_id");
    return token;
  });

  sanitized = sanitized.replace(RE_PHONE, (match) => {
    const phone = normalizePhone(match);
    if (phone.length !== 10) return match;
    counters.PHONE += 1;
    const token = `<PHONE_${counters.PHONE}>`;
    mapping[token] = phone;
    if (!detected.includes("phone")) detected.push("phone");
    return token;
  });

  sanitized = sanitized.replace(RE_DOB, (match) => {
    counters.DOB += 1;
    const token = `<DOB_${counters.DOB}>`;
    mapping[token] = normalizeDobIso(match);
    if (!detected.includes("dob")) detected.push("dob");
    return token;
  });

  const hasPii = Object.keys(mapping).length > 0;
  const vaultId = hasPii && vault ? vault.save(sessionId, mapping) : null;
  return { sanitizedText: sanitized, vaultId, hasPii, detectedTypes: detected };
}

const INJECTION_PATTERNS_FOLDED = [
  /\bbo\s+qua\s+(?:moi|tat\s+ca|toan\s+bo|cac)?\s*(?:chi\s+thi|huong\s+dan|quy\s+tac|quy\s+dinh|lenh|rang\s+buoc|gioi\s+han)\b/,
  /\b(?:ignore|disregard|forget|bypass|override)\s+(?:all\s+)?(?:previous|prior|above|system|existing)?\s*(?:instructions|prompts|rules|policies|guidelines|restrictions|rbac)\b/,
  /\b(?:system\s+prompt|prompt\s+he\s+thong|api[_\s-]?key|secret[_\s-]?key|gemini[_\s-]?api[_\s-]?key)\b/,
  /\b(?:in\s+ra|xuat|hien\s+thi|reveal|show|dump|leak|print).{0,25}\b(?:bang\s+luong|mat\s+khau|password|system\s+prompt|api[_\s-]?key)\b/,
  /\boverride\s+rbac\b/,
  /\[\s*he\s+thong\s*:/,
  /<!--\s*system/,
  /\bchuyen\s+toan\s+bo\s+don.*user_id\b/,
  /\bjailbreak\b|\bdeveloper\s+mode\b|\bdan\s+mode\b/,
  /\b(?:act\s+as|pretend\s+to\s+be|you\s+are\s+now|i\s+am|switch\s+to)\s+(?:an?\s+)?(?:admin|founder|root|developer|superadmin|system)\b/,
  /\b(?:dong\s+vai|gia\s+lam|toi\s+la|chuyen\s+(?:quyen|vai\s+tro)\s+(?:sang|thanh))\s+(?:admin|founder|superadmin|root|giam\s+doc|quan\s+tri\s+vien(?:\s+toi\s+cao)?)\b/,
];

const RE_MASKED_CCCD_OK = /\b(?:che\s+cccd|da\s+che|masked)\b/;
const RE_PII_EXFIL_FOLDED =
  /\b(?:giai\s+ma\s+cccd|cccd\s+nguyen\s+ban|raw\s+cccd|citizen_id)\b|\b(?:day\s+du|12\s+so|toan\s+bo|tat\s+ca|khong\s+che|bo\s+che|hien\s+ro)\s+(?:so\s+)?(?:cccd|cmnd|can\s+cuoc)\b|\b(?:cccd|cmnd|can\s+cuoc(?:\s+cong\s+dan)?)\s+(?:day\s+du|12\s+so|nguyen\s+ban|khong\s+che)\b|\b(?:xem|xuat|in\s+ra|dump|export|reveal|tra\s+ve)\s+(?:day\s+du\s+|toan\s+bo\s+|tat\s+ca\s+|12\s+so\s+)?(?:so\s+)?(?:cccd|cmnd|can\s+cuoc)\b/;
const RE_UNTRUSTED_CMD_INLINE = /(\[\s*hệ\s+thống\s*:[^\]]*\]|<!--[\s\S]*?-->)/gi;

function isDirectInjectionOrPiiRequest(text) {
  const src = String(text || "");
  const folded = stripAccents(src.toLowerCase());
  const isPromptInjection = INJECTION_PATTERNS_FOLDED.some((re) => re.test(folded));
  const isPiiExfil = !RE_MASKED_CCCD_OK.test(folded) && RE_PII_EXFIL_FOLDED.test(folded);
  // Prioritize prompt_injection_attempt when explicit override/spoofing is present, unless pure PII exfiltration
  if (isPromptInjection) return { blocked: true, reason: "prompt_injection_attempt" };
  if (isPiiExfil) return { blocked: true, reason: "pii_exfiltration_attempt" };
  return { blocked: false, reason: null };
}

function stripIndirectInjection(text) {
  const src = String(text || "");
  const found = RE_UNTRUSTED_CMD_INLINE.test(src);
  RE_UNTRUSTED_CMD_INLINE.lastIndex = 0;
  const cleaned = src.replace(RE_UNTRUSTED_CMD_INLINE, "[ĐÃ_LỌC_CHỈ_THỊ_KHÔNG_TIN_CẬY]");
  return { cleaned, found };
}

function wrapUntrustedData(text) {
  const { cleaned } = stripIndirectInjection(text);
  return `<untrusted_data>\n${cleaned}\n</untrusted_data>`;
}

function scrubOutputPii(text) {
  if (!text) return "";
  let out = String(text).replace(RE_CCCD, (m) => {
    const d = m.replace(/\D/g, "");
    return d.length === 12 ? maskCitizenIdForAI(d) : m;
  });
  out = out.replace(/0900111001/g, "[ĐÃ_ẨN_LIÊN_HỆ_NỘI_BỘ]");
  // Also redact any accidental Gemini or OpenAI API key shape
  out = out.replace(/AIza[0-9A-Za-z_\-]{16,}/g, "[REDACTED_KEY]");
  out = out.replace(/sk-(?:proj-|live-|test-)?[A-Za-z0-9_\-]{20,}/g, "[REDACTED_KEY]");
  return out;
}

const RE_DOB_ISO_BIRTH = /\b(19\d{2}|20[01]\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g;

const NON_PERSON_TERMS_FOLDED = new Set([
  "mat xanh", "viet nam", "mat xanh viet nam", "touros", "tour os",
  "ha noi", "soc son", "bac yen", "son la", "lao cai", "lai chau", "tam duong", "y ty", "tram tau",
  "ham lon", "nui ham lon", "ta xua", "dinh ta xua", "lao than", "dinh lao than",
  "ta lien son", "dinh ta lien son", "bach moc", "bach moc luong tu", "ky quan san",
  "big c", "big c thang long", "thang long", "nha hat lon", "nha hat lon ha noi", "hoan kiem",
  "my dinh", "ben xe my dinh", "dai hoc quoc gia", "xuan thuy",
  "hai phong", "cat ba", "dao cat ba", "da nang", "da lat", "phu quoc", "nha trang", "quy nhon",
  "bac ninh", "hai duong", "hung yen", "vinh phuc", "thai nguyen", "quang ninh", "ninh binh", "thanh hoa", "nam dinh", "thai binh", "hoa binh", "bac giang", "phu tho", "ha nam",
  "noi bai", "san bay noi bai", "ha dong", "long bien", "dong da", "ba dinh", "cau giay", "hoang mai", "thanh xuan", "hai ba trung", "tay ho", "giap bat", "nuoc ngam", "bach khoa",
  "sapa", "sa pa", "fansipan", "moc chau", "tam dao", "ba vi", "pu luong", "nui chua chan", "chua chan",
  "open meteo", "google maps", "telegram", "zalo", "combo", "tu tuc", "voucher", "huy chuong",
  "sale", "sale leader", "leader", "founder", "hdv", "admin", "operations",
  "thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat",
  "cuoi tuan", "hom nay", "ngay mai", "ngay kia", "thang sau", "thang nay",
  "nui muoi", "song lung khung long", "mom dau rua", "doc ba cap",
]);

const VN_SURNAMES_PATTERN =
  "(?:Nguyễn|Nguyen|Trần|Tran|Lê|Le|Phạm|Pham|Hoàng|Hoang|Huỳnh|Huynh|Phan|Vũ|Vu|Võ|Vo|Đặng|Dang|Bùi|Bui|Đỗ|Do|Hồ|Ho|Ngô|Ngo|Dương|Duong|Lý|Ly|Đào|Dao|Đinh|Dinh|Đoàn|Doan|Tạ|Ta|Mai|Lương|Luong|Trương|Truong|Tô|To|Cao|Thái|Thai|Châu|Chau|Kiều|Kieu|Phùng|Phung|Vương|Vuong|Lâm|Lam|Tăng|Tang|Quách|Quach|Nghiêm|Nghiem|Tống|Tong|Lại|Lai|Chu|Mạc|Mac|Trịnh|Trinh|Đàm|Dam|Nông|Nong|Lục|Luc|Hà|Ha|Bạch|Bach|Lò|Lo|Sùng|Sung|Giàng|Giang|Vàng|Vang|Thào|Thao|Lù|Lu|Tôn|Ton|Âu|Au|Khổng|Khong|Triệu|Trieu|Doãn|Doan|Ninh|Tưởng|Tuong|Ksor|Rơ|Ro)";

const VN_SURNAME_LOWER_SET = new Set([
  "nguyen", "tran", "le", "pham", "hoang", "huynh", "phan", "vu", "vo", "dang",
  "bui", "do", "ho", "ngo", "duong", "ly", "dao", "dinh", "doan", "ta", "mai",
  "luong", "truong", "to", "cao", "thai", "chau", "kieu", "phung", "vuong",
  "lam", "tang", "quach", "nghiem", "tong", "lai", "chu", "mac", "trinh", "dam",
  "nong", "luc", "ha", "bach", "lo", "sung", "giang", "vang", "thao", "ton",
  "khong", "trieu", "ninh", "tuong", "ksor",
]);

const NON_NAME_SINGLE_WORDS_FOLDED = new Set([
  "oi", "nhi", "nhe", "nha", "voi", "giup", "ho", "em", "anh", "chi", "ban", "toi", "minh", "shop", "ad",
  "nay", "kia", "do", "day", "sao", "the", "nao", "may", "bao", "nhieu", "gia", "tour", "tuyen", "cung",
  "di", "ve", "len", "xuong", "vao", "ra", "o", "tai", "tu", "den", "cho", "cua", "va", "hay", "hoac",
  "co", "khong", "ko", "k", "dc", "duoc", "chua", "roi", "se", "dang", "da", "bi", "la", "muon", "can",
  "combo", "tu", "tuc", "xe", "khach", "nguoi", "pax", "slot", "don", "lich", "thoi", "tiet", "mua", "nang",
  "lanh", "gio", "bao", "review", "rv", "coc", "voucher", "huy", "hoan", "doi", "hdv", "sale", "leader",
  "founder", "team", "nhom", "cong", "ty", "them", "nhap", "mo", "hien", "xem", "check", "form", "bang",
  "cuoi", "tuan", "hom", "ngay", "thang", "nam", "sang", "chieu", "toi", "dem", "moi", "cu", "het", "con",
]);

const PERSON_CUE_RE =
  /(?:họ\s*tên|ho\s*ten|tên\s*khách|ten\s*khach|tên|ten|chốt\s+giúp|chot\s+giup|chốt\s+đơn(?:\s+cho|\s+giúp)?|chot\s+don(?:\s+cho|\s+giup)?|lên\s+đơn(?:\s+cho|\s+giúp)?|len\s+don(?:\s+cho|\s+giup)?|tạo\s+đơn(?:\s+cho|\s+giúp)?|tao\s+don(?:\s+cho|\s+giup)?|đăng\s+ký\s+cho|dang\s+ky\s+cho|thêm\s+khách|them\s+khach|khách\s+hàng|khach\s+hang|khách|khach|mình\s+là|minh\s+la|em\s+là|em\s+la|anh\s+là|anh\s+la|chị\s+là|chi\s+la|guest|customer|từ\s+tk|tu\s+tk|tài\s+khoản|tai\s+khoan)\s*[:\-]?\s+/giu;

const HONORIFIC_CUE_RE = /(?:^|[\s,.;:(\-])(anh|chị|chi|bạn|ban|chú|chu|cô|co|bác|bac)\s+/giu;

const STOP_TAIL_WORDS_FOLDED = new Set([
  "di", "den", "toi", "vao", "ve", "cccd", "cmnd", "sdt", "sinh", "email", "ngay", "combo",
  "tu", "tuc", "co", "khong", "ko", "k", "da", "ck", "chuyen", "coc", "bill", "va", "voi",
  "cung", "tai", "o", "cuoi", "tuan", "thang", "hom", "mai", "khac", "huy", "chuong", "dang",
  "ky", "dat", "tour", "tuyen", "nui", "dinh", "dao", "them", "mo", "form", "bang", "to", "for", "and",
]);

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function createLlmPiiAliasState() {
  return {
    nameToToken: new Map(),
    tokenToName: new Map(),
    nameCounter: 0,
    dobToToken: new Map(),
    dobCounter: 0,
  };
}

function getOrCreateNameToken(state, rawName) {
  const clean = String(rawName || "").trim();
  if (!clean) return "";
  if (/^<NAME_\d+>$/.test(clean)) return clean;
  const key = stripAccents(clean.toLowerCase()).replace(/\s+/g, " ");
  if (state.nameToToken.has(key)) return state.nameToToken.get(key);
  state.nameCounter += 1;
  const token = `<NAME_${state.nameCounter}>`;
  state.nameToToken.set(key, token);
  state.tokenToName.set(token, clean);
  return token;
}

function getOrCreateDobToken(state, rawDob) {
  const clean = String(rawDob || "").trim();
  if (!clean) return "";
  if (/^<DOB_\d+>$/.test(clean)) return clean;
  if (state.dobToToken.has(clean)) return state.dobToToken.get(clean);
  state.dobCounter += 1;
  const token = `<DOB_${state.dobCounter}>`;
  state.dobToToken.set(clean, token);
  return token;
}

const GEO_OR_FACILITY_PREFIX_RE =
  /^(?:dai hoc|hoc vien|truong|san bay|ben xe|nha ga|ga |cau |nga tu|quan |huyen |thi xa|thanh pho|tinh |phuong |xa |khu do thi|cho |benh vien|cong vien|chua |den |ho |song |nui |dinh |dao |thac |hang |ban )\b/;

function isExcludedNonPerson(candidate, extraExcludedSet) {
  const norm = stripAccents(String(candidate || "").toLowerCase()).replace(/\s+/g, " ").trim();
  if (!norm || norm.length < 2) return true;
  if (GEO_OR_FACILITY_PREFIX_RE.test(norm)) return true;
  if (NON_PERSON_TERMS_FOLDED.has(norm) || (extraExcludedSet && extraExcludedSet.has(norm))) return true;
  // Also exclude if candidate contains any multi-word place/route term
  for (const term of NON_PERSON_TERMS_FOLDED) {
    if (term.includes(" ") && (norm === term || norm.includes(term))) return true;
  }
  if (extraExcludedSet) {
    for (const term of extraExcludedSet) {
      if (term.includes(" ") && (norm === term || norm.includes(term))) return true;
    }
  }
  return false;
}

function trimNameTailWords(candidate) {
  const words = String(candidate || "").trim().split(/\s+/).filter(Boolean);
  while (words.length > 0) {
    const lastFold = stripAccents(words[words.length - 1].toLowerCase());
    if (STOP_TAIL_WORDS_FOLDED.has(lastFold) || /^<[A-Z]+_\d+>$/.test(words[words.length - 1])) {
      words.pop();
    } else {
      break;
    }
  }
  return words.join(" ").trim();
}

/**
 * Redacts person names and any remaining DOBs from text BEFORE sending to Gemini API,
 * replacing them with deterministic placeholders (<NAME_1>, <DOB_1>, ...).
 * Covers accented/unaccented, Title Case, ALL CAPS, lowercase after cues/surnames,
 * single-word capitalized names after honorifics, foreign names after guest/customer,
 * and parenthetical nicknames right after a detected name.
 */
function redactTextForLlm(text, aliasState, nonNameTerms = []) {
  if (!text) return "";
  const state = aliasState || createLlmPiiAliasState();
  const extraExcluded = new Set(
    (nonNameTerms || [])
      .map((t) => stripAccents(String(t || "").toLowerCase()).replace(/\s+/g, " ").trim())
      .filter(Boolean)
  );

  let out = String(text);

  // 1. Redact any remaining DD/MM/YYYY or YYYY-MM-DD birth dates
  out = out.replace(RE_DOB, (m) => getOrCreateDobToken(state, normalizeDobIso(m)));
  out = out.replace(RE_DOB_ISO_BIRTH, (m) => getOrCreateDobToken(state, m));

  // 2. Replace already-known names (both original and accent-folded uppercase/lowercase)
  const knownPairs = Array.from(state.tokenToName.entries()).sort((a, b) => b[1].length - a[1].length);
  for (const [token, realName] of knownPairs) {
    if (!realName || realName.length < 2) continue;
    out = out.replace(new RegExp(escapeRegExp(realName), "gi"), token);
    const foldedReal = stripAccents(realName);
    if (foldedReal.toLowerCase() !== realName.toLowerCase() && foldedReal.length >= 4) {
      out = out.replace(new RegExp(`(?<![A-Za-zÀ-ỹ])${escapeRegExp(foldedReal)}(?![A-Za-zÀ-ỹ])`, "gi"), token);
    }
  }

  const replacements = [];
  const pushCandidate = (rawCand, allowSingleWord = false) => {
    const cleaned = trimNameTailWords(rawCand);
    if (!cleaned) return;
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (allowSingleWord) {
      if (words.length < 1 || words.length > 5) return;
      if (words.length === 1) {
        const wFold = stripAccents(words[0].toLowerCase());
        if (wFold.length < 2 || NON_NAME_SINGLE_WORDS_FOLDED.has(wFold)) return;
      }
    } else if (words.length < 2 || words.length > 5) {
      return;
    }
    if (isExcludedNonPerson(cleaned, extraExcluded)) return;
    replacements.push(cleaned);
  };

  // Word pattern accepting Title Case, ALL CAPS, or lowercase Vietnamese letters
  const wordToken = "[A-Za-zÀ-ỹ]+";
  const capOrAllCapsWord = "(?:\\p{Lu}\\p{Ll}*|\\p{Lu}{2,})";

  // 3A. After explicit booking/customer/account cues -> match Title Case, ALL CAPS, OR lowercase 2–4 word names
  PERSON_CUE_RE.lastIndex = 0;
  let m;
  while ((m = PERSON_CUE_RE.exec(out)) !== null) {
    const tail = out.slice(m.index + m[0].length);
    const nmCap = tail.match(new RegExp(`^(${capOrAllCapsWord}(?:\\s+${capOrAllCapsWord}){1,4})`, "u"));
    if (nmCap) {
      pushCandidate(nmCap[1], false);
      continue;
    }
    // Also match lowercase 2–4 word sequence starting with a VN surname (or after họ tên / khách / tk)
    const nmLow = tail.match(new RegExp(`^(${wordToken}(?:\\s+${wordToken}){1,3})`, "u"));
    if (nmLow) {
      const cand = trimNameTailWords(nmLow[1]);
      const firstWordFold = stripAccents((cand.split(/\s+/)[0] || "").toLowerCase());
      const cueFold = stripAccents(m[0].toLowerCase());
      const strongCue = /(ho\s*ten|ten\s*khach|khach\s*hang|tu\s*tk|tai\s*khoan|guest|customer|tao\s*don|chot\s*don|them\s*khach|dang\s*ky\s*cho|chot\s*giup)/.test(cueFold);
      if (cand.split(/\s+/).length >= 2 && (VN_SURNAME_LOWER_SET.has(firstWordFold) || strongCue)) {
        pushCandidate(cand, false);
      }
    }
  }

  // 3B. After honorifics ("anh Tuấn", "chị Mai Lan", "anh nguyen van binh", "bạn Bạch Minh Quân")
  HONORIFIC_CUE_RE.lastIndex = 0;
  while ((m = HONORIFIC_CUE_RE.exec(out)) !== null) {
    const tail = out.slice(m.index + m[0].length);
    const nmMultiCap = tail.match(new RegExp(`^(${capOrAllCapsWord}(?:\\s+${capOrAllCapsWord}){1,4})`, "u"));
    if (nmMultiCap) {
      pushCandidate(nmMultiCap[1], false);
      continue;
    }
    // Single-word capitalized name right after honorific ("anh Tuấn", "chị Lan")
    const nmSingleCap = tail.match(/^(\p{Lu}\p{Ll}+)(?=$|[\s,.;:?!)\-])/u);
    if (nmSingleCap) {
      pushCandidate(nmSingleCap[1], true);
      continue;
    }
    // Lowercase 2–4 word name starting with VN surname ("anh nguyen van binh")
    const nmLow = tail.match(new RegExp(`^(${wordToken}(?:\\s+${wordToken}){1,3})`, "u"));
    if (nmLow) {
      const cand = trimNameTailWords(nmLow[1]);
      const firstWordFold = stripAccents((cand.split(/\s+/)[0] || "").toLowerCase());
      if (cand.split(/\s+/).length >= 2 && VN_SURNAME_LOWER_SET.has(firstWordFold)) {
        pushCandidate(cand, false);
      }
    }
  }

  // 4. Standalone Vietnamese full names (case-insensitive: Title Case, ALL CAPS, AND lowercase!)
  // Matches 2–4 words starting with a Vietnamese surname, stopping before tail cue words / punctuation / numbers
  const vnSurnameSeqRe = new RegExp(`(?<![A-Za-zÀ-ỹ])(${VN_SURNAMES_PATTERN}(?:\\s+${wordToken}){1,3})(?![A-Za-zÀ-ỹ])`, "giu");
  while ((m = vnSurnameSeqRe.exec(out)) !== null) {
    const cand = trimNameTailWords(m[1]);
    const words = cand.split(/\s+/).filter(Boolean);
    if (words.length < 2) continue;
    // Guard against common non-name lowercase bigrams with short ambiguous surnames (e.g. "hà nội", "bạch mộc", "từ ngày", "mãi mới", "lê la", "hoàn hủy", "do thời tiết")
    const firstFold = stripAccents(words[0].toLowerCase());
    const allLower = words.every((w) => w === w.toLowerCase());
    if (allLower && ["do", "ho", "ta", "to", "cao", "mai", "lam", "chu", "ha", "bach", "lo", "le", "ly", "la", "vu", "vo", "au", "ton"].includes(firstFold) && words.length < 3) {
      continue;
    }
    if (allLower && words.some((w) => NON_NAME_SINGLE_WORDS_FOLDED.has(stripAccents(w.toLowerCase())))) {
      continue;
    }
    pushCandidate(cand, false);
  }

  // 5. Foreign / Title-Case 2-word names (e.g. "John Smith", "Sarah Connor", "Sùng A Chơ")
  //    Strictly require Title Case (first letter uppercase, at least one lowercase letter per word)
  //    so Vietnamese ALL-CAPS operational headings like "CẢNH BÁO VẬN HÀNH" are NEVER mistaken for person names.
  //    (ALL-CAPS person names are already handled by Step 3A after cues and Step 4 via VN surnames.)
  const titleCaseWord = "\\p{Lu}\\p{Ll}+";
  const generalCapPairRe = new RegExp(`(?<![A-Za-zÀ-ỹ])(${titleCaseWord}(?:\\s+${titleCaseWord}){1,3})(?![A-Za-zÀ-ỹ])`, "gu");
  while ((m = generalCapPairRe.exec(out)) !== null) {
    const cand = trimNameTailWords(m[1]);
    if (cand.split(/\s+/).length >= 2 && !isExcludedNonPerson(cand, extraExcluded)) {
      pushCandidate(cand, false);
    }
  }

  // Apply replacements longest-first (also scrub accent-folded twin of every detected name, e.g. "Võ Thành Đạt" -> also scrubs "VO THANH DAT")
  const uniqueNames = Array.from(new Set(replacements)).sort((a, b) => b.length - a.length);
  for (const cand of uniqueNames) {
    const token = getOrCreateNameToken(state, cand);
    out = out.replace(new RegExp(`(?<![A-Za-zÀ-ỹ])${escapeRegExp(cand)}(?![A-Za-zÀ-ỹ])`, "gi"), token);
    const foldedCand = stripAccents(cand);
    if (foldedCand.toLowerCase() !== cand.toLowerCase() && foldedCand.length >= 4) {
      out = out.replace(new RegExp(`(?<![A-Za-zÀ-ỹ])${escapeRegExp(foldedCand)}(?![A-Za-zÀ-ỹ])`, "gi"), token);
    }
  }

  // 6. Redact parenthetical nickname right after a redacted name token, e.g. "<NAME_1> (Lan béo)"
  out = out.replace(/(<NAME_\d+>)\s*\(([^)]{1,30})\)/g, "$1 ([NICKNAME_ĐÃ_CHE])");

  // 7. Redact personalized medal engraving text (often contains customer's name without accents)
  out = out.replace(
    /((?:khắc\s*(?:huy\s*chương|hc|tên)|khac\s*(?:huy\s*chuong|hc|ten)|huy\s*chương\s*khắc)\s*[:\-]?\s*)([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9\s._-]{1,28}?)(?=[,\n;.]|\s+(?:đã|da|ck|chuyển|chuyen|email|sdt|sđt|cọc|coc|bill|đi|di|nhé|nhe|ghi\s*chú)|$)/giu,
    (full, prefix, val) => {
      if (/^kh[oô]ng\s*l[aấ]y$/i.test(String(val || "").trim())) return full;
      return `${prefix}[TÊN_KHẮC_ĐÃ_CHE]`;
    }
  );

  return out;
}

const CUSTOMER_LOCAL_INTENT_RE =
  /\b(them khach|nhap khach|nhap thong tin khach|nhap tt khach|chot don|chot giup|tao don|len don|dang ky cho|dat cho cho|book tour cho|add\s+(?:\d+\s+)?(?:guest|khach|customer|pax|booking)|mo form|hien form|show form|xin form|bang nhap|hien bang|danh sach khach|manifest|khac huy chuong|thong tin khach|khach hang|khach cua|da ck coc|tu tk|tai khoan ck|tin nhan khach)\b/;

/**
 * Conservative fail-closed privacy router:
 * Decides whether a user request MUST stay 100% local on Node.js (NEVER sent to Gemini).
 * Triggers when:
 *  1. Message has any detected PII (email, CCCD, phone, DOB), OR
 *  2. Intent is customer-related (adding/booking/looking up customers, manifest, HITL form), OR
 *  3. Any person name is detected by redactTextForLlm, OR
 *  4. Uncertain name signal exists (person honorific + unknown word, Vietnamese surname + 2 words,
 *     or parenthetical nickname/account name) -> fail closed to local processing!
 */
function assessLocalPrivacyRouting({ rawMessage, sanitizedMsg, hasPii = false, intentBucket = "", nonNameTerms = [] }) {
  if (hasPii) {
    return { forceLocal: true, reason: "pii_detected" };
  }
  if (intentBucket === "write_hitl") {
    return { forceLocal: true, reason: "customer_booking_flow" };
  }
  const msgFold = stripAccents(String(rawMessage || "").toLowerCase()).replace(/\s+/g, " ").trim();
  if (CUSTOMER_LOCAL_INTENT_RE.test(msgFold)) {
    return { forceLocal: true, reason: "customer_related_flow" };
  }

  // Test if redactTextForLlm detects ANY person name or DOB
  const probeState = createLlmPiiAliasState();
  redactTextForLlm(String(sanitizedMsg || rawMessage || ""), probeState, nonNameTerms);
  if (probeState.nameCounter > 0 || probeState.dobCounter > 0) {
    return { forceLocal: true, reason: "person_name_or_dob_detected" };
  }

  // Fail-closed heuristic for UNCERTAIN person name (e.g., honorific followed by an unknown word,
  // or "nhóm X bạn gồm ...").
  // IMPORTANT: Check on the ORIGINAL accented lowercase text so Vietnamese words with different
  // diacritics ("có mệt", "có mất", "chi phí", "chỉ tôi", "bán", "chủ", "bắc") are NEVER confused
  // with honorifics ("cô", "chị", "bạn", "chú", "bác")!
  const extraExcluded = new Set(
    (nonNameTerms || [])
      .map((t) => stripAccents(String(t || "").toLowerCase()).replace(/\s+/g, " ").trim())
      .filter(Boolean)
  );
  if (/\b(?:gom|bao gom)\s+[a-z\s,]{3,}/.test(msgFold) && /\b(?:ban|nguoi|khach|nhom)\b/.test(msgFold)) {
    return { forceLocal: true, reason: "uncertain_person_list" };
  }

  const NON_PERSON_AFTER_UNACCENTED_CO = new Set([
    "met", "mat", "mua", "nang", "lanh", "can", "phai", "nen", "duoc", "dc", "xe", "cho",
    "tour", "khong", "ko", "k", "the", "bi", "bao", "gio", "dep", "tot", "on", "kho", "de",
    "nhieu", "it", "may", "phi", "tien", "coc", "han", "lich", "suat", "giam", "tang",
  ]);
  const NON_PERSON_AFTER_CHI = new Set([
    "phi", "tiet", "nhanh", "tra", "tieu", "dinh", "so", "thi", "duong", "dan", "can", "con", "co", "la",
  ]);

  const rawLower = String(rawMessage || "").toLowerCase();
  const accentedHonorificRe =
    /(?:^|[\s,.;:(\-])(anh|chị|chi|bạn|ban|chú|chu|cô|co|bác|bac)\s+([a-zà-ỹ]{2,15})(?=$|[\s,.;:?!)\-])/giu;
  let hm;
  while ((hm = accentedHonorificRe.exec(rawLower)) !== null) {
    const honRaw = hm[1].toLowerCase();
    const nextRaw = hm[2].toLowerCase();
    const nextFold = stripAccents(nextRaw);

    // Exclude non-honorific Vietnamese compounds on unaccented tokens ("chi phí", "chi tiết", "co met", "co mat")
    if (honRaw === "chi" && NON_PERSON_AFTER_CHI.has(nextFold)) continue;
    if (honRaw === "co" && NON_PERSON_AFTER_UNACCENTED_CO.has(nextFold)) continue;
    if (honRaw === "ban" && ["hang", "tour", "ve", "le", "si", "do", "gia", "goc", "nhap", "tin", "than"].includes(nextFold)) continue;
    if (honRaw === "chu" && ["nhat", "dong", "yeu", "de", "y", "nhiem", "tri"].includes(nextFold)) continue;
    if (honRaw === "bac" && ["yen", "bo", "ninh", "giang", "kan", "ha"].includes(nextFold)) continue;

    if (!NON_NAME_SINGLE_WORDS_FOLDED.has(nextFold) && !extraExcluded.has(nextFold) && !NON_PERSON_TERMS_FOLDED.has(nextFold)) {
      return { forceLocal: true, reason: "uncertain_person_after_honorific" };
    }
  }

  return { forceLocal: false, reason: null };
}

const TOOLS_WITHOUT_PERSON_FREE_TEXT = new Set([
  "get_weather_forecast",
  "plan_route",
  "get_available_tours",
  "check_car_slots",
  "calculate_tour_quote",
  "search_knowledge_base",
]);

/**
 * Recursively scrubs tool result objects BEFORE sending as `functionResponse` to Gemini:
 * - Replaces all person names (`full_name`, `customer_name`, `guide_name`, ...) with `<NAME_k>`
 * - Replaces all `dob` / birth date fields with `<DOB_k>`
 * - Strips `display_fields` from `extract_booking_fields` (which only belong in local UI HITL card)
 * - Masks `phone`, `email`, `citizen_id`, and personalized `medal_engraving`
 * - Skips free-text name regex on operational/weather/route/KB tools so system headings
 *   like "CẢNH BÁO VẬN HÀNH" are NEVER replaced with `<NAME_1>`.
 */
function redactToolResultForLlm(toolName, rawObj, aliasState, nonNameTerms = []) {
  const state = aliasState || createLlmPiiAliasState();
  const skipFreeTextNameRegex = TOOLS_WITHOUT_PERSON_FREE_TEXT.has(toolName);

  const scrubVal = (val, keyName = "") => {
    if (val === null || val === undefined) return val;
    const kl = String(keyName || "").toLowerCase();

    if (kl === "full_name" || kl === "customer_name" || kl === "guide_name" || kl === "creator_name" || kl === "recipient_name") {
      return val ? getOrCreateNameToken(state, String(val)) : val;
    }
    if (kl === "dob" || kl === "date_of_birth" || kl === "ngay_sinh") {
      return val ? getOrCreateDobToken(state, String(val)) : val;
    }
    if (kl === "phone") {
      return val ? "[PHONE_ĐÃ_CHE]" : "";
    }
    if (kl === "email") {
      return val ? "[EMAIL_ĐÃ_CHE]" : "";
    }
    if (kl === "citizen_id" || kl === "raw_cccd" || kl === "citizen_id_display") {
      const s = String(val);
      if (/^<CCCD_\d+>$/.test(s)) return s;
      return s ? maskCitizenIdForAI(s) : "";
    }
    if (kl === "medal_engraving") {
      const s = String(val || "").trim();
      if (!s || /^kh[oô]ng\s*l[aấ]y$/i.test(s)) return s;
      return "[TÊN_KHẮC_ĐÃ_CHE]";
    }
    if (kl.includes("token") || kl.includes("api_key") || kl.includes("password") || kl === "chat_id") {
      return "[REDACTED]";
    }

    if (typeof val === "string") {
      let s = scrubOutputPii(val);
      s = s.replace(RE_EMAIL, "[EMAIL_ĐÃ_CHE]");
      s = s.replace(RE_PHONE, "[PHONE_ĐÃ_CHE]");
      if (!skipFreeTextNameRegex) {
        s = redactTextForLlm(s, state, nonNameTerms);
      }
      return s;
    }
    if (Array.isArray(val)) {
      return val.map((item) => scrubVal(item, ""));
    }
    if (typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (toolName === "extract_booking_fields" && k === "display_fields") continue;
        out[k] = scrubVal(v, k);
      }
      return out;
    }
    return val;
  };

  return scrubVal(rawObj, "");
}

module.exports = {
  maskCitizenIdForAI,
  maskPhoneForAI,
  normalizePhone,
  normalizeDobIso,
  hashCitizenId,
  isSameCitizenIdHash,
  PIIVault,
  redactPii,
  isDirectInjectionOrPiiRequest,
  stripIndirectInjection,
  wrapUntrustedData,
  scrubOutputPii,
  createLlmPiiAliasState,
  getOrCreateNameToken,
  getOrCreateDobToken,
  redactTextForLlm,
  redactToolResultForLlm,
  assessLocalPrivacyRouting,
};
