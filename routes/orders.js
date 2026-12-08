const express = require('express');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const memoryStore = require('../utils/memoryStore');
const { authMiddleware } = require('../middleware/authMiddleware');
const { adminMiddleware } = require('../middleware/adminMiddleware');
const { sanitizationMiddleware, sanitizeQuery } = require('../utils/sanitizer');
const {
  validatePagination,
  validateOrderId,
  validateOrderCreate,
  validateOrderStatusUpdate
} = require('../middleware/validateRequest');
const { sendOrderConfirmation } = require('../utils/email');

const router = express.Router();

// Apply sanitization to all routes
router.use(sanitizationMiddleware);

function loadFallbackProducts() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '../products.json'), 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return [];
  }
}

async function resolveOrderItemsAndTotal(items) {
  const useMemoryStore = mongoose.connection.readyState !== 1;
  const fallbackList = useMemoryStore ? loadFallbackProducts() : [];
  let computedTotal = 0;
  const normalizedItems = [];

  for (const item of items) {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    let unitPrice = Number(item.price) || 0;
    let itemName = item.name || 'Product';
    let itemImage = item.image || '';
    let dbProduct = null;

    if (!useMemoryStore && item.productId !== undefined && item.productId !== null) {
      if (mongoose.Types.ObjectId.isValid(String(item.productId))) {
        dbProduct = await Product.findById(item.productId);
      }
      if (!dbProduct && !Number.isNaN(Number(item.productId))) {
        dbProduct = await Product.findOne({ 'metadata.originalId': Number(item.productId) });
      }
      if (dbProduct) {
        if (typeof dbProduct.stock === 'number' && dbProduct.stock < qty) {
          const err = new Error(`Insufficient stock for ${dbProduct.name}`);
          err.status = 400;
          throw err;
        }
        unitPrice = dbProduct.price;
        itemName = dbProduct.name;
        itemImage = (dbProduct.images && dbProduct.images[0]) || itemImage;
      }
    } else if (useMemoryStore && item.productId !== undefined && item.productId !== null) {
      const found = fallbackList.find(p => String(p.id) === String(item.productId));
      if (found) {
        unitPrice = found.price;
        itemName = found.name;
        itemImage = found.image || itemImage;
      }
    }

    computedTotal += unitPrice * qty;
    normalizedItems.push({
      productId: item.productId,
      name: itemName,
      price: unitPrice,
      quantity: qty,
      image: itemImage,
      _dbProductId: dbProduct ? dbProduct._id : null
    });
  }

  return {
    items: normalizedItems.map(({ _dbProductId, ...rest }) => rest),
    dbUpdates: normalizedItems.filter(i => i._dbProductId).map(i => ({ id: i._dbProductId, quantity: i.quantity })),
    computedTotal: parseFloat(computedTotal.toFixed(2))
  };
}

// Get user orders
router.get('/', authMiddleware, validatePagination, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;

    if (mongoose.connection.readyState !== 1 && memoryStore.isEnabled()) {
      const orders = await memoryStore.findOrdersByUserId(req.user.userId, limit, skip);
      const total = await memoryStore.countOrdersByUserId(req.user.userId);
      return res.json({
        orders,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) }
      });
    }

    const orders = await Order.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Order.countDocuments({ userId: req.user.userId });

    res.json({
      orders,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    next(err);
  }
});

