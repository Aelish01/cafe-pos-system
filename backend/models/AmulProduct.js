const mongoose = require('mongoose');

const categories = [
  'Amul Gold Milk',
  'Amul Taaza Milk',
  'Amul Butter',
  'Amul Cheese',
  'Amul Ice Cream',
  'Amul Paneer',
  'Amul Curd',
  'Amul Lassi',
  'Amul Chocolates',
  'Other Amul Products'
];

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  barcode: {
    type: String,
    required: true,
    trim: true,
    uppercase: true,
    unique: true
  },
  purchasePrice: { type: Number, required: true, min: 0, default: 0 },
  sellingPrice: { type: Number, required: true, min: 0.01 },
  currentStock: { type: Number, required: true, min: 0, default: 0 },
  minStock: { type: Number, required: true, min: 0, default: 0 },
  expiryDate: { type: Date, default: null },
  category: { type: String, required: true, enum: categories },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('AmulProduct', productSchema);
