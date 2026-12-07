'use strict';
// Functional tests. They run against a real PostgreSQL database (set TEST_DATABASE_URL) and RESET its tables first,
// so use an empty test database, never your real one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const { create } = require('../src/db');
const { createApp } = require('../src/app');
const { setup } = require('../db/setup');
const URL = process.env.TEST_DATABASE_URL;
const SECRET = 'x'.repeat(40);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function boot(opts = {}) {
  const pool = new Pool({ connectionString: URL, max: 5 });
  await setup(pool);
  const db = create(pool);
  const app = createApp(db, { secret: SECRET, anonDelayMs: 150, limits: false, ...opts });
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {   // a "browser" with its own cookies
    const jar = new Map();
    const call = async (method, path, body, { csrf = true, headers: extra = {} } = {}) => {
      const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...extra };
      if (body) headers['content-type'] = 'application/json';
      if (csrf && method !== 'GET') headers['x-requested-with'] = 'JG';
      const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (/Max-Age=0/.test(c) || v === '') jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), v); }
      const raw = await res.text(); let data = null; try { data = JSON.parse(raw); } catch { /* not json */ }
      return { status: res.status, data, raw, headers: res.headers };
    };
    return { get: (p, o) => call('GET', p, undefined, o), post: (p, b, o) => call('POST', p, b ?? {}, o), put: (p, b) => call('PUT', p, b ?? {}), del: p => call('DELETE', p, {}), jar };
  };
  return { db, pool, server, client, close: async () => { server.close(); await pool.end(); } };
}
const signup = (c, n) => c.post('/api/auth/signup', { username: n, email: `${n}@example.com`, password: 'longenough1' });
const opts = { skip: !URL && 'set TEST_DATABASE_URL to run these tests' };

test('basic protections: health, 404, CSRF header, bad JSON', opts, async t => {
  const s = await boot(); t.after(s.close); const c = s.client();
  assert.deepEqual((await c.get('/api/health')).data, { ok: true, db: 'postgres' });
  assert.equal((await c.post('/api/posts', { title: 'Hello there', body: 'Body body body' }, { csrf: false })).status, 403, 'writes without the X-Requested-With header are refused');
  assert.equal((await c.get('/api/nope')).status, 404);
  const bad = await fetch(`http://127.0.0.1:${s.server.address().port}/api/posts`, { method: 'POST', headers: { 'x-requested-with': 'JG', 'content-type': 'application/json' }, body: '{bad json' });
  assert.equal(bad.status, 400, 'broken JSON gives a clean 400');
  assert.ok(!(await c.get('/api/health')).headers.get('x-powered-by'), 'the framework name is not advertised');
});

test('accounts and JWT: sign up, sign in, sign out, validation', opts, async t => {
  const s = await boot(); t.after(s.close); const c = s.client();
  assert.equal((await c.get('/api/me')).data.user, null);
  assert.equal((await c.post('/api/auth/signup', { username: 'ab', email: 'a@b.co', password: 'longenough1' })).status, 400, 'username too short');
  assert.equal((await c.post('/api/auth/signup', { username: 'Alice', email: 'not-an-email', password: 'longenough1' })).status, 400, 'bad email');
  assert.equal((await c.post('/api/auth/signup', { username: 'Alice', email: 'a@b.co', password: 'short' })).status, 400, 'short password');
  const up = await signup(c, 'Alice'); assert.equal(up.status, 201);
  assert.equal(up.data.user.username, 'Alice'); assert.equal(up.data.user.role, 'user');
  const payload = jwt.verify(up.data.token, SECRET); assert.equal(payload.name, 'Alice'); assert.ok(payload.exp > payload.iat, 'the token expires');
  assert.match(up.headers.get('set-cookie'), /jg_token=.*HttpOnly/i, 'the JWT cookie is HttpOnly');
  assert.equal((await c.get('/api/me')).data.user.username, 'Alice', 'the cookie signs you in');
  assert.equal((await s.client().get('/api/me', { headers: { authorization: 'Bearer ' + up.data.token } })).data.user.username, 'Alice', 'a Bearer token also works');
  assert.equal((await s.client().get('/api/me', { headers: { authorization: 'Bearer ' + jwt.sign({ sub: '1' }, 'wrong-secret-wrong-secret-wrong-secret') } })).data.user, null, 'a token signed with another secret is ignored');
  assert.equal((await s.client().get('/api/me', { headers: { authorization: 'Bearer ' + jwt.sign({ sub: '1' }, SECRET, { expiresIn: -10 }) } })).data.user, null, 'an expired token is ignored');
  assert.equal((await s.client().post('/api/auth/signup', { username: 'alice', email: 'other@example.com', password: 'longenough1' })).status, 409, 'usernames are unique, ignoring case');
  assert.equal((await s.client().post('/api/auth/signup', { username: 'Other', email: 'ALICE@example.com', password: 'longenough1' })).status, 409, 'emails are unique');
  const other = s.client();
  assert.equal((await other.post('/api/auth/signin', { email: 'alice@example.com', password: 'wrongwrong' })).status, 401);
  assert.equal((await other.post('/api/auth/signin', { email: 'nobody@example.com', password: 'wrongwrong' })).status, 401, 'same answer for unknown emails');
  assert.equal((await other.post('/api/auth/signin', { email: 'alice@example.com', password: 'longenough1' })).status, 200);
  assert.equal((await other.get('/api/me')).data.user.username, 'Alice');
  await other.post('/api/auth/signout'); assert.equal((await other.get('/api/me')).data.user, null, 'signing out clears the token');
  const row = (await s.pool.query("SELECT password_hash FROM users WHERE username = 'Alice'")).rows[0];
  assert.match(row.password_hash, /^\$2[aby]\$/, 'passwords are stored as bcrypt hashes'); assert.ok(!row.password_hash.includes('longenough1'));
});

