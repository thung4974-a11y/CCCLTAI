"use strict";

/** Sliding-window RPM & Daily Token Cap limiter for Public Widget (Node 18+). */

class PublicRateLimiter {
  constructor(rpm = 20, dailyTokenCap = 50000) {
    this.rpm = rpm;
    this.dailyTokenCap = dailyTokenCap;
    this._hits = new Map();
    this._dailyTokens = new Map();
  }

  _todayKey() {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }

  checkAllowed(clientIp) {
    const ip = clientIp || "unknown";
    const now = Date.now();
    const list = (this._hits.get(ip) || []).filter((t) => now - t <= 60000);
    if (list.length >= this.rpm) {
      this._hits.set(ip, list);
      return { allowed: false, message: `Bạn đã gửi quá ${this.rpm} yêu cầu/phút. Vui lòng thử lại sau giây lát.` };
    }
    const today = this._todayKey();
    const tokState = this._dailyTokens.get(ip) || { date: today, tokens: 0 };
    const used = tokState.date === today ? tokState.tokens : 0;
    if (used >= this.dailyTokenCap) {
      return { allowed: false, message: "Đã vượt hạn mức token miễn phí trong ngày cho Public Widget." };
    }
    list.push(now);
    this._hits.set(ip, list);
    return { allowed: true, message: "ok" };
  }

  recordTokens(clientIp, tokens) {
    const ip = clientIp || "unknown";
    const today = this._todayKey();
    const tokState = this._dailyTokens.get(ip) || { date: today, tokens: 0 };
    const base = tokState.date === today ? tokState.tokens : 0;
    this._dailyTokens.set(ip, { date: today, tokens: base + Math.max(0, Number(tokens || 0)) });
  }
}

module.exports = { PublicRateLimiter };
