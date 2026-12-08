const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const memoryStore = require('../utils/memoryStore');
const { generateToken } = require('../utils/jwt');

const router = express.Router();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const FACEBOOK_APP_ID = process.env.FACEBOOK_APP_ID || '';
const FACEBOOK_APP_SECRET = process.env.FACEBOOK_APP_SECRET || '';
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || 'http://localhost:5500';

function isConfigured(value, placeholderPrefix) {
  return Boolean(value && !value.startsWith(placeholderPrefix));
}

// In production, use Redis
const oauthStateStore = new Map();

function createOAuthState(redirect) {
  const state = crypto.randomBytes(16).toString('hex');
  oauthStateStore.set(state, {
    redirect,
    createdAt: Date.now(),
    expiresAt: Date.now() + 10 * 60 * 1000
  });
  return state;
}

function consumeOAuthState(state) {
  const entry = oauthStateStore.get(state);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    oauthStateStore.delete(state);
    return null;
  }
  oauthStateStore.delete(state);
  return entry;
}

function getBaseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

async function findOrCreateOAuthUser({ email, name, provider, oauthId }) {
  const normalizedEmail = (email || '').toLowerCase().trim();
  const useMemoryStore = mongoose.connection.readyState !== 1;
  if (useMemoryStore) {
    let user = await memoryStore.findUserByEmail(normalizedEmail);
    if (!user) {
      user = await memoryStore.createUser({
        email: normalizedEmail,
        password: crypto.randomBytes(24).toString('hex'),
        firstName: name.split(' ')[0] || '',
        lastName: name.split(' ').slice(1).join(' ') || ''
      });
      user.oauthProvider = provider;
      user.oauthId = oauthId;
      user.emailVerified = true;
    }
    return user;
  }

  let user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    user = new User({
      email: normalizedEmail,
      firstName: name.split(' ')[0] || '',
      lastName: name.split(' ').slice(1).join(' ') || '',
      oauthProvider: provider,
      oauthId,
      emailVerified: true
    });
    await user.save();
  }
  return user;
}

// Google OAuth
router.get('/google', (req, res) => {
  if (!isConfigured(GOOGLE_CLIENT_ID, 'your-google') || !isConfigured(GOOGLE_CLIENT_SECRET, 'your-google')) {
    return res.status(500).json({ error: 'Google OAuth not configured' });
  }

  const redirect = req.query.redirect || `${PUBLIC_BASE_URL}/auth-success.html`;
  const state = createOAuthState(redirect);
  const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const stateEntry = consumeOAuthState(state);

    if (!stateEntry) {
      return res.redirect(`${PUBLIC_BASE_URL}/login.html?error=invalid_state`);
    }

    const redirectUri = `${getBaseUrl(req)}/auth/google/callback`;
    const tokenParams = new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    });

    const tokenResp = await axios.post('https://oauth2.googleapis.com/token', tokenParams.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });

    const idToken = tokenResp.data.id_token || '';
    const payload = idToken.split('.')[1]
      ? JSON.parse(Buffer.from(idToken.split('.')[1], 'base64').toString('utf8'))
      : {};

    const email = payload.email || '';
    const name = payload.name || '';
    const oauthId = payload.sub || '';
    if (!email) {
      return res.redirect(`${PUBLIC_BASE_URL}/login.html?error=missing_email`);
    }

    const user = await findOrCreateOAuthUser({ email, name, provider: 'google', oauthId });
    const token = generateToken(user._id, user.email, user.role || 'user');
    const successUrl = new URL(stateEntry.redirect);
    successUrl.searchParams.set('token', token);
    successUrl.searchParams.set('provider', 'google');
    res.redirect(successUrl.toString());
  } catch (err) {
    console.error('Google OAuth error:', err.message);
    res.redirect(`${PUBLIC_BASE_URL}/login.html?error=oauth_failed`);
  }
});

// Facebook OAuth
router.get('/facebook', (req, res) => {
  if (!isConfigured(FACEBOOK_APP_ID, 'your-facebook') || !isConfigured(FACEBOOK_APP_SECRET, 'your-facebook')) {
    return res.status(500).json({ error: 'Facebook OAuth not configured' });
  }

  const redirect = req.query.redirect || `${PUBLIC_BASE_URL}/auth-success.html`;
  const state = createOAuthState(redirect);
  const redirectUri = `${getBaseUrl(req)}/auth/facebook/callback`;

  const params = new URLSearchParams({
    client_id: FACEBOOK_APP_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'email,public_profile',
    state
  });

  res.redirect(`https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`);
});

router.get('/facebook/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const stateEntry = consumeOAuthState(state);

    if (!stateEntry) {
      return res.redirect(`${PUBLIC_BASE_URL}/login.html?error=invalid_state`);
    }

    const redirectUri = `${getBaseUrl(req)}/auth/facebook/callback`;
    const tokenUrl = new URL('https://graph.facebook.com/v19.0/oauth/access_token');
    tokenUrl.searchParams.set('client_id', FACEBOOK_APP_ID);
    tokenUrl.searchParams.set('client_secret', FACEBOOK_APP_SECRET);
    tokenUrl.searchParams.set('redirect_uri', redirectUri);
    tokenUrl.searchParams.set('code', code);

    const tokenResp = await axios.get(tokenUrl.toString());
    const accessToken = tokenResp.data.access_token;

    const profileUrl = new URL('https://graph.facebook.com/me');
    profileUrl.searchParams.set('fields', 'id,name,email');
    profileUrl.searchParams.set('access_token', accessToken);
    const profileResp = await axios.get(profileUrl.toString());

    const email = profileResp.data.email || '';
    const name = profileResp.data.name || '';
    const oauthId = profileResp.data.id || '';
    if (!email) {
      return res.redirect(`${PUBLIC_BASE_URL}/login.html?error=missing_email`);
    }

    const user = await findOrCreateOAuthUser({ email, name, provider: 'facebook', oauthId });
    const token = generateToken(user._id, user.email, user.role || 'user');
    const successUrl = new URL(stateEntry.redirect);
    successUrl.searchParams.set('token', token);
    successUrl.searchParams.set('provider', 'facebook');
    res.redirect(successUrl.toString());
  } catch (err) {
    console.error('Facebook OAuth error:', err.message);
    res.redirect(`${PUBLIC_BASE_URL}/login.html?error=oauth_failed`);
  }
});

module.exports = router;
