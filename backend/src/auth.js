'use strict';
// JWT authentication. At sign-in the server signs a token (HS256) that holds the user's id and an expiry.
// The browser keeps it in an HttpOnly cookie (JavaScript on the page cannot read it); API clients may send "Authorization: Bearer <token>".
// On every request the user is loaded from the database again, so role changes and deleted accounts take effect immediately.
const jwt = require('jsonwebtoken');
const { HttpError } = require('./errors');
const { readCookies, setCookie } = require('./util');

const TOKEN_DAYS = 7;
const signToken = (secret, user) => jwt.sign({ sub: String(user.id), name: user.username }, secret, { algorithm: 'HS256', expiresIn: `${TOKEN_DAYS}d` });

function authenticate(db, secret) {
  return async (req, _res, next) => {
    req.user = null;
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || readCookies(req).jg_token;
    if (token) {
      try { req.user = await db.userById(Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub)); }
      catch { /* expired or invalid token: treat the visitor as signed out */ }
    }
    next();
  };
}
const startSession = (req, res, secret, user) => {
  const token = signToken(secret, user);
  setCookie(req, res, 'jg_token', token, TOKEN_DAYS * 86400);
  return token;
};
const needUser = req => { if (!req.user) throw new HttpError(401, 'Please sign in first.'); return req.user; };
const needMod = req => { const u = needUser(req); if (u.role !== 'moderator' && u.role !== 'admin') throw new HttpError(403, 'Moderators only.'); return u; };
module.exports = { authenticate, startSession, needUser, needMod };
