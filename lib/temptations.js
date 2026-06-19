// Real-world temptations with a cooling-off timer (Postgres).

import { pool, row, rows } from './db.js';
import { httpErr, round2 } from './util.js';

export const DURATIONS = { '20m': 20, '1h': 60, '24h': 1440, '48h': 2880 };

function decorate(t) {
  const now = Date.now();
  const unlockMs = new Date(t.unlock_at).getTime();
  return {
    id: t.id,
    name: t.name,
    price: round2(t.price),
    url: t.url,
    note: t.note,
    createdAt: t.created_at,
    unlockAt: t.unlock_at,
    status: t.status,
    resolvedAt: t.resolved_at,
    ready: t.status === 'cooling' && now >= unlockMs,
    msLeft: t.status === 'cooling' ? Math.max(0, unlockMs - now) : 0,
  };
}

export async function listTemptations(userId) {
  const r = await rows(pool, "SELECT * FROM temptations WHERE user_id = $1 ORDER BY (status = 'cooling') DESC, created_at DESC", [userId]);
  return r.map(decorate);
}

export async function getTemptation(userId, id) {
  return row(pool, 'SELECT * FROM temptations WHERE id = $1 AND user_id = $2', [id, userId]);
}

export async function addTemptation(userId, { name, price, url, note, duration } = {}) {
  name = String(name || '').trim().slice(0, 80);
  price = round2(Math.max(0, Number(price) || 0));
  if (!name) throw httpErr(400, 'What are you tempted by?');
  if (price <= 0) throw httpErr(400, 'Add a price so you can bank it later.');
  const mins = DURATIONS[duration] || DURATIONS['20m'];
  const now = new Date();
  const unlock = new Date(now.getTime() + mins * 60000);
  await pool.query(
    "INSERT INTO temptations(user_id, name, price, url, note, created_at, unlock_at, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'cooling')",
    [userId, name, price, url ? String(url).slice(0, 300) : null, note ? String(note).slice(0, 200) : null, now.toISOString(), unlock.toISOString()]
  );
}

export async function markBought(userId, id) {
  const t = await getTemptation(userId, id);
  if (!t) throw httpErr(404, 'Temptation not found.');
  if (t.status !== 'cooling') throw httpErr(400, 'This one is already resolved.');
  await pool.query("UPDATE temptations SET status = 'bought', resolved_at = now() WHERE id = $1", [id]);
}

export async function markResisted(userId, id) {
  await pool.query("UPDATE temptations SET status = 'resisted', resolved_at = now() WHERE id = $1 AND user_id = $2", [id, userId]);
}

export async function cancelTemptation(userId, id) {
  await pool.query("DELETE FROM temptations WHERE id = $1 AND user_id = $2 AND status = 'cooling'", [id, userId]);
}
