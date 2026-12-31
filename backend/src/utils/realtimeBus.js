"use strict";

/**
 * Lightweight in-process Real-time SSE Broadcaster (Zero external deps).
 * Broadcasts entity mutation events (tours, schedules, bookings, employees, costs)
 * so all open browser tabs/users refresh automatically without manual F5.
 */

const clients = new Set();
let seq = 0;

function writeEvent(res, eventName, payload) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    if (typeof res.flush === "function") res.flush();
    return true;
  } catch (_) {
    return false;
  }
}

function addClient(req, res, meta = {}) {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  const client = {
    id: ++seq,
    res,
    userId: meta.userId || null,
    role: meta.role || "guest",
    connectedAt: Date.now(),
  };
  clients.add(client);

  writeEvent(res, "connected", {
    client_id: client.id,
    ts: Date.now(),
  });

  const heartbeat = setInterval(() => {
    const ok = writeEvent(res, "ping", { ts: Date.now() });
    if (!ok) {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, 25000);
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  req.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });

  return client;
}

function emitChange(entity, action = "updated", detail = {}) {
  const payload = {
    entity: String(entity || "all"),
    action: String(action || "updated"),
    ...detail,
    ts: Date.now(),
  };
  for (const client of Array.from(clients)) {
    const ok = writeEvent(client.res, "data_change", payload);
    if (!ok) clients.delete(client);
  }
  return payload;
}

function getClientCount() {
  return clients.size;
}

module.exports = {
  addClient,
  emitChange,
  getClientCount,
};