test('posts: full CRUD with ownership rules', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(), b = s.client();
  await signup(a, 'Alice'); await signup(b, 'Bobby');
  assert.equal((await a.post('/api/posts', { title: 'Hi', body: 'short' })).status, 400, 'validation: title and body length');
  const created = await a.post('/api/posts', { title: 'My first thread', body: 'Hello from Alice, this is the body.', category: 'Help' });
  assert.equal(created.status, 201); const id = created.data.id;                                                              // CREATE
  assert.equal(created.data.score, 1, 'your own post starts with your upvote'); assert.equal(created.data.canEdit, true);
  assert.equal((await b.get(`/api/posts/${id}`)).data.canEdit, false);
  const read = await b.get(`/api/posts/${id}`); assert.equal(read.data.title, 'My first thread'); assert.deepEqual(read.data.replies, []);   // READ
  const upd = await a.put(`/api/posts/${id}`, { title: 'My first thread (edited)', body: 'Edited body text goes here.', category: 'News' });   // UPDATE
  assert.equal(upd.status, 200); assert.equal(upd.data.title, 'My first thread (edited)'); assert.equal(upd.data.category, 'News'); assert.ok(upd.data.edited);
  assert.equal((await b.put(`/api/posts/${id}`, { title: 'Hijacked title', body: 'Hijacked body text.' })).status, 403, 'others cannot edit your post');
  assert.equal((await s.client().put(`/api/posts/${id}`, { title: 'Anon edit try', body: 'Anon body text here.' })).status, 401, 'signed-out visitors cannot edit');
  assert.equal((await b.del(`/api/posts/${id}`)).status, 403, 'others cannot delete your post');
  assert.equal((await a.del(`/api/posts/${id}`)).status, 200);                                                                // DELETE
  assert.equal((await a.get(`/api/posts/${id}`)).status, 404, 'deleted posts disappear');
  assert.ok(!(await a.get('/api/posts')).data.posts.some(p => p.id === id));
  assert.equal((await s.pool.query('SELECT count(*)::int AS n FROM posts WHERE id = $1 AND deleted_at IS NOT NULL', [Number(id)])).rows[0].n, 1, 'the row is kept (hidden) as evidence');
  assert.equal((await a.get('/api/posts/does-not-exist')).status, 404);
});

