const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const businessUnitMiddleware = require('../middleware/businessUnitMiddleware');
const { getAllMenuItems, createMenuItem, updateMenuItem, deleteMenuItem } = require('../controllers/menuController');

router.get('/', authMiddleware, businessUnitMiddleware('cafe'), getAllMenuItems);
router.post('/', authMiddleware, businessUnitMiddleware('cafe'), adminMiddleware, createMenuItem);
router.put('/:id', authMiddleware, businessUnitMiddleware('cafe'), adminMiddleware, updateMenuItem);
router.delete('/:id', authMiddleware, businessUnitMiddleware('cafe'), adminMiddleware, deleteMenuItem);

module.exports = router;
