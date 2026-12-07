const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const OfflineDevice = require('../models/OfflineDevice');

function offlineRouteAllowed(req) {
  const path = req.originalUrl.split('?')[0];
  if (req.method === 'POST' && ['/api/bills', '/api/amul/sales'].includes(path)) {
    return req.body?.offlineSnapshot === true;
  }
  return req.method === 'GET' && [
    '/api/bills/today',
    '/api/amul/products',
    '/api/amul/sales/today'
  ].includes(path);
}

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
  if (decoded.offlineDeviceId) {
    if (decoded.offline !== true || decoded.role !== 'seller' ||
        typeof decoded.offlineDeviceId !== 'string' || !offlineRouteAllowed(req)) {
      return res.status(403).json({ message: 'Offline terminal access is restricted to seller billing' });
    }
    const deviceId = req.headers['x-device-id'];
    const timestamp = req.headers['x-device-timestamp'];
    const signature = req.headers['x-device-signature'];
    if (deviceId !== decoded.offlineDeviceId || typeof timestamp !== 'string' ||
        !/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 5 * 60 * 1000 ||
        typeof signature !== 'string') {
      return res.status(403).json({ message: 'A valid terminal signature is required' });
    }
    const device = await OfflineDevice.findOne({
      userId: user._id,
      deviceId,
      status: 'approved'
    }).select('publicKey');
    if (!device) return res.status(403).json({ message: 'This terminal is not approved for offline access' });
    const signedRequest = `${timestamp}\n${req.method}\n${req.originalUrl}`;
    let signatureValid = false;
    try {
      signatureValid = crypto.verify(
        'sha256',
        Buffer.from(signedRequest),
        { key: device.publicKey, format: 'jwk', dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url')
      );
    } catch {
      signatureValid = false;
    }
    if (!signatureValid) return res.status(403).json({ message: 'Terminal signature could not be verified' });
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