test('comments: full CRUD and anonymous tags', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(), b = s.client(), anon = s.client();
  await signup(a, 'Alice'); await signup(b, 'Bobby');
  const post = (await a.post('/api/posts', { title: 'Thread for comments', body: 'A thread so we can comment on it.' })).data;
  const c1 = (await b.post(`/api/posts/${post.id}/replies`, { body: 'Bobby comment' })); assert.equal(c1.status, 201);   // CREATE
  assert.equal(c1.data.author, 'Bobby'); assert.equal(c1.data.canEdit, true);
  assert.equal((await b.post(`/api/posts/${post.id}/replies`, { body: '   ' })).status, 400, 'empty comments are refused');
  const an = (await anon.post(`/api/posts/${post.id}/replies`, { body: 'Anonymous comment' })).data;
  assert.equal(an.author, null); assert.match(an.tag, /^[0-9A-F]{6}$/); assert.equal(an.canEdit, false);
  const op = (await a.post(`/api/posts/${post.id}/replies`, { body: 'The author answers' })).data; assert.equal(op.isOp, true, 'the author is marked OP');
  const thread = (await s.client().get(`/api/posts/${post.id}`)).data; assert.equal(thread.replies.length, 3); assert.equal(thread.comments, 3);   // READ
  assert.ok(!JSON.stringify(thread).includes('anonId') && !JSON.stringify(thread).includes('ipHash'), 'private IDs never reach the browser');
  const e = await b.put(`/api/comments/${c1.data.cid}`, { body: 'Bobby comment (edited)' });                                  // UPDATE
  assert.equal(e.status, 200); assert.equal(e.data.body, 'Bobby comment (edited)'); assert.ok(e.data.edited);
  assert.equal((await a.put(`/api/comments/${c1.data.cid}`, { body: 'Alice rewriting Bobby' })).status, 403);
  assert.equal((await a.del(`/api/comments/${c1.data.cid}`)).status, 403);
  assert.equal((await b.del(`/api/comments/${c1.data.cid}`)).status, 200);                                                    // DELETE
  assert.equal((await s.client().get(`/api/posts/${post.id}`)).data.replies.length, 2);
  assert.equal((await b.put('/api/comments/99999', { body: 'ghost' })).status, 404);
});

test('anonymous posting: allowed, throttled, no votes, tagged', opts, async t => {
  const s = await boot(); t.after(s.close); const anon = s.client();
  const p1 = await anon.post('/api/posts', { title: 'Anonymous thread', body: 'Posted without an account.' });
  assert.equal(p1.status, 201); assert.equal(p1.data.author, null); assert.match(p1.data.tag, /^[0-9A-F]{6}$/);
  assert.match(anon.jar.get('jg_anon'), /^[0-9a-f]{16}$/, 'the server gives the visitor an anonymous ID');
  assert.equal((await anon.post('/api/posts', { title: 'Second too fast', body: 'Sent right away again.' })).status, 429, 'anonymous posts are throttled');
  await sleep(200); assert.equal((await anon.post('/api/posts', { title: 'Second after waiting', body: 'Sent after the delay.' })).status, 201);
  assert.equal((await anon.post(`/api/posts/${p1.data.id}/vote`, { dir: 1 })).status, 401, 'anonymous visitors cannot vote');
  assert.equal((await anon.get('/api/me/overview')).status, 401, 'no profile without an account');
  assert.equal((await anon.post('/api/listings', { title: 'Game', platform: 'PS5', price: 10, condition: 'Used', description: 'A game I want to sell.' })).status, 401, 'no listings without an account');
});

test('votes: one vote per user, change, clear, ranking', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(), b = s.client();
  await signup(a, 'Alice'); await signup(b, 'Bobby');
  const before = (await a.get('/api/posts/silksong')).data.score;
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: 1 })).data.score, before + 1);
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: 1 })).data.score, before + 1, 'voting twice counts once');
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: -1 })).data.score, before - 1, 'changing a vote replaces it');
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: -1 })).data.myVote, -1);
  assert.equal((await b.post('/api/posts/silksong/vote', { dir: 1 })).data.score, before, 'different users add up');
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: 0 })).data.score, before + 1, 'clearing removes the vote');
  assert.equal((await a.post('/api/posts/silksong/vote', { dir: 5 })).status, 400);
  assert.equal((await a.post('/api/posts/nope/vote', { dir: 1 })).status, 404);
  const top = (await a.get('/api/posts?sort=top')).data.posts.map(p => p.score); assert.deepEqual(top, [...top].sort((x, y) => y - x), 'sorted by score');
});

test('feed: sorting, categories, search, sample data', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(); await signup(a, 'Alice');
  const all = (await a.get('/api/posts')).data.posts; assert.equal(all.length, 9, 'the nine sample threads are loaded');
  assert.equal((await a.get('/api/posts?sort=top')).data.posts[0].id, 'subnautica2');
  assert.ok((await a.get('/api/posts?category=Help')).data.posts.every(p => p.category === 'Help'));
  assert.equal((await a.get('/api/posts?q=silksong')).data.posts[0].id, 'silksong');
  assert.equal((await a.get('/api/posts?q=100%25')).data.posts.length, 0, 'search symbols like % are treated as plain text');
  assert.equal((await a.get(`/api/posts?q=${encodeURIComponent("'; DROP TABLE posts; --")}`)).status, 200, 'SQL injection attempts are harmless');
  assert.equal((await a.get('/api/posts')).data.posts.length, 9, 'and the table is still there');
  await a.post('/api/posts', { title: 'Brand new post', body: 'Newest of all the posts.' });
  assert.equal((await a.get('/api/posts?sort=new')).data.posts[0].title, 'Brand new post');
});

