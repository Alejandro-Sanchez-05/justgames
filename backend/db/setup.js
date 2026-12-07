'use strict';
// Creates the tables and loads the sample data.  Usage:  npm run db:setup
// WARNING: schema.sql drops and recreates every table, so run it on a new database (or when you want to start over).
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path');
const { Pool } = require('pg');
const { poolConfig } = require('../src/config');
const seed = require('./seed-data');
const HOUR = 36e5;

async function setup(pool) {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  const ids = {};
  const user = async name => ids[name] || (ids[name] = (await pool.query(
    `INSERT INTO users (username, email, password_hash, created_at) VALUES ($1, $2, '!', now() - interval '400 days') RETURNING id`,
    [name, name.toLowerCase() + '@seed.invalid'])).rows[0].id);   // password "!" can never match, so nobody can sign in as a sample user
  const seller = await user('Just Games');
  for (const p of seed.posts) {
    const pid = (await pool.query(
      `INSERT INTO posts (user_id, slug, base_score, title, body, category, created_at) VALUES ($1,$2,$3,$4,$5,$6, now() - ($7 || ' hours')::interval) RETURNING id`,
      [await user(p.author), p.slug, p.score, p.title, p.body, p.category, String(p.hours)])).rows[0].id;
    let i = 0;
    for (const [a, text] of p.replies) {
      i++;
      await pool.query(`INSERT INTO comments (post_id, user_id, body, created_at) VALUES ($1,$2,$3, now() - ($4 || ' minutes')::interval)`,
        [pid, await user(a), text, String(Math.round(p.hours * 60) - i * 20)]);
    }
  }
  for (const l of seed.listings) {
    await pool.query(
      `INSERT INTO listings (slug, seller_id, title, platform, price, condition, format, region, age_rating, included, image, about, description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [l.slug, seller, l.title, l.platform, l.price, l.condition, l.format || null, l.region || null, l.age_rating || null, l.included || null, l.image || null, l.about || null, l.description]);
  }
  return { posts: seed.posts.length, listings: seed.listings.length };
}
module.exports = { setup };
if (require.main === module) {
  const pool = new Pool(poolConfig(process.env));
  setup(pool).then(r => { console.log(`Database ready: tables created, ${r.posts} sample threads and ${r.listings} sample listings loaded.`); return pool.end(); })
    .catch(e => { console.error('Setup failed:', e.message); process.exit(1); });
}
