const mongoose = require('mongoose');
const AmulProduct = require('../models/AmulProduct');
const AmulBatch = require('../models/AmulBatch');
const AmulSale = require('../models/AmulSale');
const AmulStockMovement = require('../models/AmulStockMovement');
const AmulCustomer = require('../models/AmulCustomer');
const AmulCustomerOrder = require('../models/AmulCustomerOrder');
const createAmulInvoiceNumber = require('../utils/createAmulInvoiceNumber');
const { getPagination, paginated } = require('../utils/pagination');

const DAY = 24 * 60 * 60 * 1000;
const LOCALES = new Set(['en', 'hi', 'gu']);
const SEARCH_TERMS = [
  [['ice cream', 'आइसक्रीम', 'આઈસ્ક્રીમ'], ['ice cream', 'amul ice cream']],
  [['chocolate', 'चॉकलेट', 'ચોકલેટ'], ['chocolate']],
  [['paneer', 'पनीर', 'પનીર'], ['paneer']],
  [['butter', 'मक्खन', 'બટર'], ['butter']],
  [['cheese', 'चीज़', 'ચીઝ'], ['cheese']],
  [['milk', 'दूध', 'દૂધ'], ['milk']],
  [['curd', 'दही', 'દહીં'], ['curd']],
  [['lassi', 'लस्सी', 'લસ્સી'], ['lassi']],
  [['wafer', 'वेफर', 'વેફર'], ['wafer']],
  [['cone', 'कोन', 'કોન'], ['cone']],
  [['family pack', 'फैमिली पैक', 'ફેમિલી પેક'], ['family pack', 'family']]
];

function localeOf(value) {
  return LOCALES.has(value) ? value : 'en';
}

function languageText(locale, english, hindi, gujarati) {
  return locale === 'hi' ? hindi : locale === 'gu' ? gujarati : english;
}

