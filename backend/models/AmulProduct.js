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
  variant: { type: String, trim: true, maxlength: 60, default: '' },
  packSize: { type: String, trim: true, maxlength: 40, default: '' },
  tags: { type: [String], default: [] },
  coldStorage: { type: String, enum: ['ambient', 'chiller', 'freezer'], default: 'ambient' },
  storageLitres: { type: Number, min: 0, default: 0 },
  leadTimeDays: { type: Number, min: 0, max: 90, default: 2 },
  seasonalFactors: {
    summer: { type: Number, min: 0.5, max: 3, default: 1 },
    monsoon: { type: Number, min: 0.5, max: 3, default: 1 },
    winter: { type: Number, min: 0.5, max: 3, default: 1 }
  },
  category: { type: String, required: true, enum: categories },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('AmulProduct', productSchema);
