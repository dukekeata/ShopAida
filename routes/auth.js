const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const LoginAttempt = require('../models/LoginAttempt');
const { authMiddleware } = require('../middleware/authMiddleware');
const { generateToken } = require('../utils/jwt');
const { sanitizationMiddleware, sanitizeEmail } = require('../utils/sanitizer');
const {
  validateRegister,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
  validateChangePassword,
  validateProfileUpdate
} = require('../middleware/validateRequest');
const { sendPasswordResetEmail, sendVerificationEmail } = require('../utils/email');
const memoryStore = require('../utils/memoryStore');

const router = express.Router();

// Apply sanitization to all routes
router.use(sanitizationMiddleware);

async function recordLoginAttempt({ email, userId, success, ip, userAgent }) {
  const attemptData = {
    email: email || '',
    userId: userId || null,
    success: Boolean(success),
    ip: ip || '',
    userAgent: userAgent || '',
    timestamp: new Date()
  };

  const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
  if (useMemoryStore) {
    return memoryStore.createLoginAttempt(attemptData);
  }

  return LoginAttempt.create(attemptData);
}

function setAuthCookie(res, token) {
  res.cookie('authToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

// Register
router.post('/register', validateRegister, async (req, res, next) => {
  try {
    const { email, password, firstName, lastName } = req.body;
    const sanitizedEmail = sanitizeEmail(email);

    // Check if MongoDB is available
    const useMemoryStore = mongoose.connection.readyState !== 1;



    if (useMemoryStore) {
      // Use in-memory storage (development without MongoDB)
      const existingUser = await memoryStore.findUserByEmail(sanitizedEmail);
      if (existingUser) {
        return res.status(400).json({ error: 'Email already registered' });
      }

      const user = await memoryStore.createUser({
        email: sanitizedEmail,
        password,
        firstName: firstName || '',
        lastName: lastName || ''
      });

      const verificationToken = crypto.randomBytes(32).toString('hex');
      user.emailVerificationToken = verificationToken;
      user.emailVerificationExpiry = new Date(Date.now() + 24 * 3600000);
      const baseUrl = (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${verificationToken}`;
      const verificationDelivery = await sendVerificationEmail(user.email, verifyUrl);

      const token = generateToken(user._id, user.email, user.role || 'user');
      setAuthCookie(res, token);

      res.status(201).json({
        message: verificationDelivery?.delivered
          ? 'User registered successfully. Verification email sent.'
          : 'User registered successfully. Verification email could not be sent.',
        token,
        user: memoryStore.getUserData(user)
      });
    } else {
      // Use MongoDB
      const existingUser = await User.findOne({ email: sanitizedEmail });
      if (existingUser) {
        return res.status(400).json({ error: 'Email already registered' });
      }

      const user = new User({
        email: sanitizedEmail,
        password,
        firstName: firstName || '',
        lastName: lastName || '',
        oauthProvider: 'local',
        role: 'user'
      });

      const verificationToken = crypto.randomBytes(32).toString('hex');
      user.emailVerificationToken = verificationToken;
      user.emailVerificationExpiry = new Date(Date.now() + 24 * 3600000);
      await user.save();

      const baseUrl = (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${verificationToken}`;
      const verificationDelivery = await sendVerificationEmail(user.email, verifyUrl);

      const token = generateToken(user._id, user.email, user.role || 'user');
      setAuthCookie(res, token);

      res.status(201).json({
        message: verificationDelivery?.delivered
          ? 'User registered successfully. Verification email sent.'
          : 'User registered successfully. Verification email could not be sent.',
        token,
        user: user.toJSON()
      });
    }
  } catch (err) {
    next(err);
  }
});

// Login
router.post('/login', validateLogin, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const sanitizedEmail = sanitizeEmail(email);

    // Check if MongoDB is available
    const useMemoryStore = mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      // Use in-memory storage
      const user = await memoryStore.findUserByEmail(sanitizedEmail);
      if (!user) {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: null,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const isMatch = await memoryStore.comparePassword(password, user.password);
      if (!isMatch) {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: user._id || user.id,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      if (!user.isActive) {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: user._id || user.id,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(403).json({ error: 'Account is disabled' });
      }

      const token = generateToken(user._id, user.email, user.role || 'user');
      setAuthCookie(res, token);

      await recordLoginAttempt({
        email: sanitizedEmail,
        userId: user._id || user.id,
        success: true,
        ip: req.ip,
        userAgent: req.headers['user-agent'] || ''
      });

      res.json({
        message: 'Login successful',
        token,
        user: memoryStore.getUserData(user)
      });
    } else {
      // Use MongoDB
      const user = await User.findOne({ email: sanitizedEmail }).select('+password');
      if (!user || user.oauthProvider !== 'local') {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: null,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: user._id,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      if (!user.isActive) {
        await recordLoginAttempt({
          email: sanitizedEmail,
          userId: user._id,
          success: false,
          ip: req.ip,
          userAgent: req.headers['user-agent'] || ''
        });
        return res.status(403).json({ error: 'Account is disabled' });
      }

      const token = generateToken(user._id, user.email, user.role || 'user');
      setAuthCookie(res, token);

      await recordLoginAttempt({
        email: sanitizedEmail,
        userId: user._id,
        success: true,
        ip: req.ip,
        userAgent: req.headers['user-agent'] || ''
      });

      res.json({
        message: 'Login successful',
        token,
        user: user.toJSON()
      });
    }
  } catch (err) {
    next(err);
  }
});

// Logout
router.post('/logout', (req, res) => {
  res.clearCookie('authToken');
  res.json({ message: 'Logged out successfully' });
});

// Current user
router.get('/me', authMiddleware, async (req, res, next) => {
  try {
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      const user = await memoryStore.findUserById(req.user.userId);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      res.json(memoryStore.getUserData(user));
    } else {
      const user = await User.findById(req.user.userId);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      res.json(user.toJSON());
    }
  } catch (err) {
    next(err);
  }
});

// Update Profile
router.put('/me', authMiddleware, validateProfileUpdate, async (req, res, next) => {
  try {
    const { firstName, lastName, phone, address } = req.body;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    const cleanAddress = address && typeof address === 'object' ? {
      street: address.street ?? '',
      city: address.city ?? '',
      state: address.state ?? '',
      country: address.country ?? '',
      zipCode: address.zipCode ?? ''
    } : undefined;

    if (useMemoryStore) {
      const user = await memoryStore.findUserById(req.user.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (firstName !== undefined) user.firstName = firstName;
      if (lastName !== undefined) user.lastName = lastName;
      if (phone !== undefined) user.phone = phone;
      if (cleanAddress !== undefined) user.address = { ...(user.address || {}), ...cleanAddress };
      user.updatedAt = new Date();
      return res.json({ message: 'Profile updated successfully', user: memoryStore.getUserData(user) });
    }

    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (firstName !== undefined) user.firstName = firstName;
    if (lastName !== undefined) user.lastName = lastName;
    if (phone !== undefined) user.phone = phone;
    if (cleanAddress !== undefined) user.address = { ...(user.address || {}), ...cleanAddress };
    await user.save();

    res.json({ message: 'Profile updated successfully', user: user.toJSON() });
  } catch (err) {
    next(err);
  }
});

// Change Password
router.put('/change-password', authMiddleware, validateChangePassword, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      const user = await memoryStore.findUserById(req.user.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const isMatch = await memoryStore.comparePassword(currentPassword, user.password);
      if (!isMatch) return res.status(400).json({ error: 'Current password is incorrect' });
      const salt = await bcrypt.genSalt(10);
      user.password = await bcrypt.hash(newPassword, salt);
      user.updatedAt = new Date();
      return res.json({ message: 'Password updated successfully' });
    }

    const user = await User.findById(req.user.userId).select('+password');
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.oauthProvider !== 'local' || !user.password) {
      return res.status(400).json({ error: 'Password cannot be changed for OAuth accounts' });
    }
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) return res.status(400).json({ error: 'Current password is incorrect' });

    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
});

