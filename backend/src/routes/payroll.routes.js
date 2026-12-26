const express = require('express');
const router = express.Router();
const payrollCtrl = require('../controllers/payroll.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requirePermission, requireRole } = require('../middleware/rbac.middleware');
const { ROLES } = require('../config/rbac');

router.get(
  '/me',
  authenticateToken,
  requirePermission('salary:read'),
  payrollCtrl.getMySalary
);

router.get(
  '/receivables/:userId',
  authenticateToken,
  requireRole(ROLES.FOUNDER),
  payrollCtrl.getUserReceivableOrders
);

router.get(
  '/',
  authenticateToken,
  requirePermission('salary:read'),
  payrollCtrl.list
);

router.put(
  '/records/:id/approve',
  authenticateToken,
  requirePermission('salary:approve'),
  payrollCtrl.approveRecord
);

router.put(
  '/approve-all',
  authenticateToken,
  requirePermission('salary:approve'),
  payrollCtrl.approveAll
);

module.exports = router;