test('listings: full CRUD, ownership, inquiries', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(), b = s.client();
  await signup(a, 'Seller'); await signup(b, 'Buyer');
  assert.equal((await a.get('/api/listings')).data.listings.length, 5, 'sample listings are loaded');
  assert.equal((await a.get('/api/listings?platform=Wii%20U')).data.listings.length, 1);
  assert.equal((await a.get('/api/listings/psp')).data.title, 'PlayStation Portable');
  assert.equal((await a.post('/api/listings', { title: 'X', platform: 'PS5', price: 10, condition: 'Used', description: 'long enough text' })).status, 400, 'validation: title');
  assert.equal((await a.post('/api/listings', { title: 'Game', platform: 'PS5', price: -5, condition: 'Used', description: 'long enough text' })).status, 400, 'validation: price');
  assert.equal((await a.post('/api/listings', { title: 'Game', platform: 'PS5', price: 5, condition: 'Broken', description: 'long enough text' })).status, 400, 'validation: condition');
  const made = await a.post('/api/listings', { title: 'Elden Ring', platform: 'PlayStation 5', price: '39.999', condition: 'Like new', description: 'Disc and case, barely played.' });   // CREATE
  assert.equal(made.status, 201); assert.equal(made.data.price, 40); assert.equal(made.data.seller, 'Seller'); assert.equal(made.data.canEdit, true); const id = made.data.id;
  assert.equal((await b.get(`/api/listings/${id}`)).data.canEdit, false);                                                      // READ
  const upd = await a.put(`/api/listings/${id}`, { price: 35, condition: 'Used' });                                           // UPDATE (partial)
  assert.equal(upd.data.price, 35); assert.equal(upd.data.condition, 'Used'); assert.equal(upd.data.title, 'Elden Ring', 'unchanged fields are kept');
  assert.equal((await a.put(`/api/listings/${id}`, { sold: true })).data.sold, true, 'mark as sold');
  assert.equal((await b.put(`/api/listings/${id}`, { price: 1 })).status, 403, "others cannot edit your listing");
  assert.equal((await b.del(`/api/listings/${id}`)).status, 403);
  assert.equal((await a.post(`/api/listings/${id}/inquiries`, { message: 'Talking to myself here' })).status, 400, 'you cannot message yourself');
  assert.equal((await b.post(`/api/listings/${id}/inquiries`, { message: 'short' })).status, 400);
  assert.equal((await b.post(`/api/listings/${id}/inquiries`, { message: 'Is this still available?' })).status, 201);
  assert.equal((await b.get(`/api/listings/${id}/inquiries`)).status, 403, 'only the seller reads messages');
  const inbox = (await a.get(`/api/listings/${id}/inquiries`)).data.inquiries; assert.equal(inbox.length, 1); assert.equal(inbox[0].from, 'Buyer');
  assert.equal((await a.get('/api/me/overview')).data.listings.length, 1, 'the profile lists your own listings');
  assert.equal((await a.del(`/api/listings/${id}`)).status, 200);                                                             // DELETE
  assert.equal((await a.get(`/api/listings/${id}`)).status, 404);
  assert.equal((await a.get('/api/listings')).data.listings.length, 5);
});

test('reports: limits, snapshots, privacy', opts, async t => {
  const s = await boot(); t.after(s.close); const poster = s.client(), anon = s.client();
  const p = (await poster.post('/api/posts', { title: 'Reportable thread', body: 'Some questionable content here.' })).data;
  const rep = (cl, body) => cl.post('/api/reports', { type: 'post', postId: p.id, targetId: p.id, reason: 'Spam', ...body });
  assert.equal((await rep(poster)).status, 400, 'cannot report your own post');
  const first = await rep(anon, { details: ' bad link ' }); assert.equal(first.status, 201); assert.deepEqual(first.data, { ok: true });
  assert.equal((await rep(anon)).status, 409, 'the same visitor cannot report the same post twice');
  assert.equal((await rep(s.client(), { reason: 'Boredom' })).status, 400, 'reason must be on the list');
  assert.equal((await rep(s.client(), { postId: 'nope' })).status, 404);
  const stored = (await s.pool.query('SELECT * FROM reports')).rows[0];
  assert.equal(stored.details, 'bad link'); assert.match(stored.snapshot_text, /Reportable thread/); assert.match(stored.reporter_anon_id, /^[0-9a-f]{16}$/);
  await sleep(200);
  const cm = (await poster.post(`/api/posts/${p.id}/replies`, { body: 'A comment to report' })).data;
  assert.equal((await anon.post('/api/reports', { type: 'comment', postId: p.id, targetId: cm.cid, reason: 'Harassment or bullying' })).status, 201);
  assert.equal((await anon.post('/api/reports', { type: 'comment', postId: p.id, targetId: '99999', reason: 'Spam' })).status, 404);
  const user = s.client(); await signup(user, 'Reporter'); let last;
  for (const slug of ['silksong', 'subnautica2', 'dispatch', 'balancers', 'heroics', 'bg3']) last = await user.post('/api/reports', { type: 'post', postId: slug, targetId: slug, reason: 'Spam' });
  assert.equal(last.status, 429, 'a 6th report within 10 minutes is refused');
});

