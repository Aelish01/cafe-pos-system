const mongoose = require('mongoose');

const customerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, unique: true, index: true },
  locale: { type: String, enum: ['en', 'hi', 'gu'], default: 'en' },
  address: { type: String, trim: true, maxlength: 500, default: '' },
  preferredFulfilment: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
  marketingOptIn: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  lastOrderAt: { type: Date, default: null }
}, { versionKey: false });

module.exports = mongoose.model('AmulCustomer', customerSchema);
