'use strict';
// All settings come from environment variables (see .env.example). Nothing secret is written in the code.
function poolConfig(env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(env.DATABASE_URL);
  return { connectionString: env.DATABASE_URL, max: 10, ssl: env.DB_SSL === 'false' || (local && env.DB_SSL !== 'true') ? false : { rejectUnauthorized: false } };
}
module.exports = { poolConfig };
