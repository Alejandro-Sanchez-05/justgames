'use strict';
const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { HttpError, bad } = require('../errors');
const { startSession, needUser } = require('../auth');
const { clearCookie } = require('../util');

module.exports = ({ db, secret, limiter }) => {
  const r = Router(), authLimit = limiter(20, 'Too many attempts. Please wait a few minutes and try again.');
  const DUMMY = bcrypt.hashSync('not-a-real-password', 10);   // unknown emails take as long to reject as wrong passwords
  const pub = u => ({ id: u.id, username: u.username, role: u.role || 'user' });

  r.get('/me', (req, res) => res.json({ user: req.user ? pub(req.user) : null }));

  // CREATE an account
  r.post('/auth/signup', authLimit, async (req, res) => {
    const b = req.body || {}, username = String(b.username || '').trim(), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) throw bad('Usernames are 3 to 20 letters, numbers or underscores.');
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) throw bad('Enter a valid email address.');
    if (password.length < 8) throw bad('Passwords need at least 8 characters.');
    if (Buffer.byteLength(password) > 72) throw bad('Passwords can be at most 72 bytes long.');
    let id;
    try { id = await db.createUser({ username, email, hash: await bcrypt.hash(password, 10) }); }
    catch (e) {
      if (e.code === 'DUP_EMAIL') throw new HttpError(409, 'An account with that email already exists.');
      if (e.code === 'DUP_USERNAME') throw new HttpError(409, 'That username is taken.');
      throw e;
    }
    const user = { id, username, role: 'user' };
    const token = startSession(req, res, secret, user);
    res.status(201).json({ user: pub(user), token });
  });

  r.post('/auth/signin', authLimit, async (req, res) => {
    const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
    const u = email ? await db.userByEmail(email) : null;
    const ok = await bcrypt.compare(password.slice(0, 200), u ? u.hash : DUMMY);
    if (!u || !ok) throw new HttpError(401, 'Email or password is incorrect.');
    const token = startSession(req, res, secret, u);
    res.json({ user: pub(u), token });
  });

  r.post('/auth/signout', (req, res) => { clearCookie(req, res, 'jg_token'); res.json({ ok: true }); });

  // READ the profile: only ever the caller's own data
  r.get('/me/overview', async (req, res) => {
    const user = needUser(req), o = await db.overview(user.id);
    res.json({ user: { username: user.username, joined: o.joined, role: user.role }, posts: o.posts, listings: o.listings,
      comments: o.comments.map(c => ({ postId: c.slug || String(c.postId), postTitle: c.title, body: c.body, created: c.created })),
      points: o.posts.reduce((n, p) => n + p.score, 0) });
  });
  return r;
};
