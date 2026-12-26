const express = require('express');
const router = express.Router();
const employeeCtrl = require('../controllers/employee.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');
const { ROLES } = require('../config/rbac');

router.get('/', authenticateToken, employeeCtrl.list);
router.get('/:id/reveal-pii', authenticateToken, employeeCtrl.revealPII);
router.get('/:id', authenticateToken, employeeCtrl.get);
router.post('/', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.create);
router.put('/:id', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.update);
router.put('/:id/level', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.promote);
router.put('/:id/salary', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.updateSalary);
router.put('/:id/status', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.updateStatus);
router.delete('/:id', authenticateToken, requireRole(ROLES.FOUNDER), employeeCtrl.remove);

module.exports = router;

