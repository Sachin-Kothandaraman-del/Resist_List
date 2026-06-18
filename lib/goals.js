// Savings goals. Each resist credits the active goal; when it fills, the next
// unachieved goal auto-activates.

import db from './db.js';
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

export function listGoals(userId) {
  return db
    .prepare('SELECT * FROM goals WHERE user_id = ? ORDER BY (achieved_at IS NOT NULL), active DESC, created_at ASC')
    .all(userId)
    .map(decorate);
}

export function activeGoal(userId) {
  const g = db.prepare('SELECT * FROM goals WHERE user_id = ? AND active = 1 AND achieved_at IS NULL').get(userId);
  return g ? decorate(g) : null;
}

export function createGoal(userId, name, target) {
  name = String(name || '').trim().slice(0, 60);
  target = round2(Number(target) || 0);
  if (!name) throw httpErr(400, 'Give your goal a name.');
  if (target <= 0) throw httpErr(400, 'Target must be greater than $0.');
  const hasActive = db.prepare('SELECT 1 FROM goals WHERE user_id = ? AND active = 1 AND achieved_at IS NULL').get(userId);
  db.prepare('INSERT INTO goals(user_id, name, target, saved, active, created_at) VALUES (?,?,?,0,?,?)').run(
    userId,
    name,
    target,
    hasActive ? 0 : 1,
    new Date().toISOString()
  );
}

export function setActiveGoal(userId, goalId) {
  const g = db.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').get(goalId, userId);
  if (!g) throw httpErr(404, 'Goal not found.');
  if (g.achieved_at) throw httpErr(400, 'That goal is already reached.');
  db.transaction(() => {
    db.prepare('UPDATE goals SET active = 0 WHERE user_id = ?').run(userId);
    db.prepare('UPDATE goals SET active = 1 WHERE id = ? AND user_id = ?').run(goalId, userId);
  })();
}

export function deleteGoal(userId, goalId) {
  db.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?').run(goalId, userId);
}

// Add `amount` to the active goal. Returns a small summary or null.
export function creditActiveGoal(userId, amount) {
  const g = db.prepare('SELECT * FROM goals WHERE user_id = ? AND active = 1 AND achieved_at IS NULL').get(userId);
  if (!g) return null;
  const newSaved = round2(g.saved + amount);
  let justAchieved = false;
  if (newSaved >= g.target) {
    db.prepare('UPDATE goals SET saved = ?, achieved_at = ?, active = 0 WHERE id = ?').run(newSaved, new Date().toISOString(), g.id);
    justAchieved = true;
    const next = db.prepare('SELECT id FROM goals WHERE user_id = ? AND achieved_at IS NULL AND id <> ? ORDER BY created_at ASC').get(userId, g.id);
    if (next) db.prepare('UPDATE goals SET active = 1 WHERE id = ?').run(next.id);
  } else {
    db.prepare('UPDATE goals SET saved = ? WHERE id = ?').run(newSaved, g.id);
  }
  return { goalId: g.id, name: g.name, target: round2(g.target), saved: newSaved, justAchieved };
}
