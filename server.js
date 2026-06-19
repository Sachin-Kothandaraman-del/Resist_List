// Local entry point. Loads .env (if present), then starts the Express app on a
// free port. On Vercel this file is not used — api/index.js exports the app.

import { readFileSync, existsSync } from 'fs';

function loadEnv(file = '.env') {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}

loadEnv();

// Import the app only after env vars are loaded (db.js reads DATABASE_URL on import).
const { default: app } = await import('./app.js');

const PORT = process.env.PORT || 3000;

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
