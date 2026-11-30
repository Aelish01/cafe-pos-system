const businessUnitMiddleware = (unit) => (req, res, next) => {
  if (
    req.user?.role === 'admin' ||
    req.user?.businessUnit === 'both' ||
    req.user?.businessUnit === unit
  ) {
    return next();
  }
  return res.status(403).json({ message: `Access denied. This account is not assigned to ${unit} POS.` });
};

module.exports = businessUnitMiddleware;
