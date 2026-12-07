const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  clientOrderId: { type: String, required: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulCustomer', required: true, index: true },
  items: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulProduct', required: true },
    name: { type: String, required: true },
    barcode: { type: String, default: '' },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    purchasePrice: { type: Number, required: true, min: 0 },
    batchAllocations: [{
      batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulBatch' },
      quantity: { type: Number, required: true, min: 1 }
    }],
    lineTotal: { type: Number, required: true, min: 0 }
  }],
  subtotal: { type: Number, required: true, min: 0 },
  fulfilment: { type: String, enum: ['pickup', 'delivery'], required: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'card'], default: 'cash' },
  deliveryAddress: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['placed', 'accepted', 'ready', 'completed', 'cancelled'], default: 'placed', index: true },
  saleId: { type: mongoose.Schema.Types.ObjectId, ref: 'AmulSale', default: null },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  createdAt: { type: Date, default: Date.now, index: true },
  updatedAt: { type: Date, default: Date.now }
}, { versionKey: false });

module.exports = mongoose.model('AmulCustomerOrder', orderSchema);
