const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const amulManagerMiddleware = require('../middleware/amulManagerMiddleware');
const businessUnitMiddleware = require('../middleware/businessUnitMiddleware');
const {
  getManagementOverview,
  getRecommendations,
  generatePromotion,
  getCustomerOrders,
  updateCustomerOrderStatus
} = require('../controllers/amulAiController');

const router = express.Router();
router.use(authMiddleware, businessUnitMiddleware('amul'));
router.get('/recommendations', getRecommendations);
router.get('/overview', amulManagerMiddleware, getManagementOverview);
router.post('/promotion', amulManagerMiddleware, generatePromotion);
router.get('/orders', amulManagerMiddleware, getCustomerOrders);
router.patch('/orders/:id/status', amulManagerMiddleware, updateCustomerOrderStatus);

module.exports = router;
