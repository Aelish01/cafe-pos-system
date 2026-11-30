const amulManagerMiddleware = (req, res, next) => {
  if (!req.user || !['admin', 'amulAdmin'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Access denied. Amul manager role required.' });
  }
  next();
};

module.exports = amulManagerMiddleware;
