// Postgres connection pool + schema bootstrap. Works against any Postgres
// (Supabase in production, local Postgres in dev). Connection string comes
// from DATABASE_URL.

import pg from 'pg';

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('⚠ DATABASE_URL is not set — the app needs a Postgres connection string.');
}

// Supabase (and most hosted Postgres) require SSL; local Postgres does not.
function sslConfig(cs) {
  if (process.env.PGSSL === 'disable') return false;
  if (!cs || /@(localhost|127\.0\.0\.1|\[::1\])/.test(cs)) return false;
  return { rejectUnauthorized: false };
}

export const pool = new Pool({
  connectionString,
  ssl: sslConfig(connectionString),
  max: Number(process.env.PG_MAX || 3),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => console.error('Unexpected idle Postgres client error:', err.message));

// Helpers that take an executor (the pool, or a client inside a transaction).
export const row = async (x, text, params) => (await x.query(text, params)).rows[0] ?? null;
export const rows = async (x, text, params) => (await x.query(text, params)).rows;
export const query = (text, params) => pool.query(text, params);

// Run a function inside a transaction on a single pooled client.
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore rollback failure */
    }
    throw e;
  } finally {
    client.release();
  }
}

// Create tables once per process (idempotent). Awaited before any API call.
let schemaPromise = null;
export function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = pool.query(SCHEMA_SQL).then(() => true).catch((e) => {
      schemaPromise = null; // allow retry on next request
      throw e;
    });
  }
  return schemaPromise;
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  username        TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  hourly_wage     DOUBLE PRECISION,
  monthly_budget  DOUBLE PRECISION,
  onboarded       INTEGER NOT NULL DEFAULT 0,
  points          INTEGER NOT NULL DEFAULT 0,
  savings         DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_orders    INTEGER NOT NULL DEFAULT 0,
  total_items     INTEGER NOT NULL DEFAULT 0,
  streak          INTEGER NOT NULL DEFAULT 0,
  best_streak     INTEGER NOT NULL DEFAULT 0,
  last_resist_date TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id            TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date          TIMESTAMPTZ NOT NULL,
  total         DOUBLE PRECISION NOT NULL,
  points_earned INTEGER NOT NULL,
  items_json    TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'catalog'
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, date);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL,
  unlocked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS category_savings (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category  TEXT NOT NULL,
  amount    DOUBLE PRECISION NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, category)
);

CREATE TABLE IF NOT EXISTS goals (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  target      DOUBLE PRECISION NOT NULL,
  saved       DOUBLE PRECISION NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  achieved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS temptations (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  price       DOUBLE PRECISION NOT NULL,
  url         TEXT,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL,
  unlock_at   TIMESTAMPTZ NOT NULL,
  status      TEXT NOT NULL DEFAULT 'cooling',
  resolved_at TIMESTAMPTZ
);
`;
