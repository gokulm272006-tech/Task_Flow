const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const authRoutes = require('./routes/auth');
const boardRoutes = require('./routes/boards');
const listRoutes = require('./routes/lists');
const cardRoutes = require('./routes/cards');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Read allowed client origin(s) from CLIENT_URL env variable (comma-separated supported)
const getCorsOrigin = () => {
  if (!process.env.CLIENT_URL) {
    return 'http://localhost:5173';
  }
  const origins = process.env.CLIENT_URL.split(',').map((origin) => origin.trim());
  return origins.length === 1 ? origins[0] : origins;
};

app.use(helmet());
app.use(
  cors({
    origin: getCorsOrigin(),
    credentials: true,
  })
);
app.use(express.json());

// Basic rate limiting on authentication routes to prevent brute-force attempts
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { message: 'Too many authentication attempts, please try again later' },
});

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/boards', boardRoutes);
app.use('/api/lists', listRoutes);
app.use('/api/cards', cardRoutes);

// 404 fallback for unmatched API routes
app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
});

// Central error-handling middleware (must be registered last)
app.use(errorHandler);

app.getCorsOrigin = getCorsOrigin;

module.exports = app;
