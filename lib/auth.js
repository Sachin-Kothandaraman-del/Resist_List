// Password hashing + sessions. Hashing uses Node's built-in crypto; sessions
// live in Postgres so they work across serverless invocations.

import { scryptSync, randomBytes, timingSafeEqual } from 'crypto';
import { pool, row } from './db.js';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions(token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}

export async function destroySession(token) {
  if (token) await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
}

export async function userForToken(token) {
  if (!token) return null;
  return row(pool, 'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1', [token]);
}