function normalizeText(text) {
  return text.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}. ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function searchProducts(products, query, maxPrice) {
  const normalized = normalizeText(query);
  const expanded = new Set([normalized]);
  for (const [terms, replacements] of SEARCH_TERMS) {
    if (terms.some(term => normalized.includes(term))) {
      replacements.forEach(term => expanded.add(term));
    }
  }
  const sizeMatch = normalized.match(/\b(\d{2,4})\s?(g|gm|kg|ml|l)\b/i);
  const packMatch = normalized.match(/\b(cup|cone|tub|bar|family|pack)\b/i);

  return products
    .filter(product => product.currentStock > 0 && product.sellingPrice <= maxPrice)
    .map(product => {
      const searchable = normalizeText([
        product.name, product.category, product.variant, product.packSize, ...(product.tags || [])
      ].join(' '));
      let score = 0;
      for (const term of expanded) {
        if (term.length > 1 && searchable.includes(term)) score += term.length;
      }
      if (sizeMatch && normalizeText(product.packSize).includes(sizeMatch[1])) score += 12;
      if (packMatch && searchable.includes(packMatch[1])) score += 8;
      if (!normalized || score) return { product, score };
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.product.sellingPrice - b.product.sellingPrice)
    .map(result => result.product);
}

async function getSellableStock(product, session) {
  const query = AmulBatch.find({ productId: product._id, quantityRemaining: { $gt: 0 } })
    .select('quantityRemaining expiryDate');
  if (session) query.session(session);
  const batches = await query.lean();
  if (!batches.length) {
    return product.expiryDate && new Date(product.expiryDate) < new Date()
      ? 0
      : product.currentStock;
  }
  const tracked = batches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
  const legacyStock = Math.max(product.currentStock - tracked, 0);
  const unexpired = batches
    .filter(batch => new Date(batch.expiryDate) >= new Date())
    .reduce((sum, batch) => sum + batch.quantityRemaining, 0);
  return Math.min(product.currentStock, legacyStock + unexpired);
}

async function getSellableProducts(products) {
  const productIds = products.map(product => product._id);
  if (!productIds.length) return [];
  const batches = await AmulBatch.find({ productId: { $in: productIds }, quantityRemaining: { $gt: 0 } })
    .select('productId quantityRemaining expiryDate').lean();
  const byProduct = new Map();
  for (const batch of batches) {
    const list = byProduct.get(String(batch.productId)) || [];
    list.push(batch);
    byProduct.set(String(batch.productId), list);
  }
  return products.map(product => {
    const productBatches = byProduct.get(String(product._id)) || [];
    let available;
    if (!productBatches.length) {
      available = product.expiryDate && new Date(product.expiryDate) < new Date() ? 0 : product.currentStock;
    } else {
      const tracked = productBatches.reduce((sum, batch) => sum + batch.quantityRemaining, 0);
      const unexpired = productBatches.filter(batch => new Date(batch.expiryDate) >= new Date())
        .reduce((sum, batch) => sum + batch.quantityRemaining, 0);
      available = Math.min(product.currentStock, Math.max(product.currentStock - tracked, 0) + unexpired);
    }
    return { ...product, currentStock: available };
  }).filter(product => product.currentStock > 0);
}

async function callLanguageModel(systemPrompt, userPrompt) {
  const apiKey = process.env.AI_API_KEY;
  const endpoint = process.env.AI_CHAT_COMPLETIONS_URL ||
    (process.env.AI_API_BASE_URL ? `${process.env.AI_API_BASE_URL.replace(/\/$/, '')}/chat/completions` : '');
  const model = process.env.AI_MODEL;
  if (!apiKey || !endpoint || !model) return null;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error(`AI provider returned HTTP ${response.status}`);
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('AI provider returned an invalid response');
  return content;
}

async function currentWeather() {
  const { OPENWEATHER_API_KEY: key, AMUL_STORE_LAT: lat, AMUL_STORE_LON: lon } = process.env;
  if (!key || !lat || !lon) return null;
  const url = new URL('https://api.openweathermap.org/data/2.5/weather');
  url.searchParams.set('lat', lat);
  url.searchParams.set('lon', lon);
  url.searchParams.set('appid', key);
  url.searchParams.set('units', 'metric');
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`Weather provider returned HTTP ${response.status}`);
  const result = await response.json();
  return { temperatureC: Number(result?.main?.temp), condition: String(result?.weather?.[0]?.main || 'unknown') };
}

function seasonFor(month) {
  if ([3, 4, 5, 6].includes(month)) return 'summer';
  if ([7, 8, 9].includes(month)) return 'monsoon';
  return 'winter';
}

function seasonalBoost(product, season, temperatureC, daysToFestival) {
  const text = normalizeText(`${product.name} ${product.category} ${product.variant || ''}`);
  const factor = product.seasonalFactors?.[season];
  if (factor && factor !== 1) return factor;
  const summer = /ice cream|lassi|buttermilk|cold drink|kulfi/.test(text);
  const coldMeals = /paneer|cheese|butter|frozen|snack/.test(text);
  let multiplier = season === 'summer' && summer ? 1.35
    : ['monsoon', 'winter'].includes(season) && coldMeals ? 1.2
      : season === 'winter' && /milk|hot chocolate/.test(text) ? 1.1
        : 1;
  if (Number.isFinite(temperatureC) && temperatureC >= 32 && summer) multiplier += 0.1;
  if (Number.isFinite(temperatureC) && temperatureC <= 16 && coldMeals) multiplier += 0.05;
  if (daysToFestival >= 0 && daysToFestival <= 21 && /ice cream|chocolate|cheese|butter/.test(text)) multiplier += 0.15;
  return Math.min(multiplier, 2);
}

