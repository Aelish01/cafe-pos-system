const mongoose = require('mongoose');
const OfflineDevice = require('../models/OfflineDevice');

exports.getOfflineDevices = async (req, res) => {
  try {
    const devices = await OfflineDevice.find()
      .populate('userId', 'name username role businessUnit')
      .populate('approvedBy', 'name username')
      .sort({ requestedAt: -1 })
      .lean();
    res.json(devices);
  } catch (error) {
    res.status(500).json({ message: 'Unable to load registered POS terminals' });
  }
};

exports.updateOfflineDeviceStatus = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'A valid terminal ID is required' });
  }
  const { status } = req.body || {};
  if (!['approved', 'revoked'].includes(status)) {
    return res.status(400).json({ message: 'status must be approved or revoked' });
  }

  try {
    const device = await OfflineDevice.findById(req.params.id);
    if (!device) return res.status(404).json({ message: 'POS terminal not found' });
    device.status = status;
    device.approvedBy = status === 'approved' ? req.user.id : null;
    device.approvedAt = status === 'approved' ? new Date() : null;
    await device.save();
    const updated = await OfflineDevice.findById(device._id)
      .populate('userId', 'name username role businessUnit')
      .populate('approvedBy', 'name username')
      .lean();
    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Unable to update terminal approval' });
  }
};
