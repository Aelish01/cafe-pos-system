const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const businessUnitMiddleware = require('../middleware/businessUnitMiddleware');
const { createBill, getAllBills, getTodayBills } = require('../controllers/billController');

router.post('/', authMiddleware, businessUnitMiddleware('cafe'), createBill);
router.get('/', authMiddleware, businessUnitMiddleware('cafe'), adminMiddleware, getAllBills);
router.get('/today', authMiddleware, businessUnitMiddleware('cafe'), getTodayBills);

module.exports = router;
