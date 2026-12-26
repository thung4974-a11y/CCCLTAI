const express = require('express');
const router = express.Router();
const teamCtrl = require('../controllers/team.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');
const { ROLES } = require('../config/rbac');

// 1. Stats and Request endpoints (must be before /:id routes)
router.get('/', authenticateToken, teamCtrl.list);
router.get('/stats', authenticateToken, teamCtrl.getDepartmentStats);
router.get('/requests', authenticateToken, teamCtrl.getRequests);
router.put('/requests/:requestId/approve', authenticateToken, requireRole(ROLES.FOUNDER, 'admin', ROLES.OPERATIONS), teamCtrl.approveRequest);
router.put('/requests/:requestId/reject', authenticateToken, requireRole(ROLES.FOUNDER, 'admin', ROLES.OPERATIONS), teamCtrl.rejectRequest);

// 2. Team-specific endpoints
router.get('/:id/members', authenticateToken, teamCtrl.getMembers);
router.post('/', authenticateToken, requireRole(ROLES.FOUNDER, 'admin', ROLES.OPERATIONS), teamCtrl.create);
router.put('/:id', authenticateToken, requireRole(ROLES.FOUNDER, 'admin', ROLES.OPERATIONS), teamCtrl.update);
router.delete('/:id', authenticateToken, requireRole(ROLES.FOUNDER, 'admin', ROLES.OPERATIONS), teamCtrl.remove);
router.post('/:id/members', authenticateToken, requireRole(ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, 'admin', 'lead_media', ROLES.OPERATIONS), teamCtrl.addMember);
router.delete('/:id/members/:userId', authenticateToken, requireRole(ROLES.FOUNDER, ROLES.LEAD_SALE, ROLES.LEAD_HDV, 'admin', 'lead_media', ROLES.OPERATIONS), teamCtrl.removeMember);

module.exports = router;


