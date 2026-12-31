"use strict";

/**
 * Automatic Telegram Notification Helper for Tour Lifecycle Events (Create / Delete).
 * Reuses the hardened TelegramNotifier (allowlist, PII scrubbing, HTML escaping, dry_run/live modes).
 * Strictly fail-safe: Telegram errors never block Tour CRUD operations.
 */

const { TelegramNotifier } = require("../ai/notify/telegramNotifier");
const { AIDataStore } = require("../ai/db/aiDataStore");

const sharedStore = new AIDataStore();
const sharedNotifier = new TelegramNotifier(sharedStore);

function formatVnd(val) {
  const num = Number(val || 0);
  if (!num) return "0đ";
  return `${Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}đ`;
}

function formatVnNow() {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).format(new Date());
  } catch (_) {
    return new Date().toISOString();
  }
}

async function notifyTourEvent({
  action,
  tourCode = "",
  tourName = "",
  location = "",
  basePrice = 0,
  comboPrice = 0,
  softDeleted = false,
  actorName = "Founder",
  actorRole = "founder",
  userId = 1,
  recipientAlias = null,
} = {}) {
  const targetAlias = String(recipientAlias || process.env.TOUR_EVENT_TELEGRAM_RECIPIENT || "ops_group").trim();
  const nowStr = formatVnNow();
  const codeStr = tourCode || "N/A";

  let title = "";
  let message = "";

  if (action === "created") {
    title = `THÊM TOUR MỚI [${codeStr}]`;
    const lines = [
      `Mã Tour: ${codeStr}`,
      `Tên Tour: ${tourName || "(Chưa đặt tên)"}`,
    ];
    if (location) lines.push(`Địa điểm: ${location}`);
    if (basePrice || comboPrice) {
      lines.push(`Giá tự túc: ${formatVnd(basePrice)}${comboPrice ? ` | Combo xe: ${formatVnd(comboPrice)}` : ""}`);
    }
    lines.push(`Thực hiện: ${actorName} (${actorRole}) · ${nowStr} (GMT+7)`);
    message = lines.join("\n");
  } else if (action === "deleted") {
    title = softDeleted ? `LƯU TRỮ / HỦY TOUR [${codeStr}]` : `XÓA TOUR [${codeStr}]`;
    const lines = [
      `Mã Tour: ${codeStr}`,
      `Tên Tour: ${tourName || "(Không rõ tên)"}`,
      `Hình thức: ${
        softDeleted
          ? "Chuyển sang trạng thái lưu trữ/đã hủy (giữ lịch sử đơn đặt chỗ)"
          : "Đã xóa khỏi danh sách tour"
      }`,
      `Thực hiện: ${actorName} (${actorRole}) · ${nowStr} (GMT+7)`,
    ];
    message = lines.join("\n");
  } else {
    return { skipped: true, reason: "unsupported_action" };
  }

  try {
    const res = await sharedNotifier.sendNotification({
      draftId: `tour_${action}_${codeStr}_${Date.now().toString(36)}`,
      recipientAlias: targetAlias,
      title,
      message,
      ctx: { user_id: userId, role: actorRole },
    });
    return {
      sent: Boolean(res.success),
      mode: res.mode,
      status: res.status,
      status_label: res.status_label,
      recipient_alias: res.recipient_alias,
      recipient_label: res.recipient_label,
      preview_masked: res.preview_masked,
    };
  } catch (err) {
    return {
      sent: false,
      status: "skipped_or_error",
      error: err.message || "Không thể gửi thông báo Telegram.",
      preview_masked: `[${title}]\n${message}`,
    };
  }
}

module.exports = { notifyTourEvent };
