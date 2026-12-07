'use strict';
// Who is writing? A signed-in user, or an anonymous visitor identified by a server-issued cookie plus a hashed network address.
const crypto = require('crypto');
const { HttpError } = require('./errors');
const { rand, readCookies, setCookie } = require('./util');

function create(db, secret, anonDelayMs) {
  const hmac = s => crypto.createHmac('sha256', secret).update(s).digest('hex');
  const lastAnon = new Map(), ipWrites = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of lastAnon) if (t - v > 3600e3) lastAnon.delete(k); for (const [k, v] of ipWrites) if (!v.some(x => t - x < 600e3)) ipWrites.delete(k); }, 600e3).unref();
  return {
    // A short tag that differs in every thread, so people can tell anonymous posters apart inside a thread but cannot follow one across the site.
    tagOf: (anon, postId) => (anon ? hmac(`tag:${anon}:${postId}`).slice(0, 6).toUpperCase() : null),
    identity(req, res) {
      const ipHash = hmac('ip:' + (req.ip || ''));
      if (req.user) return { userId: req.user.id, anonId: null, ipHash };
      let anon = readCookies(req).jg_anon;
      if (!/^[0-9a-f]{16}$/.test(anon || '')) { anon = rand(8); setCookie(req, res, 'jg_anon', anon, 365 * 86400); }
      return { userId: null, anonId: anon, ipHash };
    },
    guard(who) {   // anonymous posters: one post per 30 seconds, and at most 10 per network per 10 minutes
      if (who.userId) return;
      const t = Date.now(), w = (ipWrites.get(who.ipHash) || []).filter(x => t - x < 600e3);
      if (t - (lastAnon.get(who.anonId) || 0) < anonDelayMs) throw new HttpError(429, 'Please wait 30 seconds between anonymous posts.');
      if (w.length >= 10) throw new HttpError(429, 'Too many anonymous posts from this network. Please try again in a few minutes.');
      lastAnon.set(who.anonId, t); w.push(t); ipWrites.set(who.ipHash, w);
    },
    async allowed(who) { if (await db.isBanned(who)) throw new HttpError(403, 'You are not allowed to post here.'); },
  };
}
module.exports = { create };
