'use strict';
const { Router } = require('express');
const { HttpError, bad } = require('../errors');
const { needUser } = require('../auth');
const { text, optional } = require('../util');

const CONDITIONS = ['New', 'Like new', 'Used', 'Fair', 'For parts'];

module.exports = ({ db }) => {
  const r = Router();
  const pub = (l, u) => ({ id: l.slug || String(l.id), title: l.title, price: l.price, platform: l.platform, condition: l.condition, format: l.format, region: l.region,
    rating: l.rating, included: l.included, image: l.image, about: l.about, notes: l.notes, seller: l.seller, created: l.created, sold: l.sold,
    canEdit: !!u && (l.sellerId === u.id), canDelete: !!u && (l.sellerId === u.id || u.role === 'admin') });
  const need = async key => { const l = await db.listing(String(key)); if (!l) throw new HttpError(404, 'Listing not found.'); return l; };
  const fields = b => {
    const price = Math.round(parseFloat(b.price) * 100) / 100;
    if (!isFinite(price) || price < 0 || price > 100000) throw bad('Enter a valid price.');
    if (!CONDITIONS.includes(b.condition)) throw bad('Choose a condition.');
    return { title: text(b.title, 3, 100, 'Title'), platform: text(b.platform, 1, 40, 'Platform'), price, condition: b.condition, description: text(b.description, 10, 2000, 'Description'),
      format: optional(b.format, 40), region: optional(b.region, 60), rating: optional(b.rating, 40), included: optional(b.included, 120), about: optional(b.about, 2000), sold: !!b.sold };
  };

  // READ (list with optional search and platform filter, and one listing)
  r.get('/listings', async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '', platform = typeof req.query.platform === 'string' ? req.query.platform.slice(0, 40) : '';
    res.json({ listings: (await db.listings({ q: search || null, platform: platform || null })).map(l => pub(l, req.user)) });
  });
  r.get('/listings/:id', async (req, res) => res.json(pub(await need(req.params.id), req.user)));

  // CREATE: needs an account
  r.post('/listings', async (req, res) => {
    const user = needUser(req), f = fields({ ...(req.body || {}), sold: false });
    const id = await db.createListing({ sellerId: user.id, ...f });
    res.status(201).json(pub(await db.listing(String(id)), user));
  });

  // UPDATE: only the seller (the body is merged over the current values, so { "sold": true } alone is enough)
  r.put('/listings/:id', async (req, res) => {
    const user = needUser(req), l = await need(req.params.id);
    if (l.sellerId !== user.id) throw new HttpError(403, 'You can only edit your own listings.');
    const b = req.body || {};
    const f = fields({ title: l.title, platform: l.platform, price: l.price, condition: l.condition, description: l.notes, format: l.format, region: l.region, rating: l.rating,
      included: l.included, about: l.about, sold: l.sold, ...b });
    await db.updateListing(l.id, f);
    res.json(pub(await db.listing(String(l.id)), user));
  });

  // DELETE: the seller or an admin
  r.delete('/listings/:id', async (req, res) => {
    const user = needUser(req), l = await need(req.params.id);
    if (l.sellerId !== user.id && user.role !== 'admin') throw new HttpError(403, 'You can only delete your own listings.');
    await db.deleteListing(l.id);
    res.json({ ok: true });
  });

  // Messages from buyers
  r.post('/listings/:id/inquiries', async (req, res) => {
    const user = needUser(req), l = await need(req.params.id), message = text((req.body || {}).message, 10, 1000, 'Message');
    if (l.sellerId === user.id) throw bad("You can't message yourself about your own listing.");
    await db.createInquiry({ listingId: l.id, userId: user.id, message });
    res.status(201).json({ ok: true });
  });
  r.get('/listings/:id/inquiries', async (req, res) => {
    const user = needUser(req), l = await need(req.params.id);
    if (l.sellerId !== user.id && user.role !== 'admin') throw new HttpError(403, 'Only the seller can read these messages.');
    res.json({ inquiries: await db.inquiries(l.id) });
  });
  return r;
};
