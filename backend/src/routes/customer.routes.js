const express = require('express');
const router = express.Router();
const customerCtrl = require('../controllers/customer.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requirePermission, enforceCustomerScope } = require('../middleware/rbac.middleware');

router.get(
  '/',
  authenticateToken,
  requirePermission('customer:read'),
  customerCtrl.list
);

router.get(
  '/:id',
  authenticateToken,
  requirePermission('customer:read'),
  enforceCustomerScope,
  customerCtrl.get
);

router.get(
  '/:id/reveal-pii',
  authenticateToken,
  requirePermission('customer:view_pii'),
  enforceCustomerScope,
  customerCtrl.revealPII
);

router.post(
  '/',
  authenticateToken,
  requirePermission('customer:create'),
  customerCtrl.create
);

router.put(
  '/:id',
  authenticateToken,
  requirePermission('customer:update'),
  enforceCustomerScope,
  customerCtrl.update
);

router.delete(
  '/:id',
  authenticateToken,
  requirePermission('customer:delete'),
  enforceCustomerScope,
  customerCtrl.remove
);

module.exports = router;