function nextFestival(now) {
  const year = now.getFullYear();
  const dates = [
    { name: 'Makar Sankranti / Pongal', month: 0, day: 14 },
    { name: 'Republic Day', month: 0, day: 26 },
    { name: 'Holi (approx.)', month: 2, day: 14 },
    { name: 'Summer holidays', month: 4, day: 1 },
    { name: 'Raksha Bandhan (approx.)', month: 7, day: 15 },
    { name: 'Diwali season (approx.)', month: 9, day: 25 }
  ].map(item => ({ ...item, date: new Date(year, item.month, item.day) }))
    .filter(item => item.date >= new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  return dates[0] || { name: 'Makar Sankranti / Pongal', date: new Date(year + 1, 0, 14) };
}

function makeSearchResponse(locale, message, products) {
  const summary = products.slice(0, 6).map(product => ({
    id: String(product._id),
    name: product.name,
    variant: product.variant || product.packSize || '',
    price: product.sellingPrice,
    inStock: product.currentStock,
    category: product.category
  }));
  const reply = products.length
    ? languageText(locale,
      `I found ${products.length} matching in-stock item(s). Choose an item to add it to your cart.`,
      `${products.length} उपलब्ध उत्पाद मिले। कार्ट में जोड़ने के लिए उत्पाद चुनें।`,
      `${products.length} ઉપલબ્ધ વસ્તુઓ મળી. કાર્ટમાં ઉમેરવા માટે વસ્તુ પસંદ કરો.`)
    : languageText(locale,
      'I could not find a matching in-stock item. Try a product name, flavour, or pack size.',
      'मेल खाता उपलब्ध उत्पाद नहीं मिला। नाम, फ्लेवर या पैक साइज़ से खोजें।',
      'મેળ ખાતી વસ્તુ ઉપલબ્ધ નથી. નામ, ફ્લેવર અથવા પેક સાઇઝથી શોધો.');
  return { reply, products: summary, cartItems: [], query: message };
}

exports.getStoreProducts = async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
  const maxPrice = req.query.maxPrice === undefined ? Number.MAX_SAFE_INTEGER : Number(req.query.maxPrice);
  if (!Number.isFinite(maxPrice) || maxPrice < 0) return res.status(400).json({ message: 'maxPrice must be a non-negative number' });
  try {
    const source = await AmulProduct.find({ isActive: true, currentStock: { $gt: 0 } })
      .select('name category sellingPrice currentStock variant packSize tags coldStorage expiryDate')
      .sort({ category: 1, name: 1 })
      .lean();
    const products = await getSellableProducts(source);
    const matches = searchProducts(products, query, maxPrice);
    res.json(matches.map(product => ({
      id: String(product._id),
      name: product.name,
      category: product.category,
      sellingPrice: product.sellingPrice,
      currentStock: product.currentStock,
      variant: product.variant || '',
      packSize: product.packSize || '',
      coldStorage: product.coldStorage
    })));
  } catch (error) {
    res.status(500).json({ message: 'Unable to load the live Amul catalogue' });
  }
};

exports.assistCustomer = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
  if (!message) return res.status(400).json({ message: 'A search or order request is required' });
  const locale = localeOf(body.locale);
  try {
    const source = await AmulProduct.find({ isActive: true, currentStock: { $gt: 0 } })
      .select('name category sellingPrice currentStock variant packSize tags expiryDate')
      .lean();
    const products = await getSellableProducts(source);
    const budget = message.match(/(?:under|below|less than|से कम|નીચે)\s*₹?\s*(\d{1,5})/i);
    const candidates = searchProducts(products, message, budget ? Number(budget[1]) : Number.MAX_SAFE_INTEGER);
    const catalog = candidates.slice(0, 20).map(product => ({
      id: String(product._id), name: product.name, category: product.category,
      variant: product.variant, packSize: product.packSize, price: product.sellingPrice,
      inStock: product.currentStock
    }));
    const prompt = `Customer message: ${message}\nLive candidate products: ${JSON.stringify(catalog)}\nReturn JSON only with keys reply (string), productIds (array of IDs from candidates only), cartItems (array of {productId, quantity}; only when the customer explicitly asks to order/add items, otherwise empty), and query (short search phrase). Never claim an item is in stock unless it is in candidates. Use the quantity requested by the customer; never exceed the candidate's inStock value.`;
    const generated = await callLanguageModel(
      `You are a helpful Amul parlour ordering assistant. Reply in ${locale === 'gu' ? 'Gujarati' : locale === 'hi' ? 'Hindi' : 'English'}. Do not invent prices, stock, discounts, products, or delivery promises. Output valid JSON only.`,
      prompt
    );
    if (!generated) return res.json(makeSearchResponse(locale, message, candidates));
    let parsed;
    try {
      parsed = JSON.parse(generated.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      return res.status(502).json({ message: 'AI assistant returned malformed structured output' });
    }
    if (typeof parsed.reply !== 'string' || !Array.isArray(parsed.productIds) ||
      (parsed.cartItems !== undefined && !Array.isArray(parsed.cartItems))) {
      return res.status(502).json({ message: 'AI assistant response did not match the required format' });
    }
    const candidatesById = new Map(candidates.map(product => [String(product._id), product]));
    const requestedItems = (parsed.cartItems || []).slice(0, 8)
      .filter(item => item && typeof item.productId === 'string' &&
        Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 50 &&
        candidatesById.has(item.productId) && item.quantity <= candidatesById.get(item.productId).currentStock)
      .map(item => ({ productId: item.productId, quantity: item.quantity }));
    const selectedIds = new Set([
      ...parsed.productIds.filter(id => typeof id === 'string' && candidatesById.has(id)),
      ...requestedItems.map(item => item.productId)
    ]);
    const selected = candidates.filter(product => selectedIds.has(String(product._id)));
    res.json({
      ...makeSearchResponse(locale, message, selected),
      reply: parsed.reply.slice(0, 500),
      cartItems: requestedItems
    });
  } catch (error) {
    res.status(502).json({ message: error.message || 'AI assistant is temporarily unavailable' });
  }
};

