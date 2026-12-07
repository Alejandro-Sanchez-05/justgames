'use strict';
// Data layer: the ONLY place that talks to PostgreSQL. Every value from a visitor is passed as a parameter ($1, $2...),
// never glued into the query text, which is what prevents SQL injection.
const dup = code => Object.assign(new Error(code), { code });
const ms = d => (d ? new Date(d).getTime() : null);
const escapeLike = s => s.replace(/[\\%_]/g, m => '\\' + m);

const POST_SELECT = `
  SELECT p.id, p.slug, p.title, p.body, p.category, p.created_at, p.edited_at, p.user_id, u.username AS author, p.anon_id, p.ip_hash,
    p.base_score + COALESCE((SELECT SUM(v.value) FROM votes v WHERE v.post_id = p.id), 0)::int AS score,
    COALESCE((SELECT v2.value FROM votes v2 WHERE v2.post_id = p.id AND v2.user_id = $1), 0)::int AS my_vote,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL)::int AS comments
  FROM posts p LEFT JOIN users u ON u.id = p.user_id`;
const ORDER = {   // "hot" divides the score by the age of the post, like Reddit
  new: 'created_at DESC',
  top: 'score DESC, created_at DESC',
  hot: 'score::float / POWER(EXTRACT(EPOCH FROM (now() - created_at)) / 3600.0 + 2, 1.5) DESC',
};
const COMMENT_SELECT = `SELECT c.id, c.post_id, c.user_id, u.username AS author, c.anon_id, c.ip_hash, c.body, c.created_at, c.edited_at
  FROM comments c LEFT JOIN users u ON u.id = c.user_id`;
const LISTING_SELECT = `SELECT l.id, l.slug, l.seller_id, u.username AS seller, l.title, l.platform, l.price::float8 AS price, l.condition, l.format, l.region,
    l.age_rating, l.included, l.image, l.about, l.description, l.created_at, l.sold_at
  FROM listings l JOIN users u ON u.id = l.seller_id`;

const postRow = r => ({ id: r.id, slug: r.slug, title: r.title, body: r.body, category: r.category, created: ms(r.created_at), edited: ms(r.edited_at),
  userId: r.user_id, author: r.author, anonId: r.anon_id, ipHash: r.ip_hash, score: r.score, myVote: r.my_vote, comments: r.comments });
const commentRow = r => ({ id: r.id, postId: r.post_id, userId: r.user_id, author: r.author, anonId: r.anon_id, ipHash: r.ip_hash, body: r.body, created: ms(r.created_at), edited: ms(r.edited_at) });
const listingRow = r => ({ id: r.id, slug: r.slug, sellerId: r.seller_id, seller: r.seller, title: r.title, platform: r.platform, price: r.price, condition: r.condition,
  format: r.format, region: r.region, rating: r.age_rating, included: r.included, image: r.image, about: r.about, notes: r.description, created: ms(r.created_at), sold: !!r.sold_at });

