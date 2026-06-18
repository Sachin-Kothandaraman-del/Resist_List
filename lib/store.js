// Per-user game logic, backed by SQLite. Every function takes a userId so the
// app can host many accounts.

import db from './db.js';
import { httpErr, round2 } from './util.js';
import { hashPassword, verifyPassword } from './auth.js';
import * as goals from './goals.js';
import * as temptations from './temptations.js';
import { LEVELS } from '../data/levels.js';
import { ACHIEVEMENTS } from '../data/achievements.js';
import { CATALOG, ITEMS_BY_ID } from '../data/catalog.js';

const ALL_CATEGORIES = [...new Set(CATALOG.map((p) => p.category))];
const clampQty = (q) => Math.max(1, Math.min(99, parseInt(q, 10) || 1));

const REFLECTIONS = [
  'That craving will pass in 20 minutes. Your savings will not.',
  'You just bought yourself a little more freedom instead.',
  'The urge is real. The need was not.',
  'Money kept is money earned. Nice.',
  'Future-you just sent a thank-you note.',
  'You felt the dopamine and kept the cash. Both.',
  'Owning less, wanting less — that is the cheat code.',
  'A cart resisted is a tiny act of self-respect.',
  'The thing was never going to fix the feeling.',
  'You closed the loop without opening your wallet.',
];
const pickReflection = () => REFLECTIONS[(Math.random() * REFLECTIONS.length) | 0];

// ---- Accounts ----
const getUser = db.prepare('SELECT * FROM users WHERE id = ?');

export function createUser(username, password) {
  username = String(username || '').trim();
  if (username.length < 2) throw httpErr(400, 'Username must be at least 2 characters.');
  if (String(password || '').length < 4) throw httpErr(400, 'Password must be at least 4 characters.');
  if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(username))
    throw httpErr(409, 'That username is already taken.');
  const info = db
    .prepare('INSERT INTO users(username, password_hash, created_at) VALUES (?,?,?)')
    .run(username, hashPassword(password), new Date().toISOString());
  return getUser.get(info.lastInsertRowid);
}

export function authenticate(username, password) {
  const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(String(username || '').trim());
  if (!u || !verifyPassword(password, u.password_hash)) throw httpErr(401, 'Wrong username or password.');
  return u;
}

// ---- Settings / onboarding ----
export function updateSettings(userId, { hourlyWage, monthlyBudget } = {}) {
  const hw = hourlyWage === '' || hourlyWage == null ? null : Math.max(0, Number(hourlyWage) || 0);
  const mb = monthlyBudget === '' || monthlyBudget == null ? null : Math.max(0, Number(monthlyBudget) || 0);
  db.prepare('UPDATE users SET hourly_wage = ?, monthly_budget = ?, onboarded = 1 WHERE id = ?').run(hw, mb, userId);
  return getState(userId);
}

// ---- Levels ----
export function levelFor(points) {
  let current = LEVELS[0];
  let next = null;
  for (let i = 0; i < LEVELS.length; i++) {
    if (points >= LEVELS[i].minPoints) {
      current = LEVELS[i];
      next = LEVELS[i + 1] || null;
    }
  }
  const floor = current.minPoints;
  const ceil = next ? next.minPoints : current.minPoints;
  const progress = next ? Math.min(1, (points - floor) / (ceil - floor)) : 1;
  return {
    ...current,
    index: LEVELS.indexOf(current),
    total: LEVELS.length,
    next,
    progress,
    pointsToNext: next ? Math.max(0, next.minPoints - points) : 0,
  };
}

// ---- Read full state for the front-end ----
export function getState(userId) {
  const u = getUser.get(userId);
  if (!u) throw httpErr(401, 'User not found.');

  const history = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY date DESC LIMIT 100')
    .all(userId)
    .map((o) => ({
      id: o.id,
      date: o.date,
      total: o.total,
      pointsEarned: o.points_earned,
      kind: o.kind,
      items: JSON.parse(o.items_json),
    }));

  const unlocked = new Map(
    db.prepare('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?').all(userId).map((r) => [r.achievement_id, r.unlocked_at])
  );

  const categorySavings = Object.fromEntries(
    db.prepare('SELECT category, amount FROM category_savings WHERE user_id = ?').all(userId).map((r) => [r.category, r.amount])
  );

  return {
    user: {
      username: u.username,
      hourlyWage: u.hourly_wage,
      monthlyBudget: u.monthly_budget,
      onboarded: !!u.onboarded,
    },
    points: u.points,
    savings: round2(u.savings),
    totalOrders: u.total_orders,
    totalItems: u.total_items,
    streak: u.streak,
    bestStreak: u.best_streak,
    lastResistDate: u.last_resist_date,
    categorySavings,
    level: levelFor(u.points),
    history,
    goals: goals.listGoals(userId),
    activeGoal: goals.activeGoal(userId),
    temptations: temptations.listTemptations(userId),
    achievements: ACHIEVEMENTS.map((a) => ({
      ...a,
      unlocked: unlocked.has(a.id),
      unlockedAt: unlocked.get(a.id) || null,
    })),
  };
}

// ---- Date helpers (local time, YYYY-MM-DD) ----
function localDate(d = new Date()) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d - off).toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}

// ---- Build a normalized item list from a request ----
function buildItems(rawItems, kind) {
  const items = [];
  for (const it of rawItems || []) {
    const qty = clampQty(it.qty);
    if (kind === 'real') {
      const price = Math.max(0, round2(Number(it.price) || 0));
      const name = String(it.name || 'A real temptation').slice(0, 80);
      if (price <= 0) continue;
      items.push({ name, emoji: '🧲', price, category: 'real', qty });
    } else {
      const p = ITEMS_BY_ID[it.id];
      if (!p) continue;
      items.push({ id: p.id, name: p.name, emoji: p.emoji, price: p.price, category: p.category, qty });
    }
  }
  return items;
}

