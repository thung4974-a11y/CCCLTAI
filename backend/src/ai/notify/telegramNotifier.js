"use strict";

/**
 * A5: Telegram Team Notification Service (pure Node 18 built-in `https`).
 *
 * Security guarantees:
 * - Token & chat_id read ONLY from environment variables — NEVER logged, NEVER returned to client.
 * - Recipient strictly chosen from preconfigured allowlist aliases (rejects arbitrary chat IDs from prompts).
 * - Content always scrubbed by PII Guard before preview and before sending.
 * - Length capped (<= config.notifyMaxLength, max 4096 per Telegram Bot API).
 * - HTML-escaped (`&`, `<`, `>`) for `parse_mode: "HTML"`.
 * - Sliding-window per-user and global rate limits.
 * - Modes: `off` | `dry_run` (default) | `live`.
 */

const https = require("https");
const { URL } = require("url");
const config = require("../config");
const { maskCitizenIdForAI, maskPhoneForAI, scrubOutputPii } = require("../agent/piiGuard");

const RECIPIENT_LABELS = Object.freeze({
  ops_group: "Nhóm Vận Hành TourOS",
  sale_team: "Nhóm Kinh Doanh (Sale)",
  hdv_team: "Nhóm Hướng Dẫn Viên (HDV)",
  management: "Ban Điều Hành",
});

const ALLOWED_RECIPIENT_ALIASES = Object.freeze(Object.keys(RECIPIENT_LABELS));

function isAllowedRecipientAlias(alias) {
  return typeof alias === "string" && Object.prototype.hasOwnProperty.call(RECIPIENT_LABELS, alias.trim());
}

function escapeTelegramHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function redactTextForNotification(text) {
  let out = scrubOutputPii(String(text || ""));
  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL_ĐÃ_CHE]");
  out = out.replace(/(?<!\d)(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8}(?!\d)/g, (m) => maskPhoneForAI(m));
  out = out.replace(/(?<!\d)(?:\d[\s.-]?){12}(?!\d)/g, (m) => {
    const d = m.replace(/\D/g, "");
    return d.length === 12 ? maskCitizenIdForAI(d) : m;
  });
  return out;
}

function sanitizeSecrets(str, token = "", chatId = "") {
  let out = String(str || "");
  if (token) out = out.split(token).join("[REDACTED_TOKEN]");
  if (chatId) out = out.split(String(chatId)).join("[REDACTED_CHAT]");
  out = out.replace(/\b\d{7,12}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_TOKEN]");
  return out;
}

class TelegramNotifier {
  constructor(store) {
    this.store = store;
    this._userHits = new Map();
    this._globalHits = [];
  }

  resetRateLimits() {
    this._userHits.clear();
    this._globalHits = [];
  }

  _checkRateLimit(userId) {
    const now = Date.now();
    const winMs = 60 * 1000;
    const uKey = String(userId || "anon");

    this._globalHits = this._globalHits.filter((t) => now - t < winMs);
    if (this._globalHits.length >= config.notifyGlobalRpm) {
      throw new Error(`RATE_LIMITED: Hệ thống vượt giới hạn gửi thông báo (${config.notifyGlobalRpm} tin/phút toàn cục).`);
    }

    const uList = (this._userHits.get(uKey) || []).filter((t) => now - t < winMs);
    if (uList.length >= config.notifyUserRpm) {
      throw new Error(`RATE_LIMITED: Bạn vượt giới hạn gửi thông báo (${config.notifyUserRpm} tin/phút).`);
    }

    this._globalHits.push(now);
    uList.push(now);
    this._userHits.set(uKey, uList);
  }

  preparePreview({ recipientAlias, title = "", message = "" }) {
    const alias = String(recipientAlias || "").trim();
    if (!isAllowedRecipientAlias(alias)) {
      throw new Error(
        `VALIDATION_ERROR: Người nhận '${alias}' không nằm trong danh sách cấu hình sẵn (${ALLOWED_RECIPIENT_ALIASES.join(", ")}). Không chấp nhận chat_id tùy ý.`
      );
    }
    const cleanTitle = redactTextForNotification(String(title || "Thông báo TourOS").trim()).slice(0, 120);
    const cleanMsg = redactTextForNotification(String(message || "").trim());
    if (!cleanMsg || cleanMsg.length < 3) {
      throw new Error("VALIDATION_ERROR: Nội dung thông báo phải có ít nhất 3 ký tự.");
    }
    const maxLen = Math.min(4096, config.notifyMaxLength || 1000);
    const combined = cleanTitle ? `[${cleanTitle}]\n${cleanMsg}` : cleanMsg;
    const capped = combined.length > maxLen ? `${combined.slice(0, maxLen - 3)}...` : combined;
    const htmlBody = cleanTitle
      ? `<b>${escapeTelegramHtml(cleanTitle)}</b>\n${escapeTelegramHtml(capped.replace(`[${cleanTitle}]\n`, ""))}`
      : escapeTelegramHtml(capped);

    return {
      recipient_alias: alias,
      recipient_label: RECIPIENT_LABELS[alias],
      title: cleanTitle,
      message_masked: redactTextForNotification(cleanMsg).slice(0, maxLen),
      preview_masked: capped,
      html_body: htmlBody.slice(0, 4096),
      notify_mode: config.getNotifyMode(),
    };
  }