exports.createStoreOrder = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const customer = body.customer && typeof body.customer === 'object' ? body.customer : {};
  if (typeof body.clientOrderId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.clientOrderId)) {
    return res.status(400).json({ message: 'A valid clientOrderId is required' });
  }
  if (typeof customer.name !== 'string' || !customer.name.trim() || customer.name.length > 100) {
    return res.status(400).json({ message: 'Customer name is required and must be 100 characters or fewer' });
  }
  const phone = typeof customer.phone === 'string' ? customer.phone.replace(/[^\d+]/g, '') : '';
  if (!/^\+?\d{10,15}$/.test(phone)) return res.status(400).json({ message: 'Enter a valid contact phone number' });
  const locale = localeOf(customer.locale);
  if (!['pickup', 'delivery'].includes(body.fulfilment)) return res.status(400).json({ message: 'fulfilment must be pickup or delivery' });
  const address = typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim() : '';
  if (body.fulfilment === 'delivery' && (!address || address.length > 500)) {
    return res.status(400).json({ message: 'A delivery address of up to 500 characters is required' });
  }
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 30) {
    return res.status(400).json({ message: 'Choose between 1 and 30 products' });
  }
  const quantities = new Map();
  for (const item of body.items) {
    if (!mongoose.isValidObjectId(item?.productId) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 50) {
      return res.status(400).json({ message: 'Each order item needs a product ID and quantity from 1 to 50' });
    }
    quantities.set(String(item.productId), (quantities.get(String(item.productId)) || 0) + item.quantity);
  }
  if (quantities.size > 30) return res.status(400).json({ message: 'An order can contain up to 30 unique products' });
  if (!['cash', 'upi', 'card'].includes(body.paymentMethod || 'cash')) {
    return res.status(400).json({ message: 'paymentMethod must be cash, upi, or card' });
  }

  let session;
  try {
    const existing = await AmulCustomerOrder.findOne({ clientOrderId: body.clientOrderId });
    if (existing) return res.status(200).json({ orderId: existing._id, status: existing.status, subtotal: existing.subtotal });
    session = await mongoose.startSession();
    let order;
    await session.withTransaction(async () => {
      const savedCustomer = await AmulCustomer.findOneAndUpdate(
        { phone },
        { $set: {
          name: customer.name.trim(),
          locale,
          marketingOptIn: customer.marketingOptIn === true,
          ...(body.fulfilment === 'delivery' ? { address } : {}),
          preferredFulfilment: body.fulfilment
        } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true, session }
      );
      const products = await AmulProduct.find({
        _id: { $in: Array.from(quantities.keys()) },
        isActive: true
      }).session(session);
      if (products.length !== quantities.size) {
        const error = new Error('One or more products are no longer available');
        error.status = 409;
        throw error;
      }
      const productById = new Map(products.map(product => [String(product._id), product]));
      const lines = [];
      let subtotal = 0;
      for (const [id, quantity] of quantities) {
        const product = productById.get(id);
        const sellableStock = await getSellableStock(product, session);
        if (quantity > sellableStock) {
          const error = new Error(`${product.name} has insufficient non-expired stock`);
          error.status = 409;
          throw error;
        }
        const updated = await AmulProduct.findOneAndUpdate(
          { _id: id, isActive: true, currentStock: { $gte: quantity } },
          { $inc: { currentStock: -quantity } },
          { new: true, session }
        );
        if (!updated) {
          const error = new Error(`${product.name} does not have enough stock`);
          error.status = 409;
          throw error;
        }
        let remaining = quantity;
        const batches = await AmulBatch.find({
          productId: id,
          quantityRemaining: { $gt: 0 },
          expiryDate: { $gte: new Date() }
        })
          .sort({ expiryDate: 1, receivedAt: 1 }).session(session);
        const batchAllocations = [];
        for (const batch of batches) {
          if (!remaining) break;
          const allocated = Math.min(batch.quantityRemaining, remaining);
          batch.quantityRemaining -= allocated;
          remaining -= allocated;
          batchAllocations.push({ batchId: batch._id, quantity: allocated });
          await batch.save({ session });
        }
        const lineTotal = Math.round(product.sellingPrice * quantity * 100) / 100;
        subtotal += lineTotal;
        lines.push({
          productId: product._id,
          name: product.name,
          barcode: product.barcode,
          quantity,
          unitPrice: product.sellingPrice,
          purchasePrice: product.purchasePrice,
          batchAllocations,
          lineTotal
        });
      }
      [order] = await AmulCustomerOrder.create([{
        clientOrderId: body.clientOrderId,
        customerId: savedCustomer._id,
        items: lines,
        subtotal: Math.round(subtotal * 100) / 100,
        fulfilment: body.fulfilment,
        paymentMethod: body.paymentMethod || 'cash',
        deliveryAddress: body.fulfilment === 'delivery' ? address : '',
        note: typeof body.note === 'string' ? body.note.slice(0, 300) : ''
      }], { session });
      await AmulCustomer.updateOne({ _id: savedCustomer._id }, { $set: { lastOrderAt: new Date() } }, { session });
    });
    res.status(201).json({ orderId: order._id, status: order.status, subtotal: order.subtotal });
  } catch (error) {
    if (error?.code === 11000 && typeof body.clientOrderId === 'string') {
      const existing = await AmulCustomerOrder.findOne({ clientOrderId: body.clientOrderId });
      if (existing) {
        return res.status(200).json({ orderId: existing._id, status: existing.status, subtotal: existing.subtotal });
      }
    }
    if (error.status) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: 'Unable to place order right now' });
  } finally {
    if (session) await session.endSession();
  }
};

