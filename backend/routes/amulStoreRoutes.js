const express = require('express');
const { getStoreProducts, assistCustomer, createStoreOrder } = require('../controllers/amulAiController');

const router = express.Router();
router.get('/products', getStoreProducts);
router.post('/assistant', assistCustomer);
router.post('/orders', createStoreOrder);

module.exports = router;
