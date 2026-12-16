const express = require('express');
const {
  checkout,
  getMyOrders,
  getOrderById,
  getAllOrders,
  markOrderReturned,
} = require('../controllers/orderController');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.post('/checkout', checkout);
router.get('/', getMyOrders);
router.get('/admin/all', adminOnly, getAllOrders);
router.patch('/:id/return', adminOnly, markOrderReturned);
router.get('/:id', getOrderById);

module.exports = router;
