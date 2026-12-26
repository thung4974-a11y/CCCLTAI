const express = require('express');
const router = express.Router();
const costCtrl = require('../controllers/cost.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/rbac.middleware');

router.get(
  '/',
  authenticateToken,
  requirePermission('cost:read'),
  costCtrl.list
);

router.post(
  '/',
  authenticateToken,
  requirePermission('cost:create'),
  costCtrl.create
);

router.put(
  '/:id/approve',
  authenticateToken,
  requirePermission('cost:approve'),
  costCtrl.approve
);

router.put(
  '/:id/reject',
  authenticateToken,
  requirePermission('cost:approve'),
  costCtrl.reject
);

router.delete(
  '/:id',
  authenticateToken,
  requirePermission('cost:approve'),
  costCtrl.remove
);

module.exports = router;