exports.getManagementOverview = async (req, res) => {
  const now = new Date();
  const season = seasonFor(now.getMonth());
  const next = nextFestival(now);
  try {
    const weather = await currentWeather();
    const products = await AmulProduct.find({ isActive: true }).lean();
    const sales = await AmulSale.find({ createdAt: { $gte: new Date(now.getTime() - 60 * DAY) } })
      .select('items createdAt')
      .lean();
    const sold = new Map();
    for (const sale of sales) {
      for (const item of sale.items) sold.set(String(item.productId), (sold.get(String(item.productId)) || 0) + item.quantity);
    }
    const daysToFestival = Math.ceil((next.date - now) / DAY);
    const forecast = products.map(product => {
      const quantitySold = sold.get(String(product._id)) || 0;
      const dailyAverage = quantitySold / 60;
      const seasonal = seasonalBoost(product, season, weather?.temperatureC, daysToFestival);
      const demand = Math.ceil(dailyAverage * Math.max(product.leadTimeDays || 2, 1) * seasonal);
      return {
        productId: product._id,
        name: product.name,
        category: product.category,
        currentStock: product.currentStock,
        dailyAverage: Number(dailyAverage.toFixed(2)),
        suggestedReorder: Math.max(product.minStock + demand - product.currentStock, 0),
        marginPercent: product.sellingPrice
          ? Number((((product.sellingPrice - product.purchasePrice) / product.sellingPrice) * 100).toFixed(1))
          : 0,
        coldStorage: product.coldStorage || 'ambient',
        storageLitres: product.storageLitres
      };
    }).sort((a, b) => b.suggestedReorder - a.suggestedReorder);

    const expiryCutoff = new Date(now.getTime() + 5 * DAY);
    const [batches, legacyExpiry, orderCustomers] = await Promise.all([
      AmulBatch.find({ quantityRemaining: { $gt: 0 }, expiryDate: { $lte: expiryCutoff } })
        .populate('productId', 'name sellingPrice')
        .sort({ expiryDate: 1 }).lean(),
      AmulProduct.find({ expiryDate: { $ne: null, $lte: expiryCutoff }, currentStock: { $gt: 0 } })
        .select('name expiryDate currentStock sellingPrice')
        .lean(),
      AmulCustomerOrder.aggregate([
        { $match: { status: { $in: ['completed'] } } },
        { $group: {
          _id: '$customerId',
          count: { $sum: 1 },
          latest: { $max: '$createdAt' },
          earliest: { $min: '$createdAt' },
          averageValue: { $avg: '$subtotal' }
        } },
        { $match: { count: { $gte: 2 } } },
        { $sort: { latest: -1 } },
        { $limit: 20 },
        { $lookup: { from: 'amulcustomers', localField: '_id', foreignField: '_id', as: 'customer' } },
        { $unwind: '$customer' },
        { $match: { 'customer.marketingOptIn': true } },
        { $project: { name: '$customer.name', phone: '$customer.phone', count: 1, latest: 1, averageValue: 1 } }
      ])
    ]);

    const coldStorage = {};
    for (const type of ['chiller', 'freezer']) {
      const used = products.filter(product => product.coldStorage === type)
        .reduce((sum, product) => sum + product.currentStock * (product.storageLitres || 0), 0);
      const capacity = Number(process.env[type === 'freezer' ? 'AMUL_FREEZER_CAPACITY_LITRES' : 'AMUL_CHILLER_CAPACITY_LITRES']) ||
        (type === 'freezer' ? 300 : 250);
      coldStorage[type] = { used: Number(used.toFixed(1)), capacity, available: Math.max(Number((capacity - used).toFixed(1)), 0) };
    }

    const volumeLeaders = Array.from(sold.entries())
      .map(([productId, quantity]) => ({ product: products.find(item => String(item._id) === productId), quantity }))
      .filter(item => item.product)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8)
      .map(item => ({ productId: item.product._id, name: item.product.name, quantity: item.quantity }));
    const marginLeaders = products.map(product => ({
      productId: product._id,
      name: product.name,
      quantity: sold.get(String(product._id)) || 0,
      margin: Number((product.sellingPrice - product.purchasePrice).toFixed(2)),
      marginPercent: product.sellingPrice
        ? Number((((product.sellingPrice - product.purchasePrice) / product.sellingPrice) * 100).toFixed(1))
        : 0
    })).sort((a, b) => b.margin - a.margin).slice(0, 8);

    res.json({
      season,
      festival: { name: next.name, date: next.date.toISOString().slice(0, 10) },
      weather,
      forecast,
      expiryAlerts: [
        ...batches.map(batch => ({
          batchId: batch._id,
          productId: batch.productId?._id,
          product: batch.productId?.name || 'Unknown product',
          quantity: batch.quantityRemaining,
          expiryDate: batch.expiryDate,
          daysRemaining: Math.ceil((new Date(batch.expiryDate) - now) / DAY),
          suggestedDiscountPercent: 15
        })),
        ...legacyExpiry.filter(product => !batches.some(batch => String(batch.productId?._id) === String(product._id)))
          .map(product => ({
            productId: product._id,
            product: product.name,
            quantity: product.currentStock,
            expiryDate: product.expiryDate,
            daysRemaining: Math.ceil((new Date(product.expiryDate) - now) / DAY),
            suggestedDiscountPercent: 15,
            batchUntracked: true
          }))
      ],
      coldStorage,
      volumeLeaders,
      marginLeaders,
      repeatCustomers: orderCustomers.map(customer => ({
        ...customer,
        expectedReorderDays: Math.max(
          1,
          Math.round((new Date(customer.latest) - new Date(customer.earliest)) / DAY / Math.max(customer.count - 1, 1))
        )
      }))
    });
  } catch (error) {
    res.status(502).json({ message: error.message || 'Unable to calculate Amul management insights' });
  }
};

