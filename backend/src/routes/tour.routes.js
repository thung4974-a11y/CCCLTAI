const express = require('express');
const router = express.Router();
const tourCtrl = require('../controllers/tour.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requirePermission, requireRole } = require('../middleware/rbac.middleware');
const { ROLES } = require('../config/rbac');

// Schedule routes (must be placed before /:id generic param routes)
router.put(
  '/schedules/:scheduleId/costs',
  authenticateToken,
  requirePermission('tour:update'),
  tourCtrl.updateScheduleCosts
);

router.put(
  '/schedules/:scheduleId',
  authenticateToken,
  requirePermission('tour:update'),
  tourCtrl.updateSchedule
);

router.delete(
  '/schedules/:scheduleId',
  authenticateToken,
  requirePermission('tour:delete'),
  tourCtrl.deleteSchedule
);

router.post(
  '/:id/schedules',
  authenticateToken,
  requirePermission('tour:create'),
  tourCtrl.createSchedule
);

router.get(
  '/',
  authenticateToken,
  requirePermission('tour:read'),
  tourCtrl.list
);

router.get(
  '/:id',
  authenticateToken,
  requirePermission('tour:read'),
  tourCtrl.get
);

router.post(
  '/',
  authenticateToken,
  requirePermission('tour:create'),
  tourCtrl.create
);

router.put(
  '/:id',
  authenticateToken,
  requirePermission('tour:update'),
  tourCtrl.update
);

router.delete(
  '/:id',
  authenticateToken,
  requirePermission('tour:delete'),
  tourCtrl.remove
);

router.post(
  '/:id/cancel',
  authenticateToken,
  requireRole(ROLES.FOUNDER, ROLES.OPERATIONS),
  tourCtrl.cancelTour
);

module.exports = router;
