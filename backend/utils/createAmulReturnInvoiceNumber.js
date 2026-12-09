const IST_OFFSET = 5.5 * 60 * 60 * 1000;

module.exports = function createAmulReturnInvoiceNumber(returnId, date = new Date()) {
  const istDate = new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 10).replace(/-/g, '');
  return `AMUL-RET-${istDate}-${returnId.toString().toUpperCase()}`;
};
