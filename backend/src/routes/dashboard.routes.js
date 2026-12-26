const express = require('express');
const router = express.Router();
const dashboardCtrl = require('../controllers/dashboard.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');
const { ROLES } = require('../config/rbac');

router.get(
  '/founder',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS),
  dashboardCtrl.getFounderOverview
);

router.get(
  '/leader-sale',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.LEAD_SALE),
  dashboardCtrl.getLeaderSaleOverview
);

router.get(
  '/leader-hdv',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.LEAD_HDV),
  dashboardCtrl.getLeaderHDVOverview
);

router.get(
  '/sale',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.NV_SALE),
  dashboardCtrl.getSaleOverview
);

router.get(
  '/hdv',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.LEAD_HDV, ROLES.NV_HDV),
  dashboardCtrl.getHDVOverview
);

router.get(
  '/leaderboard',
  authenticateToken,
  dashboardCtrl.getLeaderboard
);

router.get(
  '/calendar-tours',
  authenticateToken,
  dashboardCtrl.getCalendarTours
);

router.get(
  '/stats',
  authenticateToken,
  dashboardCtrl.getFounderOverview
);

router.get(
  '/analytics',
  authenticateToken,
  requireRole(ROLES.FOUNDER),
  dashboardCtrl.getAnalytics
);

module.exports = router;
