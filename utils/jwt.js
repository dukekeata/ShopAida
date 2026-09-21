// utils/jwt.js - JWT utilities
const jwt = require('jsonwebtoken');

const DEFAULT_JWT_SECRET = process.env.JWT_SECRET || 'shopaida_default_jwt_secret_key_2026_fallback';

const generateToken = (userId, email, role = 'user', expiresIn = process.env.JWT_EXPIRY || '7d') => {
  return jwt.sign(
    { userId, email, role },
    DEFAULT_JWT_SECRET,
    { expiresIn }
  );
};

const verifyToken = (token) => {
  return jwt.verify(token, DEFAULT_JWT_SECRET);
};

module.exports = {
  generateToken,
  verifyToken
};
