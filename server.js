// ResistList — the Anti-Dopamine Store.
// Express server: serves the SPA, exposes a JSON API, handles accounts.

import express from 'express';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { CATALOG, CATEGORIES } from './data/catalog.js';
import { LEVELS } from './data/levels.js';
import * as store from './lib/store.js';
import * as goals from './lib/goals.js';
import * as temptations from './lib/temptations.js';
import { createSession, destroySession, userForToken } from './lib/auth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const SECURE = process.env.NODE_ENV === 'production';
const YEAR = 60 * 60 * 24 * 365;

app.use(express.json());
app.use(cookieParser);
app.use(express.static(join(__dirname, 'public')));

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
function authRequired(req, res, next) {
  const u = userForToken(req.cookies.sid);
  if (!u) return res.status(401).json({ error: 'Not signed in.' });
  req.user = u;
  next();
}
const fail = (res, err) => res.status(err.status || 500).json({ error: err.message || 'Something went wrong.' });

// ---- Public catalog (not secret) ----
app.get('/api/catalog', (_req, res) => {
  res.json({ catalog: CATALOG, categories: CATEGORIES, levels: LEVELS });
});

// ---- Auth ----
app.post('/api/auth/register', (req, res) => {
  try {
    const { username, password } = req.body || {};
    const u = store.createUser(username, password);
    setSessionCookie(res, createSession(u.id));
    res.json({ user: { username: u.username }, state: store.getState(u.id) });
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body || {};
    const u = store.authenticate(username, password);
    setSessionCookie(res, createSession(u.id));
    res.json({ user: { username: u.username }, state: store.getState(u.id) });
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(req.cookies.sid);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const u = userForToken(req.cookies.sid);
  if (!u) return res.json({ user: null, state: null });
  res.json({ user: { username: u.username }, state: store.getState(u.id) });
});

// ---- App (per-user, protected) ----
app.get('/api/state', authRequired, (req, res) => res.json(store.getState(req.user.id)));

app.post('/api/resist', authRequired, (req, res) => {
  try {
    const kind = req.body && req.body.kind === 'real' ? 'real' : 'catalog';
    res.json(store.resist(req.user.id, req.body && req.body.items, kind));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/settings', authRequired, (req, res) => {
  try {
    res.json(store.updateSettings(req.user.id, req.body || {}));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/reset', authRequired, (req, res) => res.json(store.reset(req.user.id)));

// ---- Savings goals ----
app.post('/api/goals', authRequired, (req, res) => {
  try {
    const { name, target } = req.body || {};
    goals.createGoal(req.user.id, name, target);
    res.json(store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/goals/:id/activate', authRequired, (req, res) => {
  try {
    goals.setActiveGoal(req.user.id, Number(req.params.id));
    res.json(store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.delete('/api/goals/:id', authRequired, (req, res) => {
  goals.deleteGoal(req.user.id, Number(req.params.id));
  res.json(store.getState(req.user.id));
});

// ---- Real-world temptations (cooling-off) ----
app.post('/api/temptations', authRequired, (req, res) => {
  try {
    temptations.addTemptation(req.user.id, req.body || {});
    res.json(store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/temptations/:id/resist', authRequired, (req, res) => {
  try {
    res.json(store.resistTemptation(req.user.id, Number(req.params.id)));
  } catch (e) {
    fail(res, e);
  }
});

app.post('/api/temptations/:id/bought', authRequired, (req, res) => {
  try {
    temptations.markBought(req.user.id, Number(req.params.id));
    res.json(store.getState(req.user.id));
  } catch (e) {
    fail(res, e);
  }
});

app.delete('/api/temptations/:id', authRequired, (req, res) => {
  temptations.cancelTemptation(req.user.id, Number(req.params.id));
  res.json(store.getState(req.user.id));
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ---- Listen, walking forward if the port is busy ----
function start(port, attemptsLeft = 15) {
  const server = app.listen(port, () => {
    console.log(`\n  🛒🚫  ResistList — the Anti-Dopamine Store`);
    console.log(`  Running at  http://localhost:${port}\n`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      console.warn(`  ⚠ Port ${port} is busy, trying ${port + 1}…`);
      start(port + 1, attemptsLeft - 1);
    } else {
      console.error(`  ✖ Could not start server: ${err.message}`);
      process.exit(1);
    }
  });
}

start(Number(PORT));
