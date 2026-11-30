const IST_OFFSET = 5.5 * 60 * 60 * 1000;

module.exports = function createAmulInvoiceNumber(saleId, date = new Date()) {
  const istDate = new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 10).replace(/-/g, '');
  return `AMUL-${istDate}-${saleId.toString().toUpperCase()}`;
};