// Get single order
router.get('/:orderId', authMiddleware, validateOrderId, async (req, res, next) => {
  try {
    const orderId = sanitizeQuery(req.params.orderId);

    if (mongoose.connection.readyState !== 1 && memoryStore.isEnabled()) {
      const order = await memoryStore.findOrderById(orderId);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (String(order.userId) !== String(req.user.userId) && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Unauthorized' });
      }
      return res.json(order);
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.userId.toString() !== req.user.userId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    res.json(order);
  } catch (err) {
    next(err);
  }
});

// Create order (idempotent when paymentReference is supplied)
router.post('/', authMiddleware, validateOrderCreate, async (req, res, next) => {
  try {
    const {
      items,
      amount,
      paymentMethod,
      currency = 'NGN',
      paymentReference,
      shippingAddress,
      metadata,
      notes
    } = req.body;

    const cleanShipping = {
      firstName: shippingAddress.firstName,
      lastName: shippingAddress.lastName || '',
      street: shippingAddress.street,
      city: shippingAddress.city,
      state: shippingAddress.state,
      country: shippingAddress.country,
      zipCode: shippingAddress.zipCode,
      phone: shippingAddress.phone
    };

    const useMemoryStore = mongoose.connection.readyState !== 1 && memoryStore.isEnabled();

    if (useMemoryStore) {
      if (paymentReference) {
        for (const existing of memoryStore.orders.values()) {
          if (existing.paymentReference === paymentReference && String(existing.userId) === String(req.user.userId)) {
            existing.shippingAddress = cleanShipping;
            if (notes) existing.notes = notes;
            return res.status(200).json(existing);
          }
        }
      }
      const resolved = await resolveOrderItemsAndTotal(items);
      const order = await memoryStore.createOrder({
        userId: req.user.userId,
        items: resolved.items,
        totalAmount: resolved.computedTotal > 0 ? resolved.computedTotal : amount,
        currency,
        status: paymentReference ? 'completed' : 'pending',
        paymentMethod,
        paymentReference: paymentReference || '',
        shippingAddress: cleanShipping,
        metadata: metadata || {},
        notes: notes || '',
        events: [{ status: 'Order Placed', message: 'Your order has been received and is being processed.', timestamp: new Date() }]
      });
      return res.status(201).json(order);
    }

    if (paymentReference) {
      const existingOrder = await Order.findOne({ paymentReference, userId: req.user.userId });
      if (existingOrder) {
        existingOrder.shippingAddress = cleanShipping;
        if (notes) existingOrder.notes = notes;
        await existingOrder.save();
        return res.status(200).json(existingOrder);
      }
    }

    const resolved = await resolveOrderItemsAndTotal(items);
    const finalTotal = resolved.computedTotal > 0 ? resolved.computedTotal : amount;

    const order = new Order({
      userId: req.user.userId,
      items: resolved.items,
      totalAmount: finalTotal,
      currency,
      status: paymentReference ? 'completed' : 'pending',
      completedAt: paymentReference ? new Date() : undefined,
      paymentMethod,
      paymentReference: paymentReference || '',
      shippingAddress: cleanShipping,
      metadata: metadata || {},
      notes: notes || '',
      events: [{ status: 'Order Placed', message: 'Your order has been received and is being processed.' }]
    });

    await order.save();

    for (const upd of resolved.dbUpdates) {
      await Product.findByIdAndUpdate(upd.id, { $inc: { stock: -upd.quantity } });
    }

    // Fetch user to get email
    const user = await User.findById(req.user.userId);
    if (user && user.email) {
      await sendOrderConfirmation(user.email, order);
    }

    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

// Update order status (admin only)
router.patch('/:orderId/status', adminMiddleware, validateOrderId, validateOrderStatusUpdate, async (req, res, next) => {
  try {
    const orderId = sanitizeQuery(req.params.orderId);

    if (mongoose.connection.readyState !== 1 && memoryStore.isEnabled()) {
      const order = await memoryStore.findOrderById(orderId);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      order.status = req.body.status;
      if (['completed', 'delivered'].includes(order.status)) {
        order.completedAt = new Date();
      }
      order.events = order.events || [];
      order.events.push({
        status: req.body.status.charAt(0).toUpperCase() + req.body.status.slice(1),
        message: `Order status updated to ${req.body.status}`,
        timestamp: new Date()
      });
      return res.json(order);
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    order.status = req.body.status;
    if (['completed', 'delivered'].includes(order.status)) {
      order.completedAt = new Date();
    }

    order.events.push({
      status: req.body.status.charAt(0).toUpperCase() + req.body.status.slice(1),
      message: `Order status updated to ${req.body.status}`
    });

    await order.save();
    res.json(order);
  } catch (err) {
    next(err);
  }
});

// Cancel order
router.delete('/:orderId', authMiddleware, validateOrderId, async (req, res, next) => {
  try {
    const orderId = sanitizeQuery(req.params.orderId);

    if (mongoose.connection.readyState !== 1 && memoryStore.isEnabled()) {
      const order = await memoryStore.findOrderById(orderId);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      if (String(order.userId) !== String(req.user.userId) && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Unauthorized' });
      }
      if (order.status !== 'pending') {
        return res.status(400).json({ error: 'Only pending orders can be cancelled' });
      }
      order.status = 'cancelled';
      order.events = order.events || [];
      order.events.push({ status: 'Cancelled', message: 'Order was cancelled.', timestamp: new Date() });
      return res.json({ message: 'Order cancelled successfully', order });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.userId.toString() !== req.user.userId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    if (order.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending orders can be cancelled' });
    }

    order.status = 'cancelled';
    order.events.push({ status: 'Cancelled', message: 'Order was cancelled by user.' });
    await order.save();

    // Restore product stock if applicable
    for (const item of order.items || []) {
      if (item.productId && mongoose.Types.ObjectId.isValid(String(item.productId))) {
        await Product.findByIdAndUpdate(item.productId, { $inc: { stock: item.quantity || 1 } });
      } else if (item.productId && !Number.isNaN(Number(item.productId))) {
        await Product.findOneAndUpdate({ 'metadata.originalId': Number(item.productId) }, { $inc: { stock: item.quantity || 1 } });
      }
    }

    res.json({ message: 'Order cancelled successfully', order });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