  _postTelegramSendMessage(token, chatId, htmlText) {
    const targetUrl = `${config.telegramApiBaseUrl}/bot${token}/sendMessage`;
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      return Promise.resolve({ ok: false, statusCode: 0, error: "invalid_telegram_url" });
    }
    const payload = JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });

    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (!settled) { settled = true; resolve(v); }
      };
      const req = https.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          },
          timeout: config.telegramTimeoutMs || 8000,
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const status = res.statusCode || 0;
            const raw = Buffer.concat(chunks).toString("utf8");
            if (status >= 200 && status < 300) {
              return done({ ok: true, statusCode: status });
            }
            let safeMsg = `HTTP ${status}`;
            try {
              const obj = JSON.parse(raw);
              if (obj && obj.description) safeMsg = sanitizeSecrets(obj.description, token, chatId);
            } catch (_) {}
            return done({ ok: false, statusCode: status, error: safeMsg });
          });
        }
      );
      req.on("timeout", () => {
        req.destroy();
        done({ ok: false, statusCode: 0, error: "timeout" });
      });
      req.on("error", (err) => {
        done({ ok: false, statusCode: 0, error: sanitizeSecrets(err.code || err.message || "network_error", token, chatId) });
      });
      req.write(payload);
      req.end();
    });
  }

  async sendNotification({ draftId = null, recipientAlias, title = "", message = "", ctx = {} }) {
    const mode = config.getNotifyMode();
    const prep = this.preparePreview({ recipientAlias, title, message });

    if (mode === "off") {
      await this.store.saveNotificationLog({
        draft_id: draftId,
        channel: "telegram",
        recipient_alias: prep.recipient_alias,
        mode: "off",
        status: "blocked_off",
        preview_masked: prep.preview_masked,
        creator_id: ctx.user_id || null,
        creator_role: ctx.role || null,
        error_message: "NOTIFY_MODE=off",
      });
      throw new Error("NOTIFY_DISABLED: Chức năng gửi thông báo Telegram đang tắt (NOTIFY_MODE=off).");
    }

    this._checkRateLimit(ctx.user_id);

    if (mode === "dry_run") {
      const log = await this.store.saveNotificationLog({
        draft_id: draftId,
        channel: "telegram",
        recipient_alias: prep.recipient_alias,
        mode: "dry_run",
        status: "simulated",
        preview_masked: prep.preview_masked,
        creator_id: ctx.user_id || null,
        creator_role: ctx.role || null,
        error_message: null,
      });
      return {
        success: true,
        draft_id: draftId,
        notification_id: log.id,
        channel: "telegram",
        mode: "dry_run",
        status: "simulated",
        status_label: "đã mô phỏng (dry_run)",
        recipient_alias: prep.recipient_alias,
        recipient_label: prep.recipient_label,
        preview_masked: prep.preview_masked,
        idempotent_replay: false,
      };
    }

    // LIVE mode
    const token = config.getTelegramBotToken();
    const recipients = config.getTelegramRecipients();
    const chatId = recipients[prep.recipient_alias] || "";
    if (!token || !chatId) {
      await this.store.saveNotificationLog({
        draft_id: draftId,
        channel: "telegram",
        recipient_alias: prep.recipient_alias,
        mode: "live",
        status: "config_missing",
        preview_masked: prep.preview_masked,
        creator_id: ctx.user_id || null,
        creator_role: ctx.role || null,
        error_message: "Thiếu cấu hình bot hoặc nhóm nhận trên máy chủ.",
      });
      throw new Error("VALIDATION_ERROR: Chế độ NOTIFY_MODE=live thiếu cấu hình bot hoặc nhóm nhận trên máy chủ.");
    }

    const res = await this._postTelegramSendMessage(token, chatId, prep.html_body);
    if (!res.ok) {
      const safeErr = sanitizeSecrets(res.error || "send_failed", token, chatId);
      await this.store.saveNotificationLog({
        draft_id: draftId,
        channel: "telegram",
        recipient_alias: prep.recipient_alias,
        mode: "live",
        status: `failed_${res.statusCode || "net"}`,
        preview_masked: prep.preview_masked,
        creator_id: ctx.user_id || null,
        creator_role: ctx.role || null,
        error_message: safeErr,
      });
      return {
        success: false,
        draft_id: draftId,
        channel: "telegram",
        mode: "live",
        status: "failed",
        status_code: res.statusCode || 0,
        status_label: `gửi thất bại (${safeErr})`,
        recipient_alias: prep.recipient_alias,
        recipient_label: prep.recipient_label,
        preview_masked: prep.preview_masked,
        error_message: safeErr,
        idempotent_replay: false,
      };
    }

    const log = await this.store.saveNotificationLog({
      draft_id: draftId,
      channel: "telegram",
      recipient_alias: prep.recipient_alias,
      mode: "live",
      status: "sent",
      preview_masked: prep.preview_masked,
      creator_id: ctx.user_id || null,
      creator_role: ctx.role || null,
      error_message: null,
    });
    return {
      success: true,
      draft_id: draftId,
      notification_id: log.id,
      channel: "telegram",
      mode: "live",
      status: "sent",
      status_label: "đã gửi Telegram",
      recipient_alias: prep.recipient_alias,
      recipient_label: prep.recipient_label,
      preview_masked: prep.preview_masked,
      idempotent_replay: false,
    };
  }
}

module.exports = {
  TelegramNotifier,
  RECIPIENT_LABELS,
  ALLOWED_RECIPIENT_ALIASES,
  isAllowedRecipientAlias,
  escapeTelegramHtml,
  redactTextForNotification,
};
