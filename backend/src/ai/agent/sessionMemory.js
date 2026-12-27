"use strict";

/**
 * Per-user, PII-free short-term conversation memory for TourOS AI.
 * - Partitioned strictly by (role, user_id, team_id, session_id) so users never share context.
 * - Stores ONLY allowlisted non-PII domain slots (canonical route IDs, intent enum, pickup point,
 *   date hint, transport mode). Never stores raw messages, names, phones, emails, CCCD, or DOB.
 * - Bounded size (LRU eviction) + automatic TTL expiration.
 */

const ALLOWED_INTENTS = new Set([
  "price",
  "car_slots",
  "weather",
  "route",
  "itinerary",
  "difficulty",
  "review",
  "booking",
  "policy",
  "tours",
]);

const ALLOWED_ORIGINS = new Set([
  "Big C Thăng Long",
  "Nhà hát Lớn",
  "Mỹ Đình",
  "Đại học Quốc gia",
]);

class SessionMemory {
  constructor({ ttlMs = 20 * 60 * 1000, maxSessions = 500 } = {}) {
    this.ttlMs = ttlMs;
    this.maxSessions = maxSessions;
    this._store = new Map();
  }

  _key(ctx, sessionId) {
    const role = String(ctx?.role || "guest").trim().toLowerCase();
    const uid = ctx?.user_id !== null && ctx?.user_id !== undefined ? String(ctx.user_id) : "anon";
    const tid = ctx?.team_id !== null && ctx?.team_id !== undefined ? String(ctx.team_id) : "none";
    const sid = String(sessionId || "default").trim().slice(0, 80);
    return `${role}:${uid}:${tid}:${sid}`;
  }

  _prune() {
    const now = Date.now();
    for (const [k, v] of this._store.entries()) {
      if (v.expires_at <= now) this._store.delete(k);
    }
    while (this._store.size > this.maxSessions) {
      const oldestKey = this._store.keys().next().value;
      if (oldestKey !== undefined) this._store.delete(oldestKey);
      else break;
    }
  }

  get(ctx, sessionId) {
    this._prune();
    const key = this._key(ctx, sessionId);
    const entry = this._store.get(key);
    if (!entry) return null;
    if (entry.expires_at <= Date.now()) {
      this._store.delete(key);
      return null;
    }
    return {
      routes: [...entry.routes],
      intent: entry.intent,
      origin: entry.origin,
      date_hint: entry.date_hint,
      transport: entry.transport,
      updated_at: entry.updated_at,
    };
  }

  update(ctx, sessionId, patch = {}) {
    this._prune();
    const key = this._key(ctx, sessionId);
    const prev = this.get(ctx, sessionId) || {
      routes: [],
      intent: null,
      origin: null,
      date_hint: null,
      transport: null,
    };

    const nextRoutes = Array.isArray(patch.routes)
      ? patch.routes.filter((r) => typeof r === "string" && /^[a-z0-9_]{2,30}$/.test(r)).slice(0, 5)
      : prev.routes;

    const nextIntent =
      patch.intent && ALLOWED_INTENTS.has(patch.intent)
        ? patch.intent
        : patch.intent === null
        ? null
        : prev.intent;

    const nextOrigin =
      patch.origin && ALLOWED_ORIGINS.has(patch.origin)
        ? patch.origin
        : prev.origin;

    // Only allow short non-PII date hints (no long text, no phone/email/CCCD digits)
    let nextDateHint = prev.date_hint;
    if (typeof patch.date_hint === "string") {
      const cleanDate = patch.date_hint.trim().slice(0, 32);
      if (cleanDate && !/\d{6,}/.test(cleanDate) && !cleanDate.includes("@")) {
        nextDateHint = cleanDate;
      }
    } else if (patch.date_hint === null) {
      nextDateHint = null;
    }

    const nextTransport =
      patch.transport === "combo" || patch.transport === "self"
        ? patch.transport
        : prev.transport;

    const now = Date.now();
    // Refresh LRU order
    this._store.delete(key);
    this._store.set(key, {
      routes: nextRoutes,
      intent: nextIntent,
      origin: nextOrigin,
      date_hint: nextDateHint,
      transport: nextTransport,
      updated_at: now,
      expires_at: now + this.ttlMs,
    });
  }

  clear(ctx, sessionId) {
    this._store.delete(this._key(ctx, sessionId));
  }

  clearAll() {
    this._store.clear();
  }
}

module.exports = {
  SessionMemory,
  ALLOWED_INTENTS,
};
