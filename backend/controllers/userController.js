const User = require('../models/User');
const OfflineDevice = require('../models/OfflineDevice');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { getPagination, paginated } = require('../utils/pagination');

exports.getAllUsers = async (req, res) => {
  const { pagination, error: paginationError } = getPagination(req);
  if (paginationError) return res.status(400).json({ message: paginationError });
  try {
    const query = User.find().select('-password').sort({ username: 1 });
    if (!pagination) return res.json(await query);
    const [users, total] = await Promise.all([
      query.skip(pagination.skip).limit(pagination.limit),
      User.countDocuments()
    ]);
    res.json(paginated(users, total, pagination));
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.createUser = async (req, res) => {
  try {
    const { username, password, name, role } = req.body;
    const businessUnit = role === 'admin' ? 'both' :
      role === 'amulAdmin' ? 'amul' : req.body.businessUnit ?? 'cafe';
    
    // Validate required fields
    if (!username || !password || !name || !role) {
      return res.status(400).json({ message: 'Username, password, name, and role are required' });
    }
    
    // Validate role
    if (!['admin', 'seller', 'amulAdmin'].includes(role)) {
      return res.status(400).json({ message: 'Role must be admin, seller, or amulAdmin' });
    }
    if (!['cafe', 'amul', 'both'].includes(businessUnit) ||
        (role === 'seller' && businessUnit === 'both') ||
        (role === 'amulAdmin' && businessUnit !== 'amul')) {
      return res.status(400).json({ message: 'Seller access must be either cafe or amul' });
    }
    
    // Validate password length
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({
      username,
      password: hashedPassword,
      name,
      role,
      businessUnit
    });
    await user.save();
    const userResponse = user.toObject();
    delete userResponse.password;
    res.status(201).json(userResponse);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: 'Username already exists' });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.updateUser = async (req, res) => {
  try {
    const { username, name, role } = req.body;
    const businessUnit = role === 'admin' ? 'both' :
      role === 'amulAdmin' ? 'amul' : req.body.businessUnit ?? 'cafe';

    if (username !== undefined && (typeof username !== 'string' || !username.trim())) {
      return res.status(400).json({ message: 'Username must be a non-empty string' });
    }
    
    // Validate required fields
    if (!name || !role) {
      return res.status(400).json({ message: 'Name and role are required' });
    }
    
    // Validate role
    if (!['admin', 'seller', 'amulAdmin'].includes(role)) {
      return res.status(400).json({ message: 'Role must be admin, seller, or amulAdmin' });
    }
    if (!['cafe', 'amul', 'both'].includes(businessUnit) ||
        (role === 'seller' && businessUnit === 'both') ||
        (role === 'amulAdmin' && businessUnit !== 'amul')) {
      return res.status(400).json({ message: 'Seller access must be either cafe or amul' });
    }
    
    const updates = { name, role, businessUnit };
    if (username !== undefined) updates.username = username.trim();
    const user = await User.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    ).select('-password');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Username already exists' });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { password } = req.body;
    
    // Validate password
    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    user.password = hashedPassword;
    await user.save();
    await OfflineDevice.updateMany({ userId: user._id }, {
      $set: { status: 'revoked', approvedAt: null, approvedBy: null }
    });
    res.json({ message: 'Password reset successful' });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.toggleUserStatus = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    user.isActive = !user.isActive;
    await user.save();
    if (!user.isActive) {
      await OfflineDevice.updateMany({ userId: user._id }, {
        $set: { status: 'revoked', approvedAt: null, approvedBy: null }
      });
    }
    const userResponse = user.toObject();
    delete userResponse.password;
    res.json(userResponse);
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'A valid user ID is required' });
    }

    if (String(req.user.id) === req.params.id) {
      return res.status(409).json({ message: 'You cannot delete your own account' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.role === 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin' });
      if (adminCount <= 1) {
        return res.status(409).json({ message: 'The last admin account cannot be deleted' });
      }
    }

    await User.deleteOne({ _id: user._id });
    await OfflineDevice.deleteMany({ userId: user._id });
    res.json({ message: 'User deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};
