const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const Stripe = require('stripe');
const Order = require('../models/Order');
const User = require('../models/User');
const memoryStore = require('../utils/memoryStore');
const { authMiddleware } = require('../middleware/authMiddleware');
const { sanitizationMiddleware, sanitizeNumber, sanitizeQuery } = require('../utils/sanitizer');
const {
  validatePayPalCreateOrder,
  validatePayPalCaptureOrder,
  validatePaystackInitialize,
  validatePaystackVerify,
  validateStripeCreatePaymentIntent
} = require('../middleware/validateRequest');
const { sendOrderConfirmation } = require('../utils/email');

const router = express.Router();

// Apply sanitization to all routes
router.use(sanitizationMiddleware);

function isConfigured(val, placeholders = ['your-', 'sb-clientid', 'sb-secret']) {
  if (!val || typeof val !== 'string') return false;
  return !placeholders.some(p => val.startsWith(p));
}

const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID || '';
const PAYPAL_SECRET = process.env.PAYPAL_SECRET || '';
const PAYPAL_ENV = process.env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox';
const PAYPAL_BASE = PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const PAYSTACK_PUBLIC_KEY = process.env.PAYSTACK_PUBLIC_KEY || '';
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_PUBLIC_KEY = process.env.STRIPE_PUBLIC_KEY || '';
const stripe = isConfigured(STRIPE_SECRET_KEY) ? Stripe(STRIPE_SECRET_KEY) : null;

async function recordIdempotentPaidOrder({ userId, items, totalAmount, currency, paymentMethod, paymentReference, shippingAddress, metadata, message }) {
  const useMemoryStore = mongoose.connection.readyState !== 1 && memoryStore.isEnabled();
  if (useMemoryStore) {
    for (const existing of memoryStore.orders.values()) {
      if (existing.paymentReference === paymentReference) {
        return existing;
      }
    }
    return memoryStore.createOrder({
      userId,
      items: items || [],
      totalAmount,
      currency: currency || 'NGN',
      paymentMethod,
      paymentReference,
      status: 'completed',
      completedAt: new Date(),
      shippingAddress: shippingAddress || {},
      metadata: metadata || {},
      events: [{ status: 'Order Placed', message, timestamp: new Date() }]
    });
  }

  let order = await Order.findOne({ paymentReference });
  if (order) {
    if (shippingAddress && (!order.shippingAddress || !order.shippingAddress.street)) {
      order.shippingAddress = shippingAddress;
      await order.save();
    }
    return order;
  }

  order = new Order({
    userId,
    items: items || [],
    totalAmount,
    currency: currency || 'NGN',
    paymentMethod,
    paymentReference,
    status: 'completed',
    completedAt: new Date(),
    shippingAddress: shippingAddress || {},
    metadata: metadata || {},
    events: [{ status: 'Order Placed', message }]
  });
  await order.save();

  if (userId) {
    const user = await User.findById(userId);
    if (user && user.email) {
      await sendOrderConfirmation(user.email, order);
    }
  }
  return order;
}

// Public payment gateway configuration (never expose secret keys)
router.get('/config', (req, res) => {
  res.json({
    currency: 'NGN',
    stripeEnabled: isConfigured(STRIPE_SECRET_KEY),
    stripePublicKey: isConfigured(STRIPE_PUBLIC_KEY) ? STRIPE_PUBLIC_KEY : '',
    paystackEnabled: isConfigured(PAYSTACK_SECRET_KEY) && isConfigured(PAYSTACK_PUBLIC_KEY),
    paystackPublicKey: isConfigured(PAYSTACK_PUBLIC_KEY) ? PAYSTACK_PUBLIC_KEY : '',
    paypalEnabled: isConfigured(PAYPAL_CLIENT_ID) && isConfigured(PAYPAL_SECRET),
    paypalClientId: isConfigured(PAYPAL_CLIENT_ID) ? PAYPAL_CLIENT_ID : ''
  });
});

async function getPayPalAccessToken() {
  if (!isConfigured(PAYPAL_CLIENT_ID) || !isConfigured(PAYPAL_SECRET)) {
    const err = new Error('PayPal is not configured');
    err.status = 500;
    throw err;
  }

  const params = new URLSearchParams();
  params.append('grant_type', 'client_credentials');

  const resp = await axios.post(`${PAYPAL_BASE}/v1/oauth2/token`, params.toString(), {
    auth: { username: PAYPAL_CLIENT_ID, password: PAYPAL_SECRET },
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  });

  return resp.data.access_token;
}

