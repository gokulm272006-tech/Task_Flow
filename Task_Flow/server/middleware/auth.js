const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Protect middleware: verifies the Bearer JWT from the Authorization header
 * and attaches the authenticated user (without password) to req.user.
 */
const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // Require "Authorization: Bearer <token>"
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Not authorized, no token provided' });
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ message: 'Not authorized, token missing' });
    }

    // Verify token signature and expiration using JWT_SECRET
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Load user from DB without password so we confirm the user still exists
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ message: 'Not authorized, user not found' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized, invalid or expired token' });
  }
};

module.exports = { protect };
