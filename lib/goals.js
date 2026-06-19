// Savings goals (Postgres). Each resist credits the active goal; when it fills,
// the next unachieved goal auto-activates.

import { pool, tx, row, rows } from './db.js';
import { httpErr, round2 } from './util.js';

function decorate(g) {
  const pct = g.target > 0 ? Math.min(1, g.saved / g.target) : 0;
  return {
    id: g.id,
    name: g.name,
    target: round2(g.target),
    saved: round2(g.saved),
    active: !!g.active,
    achievedAt: g.achieved_at,
    pct,
    remaining: round2(Math.max(0, g.target - g.saved)),
  };
}

export async function listGoals(userId) {
  const r = await rows(pool, 'SELECT * FROM goals WHERE user_id = $1 ORDER BY (achieved_at IS NOT NULL), active DESC, created_at ASC', [userId]);
  return r.map(decorate);
}

export async function activeGoal(userId) {
  const g = await row(pool, 'SELECT * FROM goals WHERE user_id = $1 AND active = 1 AND achieved_at IS NULL', [userId]);
  return g ? decorate(g) : null;
}

export async function createGoal(userId, name, target) {
  name = String(name || '').trim().slice(0, 60);
  target = round2(Number(target) || 0);
  if (!name) throw httpErr(400, 'Give your goal a name.');
  if (target <= 0) throw httpErr(400, 'Target must be greater than $0.');
  const hasActive = await row(pool, 'SELECT 1 FROM goals WHERE user_id = $1 AND active = 1 AND achieved_at IS NULL', [userId]);
  await pool.query('INSERT INTO goals(user_id, name, target, saved, active) VALUES ($1, $2, $3, 0, $4)', [userId, name, target, hasActive ? 0 : 1]);
}

export async function setActiveGoal(userId, goalId) {
  const g = await row(pool, 'SELECT * FROM goals WHERE id = $1 AND user_id = $2', [goalId, userId]);
  if (!g) throw httpErr(404, 'Goal not found.');
  if (g.achieved_at) throw httpErr(400, 'That goal is already reached.');
  await tx(async (c) => {
    await c.query('UPDATE goals SET active = 0 WHERE user_id = $1', [userId]);
    await c.query('UPDATE goals SET active = 1 WHERE id = $1 AND user_id = $2', [goalId, userId]);
  });
}

export async function deleteGoal(userId, goalId) {
  await pool.query('DELETE FROM goals WHERE id = $1 AND user_id = $2', [goalId, userId]);
}

// Add `amount` to the active goal. `x` is an executor (a client during a resist
// transaction, or the pool). Returns a summary or null.
export async function creditActiveGoal(x, userId, amount) {
  const g = await row(x, 'SELECT * FROM goals WHERE user_id = $1 AND active = 1 AND achieved_at IS NULL', [userId]);
  if (!g) return null;
  const newSaved = round2(g.saved + amount);
  let justAchieved = false;
  if (newSaved >= g.target) {
    await x.query('UPDATE goals SET saved = $1, achieved_at = now(), active = 0 WHERE id = $2', [newSaved, g.id]);
    justAchieved = true;
    const next = await row(x, 'SELECT id FROM goals WHERE user_id = $1 AND achieved_at IS NULL AND id <> $2 ORDER BY created_at ASC LIMIT 1', [userId, g.id]);
    if (next) await x.query('UPDATE goals SET active = 1 WHERE id = $1', [next.id]);
  } else {
    await x.query('UPDATE goals SET saved = $1 WHERE id = $2', [newSaved, g.id]);
  }
  return { goalId: g.id, name: g.name, target: round2(g.target), saved: newSaved, justAchieved };
}
