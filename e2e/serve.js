/**
 * Run the app locally for manual or agent QA, the way the browser tests run it:
 * an in-memory MongoDB, Vite with the Vercel API emulator, real handlers.
 * Stays up until stopped (Ctrl+C). The database starts empty every time.
 *
 *   npm run serve:qa                 # http://localhost:3210
 *   E2E_PORT=3300 npm run serve:qa   # another port
 *
 * Mail is never sent: the mailer logs reset links to this console instead.
 */

import { spawn } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { isPortTaken } from './port.js';

const PORT = Number(process.env.E2E_PORT) || 3210;
const BASE_URL = `http://localhost:${PORT}`;

// Checked before anything starts: otherwise the readiness loop below takes
// another process's answer for this app's.
if (await isPortTaken(PORT)) {
  console.error(
    `[serve] port ${PORT} is already in use. Stop the process listening on it, or set E2E_PORT to a free port.`
  );
  process.exit(1);
}

const mongo = await MongoMemoryServer.create();
const env = {
  ...process.env,
  MONGODB_URI: mongo.getUri(),
  JWT_SECRET: process.env.JWT_SECRET || 'qa-only-secret-not-used-anywhere-else',
  NODE_ENV: 'development',
  E2E_PORT: String(PORT),
  APP_ORIGIN: BASE_URL,
  GMAIL_USER: '',
  GMAIL_APP_PASSWORD: '',
  // Product lookups go to the stub in e2e/product-stub-plugin.js unless a
  // base is already set (for example the real Open Food Facts API).
  // Program a code with: curl -X POST {app}/__e2e/products/off/{code} -d '{"body": ...}'
  OFF_API_BASE: process.env.OFF_API_BASE || `${BASE_URL}/__e2e/products/off`,
  FDC_API_BASE: process.env.FDC_API_BASE || `${BASE_URL}/__e2e/products/fdc`,
  UPCITEMDB_API_BASE: process.env.UPCITEMDB_API_BASE || `${BASE_URL}/__e2e/products/upc`,
};

const vite = spawn(
  process.execPath,
  [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), '--config', 'vite.config.e2e.js'],
  { env, stdio: 'inherit' }
);

let stopping = false;

async function stop(code) {
  if (stopping) return; // the first caller decides the exit code
  stopping = true;
  vite.kill();
  await mongo.stop().catch(() => {});
  process.exit(code);
}

vite.on('exit', (code) => stop(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

let ready = false;
for (let i = 0; i < 300 && !ready; i++) {
  try {
    const r = await fetch(BASE_URL, { signal: AbortSignal.timeout(2000) });
    if (r.status < 500) ready = true;
  } catch {}
  if (!ready) await new Promise((resolve) => setTimeout(resolve, 200));
}
if (!ready) {
  console.error(`[serve] the app never answered successfully at ${BASE_URL}; stopping`);
  await stop(1);
}
console.log(`[serve] the app is up at ${BASE_URL} (empty database; register any account)`);
