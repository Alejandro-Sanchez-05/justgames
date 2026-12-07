'use strict';
const { Router } = require('express');
const { HttpError, bad } = require('../errors');
const { needUser } = require('../auth');
const { text, mods } = require('../util');

const CATEGORIES = ['Discussion', 'Help', 'News', 'Off-topic'];

module.exports = ({ db, anon }) => {
  const r = Router();
  const owns = (u, row) => !!u && row.userId === u.id;
  // What the browser may see: never the anonymous ID, network hash or user id.
  const pubPost = (p, u) => ({ id: p.slug || String(p.id), title: p.title, body: p.body, category: p.category, author: p.author || null, tag: anon.tagOf(p.anonId, p.id),
    created: p.created, edited: p.edited, score: p.score, myVote: p.myVote, comments: p.comments, canEdit: owns(u, p), canDelete: owns(u, p) || mods(u) });
  const pubComment = (c, post, u) => ({ cid: String(c.id), author: c.author || null, body: c.body, created: c.created, edited: c.edited, tag: anon.tagOf(c.anonId, post.id),
    isOp: !!((c.anonId && post.anonId && c.anonId === post.anonId) || (c.userId && post.userId && c.userId === post.userId)), canEdit: owns(u, c), canDelete: owns(u, c) || mods(u) });
  const fields = b => ({ title: text(b.title, 5, 120, 'Title'), body: text(b.body, 10, 10000, 'Post'), category: CATEGORIES.includes(b.category) ? b.category : 'Discussion' });
  const need = async (req, key) => { const p = await db.post(String(key), req.user ? req.user.id : null); if (!p) throw new HttpError(404, 'Thread not found.'); return p; };

  // READ: the feed (sort = hot | new | top, optional category and search)
  r.get('/posts', async (req, res) => {
    const sort = ['hot', 'new', 'top'].includes(req.query.sort) ? req.query.sort : 'hot';
    const category = CATEGORIES.includes(req.query.category) ? req.query.category : null;
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const limit = parseInt(req.query.limit, 10) || 50;
    const rows = await db.feed({ sort, category, q: search || null, viewer: req.user ? req.user.id : null, limit });
    res.json({ posts: rows.map(p => pubPost(p, req.user)) });
  });
  r.get('/posts/:id', async (req, res) => {
    const post = await need(req, req.params.id);
    res.json({ ...pubPost(post, req.user), replies: (await db.comments(post.id)).map(c => pubComment(c, post, req.user)) });
  });

  // CREATE (signed-in or anonymous)
  r.post('/posts', async (req, res) => {
    const f = fields(req.body || {}), who = anon.identity(req, res);
    await anon.allowed(who); anon.guard(who);
    const id = await db.createPost({ ...who, ...f });
    if (who.userId) await db.setVote(who.userId, id, 1);   // like Reddit, your own post starts with your upvote
    res.status(201).json(pubPost(await db.post(String(id), who.userId), req.user));
  });

  // UPDATE (the author, or a moderator who may only remove, not rewrite)
  r.put('/posts/:id', async (req, res) => {
    const user = needUser(req), post = await need(req, req.params.id);
    if (!owns(user, post)) throw new HttpError(403, 'You can only edit your own posts.');
    await db.updatePost(post.id, fields(req.body || {}));
    res.json(pubPost(await db.post(String(post.id), user.id), user));
  });

  // DELETE (the author or a moderator). The row is hidden, not erased, so moderators keep the evidence.
  r.delete('/posts/:id', async (req, res) => {
    const user = needUser(req), post = await need(req, req.params.id);
    if (!owns(user, post) && !mods(user)) throw new HttpError(403, 'You can only delete your own posts.');
    await db.deletePost(post.id);
    res.json({ ok: true });
  });

  // Comments
  r.post('/posts/:id/replies', async (req, res) => {
    const post = await need(req, req.params.id), body = text((req.body || {}).body, 1, 5000, 'Comment'), who = anon.identity(req, res);
    await anon.allowed(who); anon.guard(who);
    const id = await db.createComment({ postId: post.id, ...who, body });
    res.status(201).json(pubComment(await db.comment(id), post, req.user));
  });
  const needComment = async cid => { const c = await db.comment(cid); if (!c) throw new HttpError(404, 'Comment not found.'); return c; };
  r.put('/comments/:cid', async (req, res) => {
    const user = needUser(req), c = await needComment(req.params.cid);
    if (!owns(user, c)) throw new HttpError(403, 'You can only edit your own comments.');
    await db.updateComment(c.id, text((req.body || {}).body, 1, 5000, 'Comment'));
    const post = await db.post(String(c.postId), user.id);
    res.json(pubComment(await db.comment(c.id), post, user));
  });
  r.delete('/comments/:cid', async (req, res) => {
    const user = needUser(req), c = await needComment(req.params.cid);
    if (!owns(user, c) && !mods(user)) throw new HttpError(403, 'You can only delete your own comments.');
    await db.deleteComment(c.id);
    res.json({ ok: true });
  });

  // Votes: one per user per post; dir = 1, -1, or 0 to clear
  r.post('/posts/:id/vote', async (req, res) => {
    const user = needUser(req), dir = Number((req.body || {}).dir);
    if (![-1, 0, 1].includes(dir)) throw bad('Invalid vote.');
    const post = await need(req, req.params.id);
    await db.setVote(user.id, post.id, dir);
    res.json(pubPost(await db.post(String(post.id), user.id), user));
  });
  return r;
};
