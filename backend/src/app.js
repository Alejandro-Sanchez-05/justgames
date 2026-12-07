'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { HttpError } = require('./errors');
const { authenticate } = require('./auth');
const anonModule = require('./anon');

function createApp(db, cfg = {}) {
  const secret = cfg.secret;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy ?? 1);        // hosting platforms put a proxy in front; this makes req.ip the visitor's address
  app.use(helmet({ contentSecurityPolicy: false }));

  const limiter = (limit, message) => (cfg.limits === false ? (_q, _s, n) => n() : rateLimit({ windowMs: 15 * 60e3, limit, standardHeaders: true, legacyHeaders: false, message: { error: message } }));
  const anon = anonModule.create(db, secret, cfg.anonDelayMs ?? 30000);
  const ctx = { db, secret, anon, limiter };

  app.use('/api', limiter(600, 'Too many requests. Please slow down.'));
  app.use('/api', express.json({ limit: '30kb' }));
  app.use('/api', (req, _res, next) => {   // CSRF protection: other websites cannot add this header to a visitor's request
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-requested-with') !== 'JG') return next(new HttpError(403, 'Request not allowed.'));
    next();
  });
  app.use('/api', authenticate(db, secret));

  app.get('/api/health', (_q, res) => res.json({ ok: true, db: db.kind }));
  app.use('/api', require('./routes/auth')(ctx));
  app.use('/api', require('./routes/posts')(ctx));
  app.use('/api', require('./routes/listings')(ctx));
  app.use('/api', require('./routes/moderation')(ctx));
  app.use('/api', (_q, _s, next) => next(new HttpError(404, 'Not found.')));

  // The same server also serves the website, so the whole project lives at ONE public address.
  if (cfg.frontendDir) app.use(express.static(path.resolve(cfg.frontendDir), { index: ['Index.html', 'index.html'], setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));

  app.use((err, _req, res, _next) => {        // one place that turns every error into a clean JSON response
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Bad request.' });
    console.error(err);
    res.status(500).json({ error: 'The server had a problem. Please try again.' });
  });
  return app;
}
module.exports = { createApp };
