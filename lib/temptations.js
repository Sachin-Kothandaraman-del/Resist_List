// Real-world temptations with a cooling-off timer. Add the thing you're about to
// buy, let it sit, then decide once the timer expires.

import db from './db.js';
import { httpErr, round2 } from './util.js';

// Allowed cooling durations (minutes).
export const DURATIONS = { '20m': 20, '1h': 60, '24h': 1440, '48h': 2880 };

function decorate(t) {
  const now = Date.now();
  const unlockMs = Date.parse(t.unlock_at);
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

export function listTemptations(userId) {
  return db
    .prepare("SELECT * FROM temptations WHERE user_id = ? ORDER BY (status = 'cooling') DESC, created_at DESC")
    .all(userId)
    .map(decorate);
}

export function getTemptation(userId, id) {
  return db.prepare('SELECT * FROM temptations WHERE id = ? AND user_id = ?').get(id, userId);
}

export function addTemptation(userId, { name, price, url, note, duration } = {}) {
  name = String(name || '').trim().slice(0, 80);
  price = round2(Math.max(0, Number(price) || 0));
  if (!name) throw httpErr(400, 'What are you tempted by?');
  if (price <= 0) throw httpErr(400, 'Add a price so you can bank it later.');
  const mins = DURATIONS[duration] || DURATIONS['20m'];
  const now = new Date();
  const unlock = new Date(now.getTime() + mins * 60000);
  db.prepare(
    "INSERT INTO temptations(user_id, name, price, url, note, created_at, unlock_at, status) VALUES (?,?,?,?,?,?,?,'cooling')"
  ).run(
    userId,
    name,
    price,
    url ? String(url).slice(0, 300) : null,
    note ? String(note).slice(0, 200) : null,
    now.toISOString(),
    unlock.toISOString()
  );
}

export function markBought(userId, id) {
  const t = getTemptation(userId, id);
  if (!t) throw httpErr(404, 'Temptation not found.');
  if (t.status !== 'cooling') throw httpErr(400, 'This one is already resolved.');
  db.prepare("UPDATE temptations SET status = 'bought', resolved_at = ? WHERE id = ?").run(new Date().toISOString(), id);
}

export function markResisted(userId, id) {
  db.prepare("UPDATE temptations SET status = 'resisted', resolved_at = ? WHERE id = ? AND user_id = ?").run(
    new Date().toISOString(),
    id,
    userId
  );
}

export function cancelTemptation(userId, id) {
  db.prepare("DELETE FROM temptations WHERE id = ? AND user_id = ? AND status = 'cooling'").run(id, userId);
}
