"use strict";

const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const config = require("./config");
const aiController = require("./ai.controller");
const { authenticateToken } = require("../middleware/auth.middleware");
const { requireRole } = require("../middleware/rbac.middleware");
const { ROLES } = require("../config/rbac");

// Rate limiter for isolated demo endpoints (/demo-users, /demo/*)
const demoAiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: config.demoAiRpm,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: "DEMO_RATE_LIMITED",
    message: "Quá nhiều yêu cầu vào chế độ Demo AI. Vui lòng thử lại sau 1 phút.",
  },
});

// Health probe (embedded Node AI status)
router.get("/health", aiController.health);

// Public read-only widget (no JWT; forced guest/PUBLIC scope; NO write/customer tools)
router.post("/public/chat", aiController.publicChat);

// Interactive AI Demo Console endpoints (isolated anonymized dataset; rate-limited; disable via AI_DEMO_MODE=false)
router.get("/demo-users", demoAiLimiter, aiController.demoUsers);
router.post("/demo/chat", demoAiLimiter, aiController.demoChat);
router.post("/demo/drafts/:draftId/confirm", demoAiLimiter, aiController.demoConfirmDraft);
router.post("/demo/drafts/:draftId/cancel", demoAiLimiter, aiController.demoCancelDraft);
router.get("/demo/metrics", demoAiLimiter, aiController.demoMetrics);
router.get("/demo/audit-logs", demoAiLimiter, aiController.demoAuditLogs);
router.get("/demo/notifications", demoAiLimiter, aiController.demoNotifications);

// Authenticated Copilot endpoint
router.post("/chat", authenticateToken, aiController.chat);

// HITL draft confirm / cancel endpoints (booking + Telegram notification; inner tool enforces action-specific RBAC & owner)
router.post(
  "/drafts/:draftId/confirm",
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE),
  aiController.confirmDraft
);
router.post(
  "/drafts/:draftId/cancel",
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS, ROLES.LEAD_SALE, ROLES.LEAD_HDV, ROLES.NV_SALE),
  aiController.cancelDraft
);

// Audit Log (Founder & Operations only — PII scrubbed)
router.get(
  "/audit-logs",
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS),
  aiController.listAuditLogs
);

// Notification History (read-only, PII masked, no secrets)
router.get(
  "/notifications",
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS, ROLES.LEAD_SALE, ROLES.LEAD_HDV),
  aiController.listNotifications
);

// Metrics summary (Founder only)
router.get(
  "/metrics/summary",
  authenticateToken,
  requireRole(ROLES.FOUNDER),
  aiController.metricsSummary
);

module.exports = router;
