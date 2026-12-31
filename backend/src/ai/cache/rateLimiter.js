"use strict";

/** Sliding-window RPM & Daily Token Cap limiter for Public Widget & Staff Copilot (Node 18+). */

class PublicRateLimiter {
  constructor(rpm = 20, dailyTokenCap = 50000, label = "AI Chat") {
    this.rpm = rpm;
    this.dailyTokenCap = dailyTokenCap;
    this.label = label;
    this._hits = new Map();
    this._dailyTokens = new Map();
  }

  _todayKey() {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }

  _secondsUntilMidnightVn() {
    const nowVn = Date.now() + 7 * 3600 * 1000;
    const msInDay = 24 * 3600 * 1000;
    return Math.max(60, Math.ceil((msInDay - (nowVn % msInDay)) / 1000));
  }

  checkAllowed(clientKey) {
    const key = String(clientKey || "unknown");
    const now = Date.now();
    const list = (this._hits.get(key) || []).filter((t) => now - t <= 60000);
    const today = this._todayKey();
    const tokState = this._dailyTokens.get(key) || { date: today, tokens: 0 };
    const used = tokState.date === today ? tokState.tokens : 0;

    if (list.length >= this.rpm) {
      this._hits.set(key, list);
      const oldest = list[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((60000 - (now - oldest)) / 1000));
      return {
        allowed: false,
        limit_type: "rpm",
        retry_after_sec: retryAfterSec,
        remaining_rpm: 0,
        rpm_limit: this.rpm,
        tokens_used_today: used,
        daily_token_cap: this.dailyTokenCap,
        message: `Bạn đã đạt giới hạn ${this.rpm} yêu cầu/phút cho ${this.label}. Hệ thống tạm ngừng nhận câu hỏi — vui lòng thử lại sau ${retryAfterSec} giây.`,
      };
    }

    if (used >= this.dailyTokenCap) {
      const retryAfterSec = this._secondsUntilMidnightVn();
      return {
        allowed: false,
        limit_type: "daily_token_cap",
        retry_after_sec: retryAfterSec,
        remaining_rpm: Math.max(0, this.rpm - list.length),
        rpm_limit: this.rpm,
        tokens_used_today: used,
        daily_token_cap: this.dailyTokenCap,
        message: `Bạn đã đạt giới hạn hạn mức token trong ngày (${this.dailyTokenCap.toLocaleString("vi-VN")} tokens) cho ${this.label}. Hệ thống tạm ngừng đến ngày mai.`,
      };
    }

    list.push(now);
    this._hits.set(key, list);
    return {
      allowed: true,
      limit_type: null,
      retry_after_sec: 0,
      remaining_rpm: Math.max(0, this.rpm - list.length),
      rpm_limit: this.rpm,
      tokens_used_today: used,
      daily_token_cap: this.dailyTokenCap,
      message: "ok",
    };
  }

  recordTokens(clientKey, tokens) {
    const key = String(clientKey || "unknown");
    const today = this._todayKey();
    const tokState = this._dailyTokens.get(key) || { date: today, tokens: 0 };
    const base = tokState.date === today ? tokState.tokens : 0;
    this._dailyTokens.set(key, { date: today, tokens: base + Math.max(0, Number(tokens || 0)) });
  }
}

module.exports = { PublicRateLimiter };
