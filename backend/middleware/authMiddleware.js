const jwt = require('jsonwebtoken');
const User = require('../models/User');

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ message: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ message: 'Invalid token format' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(403).json({ message: 'Invalid or expired token' });
  }

  const user = await User.findById(decoded.id).select('name role businessUnit isActive');
  if (!user || !user.isActive) {
    return res.status(401).json({ message: 'User account is unavailable' });
  }
  req.user = {
    id: user._id.toString(),
    name: user.name,
    role: user.role,
    businessUnit: user.role === 'admin' ? 'both' : user.businessUnit || 'cafe'
  };
  next();
};

module.exports = authMiddleware;