exports.getRecommendations = async (req, res) => {
  const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(id => mongoose.isValidObjectId(id)).slice(0, 10) : [];
  const occasion = typeof req.query.occasion === 'string' ? req.query.occasion.slice(0, 40) : '';
  try {
    const source = await AmulProduct.find({ isActive: true, currentStock: { $gt: 0 } })
      .select('name category sellingPrice currentStock tags expiryDate')
      .lean();
    const products = await getSellableProducts(source);
    const cart = products.filter(product => ids.includes(String(product._id)));
    const cartText = normalizeText(cart.map(product => `${product.name} ${product.category}`).join(' '));
    const suggestions = products.filter(product => !ids.includes(String(product._id)) && (
      /ice cream|chocolate|cone|wafer/.test(cartText)
        ? /chocolate|wafer|cone|ice cream/.test(normalizeText(`${product.name} ${product.category} ${(product.tags || []).join(' ')}`))
        : /bread/.test(cartText)
          ? /butter|cheese/.test(normalizeText(`${product.name} ${product.category}`))
          : /milk|paneer/.test(cartText)
            ? /butter|cheese|curd|lassi/.test(normalizeText(`${product.name} ${product.category}`))
            : false
    )).sort((a, b) => b.sellingPrice - a.sellingPrice).slice(0, 4);
    const selected = suggestions.length ? suggestions : products.filter(product => !ids.includes(String(product._id)))
      .sort((a, b) => b.sellingPrice - a.sellingPrice).slice(0, 4);
    res.json({
      occasion,
      suggestions: selected.map(product => ({
        id: product._id, name: product.name, category: product.category,
        price: product.sellingPrice, currentStock: product.currentStock
      }))
    });
  } catch (error) {
    res.status(500).json({ message: 'Unable to generate product suggestions' });
  }
};