// Request Email Verification
router.post('/request-verification', authMiddleware, async (req, res, next) => {
  try {
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpiry = new Date(Date.now() + 24 * 3600000);
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
    let targetEmail = '';

    if (useMemoryStore) {
      const user = await memoryStore.findUserById(req.user.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (user.emailVerified) return res.json({ message: 'Email is already verified.' });
      user.emailVerificationToken = verificationToken;
      user.emailVerificationExpiry = verificationExpiry;
      targetEmail = user.email;
    } else {
      const user = await User.findById(req.user.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (user.emailVerified) return res.json({ message: 'Email is already verified.' });
      user.emailVerificationToken = verificationToken;
      user.emailVerificationExpiry = verificationExpiry;
      await user.save();
      targetEmail = user.email;
    }

    const verifyUrl = `${req.protocol}://${req.get('host')}/api/auth/verify-email?token=${verificationToken}`;
    await sendVerificationEmail(targetEmail, verifyUrl);

    const payload = { message: 'Verification email sent.' };
    if (process.env.NODE_ENV !== 'production') {
      payload.verificationToken = verificationToken;
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// Verify Email
router.get('/verify-email', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!token) {
      return res.status(400).json({ error: 'Verification token is required' });
    }

    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
    if (useMemoryStore) {
      let foundUser = null;
      for (const u of memoryStore.users.values()) {
        if (u.emailVerificationToken === token && u.emailVerificationExpiry > new Date()) {
          foundUser = u;
          break;
        }
      }
      if (!foundUser) {
        return res.status(400).json({ error: 'Invalid or expired verification token' });
      }
      foundUser.emailVerified = true;
      foundUser.emailVerificationToken = undefined;
      foundUser.emailVerificationExpiry = undefined;
      return res.json({ message: 'Email verified successfully' });
    }

    const user = await User.findOne({
      emailVerificationToken: token,
      emailVerificationExpiry: { $gt: new Date() }
    });
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired verification token' });
    }
    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpiry = undefined;
    await user.save();
    res.json({ message: 'Email verified successfully' });
  } catch (err) {
    next(err);
  }
});

// Forgot Password
router.post('/forgot-password', validateForgotPassword, async (req, res, next) => {
  try {
    const { email } = req.body;
    const sanitizedEmail = sanitizeEmail(email);

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetExpiry = new Date(Date.now() + 3600000); // 1 hour

    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;
    let accountFound = false;

    if (useMemoryStore) {
      const user = await memoryStore.findUserByEmail(sanitizedEmail);
      if (user) {
        accountFound = true;
        user.passwordResetToken = resetToken;
        user.passwordResetExpiry = resetExpiry;
      }
    } else {
      const user = await User.findOne({ email: sanitizedEmail });
      if (user) {
        accountFound = true;
        user.passwordResetToken = resetToken;
        user.passwordResetExpiry = resetExpiry;
        await user.save();
      }
    }

    if (!accountFound) {
      return res.json({
        message: 'If an account with that email exists, a password reset email has been sent.'
      });
    }

    const baseUrl = (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const resetUrl = `${baseUrl}/login.html?token=${resetToken}`;
    const delivery = await sendPasswordResetEmail(sanitizedEmail, resetToken, resetUrl);

    if (!delivery?.delivered) {
      return res.status(503).json({
        error: 'Password reset email could not be sent right now. Please try again later.',
        ...(process.env.NODE_ENV !== 'production' && { reason: delivery?.reason })
      });
    }

    const responsePayload = {
      message: 'Password reset link sent. Please check your email.'
    };
    if (process.env.NODE_ENV !== 'production') {
      responsePayload.resetToken = resetToken;
    }
    res.json(responsePayload);
  } catch (err) {
    next(err);
  }
});

// Reset Password
router.post('/reset-password', validateResetPassword, async (req, res, next) => {
  try {
    const { token, password } = req.body;
    const useMemoryStore = memoryStore.isEnabled() && mongoose.connection.readyState !== 1;

    if (useMemoryStore) {
      let foundUser = null;
      for (const u of memoryStore.users.values()) {
        if (u.passwordResetToken === token && u.passwordResetExpiry > new Date()) {
          foundUser = u;
          break;
        }
      }
      if (!foundUser) {
        return res.status(400).json({ error: 'Invalid or expired password reset token' });
      }

      const salt = await bcrypt.genSalt(10);
      foundUser.password = await bcrypt.hash(password, salt);
      foundUser.passwordResetToken = undefined;
      foundUser.passwordResetExpiry = undefined;

      return res.json({ message: 'Password reset successfully. You can now log in with your new password.' });
    }

    const user = await User.findOne({
      passwordResetToken: token,
      passwordResetExpiry: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired password reset token' });
    }

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpiry = undefined;
    await user.save();

    res.json({ message: 'Password reset successfully. You can now log in with your new password.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
