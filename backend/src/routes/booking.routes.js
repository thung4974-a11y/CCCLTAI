const express = require('express');
const router = express.Router();
const bookingCtrl = require('../controllers/booking.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { enforceBookingScope } = require('../middleware/rbac.middleware');

router.post('/', authenticateToken, bookingCtrl.create);
router.get('/:id/bills', authenticateToken, enforceBookingScope, bookingCtrl.getBills);
router.delete('/:id/bills/:billId', authenticateToken, enforceBookingScope, bookingCtrl.removeBill);
router.put('/:id/forfeit', authenticateToken, enforceBookingScope, bookingCtrl.forfeit);
router.put('/:id/restore', authenticateToken, enforceBookingScope, bookingCtrl.restore);
router.put('/:id', authenticateToken, enforceBookingScope, bookingCtrl.update);
router.delete('/:id', authenticateToken, enforceBookingScope, bookingCtrl.remove);

module.exports = router;
