# 🛒🚫 ResistList — The Anti-Dopamine Store

A **fake** store that rewards you for **not** buying.

You get the full ritual of online shopping — browse, add to cart, hit checkout, watch the
confirmation confetti — but instead of charging your card, the app **banks the money you
*would* have spent** as savings, and pays you back in **resist points**, **levels**,
**streaks**, and **achievements**.

It's a dopamine loop hijacked for good: the urge gets its little ceremony, your wallet stays shut.

## Features

- **A whole store** of tempting (fake) products across Food, Fashion, Tech, and Impulse Buys.
- **Cart + checkout flow** that feels real — then you hit **"Resist & Bank It"** instead of paying.
- **Savings counter** — every resisted cart adds its full price to your banked total.
- **Resist points & levels** — `$1 resisted = 1 point` + a 25-point resist bonus per cart, climbing from *Impulse Rookie* to *Monk Mode*.
- **Daily streaks** 🔥 — resist on consecutive days to build a streak.
- **10 achievements** — unlock badges for milestones (first resist, $1,000 banked, 7-day streak, big-cart willpower, and more).
- **Order history** of everything you talked yourself out of.
- **A reflection** after each resist, plus celebratory confetti.
- **Accounts** — register / log in; every account has its own savings, points, and history.
- **Onboarding + settings** — set a monthly "fun money" budget and your hourly wage.
- **Life-hours reframing** — with an hourly wage set, every price also shows as *"hours of your life"* (a $129 buy = "≈ 4.3 hrs of work").
- **Savings goals** — set goals (e.g. "New Laptop — $1,000"); every resist auto-credits the active goal, with a thermometer that fills and an always-visible progress strip. Goals auto-advance when reached.
- **Insights** — charts of *banked over time* and *resisted by category*, plus stat cards (best streak, avg per resist, this-month-vs-budget).
- **Real-world temptations** — the "talk me out of it" flow: add something you're actually about to buy, let it **cool off** behind a live countdown (20 min → 48 h), then decide. Resist it and you bank the money for real; or log honestly that you bought it.
- **Persistent** — everything is stored in a real SQLite database, so it survives restarts.

## Tech

- **Backend:** Node + Express, REST API, **Postgres** (`pg`) for storage (Supabase in
  production), accounts with salted password hashing (Node's built-in `crypto.scrypt`) and
  cookie sessions.
- **Frontend:** vanilla HTML/CSS/JS single-page app (no build step).
- **Deploy:** Vercel (the Express app runs as a serverless function via `api/index.js`).

## Run it locally

The app needs a Postgres database. Point it at your Supabase database (or any Postgres):

```bash
npm install
cp .env.example .env      # then put your DATABASE_URL in .env
npm start
```

Then open the URL it prints (e.g. **http://localhost:3000**). Tables are created
automatically on first run.

> **Port handling:** it starts on `3000`, but if that's busy (Docker Desktop holds 3000 on
> many Windows machines) it automatically walks forward to the next free port — `3001`,
> `3002`, … — and prints the actual URL on startup. Watch the console line `Running at …`.
>
> Dev mode with auto-reload: `npm run dev`
> Force a specific port: PowerShell `$env:PORT=4000; npm start` · cmd `set PORT=4000 && npm start`

## How it works

1. Browse the store and add things to your cart like you normally would.
2. Open the cart and hit **Resist & Bank It**.
3. The server records a "resisted order": it adds the cart total to your savings, awards
   points, updates your streak, and checks for newly unlocked achievements.
4. You get the confirmation dopamine — confetti, a satisfying total, a reflection — without
   spending a cent.

## Project layout

```
app.js                 The Express app (routes, auth/sessions) — shared
server.js              Local entry: loads .env, listens on a port
api/index.js           Vercel serverless entry (exports the app)
vercel.json            Vercel routing (static + serverless function)
schema.sql             Postgres schema (also auto-created on first run)
lib/db.js              Postgres pool + schema bootstrap
lib/auth.js            Password hashing + sessions (built-in crypto)
lib/store.js           Per-user game logic: scoring, streaks, achievements
lib/goals.js           Savings goals + crediting the active goal
lib/temptations.js     Real-world temptations + cooling-off timer
lib/util.js            Tiny shared helpers
data/catalog.js        The (fake) product catalog + categories
data/levels.js         Resist levels
data/achievements.js   Achievement definitions
public/                Front-end SPA (index.html, styles.css, app.js)
```

## Deploy to Vercel + Supabase

**1. Create the Supabase database**
- Create a project at [supabase.com](https://supabase.com).
- **Project → Connect → Transaction pooler** and copy the URI (host ends in
  `pooler.supabase.com:6543`). Put your DB password into it.
- (Optional) paste `schema.sql` into the Supabase **SQL editor** and run it — otherwise the
  app creates the tables on first request.

**2. Deploy on Vercel**
- Push this repo to GitHub (already done).
- At [vercel.com](https://vercel.com) → **Add New → Project → Import** the repo.
- Add an environment variable **`DATABASE_URL`** = the Transaction-pooler URI from step 1.
- Deploy. Vercel serves `public/` statically and runs the API as a serverless function.

> The **Transaction pooler** (port 6543) is important — it's built for serverless, where many
> short-lived functions each open a connection.

## API

| Method | Path                 | Purpose                                                  |
|--------|----------------------|----------------------------------------------------------|
| GET    | `/api/catalog`       | Catalog, categories, levels (public)                     |
| POST   | `/api/auth/register` | Create an account: `{ username, password }`              |
| POST   | `/api/auth/login`    | Log in: `{ username, password }`                         |
| POST   | `/api/auth/logout`   | End the session                                          |
| GET    | `/api/auth/me`       | Current user + state (or `null` if signed out)           |
| GET    | `/api/state`         | Current saved state (auth required)                      |
| POST   | `/api/resist`        | Resist a cart: `{ items: [{ id, qty }], kind? }`         |
| POST   | `/api/settings`      | Update `{ hourlyWage, monthlyBudget }` (also onboards)   |
| POST   | `/api/reset`         | Wipe this account's progress                             |
| POST   | `/api/goals`         | Create a goal: `{ name, target }`                        |
| POST   | `/api/goals/:id/activate` | Make a goal the active one                          |
| DELETE | `/api/goals/:id`     | Delete a goal                                            |
| POST   | `/api/temptations`   | Add a real temptation: `{ name, price, url?, duration }` |
| POST   | `/api/temptations/:id/resist` | Resist it (only after cooling) → banks + rewards |
| POST   | `/api/temptations/:id/bought` | Log honestly that you bought it                 |
| DELETE | `/api/temptations/:id` | Remove a cooling temptation                            |

## Reset

Use the **Reset progress** button on the History tab (wipes the current account), or
`POST /api/reset`. To wipe *everything* including accounts, stop the server and delete
`data/resistlist.db` (and its `-wal`/`-shm` files).

---

*Nothing here is real. That's the point.*
