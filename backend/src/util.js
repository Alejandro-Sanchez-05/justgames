'use strict';
const crypto = require('crypto');
const { bad } = require('./errors');

const rand = n => crypto.randomBytes(n).toString('hex');
const readCookies = req => {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) { try { o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* ignore bad cookie */ } } });
  return o;
};
const setCookie = (req, res, name, value, maxAgeSec) =>
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSec}; Path=/; HttpOnly; SameSite=Lax${req.secure ? '; Secure' : ''}`);
const clearCookie = (req, res, name) => res.append('Set-Cookie', `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${req.secure ? '; Secure' : ''}`);

// Validates a text field and returns it trimmed, or throws a 400 with a friendly message.
function text(v, min, max, what) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) throw bad(min > 1 ? `${what} must be at least ${min} characters.` : 'Write something first.');
  if (s.length > max) throw bad(`${what} is too long (the limit is ${max} characters).`);
  return s;
}
const optional = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const mods = u => !!u && (u.role === 'moderator' || u.role === 'admin');
module.exports = { rand, readCookies, setCookie, clearCookie, text, optional, mods };