function create(pool) {
  const q = async (text, params = []) => (await pool.query(text, params)).rows;
  const one = async (text, params) => (await q(text, params))[0] || null;
  const isNum = key => /^\d+$/.test(String(key));

  return {
    kind: 'postgres',

    // ----- users -----
    async createUser({ username, email, hash }) {
      try { return (await one('INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id', [username, email, hash])).id; }
      catch (e) { if (e.code === '23505') throw dup(/email/.test(e.constraint || '') ? 'DUP_EMAIL' : 'DUP_USERNAME'); throw e; }
    },
    async userByEmail(email) {
      const r = await one('SELECT id, username, password_hash, role FROM users WHERE email = $1', [email]);
      return r ? { id: r.id, username: r.username, hash: r.password_hash, role: r.role } : null;
    },
    async userById(id) {
      const r = await one('SELECT id, username, role, created_at FROM users WHERE id = $1', [id]);
      return r ? { id: r.id, username: r.username, role: r.role, created: ms(r.created_at) } : null;
    },

    // ----- posts -----
    async feed({ sort, category, q: search, viewer, limit }) {
      const rows = await q(`SELECT * FROM (${POST_SELECT} WHERE p.deleted_at IS NULL AND ($2::text IS NULL OR p.category = $2)
          AND ($3::text IS NULL OR p.title ILIKE $3 OR p.body ILIKE $3)) f ORDER BY ${ORDER[sort] || ORDER.hot} LIMIT $4`,
        [viewer || null, category || null, search ? '%' + escapeLike(search) + '%' : null, Math.min(Math.max(limit || 50, 1), 100)]);
      return rows.map(postRow);
    },
    async post(key, viewer) {
      const r = await one(`${POST_SELECT} WHERE p.deleted_at IS NULL AND ${isNum(key) ? 'p.id = $2::int' : 'p.slug = $2'}`, [viewer || null, isNum(key) ? Number(key) : String(key)]);
      return r ? postRow(r) : null;
    },
    async createPost({ userId, anonId, ipHash, title, body, category }) {
      return (await one('INSERT INTO posts (user_id, anon_id, ip_hash, title, body, category) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [userId || null, anonId || null, ipHash || null, title, body, category])).id;
    },
    async updatePost(id, { title, body, category }) {
      await q('UPDATE posts SET title = $2, body = $3, category = $4, edited_at = now() WHERE id = $1 AND deleted_at IS NULL', [id, title, body, category]);
    },
    async deletePost(id) { await q('UPDATE posts SET deleted_at = now() WHERE id = $1', [id]); },

    // ----- comments -----
    async comments(postId) { return (await q(`${COMMENT_SELECT} WHERE c.post_id = $1 AND c.deleted_at IS NULL ORDER BY c.created_at, c.id`, [postId])).map(commentRow); },
    async comment(id) { const r = isNum(id) ? await one(`${COMMENT_SELECT} WHERE c.id = $1 AND c.deleted_at IS NULL`, [Number(id)]) : null; return r ? commentRow(r) : null; },
    async createComment({ postId, userId, anonId, ipHash, body }) {
      return (await one('INSERT INTO comments (post_id, user_id, anon_id, ip_hash, body) VALUES ($1,$2,$3,$4,$5) RETURNING id', [postId, userId || null, anonId || null, ipHash || null, body])).id;
    },
    async updateComment(id, body) { await q('UPDATE comments SET body = $2, edited_at = now() WHERE id = $1 AND deleted_at IS NULL', [id, body]); },
    async deleteComment(id) { await q('UPDATE comments SET deleted_at = now() WHERE id = $1', [id]); },

    // ----- votes -----
    async setVote(userId, postId, dir) {
      if (!dir) await q('DELETE FROM votes WHERE user_id = $1 AND post_id = $2', [userId, postId]);
      else await q('INSERT INTO votes (user_id, post_id, value) VALUES ($1,$2,$3) ON CONFLICT (user_id, post_id) DO UPDATE SET value = EXCLUDED.value', [userId, postId, dir]);
    },

    // ----- listings -----
    async listings({ q: search, platform } = {}) {
      return (await q(`${LISTING_SELECT} WHERE l.deleted_at IS NULL AND ($1::text IS NULL OR l.title ILIKE $1 OR l.description ILIKE $1)
          AND ($2::text IS NULL OR l.platform = $2) ORDER BY (l.sold_at IS NOT NULL), l.created_at DESC`,
      [search ? '%' + escapeLike(search) + '%' : null, platform || null])).map(listingRow);
    },
    async listing(key) {
      const r = await one(`${LISTING_SELECT} WHERE l.deleted_at IS NULL AND ${isNum(key) ? 'l.id = $1::int' : 'l.slug = $1'}`, [isNum(key) ? Number(key) : String(key)]);
      return r ? listingRow(r) : null;
    },
    async createListing({ sellerId, title, platform, price, condition, description, format, region, rating, included, about }) {
      return (await one(`INSERT INTO listings (seller_id, title, platform, price, condition, description, format, region, age_rating, included, about)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [sellerId, title, platform, price, condition, description, format || null, region || null, rating || null, included || null, about || null])).id;
    },
    async updateListing(id, f) {
      await q(`UPDATE listings SET title = $2, platform = $3, price = $4, condition = $5, description = $6, format = $7, region = $8, age_rating = $9,
        included = $10, about = $11, sold_at = CASE WHEN $12::boolean THEN COALESCE(sold_at, now()) ELSE NULL END, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`,
      [id, f.title, f.platform, f.price, f.condition, f.description, f.format || null, f.region || null, f.rating || null, f.included || null, f.about || null, !!f.sold]);
    },
    async deleteListing(id) { await q('UPDATE listings SET deleted_at = now() WHERE id = $1', [id]); },
    async createInquiry({ listingId, userId, message }) { await q('INSERT INTO inquiries (listing_id, from_user_id, message) VALUES ($1,$2,$3)', [listingId, userId, message]); },
    async inquiries(listingId) {
      return (await q(`SELECT i.id, u.username AS "from", i.message, i.created_at FROM inquiries i JOIN users u ON u.id = i.from_user_id WHERE i.listing_id = $1 ORDER BY i.created_at DESC`, [listingId]))
        .map(r => ({ id: r.id, from: r.from, message: r.message, created: ms(r.created_at) }));
    },

    // ----- reports, bans, moderation -----
    async createReport(r) {
      try {
        await q(`INSERT INTO reports (type, post_id, comment_id, reason, details, reporter_user_id, reporter_anon_id, reporter_ip_hash,
          reported_user_id, reported_anon_id, reported_ip_hash, snapshot_text) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [r.type, r.postId, r.commentId || null, r.reason, r.details || null, r.reporterUserId || null, r.reporterAnonId || null, r.reporterIpHash || null,
          r.reportedUserId || null, r.reportedAnonId || null, r.reportedIpHash || null, r.snapshot || null]);
      } catch (e) { if (e.code === '23505') throw dup('DUP_REPORT'); throw e; }
    },
    async recentReports({ userId, anonId }, sinceMs) {
      return (await one(`SELECT COUNT(*)::int AS n FROM reports WHERE created_at > now() - ($3 || ' milliseconds')::interval
        AND (($1::int IS NOT NULL AND reporter_user_id = $1) OR ($2::text IS NOT NULL AND reporter_anon_id = $2))`, [userId || null, anonId || null, String(Math.round(sinceMs))])).n;
    },
    async isBanned({ userId, anonId, ipHash }) {
      return !!(await one(`SELECT id FROM bans WHERE (expires_at IS NULL OR expires_at > now())
        AND (($1::int IS NOT NULL AND user_id = $1) OR ($2::text IS NOT NULL AND anon_id = $2) OR ($3::text IS NOT NULL AND ip_hash = $3)) LIMIT 1`, [userId || null, anonId || null, ipHash || null]));
    },
    async reports(status) {
      return (await q(`SELECT r.id, r.type, r.post_id, r.comment_id, r.reason, r.details, r.status, r.created_at, r.snapshot_text, r.reported_user_id, r.reported_anon_id,
          ru.username AS reporter, au.username AS reported
        FROM reports r LEFT JOIN users ru ON ru.id = r.reporter_user_id LEFT JOIN users au ON au.id = r.reported_user_id
        WHERE ($1::text IS NULL OR r.status = $1) ORDER BY r.created_at DESC LIMIT 200`, [status || null]))
        .map(r => ({ id: r.id, type: r.type, postId: r.post_id, commentId: r.comment_id, reason: r.reason, details: r.details, status: r.status, created: ms(r.created_at),
          snapshot: r.snapshot_text, reporter: r.reporter, reported: r.reported, reportedUserId: r.reported_user_id, reportedAnonId: r.reported_anon_id }));
    },
    async reportRaw(id) {
      const r = await one('SELECT reported_user_id, reported_anon_id FROM reports WHERE id = $1', [id]);
      return r ? { userId: r.reported_user_id, anonId: r.reported_anon_id } : null;
    },
    async setReportStatus(id, status) { return (await q('UPDATE reports SET status = $2 WHERE id = $1 RETURNING id', [id, status])).length > 0; },
    async addBan({ userId, anonId, ipHash, reason, createdBy, expires }) {
      await q('INSERT INTO bans (user_id, anon_id, ip_hash, reason, created_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6)', [userId || null, anonId || null, ipHash || null, reason || null, createdBy || null, expires || null]);
    },

    // ----- profile -----
    async overview(userId) {
      const [posts, comments, listings, joined] = await Promise.all([
        q(`${POST_SELECT} WHERE p.deleted_at IS NULL AND p.user_id = $1 ORDER BY p.created_at DESC`, [userId]),
        q(`SELECT c.id, c.post_id, c.body, c.created_at, p.title, p.slug FROM comments c JOIN posts p ON p.id = c.post_id
           WHERE c.user_id = $1 AND c.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY c.created_at DESC`, [userId]),
        q(`${LISTING_SELECT} WHERE l.deleted_at IS NULL AND l.seller_id = $1 ORDER BY l.created_at DESC`, [userId]),
        one('SELECT created_at FROM users WHERE id = $1', [userId])]);
      return { joined: joined ? ms(joined.created_at) : null, posts: posts.map(postRow), listings: listings.map(listingRow),
        comments: comments.map(c => ({ id: c.id, postId: c.post_id, slug: c.slug, title: c.title, body: c.body, created: ms(c.created_at) })) };
    },
    async close() { await pool.end(); },
  };
}
module.exports = { create };
