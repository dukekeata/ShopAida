const express = require('express');
const Product = require('../models/Product');
const { adminMiddleware } = require('../middleware/adminMiddleware');
const { sanitizationMiddleware, sanitizeQuery } = require('../utils/sanitizer');
const {
  validateProductCreate,
  validateProductUpdate,
  validateProductQuery
} = require('../middleware/validateRequest');

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');

const router = express.Router();

router.use(sanitizationMiddleware);

function loadFallbackProducts() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '../products.json'), 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Fallback products.json read error:', err.message);
    return [];
  }
}

router.get('/', validateProductQuery, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 10);
    const skip = (page - 1) * limit;

    if (mongoose.connection.readyState !== 1) {
      let fileProducts = loadFallbackProducts();
      if (req.query.category) {
        const cat = sanitizeQuery(req.query.category);
        fileProducts = fileProducts.filter(p => p.category === cat);
      }
      if (req.query.tags) {
        const tags = req.query.tags.split(',').map(t => t.trim().toLowerCase());
        fileProducts = fileProducts.filter(p => p.subcategory && tags.includes(p.subcategory.toLowerCase()));
      }
      if (req.query.search) {
        const q = sanitizeQuery(req.query.search).toLowerCase();
        fileProducts = fileProducts.filter(p =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
        );
      }
      const total = fileProducts.length;
      const paged = fileProducts.slice(skip, skip + limit);
      return res.json({
        products: paged,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) }
      });
    }

    const filters = { isActive: true };

    if (req.query.category) {
      filters.category = sanitizeQuery(req.query.category);
    }

    if (req.query.tags) {
      filters.tags = { $in: req.query.tags.split(',').map(tag => tag.trim()) };
    }

    if (req.query.search) {
      filters.$text = { $search: sanitizeQuery(req.query.search) };
    }

    const products = await Product.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Product.countDocuments(filters);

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

router.get('/categories', async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      const categories = [...new Set(loadFallbackProducts().map(p => p.category).filter(Boolean))];
      return res.json({ categories });
    }
    const categories = await Product.distinct('category', { isActive: true });
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

router.get('/tags', async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      const tags = [...new Set(loadFallbackProducts().map(p => p.subcategory).filter(Boolean))];
      return res.json({ tags });
    }
    const tags = await Product.distinct('tags', { isActive: true });
    res.json({ tags });
  } catch (err) {
    next(err);
  }
});

router.get('/:productId', async (req, res, next) => {
  try {
    const productId = sanitizeQuery(req.params.productId);

    if (mongoose.connection.readyState !== 1) {
      const found = loadFallbackProducts().find(p => String(p.id) === String(productId));
      if (!found) return res.status(404).json({ error: 'Product not found' });
      return res.json(found);
    }

    let product = null;
    if (mongoose.Types.ObjectId.isValid(productId)) {
      product = await Product.findById(productId);
    }
    if (!product && !Number.isNaN(Number(productId))) {
      product = await Product.findOne({ 'metadata.originalId': Number(productId) });
    }

    if (!product || !product.isActive) {
      return res.status(404).json({ error: 'Product not found' });
    }

    res.json(product);
  } catch (err) {
    next(err);
  }
});

router.post('/', adminMiddleware, validateProductCreate, async (req, res, next) => {
  try {
    const product = new Product({
      name: req.body.name,
      description: req.body.description || '',
      price: req.body.price,
      currency: req.body.currency || 'NGN',
      category: req.body.category || 'General',
      tags: req.body.tags || [],
      images: req.body.images || [],
      stock: req.body.stock !== undefined ? req.body.stock : 0,
      isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : true,
      metadata: req.body.metadata || {}
    });

    await product.save();
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put('/:productId', adminMiddleware, validateProductUpdate, async (req, res, next) => {
  try {
    const productId = sanitizeQuery(req.params.productId);
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(404).json({ error: 'Product not found' });
    }
    const updates = {
      name: req.body.name,
      description: req.body.description,
      price: req.body.price,
      currency: req.body.currency,
      category: req.body.category,
      tags: req.body.tags,
      images: req.body.images,
      stock: req.body.stock,
      isActive: req.body.isActive,
      metadata: req.body.metadata
    };

    const product = await Product.findByIdAndUpdate(productId, updates, {
      new: true,
      runValidators: true,
      omitUndefined: true
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    res.json(product);
  } catch (err) {
    next(err);
  }
});

router.delete('/:productId', adminMiddleware, async (req, res, next) => {
  try {
    const productId = sanitizeQuery(req.params.productId);
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(404).json({ error: 'Product not found' });
    }
    const product = await Product.findByIdAndDelete(productId);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    res.json({ message: 'Product deleted successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
