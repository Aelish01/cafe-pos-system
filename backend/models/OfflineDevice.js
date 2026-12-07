const mongoose = require('mongoose');

const offlineDeviceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  deviceId: { type: String, required: true, trim: true },
  deviceName: { type: String, required: true, trim: true, maxlength: 80 },
  publicKey: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, enum: ['pending', 'approved', 'revoked'], default: 'pending', index: true },
  requestedAt: { type: Date, default: Date.now },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastSeenAt: { type: Date, default: Date.now }
}, { timestamps: true });

offlineDeviceSchema.index({ userId: 1, deviceId: 1 }, { unique: true });

module.exports = mongoose.model('OfflineDevice', offlineDeviceSchema);
