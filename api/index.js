// Vercel serverless entry. Vercel injects env vars (DATABASE_URL) into the
// process, so we can import the app directly and export it as the handler.

import app from '../app.js';

export default app;
