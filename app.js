// The Express app (no server.listen here). Used by both the local server
// (server.js) and the Vercel serverless entry (api/index.js).

import express from 'express';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { CATALOG, CATEGORIES } from './data/catalog.js';
import { LEVELS } from './data/levels.js';
import { ensureSchema } from './lib/db.js';
import * as store from './lib/store.js';
import * as goals from './lib/goals.js';
import * as temptations from './lib/temptations.js';
import { createSession, destroySession, userForToken } from './lib/auth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const SECURE = process.env.NODE_ENV === 'production';
const YEAR = 60 * 60 * 24 * 365;

app.use(express.json());
app.use(cookieParser);
app.use(express.static(join(__dirname, 'public')));

// Make sure the schema exists before handling any API request.
app.use('/api', async (_req, res, next) => {
  try {
    await ensureSchema();
    next();
  } catch (e) {
    console.error('Database/schema error:', e.message);
    res.status(503).json({ error: 'Database unavailable. Check DATABASE_URL.' });
  }
});

// ---- Cookie helpers ----
function cookieParser(req, _res, next) {
  req.cookies = {};
  const raw = req.headers.cookie;
  if (raw) {
    for (const part of raw.split(';')) {
      const i = part.indexOf('=');
      if (i > -1) req.cookies[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
  }
  next();
}
function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; Max-Age=${YEAR}; SameSite=Lax${SECURE ? '; Secure' : ''}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
}
async function authRequired(req, res, next) {
  try {
    const u = await userForToken(req.cookies.sid);
    if (!u) return res.status(401).json({ error: 'Not signed in.' });
    req.user = u;
    next();
  } catch (e) {
    next(e);
  }
}
const fail = (res, err) => res.status(err.status || 500).json({ error: err.message || 'Something went wrong.' });

// ---- Public catalog ----
app.get('/api/catalog', (_req, res) => {
  res.json({ catalog: CATALOG, categories: CATEGORIES, levels: LEVELS });
});

// ---- Auth ----
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const u = await store.createUser(username, password);
    setSessionCookie(res, await createSession(u.id));
    res.json({ user: { username: u.username }, state: await store.getState(u.id) });
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const u = await store.authenticate(username, password);
    setSessionCookie(res, await createSession(u.id));
    res.json({ user: { username: u.username }, state: await store.getState(u.id) });
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    await destroySession(req.cookies.sid);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const u = await userForToken(req.cookies.sid);
    if (!u) return res.json({ user: null, state: null });
    res.json({ user: { username: u.username }, state: await store.getState(u.id) });
  } catch (e) {
    fail(res, e);
  }
});

// ---- App (per-user, protected) ----
app.get('/api/state', authRequired, async (req, res) => {
  try {
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/resist', authRequired, async (req, res) => {
  try {
    const kind = req.body && req.body.kind === 'real' ? 'real' : 'catalog';
    res.json(await store.resist(req.user.id, req.body && req.body.items, kind));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/settings', authRequired, async (req, res) => {
  try {
    res.json(await store.updateSettings(req.user.id, req.body || {}));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/reset', authRequired, async (req, res) => {
  try {
    res.json(await store.reset(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/account/delete', authRequired, async (req, res) => {
  try {
    await store.deleteAccount(req.user.id, (req.body || {}).password);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

// ---- Savings goals ----
app.post('/api/goals', authRequired, async (req, res) => {
  try {
    const { name, target } = req.body || {};
    await goals.createGoal(req.user.id, name, target);
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/goals/:id/activate', authRequired, async (req, res) => {
  try {
    await goals.setActiveGoal(req.user.id, Number(req.params.id));
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.delete('/api/goals/:id', authRequired, async (req, res) => {
  try {
    await goals.deleteGoal(req.user.id, Number(req.params.id));
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

// ---- Real-world temptations ----
app.post('/api/temptations', authRequired, async (req, res) => {
  try {
    await temptations.addTemptation(req.user.id, req.body || {});
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/temptations/:id/resist', authRequired, async (req, res) => {
  try {
    res.json(await store.resistTemptation(req.user.id, Number(req.params.id)));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/temptations/:id/bought', authRequired, async (req, res) => {
  try {
    await temptations.markBought(req.user.id, Number(req.params.id));
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.delete('/api/temptations/:id', authRequired, async (req, res) => {
  try {
    await temptations.cancelTemptation(req.user.id, Number(req.params.id));
    res.json(await store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Unmatched API routes -> JSON 404 (don't fall through to the SPA).
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// SPA fallback for everything else (local dev; on Vercel static is served first).
app.get('*', (_req, res) => res.sendFile(join(__dirname, 'public', 'index.html')));

// Final error handler.
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error.' });
});

export default app;
