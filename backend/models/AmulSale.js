const mongoose = require('mongoose');

const saleSchema = new mongoose.Schema({
  clientOperationId: { type: String, unique: true, sparse: true, immutable: true },
  invoiceNumber: { type: String, required: true, unique: true, immutable: true },
  items: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulProduct', immutable: true },
    name: { type: String, required: true, immutable: true },
    barcode: { type: String, required: true, immutable: true },
    quantity: { type: Number, required: true, min: 1, immutable: true },
    unitPrice: { type: Number, required: true, min: 0, immutable: true },
    purchasePrice: { type: Number, required: true, min: 0, immutable: true },
    lineTotal: { type: Number, required: true, min: 0, immutable: true },
    batchAllocations: [{
      batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulBatch', immutable: true },
      quantity: { type: Number, required: true, min: 1, immutable: true }
    }]
  }],
  subtotal: { type: Number, required: true, min: 0, immutable: true },
  discountAmount: { type: Number, required: true, min: 0, immutable: true },
  totalAmount: { type: Number, required: true, min: 0, immutable: true },
  grossProfit: { type: Number, required: true, immutable: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'card'], required: true, immutable: true },
  paymentStatus: { type: String, enum: ['paid'], default: 'paid', immutable: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulCustomer', default: null, immutable: true },
  channel: { type: String, enum: ['pos', 'storefront'], default: 'pos', immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  createdByName: { type: String, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true, index: true }
}, { versionKey: false });

module.exports = mongoose.model('AmulSale', saleSchema);