test('moderation: roles come from the database, bans block posting', opts, async t => {
  const s = await boot(); t.after(s.close); const user = s.client(), mod = s.client(), anon = s.client(), victim = s.client();
  await signup(user, 'Normal'); await signup(mod, 'Moddy'); await signup(victim, 'Victim');
  await s.pool.query("UPDATE users SET role = 'moderator' WHERE username = 'Moddy'");
  assert.equal((await mod.get('/api/me')).data.user.role, 'moderator', 'role changes apply immediately');
  assert.equal((await s.client().get('/api/mod/reports')).status, 401, 'signed-out visitors are refused');
  assert.equal((await user.get('/api/mod/reports')).status, 403, 'regular users are refused');
  assert.equal((await user.post('/api/mod/bans', { reportId: 1 })).status, 403);
  assert.equal((await user.post('/api/auth/signup', { username: 'Hacker', email: 'h@example.com', password: 'longenough1', role: 'admin' })).status, 201);
  assert.equal((await user.get('/api/me')).data.user.role, 'user', 'a role sent by the browser is ignored');
  const bad = (await victim.post('/api/posts', { title: 'Nasty content', body: 'Something against the rules.' })).data;
  await sleep(10);
  assert.equal((await anon.post('/api/reports', { type: 'post', postId: bad.id, targetId: bad.id, reason: 'Spam' })).status, 201);
  const list = (await mod.get('/api/mod/reports?status=open')).data.reports; assert.equal(list.length, 1); assert.equal(list[0].reported, 'Victim'); assert.match(list[0].snapshot, /Nasty content/);
  assert.equal((await mod.put(`/api/mod/reports/${list[0].id}`, { status: 'bogus' })).status, 400);
  assert.equal((await mod.del(`/api/posts/${bad.id}`)).status, 200, 'moderators can remove content');
  assert.equal((await mod.put(`/api/posts/${bad.id}`, { title: 'Edited by mod', body: 'Mods may not rewrite posts.' })).status, 404);
  assert.equal((await mod.post('/api/mod/bans', { reportId: list[0].id, days: 7, reason: 'spam' })).status, 201);
  assert.equal((await mod.get('/api/mod/reports?status=open')).data.reports.length, 0, 'banning resolves the report');
  assert.equal((await victim.post('/api/posts', { title: 'Back again', body: 'Trying to post while banned.' })).status, 403, 'banned accounts cannot post');
  const cookieAnon = anon.jar.get('jg_anon'); await s.db.addBan({ anonId: cookieAnon }); await sleep(200);
  assert.equal((await anon.post('/api/posts', { title: 'Banned anon', body: 'Should not get through.' })).status, 403, 'banned anonymous IDs are blocked');
  await s.pool.query("UPDATE bans SET expires_at = now() - interval '1 day'");
  assert.equal((await victim.post('/api/posts', { title: 'After the ban', body: 'The ban has expired now.' })).status, 201, 'expired bans no longer apply');
});

test('profile privacy and rate limiting', opts, async t => {
  const s = await boot(); t.after(s.close); const a = s.client(), b = s.client();
  await signup(a, 'Alice'); await signup(b, 'Bobby');
  await a.post('/api/posts', { title: 'Alice thread', body: 'A post by Alice here.' });
  await a.post('/api/posts/silksong/replies', { body: 'Alice comment on silksong' });
  const o = (await a.get('/api/me/overview')).data;
  assert.equal(o.user.username, 'Alice'); assert.equal(o.posts.length, 1); assert.equal(o.comments.length, 1); assert.equal(o.points, 1);
  assert.equal((await b.get('/api/me/overview')).data.posts.length, 0, 'you only ever see your own history');
  const lim = await boot({ limits: true }); t.after(lim.close); const c = lim.client(); let tooMany = 0;
  for (let i = 0; i < 25; i++) if ((await c.post('/api/auth/signin', { email: 'x@example.com', password: 'wrongwrong' })).status === 429) tooMany++;
  assert.ok(tooMany > 0, 'repeated sign-in attempts get rate limited');
});
