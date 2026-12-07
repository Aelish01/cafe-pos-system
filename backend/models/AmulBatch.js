const mongoose = require('mongoose');

const batchSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulProduct', required: true, index: true },
  batchNumber: { type: String, trim: true, maxlength: 80, default: '' },
  quantityReceived: { type: Number, required: true, min: 1 },
  quantityRemaining: { type: Number, required: true, min: 0 },
  purchasePrice: { type: Number, required: true, min: 0 },
  expiryDate: { type: Date, required: true, index: true },
  receivedAt: { type: Date, default: Date.now }
}, { versionKey: false });

batchSchema.index({ productId: 1, expiryDate: 1 });

module.exports = mongoose.model('AmulBatch', batchSchema);
