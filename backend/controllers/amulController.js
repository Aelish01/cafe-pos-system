const mongoose = require('mongoose');
const AmulProduct = require('../models/AmulProduct');
const AmulSale = require('../models/AmulSale');
const AmulStockMovement = require('../models/AmulStockMovement');
const createAmulInvoiceNumber = require('../utils/createAmulInvoiceNumber');

const CATEGORIES = new Set([
  'Amul Gold Milk',
  'Amul Taaza Milk',
  'Amul Butter',
  'Amul Cheese',
  'Amul Ice Cream',
  'Amul Paneer',
  'Amul Curd',
  'Amul Lassi',
  'Amul Chocolates',
  'Other Amul Products'
]);
const IST_OFFSET = 5.5 * 60 * 60 * 1000;

function isMoney(value, { allowZero = true } = {}) {
  return typeof value === 'number' && Number.isFinite(value) &&
    (allowZero ? value >= 0 : value > 0);
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function validDate(value) {
  if (value === null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function normalizeBarcode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function movementResponse(movement) {
  return {
    _id: movement._id,
    type: movement.type,
    direction: movement.direction,
    reason: movement.reason,
    productId: movement.productId,
    productName: movement.productName,
    barcode: movement.barcode,
    quantity: movement.quantity,
    unitCost: movement.unitCost,
    createdAt: movement.createdAt
  };
}

function handleError(res, error, fallback = 'Unable to complete Amul request') {
  if (error?.code === 11000) {
    const duplicateField = getDuplicateKeyField(error);
    const message = duplicateField === 'barcode'
      ? 'A product with this barcode already exists'
      : duplicateField === 'invoiceNumber'
        ? 'This invoice number already exists'
        : duplicateField
          ? `A duplicate value conflicts with the unique ${duplicateField} field`
          : 'A duplicate record conflicts with a unique database field';
    return res.status(409).json({ message });
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return res.status(400).json({ message: error.message });
  }
  if (/transaction numbers are only allowed|replica set|mongos/i.test(error?.message || '')) {
    return res.status(503).json({
      message: 'Amul inventory transactions require MongoDB running as a replica set (MongoDB Atlas is supported)'
    });
  }
  console.error('Amul API error:', error);
  return res.status(500).json({ message: fallback });
}

function getDuplicateKeyField(error) {
  return Object.keys(error?.keyPattern || {})[0] || Object.keys(error?.keyValue || {})[0];
}

function validateProductFields(fields, partial = false) {
  fields = fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : {};
  const required = ['name', 'barcode', 'sellingPrice', 'category'];
  if (!partial) {
    for (const field of required) {
      if (fields[field] === undefined || fields[field] === null) {
        return `${field} is required`;
      }
    }
  }
  if (fields.name !== undefined && (typeof fields.name !== 'string' || !fields.name.trim())) {
    return 'Name must be a non-empty string';
  }
  if (fields.barcode !== undefined && !normalizeBarcode(fields.barcode)) {
    return 'Barcode must be a non-empty string';
  }
  if (fields.purchasePrice !== undefined && !isMoney(fields.purchasePrice)) {
    return 'purchasePrice must be a non-negative number';
  }
  if (fields.sellingPrice !== undefined && !isMoney(fields.sellingPrice, { allowZero: false })) {
    return 'sellingPrice must be a positive number';
  }
  for (const field of ['currentStock', 'initialQuantity', 'minStock']) {
    if (fields[field] !== undefined && (!Number.isInteger(fields[field]) || fields[field] < 0)) {
      return `${field} must be a non-negative integer`;
    }
  }
  if (fields.currentStock !== undefined) {
    return 'Current stock can only be changed through stock purchase entries';
  }
  if (fields.category !== undefined && !CATEGORIES.has(fields.category)) {
    return `Category must be one of: ${Array.from(CATEGORIES).join(', ')}`;
  }
  if (fields.isActive !== undefined && typeof fields.isActive !== 'boolean') {
    return 'isActive must be true or false';
  }
  if (fields.expiryDate !== undefined && fields.expiryDate !== null && fields.expiryDate !== '') {
    if (!validDate(fields.expiryDate)) return 'expiryDate must be a valid date';
  }
  return null;
}

exports.getProducts = async (req, res) => {
  try {
    const filter = req.user.role === 'seller' ? { isActive: true } : {};
    const products = await AmulProduct.find(filter).sort({ category: 1, name: 1 });
    res.json(products);
  } catch (error) {
    handleError(res, error, 'Unable to retrieve Amul products');
  }
};

exports.getProductByBarcode = async (req, res) => {
  const barcode = normalizeBarcode(req.params.barcode);
  if (!barcode) return res.status(400).json({ message: 'A barcode is required' });
  try {
    const product = await AmulProduct.findOne({ barcode });
    if (!product) return res.status(404).json({ message: 'Product not found' });
    res.json(product);
  } catch (error) {
    handleError(res, error, 'Unable to look up Amul barcode');
  }
};

exports.lookupExternalBarcode = async (req, res) => {
  const barcode = normalizeBarcode(req.params.barcode);
  if (!barcode || barcode.length > 64) {
    return res.status(400).json({ message: 'A valid barcode is required' });
  }

  const url = new URL(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`);
  url.searchParams.set('fields', 'product_name,brands,categories_tags,quantity');

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CafePOS/1.0 (Happiness Garden barcode lookup)'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      return res.status(502).json({ message: 'Open Food Facts lookup is temporarily unavailable' });
    }

    const data = await response.json();
    const product = data?.status === 1 && data.product && typeof data.product === 'object'
      ? data.product
      : null;

    res.json({
      status: product ? 1 : 0,
      product: product ? {
        product_name: typeof product.product_name === 'string' ? product.product_name : undefined,
        brands: typeof product.brands === 'string' ? product.brands : undefined,
        categories_tags: Array.isArray(product.categories_tags)
          ? product.categories_tags.filter(category => typeof category === 'string')
          : undefined,
        quantity: typeof product.quantity === 'string' ? product.quantity : undefined
      } : undefined
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    res.status(timedOut ? 504 : 502).json({
      message: timedOut
        ? 'Open Food Facts lookup timed out'
        : 'Open Food Facts lookup is temporarily unavailable'
    });
  }
};

exports.createProduct = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const error = validateProductFields(body);
    if (error) return res.status(400).json({ message: error });

    const initialQuantity = body.initialQuantity ?? 0;
    const productFields = {
      name: body.name.trim(),
      barcode: normalizeBarcode(body.barcode),
      purchasePrice: body.purchasePrice ?? 0,
      sellingPrice: body.sellingPrice,
      currentStock: initialQuantity,
      minStock: body.minStock ?? 0,
      expiryDate: body.expiryDate ? validDate(body.expiryDate) : null,
      category: body.category,
      isActive: body.isActive ?? true
    };

    if (initialQuantity === 0) {
      const product = await AmulProduct.create(productFields);
      return res.status(201).json(product);
    }

    let session;
    try {
      session = await mongoose.startSession();
      let product;
      await session.withTransaction(async () => {
        [product] = await AmulProduct.create([productFields], { session });
        await AmulStockMovement.create([{
          productId: product._id,
          productName: product.name,
          barcode: product.barcode,
          type: 'opening',
          quantity: initialQuantity,
          unitPrice: product.purchasePrice,
          unitCost: product.purchasePrice,
          createdBy: req.user.id,
          createdByName: req.user.name || ''
        }], { session });
      });
      res.status(201).json(product);
    } finally {
      if (session) await session.endSession();
    }
  } catch (error) {
    handleError(res, error, 'Unable to create Amul product');
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const error = validateProductFields(body, true);
    if (error) return res.status(400).json({ message: error });
    const updates = {};
    for (const field of [
      'name', 'barcode', 'purchasePrice', 'sellingPrice',
      'minStock', 'expiryDate', 'category', 'isActive'
    ]) {
      if (body[field] !== undefined) updates[field] = body[field];
    }
    if (typeof updates.name === 'string') updates.name = updates.name.trim();
    if (updates.barcode !== undefined) updates.barcode = normalizeBarcode(updates.barcode);
    if (updates.expiryDate !== undefined) {
      updates.expiryDate = updates.expiryDate ? validDate(updates.expiryDate) : null;
    }

    const product = await AmulProduct.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ message: 'Amul product not found' });
    res.json(product);
  } catch (error) {
    handleError(res, error, 'Unable to update Amul product');
  }
};

exports.deleteProduct = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'A valid product ID is required' });
  }

  try {
    const product = await AmulProduct.findById(req.params.id).select('_id currentStock').lean();
    if (!product) return res.status(404).json({ message: 'Amul product not found' });
    if (product.currentStock > 0) {
      return res.status(409).json({ message: 'Products with remaining stock cannot be deleted. Deactivate the product instead.' });
    }

    const result = await AmulProduct.deleteOne({ _id: product._id, currentStock: 0 });
    if (result.deletedCount === 0) {
      return res.status(409).json({ message: 'Product stock changed. Refresh the catalogue and try again.' });
    }
    res.json({ message: 'Amul product deleted' });
  } catch (error) {
    handleError(res, error, 'Unable to delete Amul product');
  }
};

exports.createPurchase = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { productId, quantity, purchasePrice } = body;
  if (!mongoose.isValidObjectId(productId)) {
    return res.status(400).json({ message: 'A valid productId is required' });
  }
  if (!isPositiveInteger(quantity)) {
    return res.status(400).json({ message: 'quantity must be a positive integer' });
  }
  if (purchasePrice !== undefined && !isMoney(purchasePrice, { allowZero: false })) {
    return res.status(400).json({ message: 'purchasePrice must be a positive number when provided' });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let movement;
    await session.withTransaction(async () => {
      const updates = { $inc: { currentStock: quantity } };
      if (purchasePrice !== undefined) updates.$set = { purchasePrice };
      const updatedProduct = await AmulProduct.findOneAndUpdate({ _id: productId, isActive: true }, updates, {
        new: true,
        runValidators: true,
        session
      });
      if (!updatedProduct) {
        const error = new Error('Amul product not found');
        error.status = 404;
        throw error;
      }
      const recordedPurchasePrice = purchasePrice ?? updatedProduct.purchasePrice;
      [movement] = await AmulStockMovement.create([{
        productId: updatedProduct._id,
        productName: updatedProduct.name,
        barcode: updatedProduct.barcode,
        type: 'purchase',
        quantity,
        unitPrice: recordedPurchasePrice,
        unitCost: recordedPurchasePrice,
        createdBy: req.user.id,
        createdByName: req.user.name || ''
      }], { session });
    });
    res.status(201).json(movementResponse(movement));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    handleError(res, error, 'Unable to record Amul purchase');
  } finally {
    if (session) await session.endSession();
  }
};

exports.createStockAdjustment = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { productId, quantityChange, reason } = body;
  if (!mongoose.isValidObjectId(productId)) {
    return res.status(400).json({ message: 'A valid productId is required' });
  }
  if (!Number.isSafeInteger(quantityChange) || quantityChange === 0) {
    return res.status(400).json({ message: 'quantityChange must be a non-zero integer' });
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 200) {
    return res.status(400).json({ message: 'A reason of up to 200 characters is required' });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let movement;
    await session.withTransaction(async () => {
      const updates = await AmulProduct.findOneAndUpdate(
        {
          _id: productId,
          isActive: true,
          ...(quantityChange < 0 ? { currentStock: { $gte: Math.abs(quantityChange) } } : {})
        },
        { $inc: { currentStock: quantityChange } },
        { new: true, runValidators: true, session }
      );
      if (!updates) {
        const product = await AmulProduct.findById(productId).session(session);
        const error = new Error(product ? 'Adjustment would reduce stock below zero' : 'Amul product not found or inactive');
        error.status = product ? 409 : 404;
        throw error;
      }
      [movement] = await AmulStockMovement.create([{
        productId: updates._id,
        productName: updates.name,
        barcode: updates.barcode,
        type: 'adjustment',
        direction: quantityChange > 0 ? 'in' : 'out',
        reason: reason.trim(),
        quantity: Math.abs(quantityChange),
        unitCost: updates.purchasePrice,
        createdBy: req.user.id,
        createdByName: req.user.name || ''
      }], { session });
    });
    res.status(201).json(movementResponse(movement));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    handleError(res, error, 'Unable to adjust Amul stock');
  } finally {
    if (session) await session.endSession();
  }
};

exports.createSale = async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { items, discountAmount = 0, paymentMethod, clientOperationId, offlineSnapshot } = body;
  if (clientOperationId !== undefined &&
    (typeof clientOperationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientOperationId))) {
    return res.status(400).json({ message: 'clientOperationId must be a UUID v4' });
  }
  if (offlineSnapshot !== undefined && typeof offlineSnapshot !== 'boolean') {
    return res.status(400).json({ message: 'offlineSnapshot must be true or false' });
  }
  if (offlineSnapshot && !clientOperationId) {
    return res.status(400).json({ message: 'clientOperationId is required for offline sale sync' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'items must be a non-empty array' });
  }
  if (!isMoney(discountAmount)) {
    return res.status(400).json({ message: 'discountAmount must be a non-negative number' });
  }
  if (!['cash', 'upi', 'card'].includes(paymentMethod)) {
    return res.status(400).json({ message: 'paymentMethod must be cash, upi, or card' });
  }

  const quantities = new Map();
  const requestedItems = new Map();
  for (const item of items) {
    if (!item || !mongoose.isValidObjectId(item.productId)) {
      return res.status(400).json({ message: 'Each item must have a valid productId' });
    }
    if (!isPositiveInteger(item.quantity)) {
      return res.status(400).json({ message: 'Each item quantity must be a positive integer' });
    }
    const id = String(item.productId);
    quantities.set(id, (quantities.get(id) || 0) + item.quantity);
    requestedItems.set(id, item);
  }

  let session;
  try {
    if (clientOperationId) {
      const existingSale = await AmulSale.findOne({
        clientOperationId,
        createdBy: req.user.id
      });
      if (existingSale) return res.status(200).json(existingSale);
    }

    session = await mongoose.startSession();
    let sale;
    let invoiceConflictRetries = 0;
    while (true) {
      try {
        await session.withTransaction(async () => {
          const ids = Array.from(quantities.keys());
          const products = await AmulProduct.find({ _id: { $in: ids }, isActive: true }).session(session);
          if (products.length !== ids.length) {
            const foundIds = new Set(products.map(product => String(product._id)));
            const missingId = ids.find(id => !foundIds.has(id));
            const error = new Error(`Active Amul product ${missingId} not found`);
            error.status = 400;
            throw error;
          }

          const productById = new Map(products.map(product => [String(product._id), product]));
          const lineItems = [];
          let subtotalCents = 0;
          let costCents = 0;
          for (const [productId, quantity] of quantities) {
            const product = productById.get(productId);
            const requestedItem = requestedItems.get(productId);
            if (offlineSnapshot && (
              typeof requestedItem?.name !== 'string' ||
              typeof requestedItem.barcode !== 'string' ||
              !isMoney(requestedItem.unitPrice, { allowZero: false }) ||
              !isMoney(requestedItem.purchasePrice)
            )) {
              const error = new Error('Offline sale item snapshot is invalid');
              error.status = 400;
              throw error;
            }
            if (offlineSnapshot &&
              (requestedItem.name.trim() !== product.name ||
                normalizeBarcode(requestedItem.barcode) !== product.barcode ||
                Math.round(requestedItem.unitPrice * 100) !== Math.round(product.sellingPrice * 100) ||
                Math.round(requestedItem.purchasePrice * 100) !== Math.round(product.purchasePrice * 100))) {
              const error = new Error(`${product.name} changed while offline. Review the sale before syncing.`);
              error.status = 409;
              throw error;
            }
            const unitPriceCents = Math.round((offlineSnapshot ? requestedItem.unitPrice : product.sellingPrice) * 100);
            const purchasePriceCents = Math.round((offlineSnapshot ? requestedItem.purchasePrice : product.purchasePrice) * 100);
            const lineTotalCents = unitPriceCents * quantity;
            subtotalCents += lineTotalCents;
            costCents += purchasePriceCents * quantity;
            lineItems.push({
              productId: product._id,
              name: offlineSnapshot ? requestedItem.name.trim() : product.name,
              barcode: offlineSnapshot ? normalizeBarcode(requestedItem.barcode) : product.barcode,
              quantity,
              unitPrice: unitPriceCents / 100,
              purchasePrice: purchasePriceCents / 100,
              lineTotal: lineTotalCents / 100
            });
          }
          const discountCents = Math.round(discountAmount * 100);
          if (discountCents > subtotalCents) {
            const error = new Error('discountAmount cannot exceed the sale subtotal');
            error.status = 400;
            throw error;
          }

          const saleId = new mongoose.Types.ObjectId();
          const invoiceNumber = createAmulInvoiceNumber(saleId);
          sale = new AmulSale({
            _id: saleId,
            clientOperationId,
            invoiceNumber,
            items: lineItems,
            subtotal: subtotalCents / 100,
            discountAmount: discountCents / 100,
            totalAmount: (subtotalCents - discountCents) / 100,
            grossProfit: (subtotalCents - costCents - discountCents) / 100,
            paymentMethod,
            paymentStatus: 'paid',
            createdBy: req.user.id,
            createdByName: req.user.name || ''
          });

          for (const item of lineItems) {
            const product = await AmulProduct.findOneAndUpdate(
              { _id: item.productId, isActive: true, currentStock: { $gte: item.quantity } },
              { $inc: { currentStock: -item.quantity } },
              { new: true, session }
            );
            if (!product) {
              const error = new Error(`Insufficient stock for ${item.name}`);
              error.status = 409;
              throw error;
            }
            await AmulStockMovement.create([{
              productId: item.productId,
              productName: item.name,
              barcode: item.barcode,
              type: 'sale',
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              unitCost: item.purchasePrice,
              referenceId: saleId,
              createdBy: req.user.id,
              createdByName: req.user.name || ''
            }], { session });
          }
          await sale.save({ session });
        });
        break;
      } catch (error) {
        if (error?.code === 11000 && getDuplicateKeyField(error) === 'invoiceNumber' && invoiceConflictRetries < 2) {
          invoiceConflictRetries += 1;
          continue;
        }
        throw error;
      }
    }
    res.status(201).json(sale);
  } catch (error) {
    if (clientOperationId && error?.code === 11000 && getDuplicateKeyField(error) === 'clientOperationId') {
      const existingSale = await AmulSale.findOne({
        clientOperationId,
        createdBy: req.user.id
      });
      if (existingSale) return res.status(200).json(existingSale);
      return res.status(409).json({ message: 'Sale sync identifier conflicts with another sale' });
    }
    if (error.status) return res.status(error.status).json({ message: error.message });
    handleError(res, error, 'Unable to complete Amul sale');
  } finally {
    if (session) await session.endSession();
  }
};

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function indiaDayStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - IST_OFFSET);
};

exports.deleteSale = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'A valid sale ID is required' });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let deletedSale;
    await session.withTransaction(async () => {
      const sale = await AmulSale.findById(req.params.id).session(session);
      if (!sale) return;

      for (const item of sale.items) {
        await AmulProduct.updateOne(
          { _id: item.productId },
          { $inc: { currentStock: item.quantity } },
          { session }
        );
      }

      await AmulStockMovement.deleteMany(
        { referenceId: sale._id, type: 'sale' },
        { session }
      );
      await AmulSale.deleteOne({ _id: sale._id }, { session });
      deletedSale = sale;
    });

    if (!deletedSale) return res.status(404).json({ message: 'Amul bill not found' });
    res.json({ message: 'Amul bill deleted and stock restored' });
  } catch (error) {
    handleError(res, error, 'Unable to delete Amul bill');
  } finally {
    if (session) await session.endSession();
  }
};

function getRange(fromValue, toValue) {
  let from;
  let to;
  if (fromValue !== undefined) {
    const parsed = parseDateOnly(fromValue);
    if (!parsed) return { error: 'from must be a valid date in YYYY-MM-DD format' };
    from = indiaDayStart(parsed);
  }
  if (toValue !== undefined) {
    const parsed = parseDateOnly(toValue);
    if (!parsed) return { error: 'to must be a valid date in YYYY-MM-DD format' };
    to = new Date(indiaDayStart(parsed).getTime() + 24 * 60 * 60 * 1000);
  }
  if (from && to && from >= to) return { error: 'from must be on or before to' };
  const query = {};
  if (from || to) query.createdAt = {};
  if (from) query.createdAt.$gte = from;
  if (to) query.createdAt.$lt = to;
  return { query, from, to };
}

exports.getSales = async (req, res) => {
  const range = getRange(req.query.from, req.query.to);
  if (range.error) return res.status(400).json({ message: range.error });
  try {
    const sales = await AmulSale.find(range.query).sort({ createdAt: -1 });
    res.json(sales);
  } catch (error) {
    handleError(res, error, 'Unable to retrieve Amul sales');
  }
};

function reportBounds(period, now = new Date()) {
  const istNow = new Date(now.getTime() + IST_OFFSET);
  const today = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()));
  let start;
  if (period === 'daily') start = today;
  if (period === 'weekly') {
    const daysSinceMonday = (today.getUTCDay() + 6) % 7;
    start = new Date(today.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
  }
  if (period === 'monthly') start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  return {
    from: new Date(start.getTime() - IST_OFFSET),
    to: new Date(today.getTime() + 24 * 60 * 60 * 1000 - IST_OFFSET)
  };
}

exports.getReport = async (req, res) => {
  const { period } = req.query;
  if (!['daily', 'weekly', 'monthly'].includes(period)) {
    return res.status(400).json({ message: 'period must be daily, weekly, or monthly' });
  }
  if (!['admin', 'amulAdmin'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Access denied. Amul manager role required for sales reports.' });
  }
  const bounds = reportBounds(period);
  try {
    const sales = await AmulSale.find({
      createdAt: { $gte: bounds.from, $lt: bounds.to }
    }).select('items subtotal discountAmount totalAmount grossProfit paymentMethod createdAt');
    let totalSales = 0;
    let productsSold = 0;
    let grossProfit = 0;
    const paymentTotals = { cash: 0, upi: 0, card: 0 };
    const topProducts = new Map();
    for (const sale of sales) {
      totalSales += sale.totalAmount;
      grossProfit += sale.grossProfit;
      paymentTotals[sale.paymentMethod] += sale.totalAmount;
      for (const item of sale.items) {
        productsSold += item.quantity;
        const key = String(item.productId);
        const product = topProducts.get(key) || { name: item.name, quantity: 0, revenue: 0 };
        product.quantity += item.quantity;
        product.revenue += item.lineTotal;
        topProducts.set(key, product);
      }
    }
    const isoDate = date => new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 10);
    res.json({
      period,
      from: isoDate(bounds.from),
      to: isoDate(new Date(bounds.to.getTime() - 1)),
      totalSales: Number(totalSales.toFixed(2)),
      totalBills: sales.length,
      productsSold,
      grossProfit: Number(grossProfit.toFixed(2)),
      cashSales: Number(paymentTotals.cash.toFixed(2)),
      upiSales: Number(paymentTotals.upi.toFixed(2)),
      cardSales: Number(paymentTotals.card.toFixed(2)),
      topProducts: Array.from(topProducts.values())
        .map(product => ({ ...product, revenue: Number(product.revenue.toFixed(2)) }))
        .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
        .slice(0, 10)
    });
  } catch (error) {
    handleError(res, error, 'Unable to generate Amul report');
  }
};

exports.getTodaySales = async (req, res) => {
  const bounds = reportBounds('daily');
  try {
    const filter = { createdAt: { $gte: bounds.from, $lt: bounds.to } };
    if (req.user.role === 'seller') filter.createdBy = req.user.id;
    const sales = await AmulSale.find(filter).sort({ createdAt: -1 }).lean();
    const summary = sales.reduce((totals, sale) => {
      totals.totalCents += Math.round(sale.totalAmount * 100);
      totals.productsSold += sale.items.reduce((quantity, item) => quantity + item.quantity, 0);
      return totals;
    }, { totalCents: 0, productsSold: 0 });
    const isoDate = date => new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 10);
    res.json({
      date: isoDate(bounds.from),
      totalSales: summary.totalCents / 100,
      totalBills: sales.length,
      productsSold: summary.productsSold,
      sales
    });
  } catch (error) {
    handleError(res, error, 'Unable to retrieve today’s Amul sales');
  }
};

exports.getInventorySummary = async (req, res) => {
  try {
    const [products, movementTotals] = await Promise.all([
      AmulProduct.find().sort({ category: 1, name: 1 }).lean(),
      AmulStockMovement.aggregate([
        {
          $group: {
            _id: { productId: '$productId', type: '$type' },
            quantity: { $sum: '$quantity' }
          }
        }
      ])
    ]);

    const totalsByProduct = new Map();
    for (const movement of movementTotals) {
      const id = String(movement._id.productId);
      const totals = totalsByProduct.get(id) || { purchasedQuantity: 0, soldQuantity: 0 };
      if (movement._id.type === 'purchase' || movement._id.type === 'opening') {
        totals.purchasedQuantity = (totals.purchasedQuantity || 0) + movement.quantity;
      }
      if (movement._id.type === 'sale') totals.soldQuantity = movement.quantity;
      totalsByProduct.set(id, totals);
    }

    res.json(products.map(product => {
      const totals = totalsByProduct.get(String(product._id)) || { purchasedQuantity: 0, soldQuantity: 0 };
      return {
        productId: product._id,
        name: product.name,
        barcode: product.barcode,
        category: product.category,
        isActive: product.isActive,
        purchasePrice: product.purchasePrice,
        sellingPrice: product.sellingPrice,
        currentStock: product.currentStock,
        minStock: product.minStock,
        purchasedQuantity: totals.purchasedQuantity,
        soldQuantity: totals.soldQuantity,
        suggestedOrderQuantity: Math.max(product.minStock - product.currentStock, 0)
      };
    }));
  } catch (error) {
    handleError(res, error, 'Unable to retrieve Amul inventory summary');
  }
};

exports.getMovements = async (req, res) => {
  try {
    const movements = await AmulStockMovement.find()
      .select('_id type direction reason productId productName barcode quantity unitCost createdAt')
      .sort({ createdAt: -1 })
      .lean();
    res.json(movements);
  } catch (error) {
    handleError(res, error, 'Unable to retrieve Amul stock movements');
  }
};

exports.getTodayStockSummary = async (req, res) => {
  try {
    const products = await AmulProduct.find({ isActive: true }).select('_id currentStock').lean();
    if (!products.length) return res.json([]);

    const { from, to } = reportBounds('daily');
    const productIds = products.map(product => product._id);
    const movements = await AmulStockMovement.find({
      productId: { $in: productIds },
      createdAt: { $gte: from, $lt: to }
    })
      .select('type direction productId quantity')
      .lean();

    const dailyTotals = new Map();
    for (const movement of movements) {
      const productId = String(movement.productId);
      const totals = dailyTotals.get(productId) || { netChange: 0, quantityAddedToday: 0 };
      const quantityChange = movement.type === 'sale' ||
        (movement.type === 'adjustment' && movement.direction === 'out')
        ? -movement.quantity
        : movement.quantity;
      totals.netChange += quantityChange;
      if (movement.type === 'opening' || movement.type === 'purchase') {
        totals.quantityAddedToday += movement.quantity;
      }
      dailyTotals.set(productId, totals);
    }

    res.json(products.map(product => {
      const today = dailyTotals.get(String(product._id)) || { netChange: 0, quantityAddedToday: 0 };
      return {
        productId: String(product._id),
        stockBeforeToday: product.currentStock - today.netChange,
        quantityAddedToday: today.quantityAddedToday
      };
    }));
  } catch (error) {
    handleError(res, error, 'Unable to retrieve today\'s Amul stock summary');
  }
};

exports.getProductStockHistory = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'A valid product id is required' });
  }
  const range = getRange(req.query.from, req.query.to);
  if (range.error) return res.status(400).json({ message: range.error });
  if (req.query.from === undefined && req.query.to === undefined) {
    const today = reportBounds('daily').from;
    range.from = new Date(today.getTime() - 4 * 24 * 60 * 60 * 1000);
    range.to = reportBounds('daily').to;
    range.query.createdAt = { $gte: range.from, $lt: range.to };
  }

  try {
    const [product, additions] = await Promise.all([
      AmulProduct.findById(req.params.id).select('currentStock').lean(),
      AmulStockMovement.find({
        productId: req.params.id,
        type: { $in: ['opening', 'purchase'] },
        ...range.query
      })
        .select('_id type direction productId productName barcode quantity unitCost createdAt')
        .sort({ createdAt: 1, _id: 1 })
        .lean()
    ]);
    if (!product) return res.status(404).json({ message: 'Amul product not found' });
    if (!additions.length) return res.json([]);

    const earliestAddition = additions[0];
    const movements = await AmulStockMovement.find({
      productId: req.params.id,
      $or: [
        { createdAt: { $gt: earliestAddition.createdAt } },
        { createdAt: earliestAddition.createdAt, _id: { $gte: earliestAddition._id } }
      ]
    })
      .select('_id type direction productId productName barcode quantity unitCost createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    const selectedAdditionIds = new Set(additions.map(movement => String(movement._id)));

    let stockAfterMovement = product.currentStock;
    const stockAdditions = [];
    for (let index = movements.length - 1; index >= 0; index -= 1) {
      const movement = movements[index];
      if (selectedAdditionIds.has(String(movement._id))) {
        stockAdditions.push({
          ...movement,
          stockBefore: stockAfterMovement - movement.quantity,
          stockAfter: stockAfterMovement
        });
      }

      const stockChange = movement.type === 'sale' ||
        (movement.type === 'adjustment' && movement.direction === 'out')
        ? -movement.quantity
        : movement.quantity;
      stockAfterMovement -= stockChange;
    }

    res.json(stockAdditions);
  } catch (error) {
    handleError(res, error, 'Unable to retrieve product stock history');
  }
};
