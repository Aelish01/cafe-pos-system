const mongoose = require('mongoose');

const movementSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulProduct', required: true, index: true },
  productName: { type: String, required: true },
  barcode: { type: String, default: '' },
  type: { type: String, enum: ['opening', 'purchase', 'sale', 'adjustment'], required: true },
  direction: { type: String, enum: ['in', 'out', null], default: null },
  reason: { type: String, trim: true, maxlength: 200, default: '' },
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, min: 0 },
  unitCost: { type: Number, min: 0 },
  referenceId: { type: mongoose.Schema.Types.ObjectId },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulBatch', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdByName: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now, index: true }
});

module.exports = mongoose.model('AmulStockMovement', movementSchema);