exports.generatePromotion = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const locale = localeOf(body.locale);
  const product = typeof body.product === 'string' ? body.product.slice(0, 100) : 'Amul favourites';
  const deal = typeof body.deal === 'string' ? body.deal.slice(0, 120) : 'fresh stock available today';
  try {
    const prompt = `Write one short WhatsApp-ready Amul parlour promotion in ${locale === 'gu' ? 'Gujarati' : locale === 'hi' ? 'Hindi' : 'English'}. Product: ${product}. Offer/fact: ${deal}. Keep it under 240 characters, friendly, truthful, include a call to action, and do not invent discounts or claims. Return only the message.`;
    const generated = await callLanguageModel('You write accurate local retail promotions. Never invent prices, expiry safety claims, offers, or stock facts.', prompt);
    const templates = {
      en: `${product} is available at our Amul Parlour today! ${deal}. Visit us or message to order.`,
      hi: `${product} आज हमारे अमूल पार्लर में उपलब्ध है! ${deal}। ऑर्डर के लिए हमें संदेश भेजें।`,
      gu: `${product} આજે અમારા અમૂલ પાર્લરમાં ઉપલબ્ધ છે! ${deal}. ઓર્ડર કરવા અમને મેસેજ કરો.`
    };
    res.json({ message: (generated || templates[locale]).trim().slice(0, 500), locale });
  } catch (error) {
    res.status(502).json({ message: error.message || 'Unable to generate promotion text' });
  }
};

