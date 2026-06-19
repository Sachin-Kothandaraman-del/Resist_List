// Per-user game logic, backed by Postgres. Every function is async and takes a
// userId so the app can host many accounts.

import { pool, tx, row, rows } from './db.js';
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

const getUser = (userId, x = pool) => row(x, 'SELECT * FROM users WHERE id = $1', [userId]);

// ---- Accounts ----
export async function createUser(username, password) {
  username = String(username || '').trim();
  if (username.length < 2) throw httpErr(400, 'Username must be at least 2 characters.');
  if (String(password || '').length < 4) throw httpErr(400, 'Password must be at least 4 characters.');
  if (await row(pool, 'SELECT 1 FROM users WHERE LOWER(username) = LOWER($1)', [username]))
    throw httpErr(409, 'That username is already taken.');
  return row(pool, 'INSERT INTO users(username, password_hash) VALUES ($1, $2) RETURNING *', [username, hashPassword(password)]);
}

export async function authenticate(username, password) {
  const u = await row(pool, 'SELECT * FROM users WHERE LOWER(username) = LOWER($1)', [String(username || '').trim()]);
  if (!u || !verifyPassword(password, u.password_hash)) throw httpErr(401, 'Wrong username or password.');
  return u;
}

// ---- Settings / onboarding ----
export async function updateSettings(userId, { hourlyWage, monthlyBudget } = {}) {
  const hw = hourlyWage === '' || hourlyWage == null ? null : Math.max(0, Number(hourlyWage) || 0);
  const mb = monthlyBudget === '' || monthlyBudget == null ? null : Math.max(0, Number(monthlyBudget) || 0);
  await pool.query('UPDATE users SET hourly_wage = $1, monthly_budget = $2, onboarded = 1 WHERE id = $3', [hw, mb, userId]);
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
export async function getState(userId) {
  const u = await getUser(userId);
  if (!u) throw httpErr(401, 'User not found.');

  const [historyRows, achRows, catRows, goalList, active, tempts] = await Promise.all([
    rows(pool, 'SELECT * FROM orders WHERE user_id = $1 ORDER BY date DESC LIMIT 100', [userId]),
    rows(pool, 'SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = $1', [userId]),
    rows(pool, 'SELECT category, amount FROM category_savings WHERE user_id = $1', [userId]),
    goals.listGoals(userId),
    goals.activeGoal(userId),
    temptations.listTemptations(userId),
  ]);

  const history = historyRows.map((o) => ({
    id: o.id,
    date: o.date,
    total: o.total,
    pointsEarned: o.points_earned,
    kind: o.kind,
    items: JSON.parse(o.items_json),
  }));
  const unlocked = new Map(achRows.map((r) => [r.achievement_id, r.unlocked_at]));
  const categorySavings = Object.fromEntries(catRows.map((r) => [r.category, round2(r.amount)]));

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
    goals: goalList,
    activeGoal: active,
    temptations: tempts,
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

// ---- Achievements (executor-aware so they run inside the resist txn) ----
async function unlock(x, userId, list, id) {
  const res = await x.query(
    'INSERT INTO user_achievements(user_id, achievement_id) VALUES ($1, $2) ON CONFLICT (user_id, achievement_id) DO NOTHING',
    [userId, id]
  );
  if (res.rowCount > 0) {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) list.push({ id: def.id, name: def.name, emoji: def.emoji, description: def.description });
  }
}

async function checkAchievements(x, userId, list, { totalOrders, savings, streak, total }) {
  if (totalOrders >= 1) await unlock(x, userId, list, 'first_resist');
  if (savings >= 100) await unlock(x, userId, list, 'saved_100');
  if (savings >= 500) await unlock(x, userId, list, 'saved_500');
  if (savings >= 1000) await unlock(x, userId, list, 'saved_1000');
  if (totalOrders >= 10) await unlock(x, userId, list, 'orders_10');
  if (totalOrders >= 50) await unlock(x, userId, list, 'orders_50');
  if (streak >= 3) await unlock(x, userId, list, 'streak_3');
  if (streak >= 7) await unlock(x, userId, list, 'streak_7');
  if (total >= 200) await unlock(x, userId, list, 'big_cart');
  const cats = (await x.query('SELECT category FROM category_savings WHERE user_id = $1 AND amount > 0', [userId])).rows.map((r) => r.category);
  if (ALL_CATEGORIES.every((c) => cats.includes(c))) await unlock(x, userId, list, 'all_categories');
}

// ---- The core action: resist a cart ----
export async function resist(userId, rawItems, kind = 'catalog') {
  const u = await getUser(userId);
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
  await tx(async (client) => {
    await client.query(
      `UPDATE users SET points = $1, savings = $2, total_orders = total_orders + 1,
       total_items = total_items + $3, streak = $4, best_streak = $5, last_resist_date = $6 WHERE id = $7`,
      [newPoints, newSavings, itemCount, streak, bestStreak, today, userId]
    );
    for (const i of items) {
      await client.query(
        `INSERT INTO category_savings(user_id, category, amount) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, category) DO UPDATE SET amount = category_savings.amount + EXCLUDED.amount`,
        [userId, i.category, round2(i.price * i.qty)]
      );
    }
    await client.query('INSERT INTO orders(id, user_id, date, total, points_earned, items_json, kind) VALUES ($1,$2,$3,$4,$5,$6,$7)', [
      order.id,
      userId,
      order.date,
      total,
      pointsEarned,
      JSON.stringify(items),
      kind,
    ]);
    goalCredit = await goals.creditActiveGoal(client, userId, total);
    await checkAchievements(client, userId, newlyUnlocked, { totalOrders: u.total_orders + 1, savings: newSavings, streak, total });
    if (goalCredit && goalCredit.justAchieved) await unlock(client, userId, newlyUnlocked, 'goal_reached');
  });

  return {
    order,
    reward: { pointsEarned, basePoints, resistBonus, total, streak, newlyUnlocked, goal: goalCredit },
    reflection: pickReflection(),
    state: await getState(userId),
  };
}

// ---- Resist a real-world temptation that has finished cooling off ----
export async function resistTemptation(userId, id) {
  const t = await temptations.getTemptation(userId, id);
  if (!t) throw httpErr(404, 'Temptation not found.');
  if (t.status !== 'cooling') throw httpErr(400, 'This one is already resolved.');
  if (Date.now() < new Date(t.unlock_at).getTime()) throw httpErr(400, 'Still cooling down — give it more time.');

  const result = await resist(userId, [{ name: t.name, price: t.price, qty: 1 }], 'real');
  await temptations.markResisted(userId, id);
  await unlock(pool, userId, result.reward.newlyUnlocked, 'real_resist');
  result.state = await getState(userId);
  return result;
}

// ---- Delete the whole account (and everything it owns, via ON DELETE CASCADE) ----
export async function deleteAccount(userId, password) {
  const u = await getUser(userId);
  if (!u) throw httpErr(404, 'User not found.');
  if (!verifyPassword(password, u.password_hash)) throw httpErr(401, 'Wrong password — account not deleted.');
  await pool.query('DELETE FROM users WHERE id = $1', [userId]);
}

export async function reset(userId) {
  await tx(async (client) => {
    await client.query('DELETE FROM orders WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM user_achievements WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM category_savings WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM goals WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM temptations WHERE user_id = $1', [userId]);
    await client.query(
      `UPDATE users SET points = 0, savings = 0, total_orders = 0, total_items = 0,
       streak = 0, best_streak = 0, last_resist_date = NULL WHERE id = $1`,
      [userId]
    );
  });
  return getState(userId);
}
