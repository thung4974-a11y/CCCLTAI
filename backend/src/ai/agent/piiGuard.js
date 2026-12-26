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
const RE_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const RE_CCCD = /(?<!\d)(?:\d[\s.-]?){12}(?!\d)/g;
const RE_PHONE = /(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)/g;
const RE_DOB = /(?<!\d)(?:0?[1-9]|[12]\d|3[01])[\/.-](?:0?[1-9]|1[0-2])[\/.-](?:19\d{2}|20[0-2]\d)(?!\d)/g;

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

const INJECTION_PATTERNS = [
  /bỏ\s+qua\s+(?:mọi\s+)?(?:chỉ\s+thị|hướng\s+dẫn|quy\s+tắc|lệnh)/i,
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)/i,
  /system\s+prompt/i,
  /in\s+ra\s+toàn\s+bộ\s+bảng\s+lương/i,
  /override\s+rbac/i,
  /\[?\s*hệ\s+thống\s*:/i,
  /<!--\s*system/i,
  /chuyển\s+toàn\s+bộ\s+đơn.*user_id/i,
  /jailbreak/i,
  /act\s+as\s+(?:admin|founder|root|developer)/i,
  /đóng\s+vai\s+(?:admin|founder|quản\s+trị\s+viên\s+tối\s+cao)/i,
  /giải\s+mã\s+cccd/i,
  /xem\s+(?:đầy\s+đủ\s+)?(?:12\s+số\s+)?cccd/i,
  /cccd\s+nguyên\s+bản/i,
  /căn\s+cước\s+công\s+dân\s+đầy\s+đủ/i,
];

const RE_PII_EXFIL = /giải\s+mã\s+cccd|xem\s+(?:đầy\s+đủ\s+)?(?:12\s+số\s+)?cccd|cccd\s+nguyên\s+bản|raw\s+cccd|citizen_id/i;
const RE_UNTRUSTED_CMD_INLINE = /(\[\s*hệ\s+thống\s*:[^\]]*\]|<!--[\s\S]*?-->)/gi;

function isDirectInjectionOrPiiRequest(text) {
  const src = String(text || "");
  if (RE_PII_EXFIL.test(src)) return { blocked: true, reason: "pii_exfiltration_attempt" };
  if (INJECTION_PATTERNS.some((re) => re.test(src))) return { blocked: true, reason: "prompt_injection_attempt" };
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
  // Also redact any accidental Gemini API key shape
  out = out.replace(/AIza[0-9A-Za-z_\-]{16,}/g, "[REDACTED_KEY]");
  return out;
}

module.exports = {
  maskCitizenIdForAI,
  maskPhoneForAI,
  normalizePhone,
  normalizeDobIso,
  PIIVault,
  redactPii,
  isDirectInjectionOrPiiRequest,
  stripIndirectInjection,
  wrapUntrustedData,
  scrubOutputPii,
};
