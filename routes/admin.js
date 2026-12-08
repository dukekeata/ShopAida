const express = require('express');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const LoginAttempt = require('../models/LoginAttempt');
const memoryStore = require('../utils/memoryStore');
const { adminMiddleware } = require('../middleware/adminMiddleware');
const { sanitizationMiddleware } = require('../utils/sanitizer');
const { validatePagination } = require('../middleware/validateRequest');

const router = express.Router();
router.use(sanitizationMiddleware);

function loadFallbackProducts() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '../products.json'), 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return [];
  }
}

router.get('/', adminMiddleware, (req, res) => {
  res.json({
    message: 'Admin API available',
    routes: [
      '/api/admin/overview',
      '/api/admin/orders',
      '/api/admin/products',
      '/api/admin/activity',
      '/api/admin/users'
    ]
  });
});

router.get('/overview', adminMiddleware, async (req, res, next) => {
  try {
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
    let totalProducts = 0;
    let totalOrders = 0;
    let totalUsers = 0;
    let recentOrders = [];
    let totalRevenue = 0;
    let avgOrderValue = 0;
    let recentLoginAttempts = [];
    let failedLoginAttempts = 0;

    if (useMemoryStore) {
      totalProducts = memoryStore.products.size || loadFallbackProducts().length;
      totalOrders = memoryStore.orders.size;
      totalUsers = memoryStore.users.size;
      recentOrders = Array.from(memoryStore.orders.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 10);
      totalRevenue = Array.from(memoryStore.orders.values()).reduce((sum, order) => sum + (order.totalAmount || 0), 0);
      avgOrderValue = totalOrders ? totalRevenue / totalOrders : 0;
      recentLoginAttempts = await memoryStore.findLoginAttempts({ limit: 10 });
      failedLoginAttempts = await memoryStore.countLoginAttempts(attempt => !attempt.success && attempt.timestamp >= new Date(Date.now() - 24 * 60 * 60 * 1000));
    } else {
      totalProducts = await Product.countDocuments();
      totalOrders = await Order.countDocuments();
      totalUsers = await User.countDocuments();
      recentOrders = await Order.find()
        .sort({ createdAt: -1 })
        .limit(10);

      const revenueResult = await Order.aggregate([
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$totalAmount' },
            avgOrderValue: { $avg: '$totalAmount' }
          }
        }
      ]);

      recentLoginAttempts = await LoginAttempt.find()
        .sort({ timestamp: -1 })
        .limit(10);

      failedLoginAttempts = await LoginAttempt.countDocuments({
        success: false,
        timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
      });

      totalRevenue = revenueResult[0]?.totalRevenue || 0;
      avgOrderValue = revenueResult[0]?.avgOrderValue || 0;
    }

    res.json({
      totalProducts,
      totalOrders,
      totalUsers,
      totalRevenue,
      avgOrderValue,
      failedLoginAttempts,
      recentOrders,
      recentLoginAttempts
    });
  } catch (err) {
    next(err);
  }
});

router.get('/activity', adminMiddleware, validatePagination, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    let attempts = [];
    let total = 0;

    if (useMemoryStore) {
      attempts = await memoryStore.findLoginAttempts({ limit, skip });
      total = await memoryStore.countLoginAttempts();
    } else {
      attempts = await LoginAttempt.find()
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit);
      total = await LoginAttempt.countDocuments();
    }

    res.json({
      attempts,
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

router.get('/orders', adminMiddleware, validatePagination, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      const all = Array.from(memoryStore.orders.values()).sort((a, b) => b.createdAt - a.createdAt);
      const total = all.length;
      const orders = all.slice(skip, skip + limit);
      return res.json({
        orders,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) }
      });
    }

    const orders = await Order.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Order.countDocuments();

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

router.get('/products', adminMiddleware, validatePagination, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      const all = memoryStore.products.size
        ? Array.from(memoryStore.products.values())
        : loadFallbackProducts();
      const total = all.length;
      const products = all.slice(skip, skip + limit);
      return res.json({
        products,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) }
      });
    }

    const products = await Product.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Product.countDocuments();

    res.json({
      products,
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

// Manage Users
router.get('/users', adminMiddleware, validatePagination, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    let users = [];
    let total = 0;

    if (useMemoryStore) {
      users = Array.from(memoryStore.users.values()).map(u => memoryStore.getUserData(u));
      total = users.length;
      users = users.slice(skip, skip + limit);
    } else {
      users = await User.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);
      total = await User.countDocuments();
    }

    res.json({
      users,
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

router.patch('/users/:userId/role', adminMiddleware, async (req, res, next) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Role must be user or admin' });
    }

    const { userId } = req.params;
    if (String(userId) === String(req.user.userId) && role !== 'admin') {
      return res.status(400).json({ error: 'You cannot demote your own admin account' });
    }

    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      const u = await memoryStore.findUserById(userId);
      if (!u) return res.status(404).json({ error: 'User not found' });
      u.role = role;
      return res.json({ message: 'Role updated successfully', user: memoryStore.getUserData(u) });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    user.role = role;
    await user.save();

    res.json({ message: 'Role updated successfully', user: user.toJSON() });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:userId/status', adminMiddleware, async (req, res, next) => {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'isActive must be a boolean' });
    }

    const { userId } = req.params;
    if (String(userId) === String(req.user.userId) && !isActive) {
      return res.status(400).json({ error: 'You cannot deactivate your own account' });
    }

    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
    if (useMemoryStore) {
      const u = await memoryStore.findUserById(userId);
      if (!u) return res.status(404).json({ error: 'User not found' });
      u.isActive = isActive;
      return res.json({ message: 'User status updated', user: memoryStore.getUserData(u) });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    user.isActive = isActive;
    await user.save();
    res.json({ message: 'User status updated', user: user.toJSON() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
