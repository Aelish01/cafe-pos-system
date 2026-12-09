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
    lineTotal: { type: Number, required: true, min: 0, immutable: true }
  }],
  subtotal: { type: Number, required: true, min: 0, immutable: true },
  discountAmount: { type: Number, required: true, min: 0, immutable: true },
  totalAmount: { type: Number, required: true, min: 0, immutable: true },
  grossProfit: { type: Number, required: true, immutable: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'card'], required: true, immutable: true },
  paymentStatus: { type: String, enum: ['paid'], default: 'paid', immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  createdByName: { type: String, immutable: true },
  returnStatus: { type: String, enum: ['active', 'partial', 'returned'], default: 'active' },
  returnedAt: { type: Date, default: null },
  returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  returnedByName: { type: String, default: '' },
  refundAmount: { type: Number, min: 0, default: 0 },
  refundCost: { type: Number, min: 0, default: 0 },
  returns: [{
    returnInvoiceNumber: { type: String, required: true },
    returnedAt: { type: Date, required: true },
    returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    returnedByName: { type: String, default: '' },
    refundAmount: { type: Number, min: 0, required: true },
    returnCost: { type: Number, min: 0, required: true },
    items: [{
      productId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulProduct', required: true },
      name: { type: String, required: true },
      barcode: { type: String, default: '' },
      quantity: { type: Number, min: 1, required: true },
      unitPrice: { type: Number, min: 0, required: true },
      purchasePrice: { type: Number, min: 0, required: true },
      lineTotal: { type: Number, min: 0, required: true }
    }]
  }],
  createdAt: { type: Date, default: Date.now, immutable: true, index: true }
}, { versionKey: false });

module.exports = mongoose.model('AmulSale', saleSchema);