// ---- Achievements ----
function unlock(userId, list, id) {
  const exists = db.prepare('SELECT 1 FROM user_achievements WHERE user_id = ? AND achievement_id = ?').get(userId, id);
  if (exists) return;
  db.prepare('INSERT INTO user_achievements(user_id, achievement_id, unlocked_at) VALUES (?,?,?)').run(userId, id, new Date().toISOString());
  const def = ACHIEVEMENTS.find((a) => a.id === id);
  if (def) list.push({ id: def.id, name: def.name, emoji: def.emoji, description: def.description });
}

function checkAchievements(userId, list, { totalOrders, savings, streak, total }) {
  if (totalOrders >= 1) unlock(userId, list, 'first_resist');
  if (savings >= 100) unlock(userId, list, 'saved_100');
  if (savings >= 500) unlock(userId, list, 'saved_500');
  if (savings >= 1000) unlock(userId, list, 'saved_1000');
  if (totalOrders >= 10) unlock(userId, list, 'orders_10');
  if (totalOrders >= 50) unlock(userId, list, 'orders_50');
  if (streak >= 3) unlock(userId, list, 'streak_3');
  if (streak >= 7) unlock(userId, list, 'streak_7');
  if (total >= 200) unlock(userId, list, 'big_cart');
  const cats = db.prepare('SELECT category FROM category_savings WHERE user_id = ? AND amount > 0').all(userId).map((r) => r.category);
  if (ALL_CATEGORIES.every((c) => cats.includes(c))) unlock(userId, list, 'all_categories');
}

// ---- The core action: resist a cart ----
export function resist(userId, rawItems, kind = 'catalog') {
  const u = getUser.get(userId);
  if (!u) throw httpErr(401, 'User not found.');

  const items = buildItems(rawItems, kind);
  if (!items.length) throw httpErr(400, 'Your cart is empty.');

  const total = round2(items.reduce((s, i) => s + i.price * i.qty, 0));
  const itemCount = items.reduce((s, i) => s + i.qty, 0);
  const basePoints = Math.round(total);
  const resistBonus = 25;
  const pointsEarned = basePoints + resistBonus;

  // Streak by local calendar day.
  const today = localDate();
  let streak = u.streak;
  if (u.last_resist_date) {
    const gap = daysBetween(u.last_resist_date, today);
    if (gap === 1) streak += 1;
    else if (gap > 1) streak = 1;
  } else {
    streak = 1;
  }
  const bestStreak = Math.max(u.best_streak, streak);
  const newPoints = u.points + pointsEarned;
  const newSavings = round2(u.savings + total);

  const order = {
    id: 'R' + Date.now().toString(36).toUpperCase(),
    date: new Date().toISOString(),
    items,
    total,
    pointsEarned,
    kind,
  };

  const newlyUnlocked = [];
  let goalCredit = null;
  db.transaction(() => {
    db.prepare(
      `UPDATE users SET points = ?, savings = ?, total_orders = total_orders + 1,
       total_items = total_items + ?, streak = ?, best_streak = ?, last_resist_date = ? WHERE id = ?`
    ).run(newPoints, newSavings, itemCount, streak, bestStreak, today, userId);

    for (const i of items) {
      db.prepare(
        `INSERT INTO category_savings(user_id, category, amount) VALUES (?,?,?)
         ON CONFLICT(user_id, category) DO UPDATE SET amount = round(amount + excluded.amount, 2)`
      ).run(userId, i.category, round2(i.price * i.qty));
    }

    db.prepare(
      'INSERT INTO orders(id, user_id, date, total, points_earned, items_json, kind) VALUES (?,?,?,?,?,?,?)'
    ).run(order.id, userId, order.date, total, pointsEarned, JSON.stringify(items), kind);

    goalCredit = goals.creditActiveGoal(userId, total);
    checkAchievements(userId, newlyUnlocked, { totalOrders: u.total_orders + 1, savings: newSavings, streak, total });
    if (goalCredit && goalCredit.justAchieved) unlock(userId, newlyUnlocked, 'goal_reached');
  })();

  return {
    order,
    reward: { pointsEarned, basePoints, resistBonus, total, streak, newlyUnlocked, goal: goalCredit },
    reflection: pickReflection(),
    state: getState(userId),
  };
}

// ---- Resist a real-world temptation that has finished cooling off ----
export function resistTemptation(userId, id) {
  const t = temptations.getTemptation(userId, id);
  if (!t) throw httpErr(404, 'Temptation not found.');
  if (t.status !== 'cooling') throw httpErr(400, 'This one is already resolved.');
  if (Date.now() < Date.parse(t.unlock_at)) throw httpErr(400, 'Still cooling down — give it more time.');

  const result = resist(userId, [{ name: t.name, price: t.price, qty: 1 }], 'real');
  temptations.markResisted(userId, id);
  unlock(userId, result.reward.newlyUnlocked, 'real_resist');
  result.state = getState(userId);
  return result;
}

export function reset(userId) {
  db.transaction(() => {
    db.prepare('DELETE FROM orders WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_achievements WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM category_savings WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM goals WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM temptations WHERE user_id = ?').run(userId);
    db.prepare(
      `UPDATE users SET points = 0, savings = 0, total_orders = 0, total_items = 0,
       streak = 0, best_streak = 0, last_resist_date = NULL WHERE id = ?`
    ).run(userId);
  })();
  return getState(userId);
}