// PayPal create order
router.post('/paypal/create-order', authMiddleware, validatePayPalCreateOrder, async (req, res, next) => {
  try {
    const { amount, currency = 'USD' } = req.body;
    const sanitizedAmount = sanitizeNumber(amount);

    const accessToken = await getPayPalAccessToken();
    const resp = await axios.post(
      `${PAYPAL_BASE}/v2/checkout/orders`,
      {
        intent: 'CAPTURE',
        purchase_units: [
          { amount: { currency_code: currency, value: sanitizedAmount.toFixed(2) } }
        ]
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    res.json({ id: resp.data.id });
  } catch (err) {
    next(err);
  }
});

// PayPal capture order
router.post('/paypal/capture-order', authMiddleware, validatePayPalCaptureOrder, async (req, res, next) => {
  try {
    const { orderID, amount, items = [], shippingAddress } = req.body;
    const sanitizedOrderID = sanitizeQuery(orderID);

    const accessToken = await getPayPalAccessToken();
    const resp = await axios.post(
      `${PAYPAL_BASE}/v2/checkout/orders/${sanitizedOrderID}/capture`,
      {},
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    let order = null;
    if (resp.data.status === 'COMPLETED') {
      const capturedValue = resp.data?.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.value;
      const capturedCurrency = resp.data?.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.currency_code || 'USD';
      order = await recordIdempotentPaidOrder({
        userId: req.user.userId,
        items,
        totalAmount: amount || Number(capturedValue) || 0,
        currency: capturedCurrency,
        paymentMethod: 'paypal',
        paymentReference: sanitizedOrderID,
        shippingAddress,
        message: 'Payment successful via PayPal. Order confirmed.'
      });
    }

    res.json({ ...resp.data, order });
  } catch (err) {
    next(err);
  }
});

// Paystack initialize
router.post('/paystack/initialize', authMiddleware, validatePaystackInitialize, async (req, res, next) => {
  try {
    if (!isConfigured(PAYSTACK_SECRET_KEY)) {
      return res.status(500).json({ error: 'Paystack not configured' });
    }

    const { amount, currency = 'NGN', metadata } = req.body;
    const sanitizedAmount = Math.round(sanitizeNumber(amount) * 100); // Paystack expects amount in kobo

    const resp = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      {
        email: req.user.email,
        amount: sanitizedAmount,
        currency,
        channels: ['card', 'bank', 'bank_transfer', 'ussd'],
        metadata: {
          userId: req.user.userId,
          ...metadata
        }
      },
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } }
    );

    res.json(resp.data);
  } catch (err) {
    next(err);
  }
});

// Paystack verify
router.get('/paystack/verify/:reference', authMiddleware, validatePaystackVerify, async (req, res, next) => {
  try {
    if (!isConfigured(PAYSTACK_SECRET_KEY)) {
      return res.status(500).json({ error: 'Paystack not configured' });
    }

    const reference = sanitizeQuery(req.params.reference);
    const resp = await axios.get(
      `https://api.paystack.co/transaction/verify/${reference}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } }
    );

    let order = null;
    if (resp.data?.data?.status === 'success') {
      order = await recordIdempotentPaidOrder({
        userId: req.user.userId,
        items: resp.data.data.metadata?.items || [],
        totalAmount: resp.data.data.amount / 100,
        currency: resp.data.data.currency || 'NGN',
        paymentMethod: 'paystack',
        paymentReference: reference,
        shippingAddress: resp.data.data.metadata?.shippingAddress,
        metadata: resp.data.data.metadata,
        message: 'Payment successful via Paystack. Order confirmed.'
      });
    }

    res.json({ ...resp.data, order });
  } catch (err) {
    next(err);
  }
});

// Stripe create payment intent
router.post(
  '/stripe/create-payment-intent',
  authMiddleware,
  validateStripeCreatePaymentIntent,
  async (req, res, next) => {
    try {
      if (!stripe) {
        return res.status(500).json({ error: 'Stripe is not configured' });
      }

      const { amount, currency = 'NGN', items = [] } = req.body;
      const minorAmount = Math.round(sanitizeNumber(amount) * 100);

      const paymentIntent = await stripe.paymentIntents.create({
        amount: minorAmount,
        currency: String(currency).toLowerCase(),
        metadata: {
          userId: String(req.user.userId),
          items: JSON.stringify(items).slice(0, 490)
        }
      });

      res.json({ clientSecret: paymentIntent.client_secret, id: paymentIntent.id });
    } catch (err) {
      next(err);
    }
  }
);

// Stripe webhook endpoint
router.post('/stripe/webhook', async (req, res, next) => {
  try {
    if (!stripe) {
      return res.status(500).json({ error: 'Stripe is not configured' });
    }

    const signature = req.headers['stripe-signature'];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!webhookSecret) {
      return res.status(500).json({ error: 'Stripe webhook secret is not configured' });
    }

    if (!signature) {
      return res.status(400).json({ error: 'Stripe signature header missing' });
    }

    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));
    const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

    if (event.type === 'payment_intent.succeeded') {
      const paymentIntent = event.data.object;
      const metadata = paymentIntent.metadata || {};
      let items = [];
      try {
        items = metadata.items ? JSON.parse(metadata.items) : [];
      } catch (e) {
        items = [];
      }

      await recordIdempotentPaidOrder({
        userId: metadata.userId || null,
        items,
        totalAmount: paymentIntent.amount_received / 100,
        currency: (paymentIntent.currency || 'ngn').toUpperCase(),
        paymentMethod: 'stripe',
        paymentReference: paymentIntent.id,
        metadata,
        message: 'Payment successful via Stripe. Order confirmed.'
      });
    }

    res.json({ received: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
