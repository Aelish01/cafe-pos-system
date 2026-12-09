const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const amulManagerMiddleware = require('../middleware/amulManagerMiddleware');
const amulStockReceiveMiddleware = require('../middleware/amulStockReceiveMiddleware');
const businessUnitMiddleware = require('../middleware/businessUnitMiddleware');
const {
  getProducts,
  getProductByBarcode,
  lookupExternalBarcode,
  createProduct,
  updateProduct,
  deleteProduct,
  createPurchase,
  createStockAdjustment,
  createSale,
  getReturnCandidates,
  getReturns,
  returnSale,
  deleteSale,
  getSales,
  getSalesSummary,
  getReport,
  getTodaySales,
  getInventorySummary,
  getMovements,
  getProductStockHistory,
  getTodayStockSummary
} = require('../controllers/amulController');

const router = express.Router();

router.use(authMiddleware, businessUnitMiddleware('amul'));
router.get('/products/barcode/:barcode/external', lookupExternalBarcode);
router.get('/products/barcode/:barcode', getProductByBarcode);
router.get('/products', getProducts);
router.get('/stock-receipts/today', getTodayStockSummary);
router.post('/products', amulManagerMiddleware, createProduct);
router.put('/products/:id', amulManagerMiddleware, updateProduct);
router.delete('/products/:id', amulManagerMiddleware, deleteProduct);
router.post('/purchases', amulStockReceiveMiddleware, createPurchase);
router.post('/inventory/adjustments', amulManagerMiddleware, createStockAdjustment);
router.get('/inventory/summary', amulManagerMiddleware, getInventorySummary);
router.get('/products/:id/stock-history', amulManagerMiddleware, getProductStockHistory);
router.get('/movements', amulManagerMiddleware, getMovements);
router.post('/sales', createSale);
router.post('/returns', returnSale);
router.get('/returns', getReturns);
router.get('/returns/lookup/:barcode', getReturnCandidates);
router.delete('/sales/:id', amulManagerMiddleware, deleteSale);
router.get('/sales/today', getTodaySales);
router.get('/sales/summary', amulManagerMiddleware, getSalesSummary);
router.get('/sales', amulManagerMiddleware, getSales);
router.get('/reports', amulManagerMiddleware, getReport);

router.use((req, res) => {
  res.status(404).json({ message: `Amul API route not found: ${req.method} ${req.originalUrl}` });
});

module.exports = router;
