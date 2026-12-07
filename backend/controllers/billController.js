const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const MenuItem = require('../models/MenuItem');
const { getPagination, paginated } = require('../utils/pagination');

exports.createBill = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { items, paymentMethod, clientOperationId, offlineSnapshot } = body;

    if (clientOperationId !== undefined &&
      (typeof clientOperationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientOperationId))) {
      return res.status(400).json({ message: 'clientOperationId must be a UUID v4' });
    }
    if (offlineSnapshot !== undefined && typeof offlineSnapshot !== 'boolean') {
      return res.status(400).json({ message: 'offlineSnapshot must be true or false' });
    }
    if (offlineSnapshot && !clientOperationId) {
      return res.status(400).json({ message: 'clientOperationId is required for offline bill sync' });
    }
    if (clientOperationId) {
      const existingBill = await Bill.findOne({ clientOperationId, createdBy: req.user.id });
      if (existingBill) return res.status(200).json(existingBill);
    }

    if (!['cash', 'online'].includes(paymentMethod)) {
      return res.status(400).json({ message: 'Payment method must be cash or online' });
    }
    
    // Validate items array
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Items array is required and must not be empty' });
    }
    
    // Validate and fetch menu items
    const billItems = [];
    let totalAmount = 0;
    
    for (const item of items) {
      // Validate item structure
      if (!item.menuItemId || !mongoose.isValidObjectId(item.menuItemId)) {
        return res.status(400).json({ message: 'Each item must have a menuItemId' });
      }
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        return res.status(400).json({ message: 'Each item must have a positive quantity' });
      }

      if (offlineSnapshot) {
        if (typeof item.name !== 'string' || !item.name.trim() ||
          typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price <= 0 ||
          (item.originalPrice !== undefined &&
            (typeof item.originalPrice !== 'number' || !Number.isFinite(item.originalPrice) || item.originalPrice <= item.price)) ||
          (item.image !== undefined && typeof item.image !== 'string')) {
          return res.status(400).json({ message: 'Offline bill item snapshot is invalid' });
        }
        const menuItem = await MenuItem.findById(item.menuItemId);
        const currentPrice = menuItem?.discountPrice ?? menuItem?.price;
        const expectedOriginalPrice = menuItem?.discountPrice != null ? menuItem.price : undefined;
        if (!menuItem || !menuItem.available ||
          item.name.trim() !== menuItem.name ||
          Math.round(item.price * 100) !== Math.round(currentPrice * 100) ||
          (item.originalPrice === undefined ? expectedOriginalPrice !== undefined :
            Math.round(item.originalPrice * 100) !== Math.round(expectedOriginalPrice * 100))) {
          return res.status(409).json({
            message: `Menu item ${item.name} changed while offline. Review the bill before syncing.`
          });
        }
        totalAmount += currentPrice * item.quantity;
        billItems.push({
          menuItemId: menuItem._id,
          name: menuItem.name,
          price: currentPrice,
          originalPrice: expectedOriginalPrice,
          image: item.image || menuItem.image || '',
          quantity: item.quantity
        });
      } else {
        const menuItem = await MenuItem.findById(item.menuItemId);
        if (!menuItem) {
          return res.status(400).json({ message: `Menu item ${item.menuItemId} not found` });
        }
        if (!menuItem.available) {
          return res.status(400).json({ message: `Menu item ${menuItem.name} is not available` });
        }
        const unitPrice = menuItem.discountPrice ?? menuItem.price;
        totalAmount += unitPrice * item.quantity;
        billItems.push({
          menuItemId: menuItem._id,
          name: menuItem.name,
          price: unitPrice,
          originalPrice: menuItem.discountPrice != null ? menuItem.price : undefined,
          image: menuItem.image || '',
          quantity: item.quantity
        });
      }
    }
    
    const bill = new Bill({
      clientOperationId,
      items: billItems,
      totalAmount,
      paymentMethod,
      createdBy: req.user.id,
      createdByName: req.user.name
    });
    
    await bill.save();
    const populatedBill = await Bill.findById(bill._id).populate('createdBy', 'name username');
    
    res.status(201).json(populatedBill);
  } catch (err) {
    if (err?.code === 11000 && req.body?.clientOperationId) {
      const existingBill = await Bill.findOne({
        clientOperationId: req.body.clientOperationId,
        createdBy: req.user.id
      });
      if (existingBill) return res.status(200).json(existingBill);
      return res.status(409).json({ message: 'Bill sync identifier conflicts with another bill' });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.getAllBills = async (req, res) => {
  const { pagination, error: paginationError } = getPagination(req);
  if (paginationError) return res.status(400).json({ message: paginationError });
  const filter = {};
  const dateOffset = 5.5 * 60 * 60 * 1000;
  for (const [parameter, operator] of [['from', '$gte'], ['to', '$lt']]) {
    if (req.query[parameter] === undefined) continue;
    const value = req.query[parameter];
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return res.status(400).json({ message: `${parameter} must be a date in YYYY-MM-DD format` });
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return res.status(400).json({ message: `${parameter} must be a valid date` });
    }
    filter.createdAt ||= {};
    const boundary = new Date(date.getTime() - dateOffset + (parameter === 'to' ? 24 * 60 * 60 * 1000 : 0));
    filter.createdAt[operator] = boundary;
  }
  if (filter.createdAt?.$gte && filter.createdAt?.$lt && filter.createdAt.$gte >= filter.createdAt.$lt) {
    return res.status(400).json({ message: 'from must be on or before to' });
  }
  try {
    const query = Bill.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .populate('createdBy', 'name username')
      .populate('items.menuItemId', 'image');
    if (!pagination) return res.json(withItemImages(await query));
    const [bills, total, amountAggregate, paymentAggregate] = await Promise.all([
      query.skip(pagination.skip).limit(pagination.limit),
      Bill.countDocuments(filter),
      Bill.aggregate([
        { $match: filter },
        { $group: { _id: null, totalAmount: { $sum: '$totalAmount' } } }
      ]),
      Bill.aggregate([
        { $match: filter },
        { $group: { _id: '$paymentMethod', count: { $sum: 1 } } }
      ])
    ]);
    const paymentCounts = { cash: 0, online: 0 };
    for (const payment of paymentAggregate) {
      if (payment._id === 'cash' || payment._id === 'online') paymentCounts[payment._id] = payment.count;
    }
    res.json({
      ...paginated(withItemImages(bills), total, pagination),
      totalAmount: amountAggregate[0]?.totalAmount || 0,
      paymentCounts
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.getTodayBills = async (req, res) => {
  const { pagination, error: paginationError } = getPagination(req);
  if (paginationError) return res.status(400).json({ message: paginationError });
  try {
    // Calculate IST today start and end (IST = UTC + 5:30)
    const istOffset = 5.5 * 60 * 60 * 1000; // 5 hours 30 minutes in milliseconds
    
    // Get current time in IST and extract date string
    const istNow = new Date(Date.now() + istOffset);
    const istDateStr = istNow.toISOString().slice(0, 10); // "YYYY-MM-DD"
    
    // Calculate UTC timestamps for IST day boundaries
    const startUTC = new Date(`${istDateStr}T00:00:00.000Z`).getTime() - istOffset;
    const endUTC = new Date(`${istDateStr}T23:59:59.999Z`).getTime() - istOffset;
    
    const filter = { createdAt: { $gte: new Date(startUTC), $lte: new Date(endUTC) } };
    const query = Bill.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .populate('items.menuItemId', 'image');
    if (!pagination) return res.json(withItemImages(await query));
    const [bills, total, amountAggregate, paymentAggregate] = await Promise.all([
      query.skip(pagination.skip).limit(pagination.limit),
      Bill.countDocuments(filter),
      Bill.aggregate([
        { $match: filter },
        { $group: { _id: null, totalAmount: { $sum: '$totalAmount' } } }
      ]),
      Bill.aggregate([
        { $match: filter },
        { $group: { _id: '$paymentMethod', count: { $sum: 1 } } }
      ])
    ]);
    const paymentCounts = { cash: 0, online: 0 };
    for (const payment of paymentAggregate) {
      if (payment._id === 'cash' || payment._id === 'online') paymentCounts[payment._id] = payment.count;
    }
    res.json({
      ...paginated(withItemImages(bills), total, pagination),
      totalAmount: amountAggregate[0]?.totalAmount || 0,
      paymentCounts
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

function withItemImages(bills) {
  return bills.map(bill => {
    const data = bill.toObject();
    data.items = data.items.map(item => {
      const menuItem = item.menuItemId && typeof item.menuItemId === 'object'
        ? item.menuItemId
        : null;
      return {
        ...item,
        menuItemId: menuItem?._id ?? item.menuItemId,
        image: item.image || menuItem?.image || ''
      };
    });
    return data;
  });
}
