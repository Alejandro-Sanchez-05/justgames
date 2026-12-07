'use strict';
require('dotenv').config({ quiet: true });
const path = require('path');
const { Pool } = require('pg');
const { poolConfig } = require('./config');
const { create } = require('./db');
const { createApp } = require('./app');

async function main() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET (at least 32 random characters) in the environment or .env file.');
  const pool = new Pool(poolConfig(process.env));
  await pool.query('SELECT 1');   // fail early with a clear message if the database cannot be reached
  const db = create(pool);
  const frontendDir = process.env.FRONTEND_DIR || path.join(__dirname, '..', '..', 'frontend');
  const app = createApp(db, { secret, frontendDir });
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => console.log(`Just Games running on port ${port} (database: PostgreSQL, website: ${frontendDir})`));
}
main().catch(e => { console.error('Could not start:', e.message); process.exit(1); });