exports.getCustomerOrders = async (req, res) => {
  const { pagination, error } = getPagination(req);
  if (error) return res.status(400).json({ message: error });
  if (req.query.status && !['placed', 'accepted', 'ready', 'completed', 'cancelled'].includes(req.query.status)) {
    return res.status(400).json({ message: 'status must be placed, accepted, ready, completed, or cancelled' });
  }
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    const [items, total] = await Promise.all([
      AmulCustomerOrder.find(filter).populate('customerId', 'name phone locale')
        .sort({ createdAt: -1, _id: -1 }).skip(pagination?.skip || 0).limit(pagination?.limit || 25).lean(),
      AmulCustomerOrder.countDocuments(filter)
    ]);
    res.json(paginated(items, total, pagination || { page: 1, limit: 25 }));
  } catch {
    res.status(500).json({ message: 'Unable to load customer orders' });
  }
};

exports.updateCustomerOrderStatus = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'A valid order ID is required' });
  const nextStatus = req.body?.status;
  if (!['accepted', 'ready', 'completed', 'cancelled'].includes(nextStatus)) {
    return res.status(400).json({ message: 'status must be accepted, ready, completed, or cancelled' });
  }
  let session;
  try {
    session = await mongoose.startSession();
    let updated;
    await session.withTransaction(async () => {
      const order = await AmulCustomerOrder.findById(req.params.id).session(session);
      if (!order) {
        const error = new Error('Customer order not found');
        error.status = 404;
        throw error;
      }
      const transitions = {
        placed: ['accepted', 'cancelled'],
        accepted: ['ready', 'cancelled'],
        ready: ['completed', 'cancelled'],
        completed: [],
        cancelled: []
      };
      if (!transitions[order.status].includes(nextStatus)) {
        const error = new Error(`Cannot change an order from ${order.status} to ${nextStatus}`);
        error.status = 409;
        throw error;
      }
      if (nextStatus === 'cancelled') {
        for (const item of order.items) {
          await AmulProduct.updateOne({ _id: item.productId }, { $inc: { currentStock: item.quantity } }, { session });
          for (const allocation of item.batchAllocations) {
            await AmulBatch.updateOne(
              { _id: allocation.batchId },
              { $inc: { quantityRemaining: allocation.quantity } },
              { session }
            );
          }
        }
      }
      if (nextStatus === 'completed') {
        const saleId = new mongoose.Types.ObjectId();
        const invoiceNumber = createAmulInvoiceNumber(saleId);
        const items = order.items.map(item => ({
          productId: item.productId,
          name: item.name,
          barcode: item.barcode,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          purchasePrice: item.purchasePrice,
          lineTotal: item.lineTotal,
          batchAllocations: item.batchAllocations
        }));
        const cost = order.items.reduce((sum, item) => sum + item.purchasePrice * item.quantity, 0);
        const sale = new AmulSale({
          _id: saleId,
          invoiceNumber,
          items,
          subtotal: order.subtotal,
          discountAmount: 0,
          totalAmount: order.subtotal,
          grossProfit: order.subtotal - cost,
          paymentMethod: order.paymentMethod,
          customerId: order.customerId,
          channel: 'storefront',
          createdBy: req.user.id,
          createdByName: req.user.name || 'Online customer'
        });
        await sale.save({ session });
        for (const item of order.items) {
          const product = await AmulProduct.findById(item.productId).select('barcode').session(session);
          await AmulStockMovement.create([{
            productId: item.productId,
            productName: item.name,
            barcode: product?.barcode || '',
            type: 'sale',
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            unitCost: item.purchasePrice,
            referenceId: sale._id,
            createdBy: req.user.id,
            createdByName: req.user.name || ''
          }], { session });
        }
        order.set('saleId', saleId);
      }
      order.status = nextStatus;
      order.updatedAt = new Date();
      await order.save({ session });
      updated = order;
    });
    res.json({ orderId: updated._id, status: updated.status });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to update customer order' });
  } finally {
    if (session) await session.endSession();
  }
};
