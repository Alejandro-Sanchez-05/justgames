'use strict';
const { Router } = require('express');
const { HttpError, bad } = require('../errors');
const { needUser, needMod } = require('../auth');
const { text, optional } = require('../util');

const REASONS = ['Spam', 'Harassment or bullying', 'Hate or abusive content', 'Illegal content', 'Something else'];

module.exports = ({ db, anon, limiter }) => {
  const r = Router();

  // Anyone (signed in or not) can report a post or comment. Limits: 5 reports per 10 minutes, one report per person per item.
  r.post('/reports', async (req, res) => {
    const b = req.body || {};
    if (b.type !== 'post' && b.type !== 'comment') throw bad('Nothing to report.');
    if (!REASONS.includes(b.reason)) throw bad('Choose a reason for your report.');
    const post = await db.post(String(b.postId), null);
    if (!post) throw new HttpError(404, 'That content no longer exists.');
    let target = post, content = `${post.title}\n${post.body}`;
    if (b.type === 'comment') {
      target = await db.comment(String(b.targetId));
      if (!target || target.postId !== post.id) throw new HttpError(404, 'That content no longer exists.');
      content = target.body;
    }
    const who = anon.identity(req, res);
    if ((who.userId && target.userId === who.userId) || (who.anonId && target.anonId && target.anonId === who.anonId)) throw bad(`You can't report your own ${b.type}.`);
    if ((await db.recentReports({ userId: who.userId, anonId: who.anonId }, 600e3)) >= 5) throw new HttpError(429, 'You are reporting too quickly. Please try again in a few minutes.');
    try {
      await db.createReport({ type: b.type, postId: post.id, commentId: b.type === 'comment' ? target.id : null, reason: b.reason, details: optional(b.details, 500),
        reporterUserId: who.userId, reporterAnonId: who.anonId, reporterIpHash: who.ipHash,
        reportedUserId: target.userId || null, reportedAnonId: target.anonId || null, reportedIpHash: target.ipHash || null, snapshot: content.slice(0, 500) });
    } catch (e) { if (e.code === 'DUP_REPORT') throw new HttpError(409, 'You already reported this.'); throw e; }
    res.status(201).json({ ok: true });
  });

  // Moderator tools (role "moderator" or "admin" is read from the database, never from the browser)
  r.get('/mod/reports', async (req, res) => {
    needMod(req);
    const status = ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : null;
    res.json({ reports: await db.reports(status) });
  });
  r.put('/mod/reports/:id', async (req, res) => {
    needMod(req);
    const status = (req.body || {}).status;
    if (!['open', 'resolved', 'dismissed'].includes(status)) throw bad('Invalid status.');
    if (!(await db.setReportStatus(Number(req.params.id) || 0, status))) throw new HttpError(404, 'Report not found.');
    res.json({ ok: true });
  });
  r.post('/mod/bans', async (req, res) => {
    const mod = needMod(req), b = req.body || {}, rep = await db.reportRaw(Number(b.reportId) || 0);
    if (!rep || (!rep.userId && !rep.anonId)) throw new HttpError(404, 'Report not found.');
    const days = Number(b.days) > 0 ? Math.min(Number(b.days), 3650) : null;
    await db.addBan({ userId: rep.userId, anonId: rep.anonId, reason: optional(b.reason, 200), createdBy: mod.id, expires: days ? new Date(Date.now() + days * 864e5) : null });
    await db.setReportStatus(Number(b.reportId), 'resolved');
    res.status(201).json({ ok: true });
  });
  return r;
};
