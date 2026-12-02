const amulStockReceiveMiddleware = (req, res, next) => {
  const user = req.user;
  const isManager = user?.role === 'admin' || user?.role === 'amulAdmin';
  const isAmulSeller = user?.role === 'seller' && ['amul', 'both'].includes(user.businessUnit);

  if (!isManager && !isAmulSeller) {
    return res.status(403).json({ message: 'Access denied. Amul stock receiving is not allowed for this account.' });
  }

  if (isAmulSeller) {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const forbiddenFields = Object.keys(body).filter(field => !['productId', 'quantity'].includes(field));
    if (forbiddenFields.length) {
      return res.status(403).json({
        message: 'Sellers can only update stock quantity. Product details and purchase price require an Amul manager.'
      });
    }
  }

  next();
};

module.exports = amulStockReceiveMiddleware;
