// `npm run local` — the whole app on this computer, with nothing touching production:
//   Firebase emulators (sign-in + database, with this repo's firestore.rules)
//   stand-ins for the Netlify functions, file storage and notifications Worker
//   the member app on http://localhost:5180 and Élan Admin on http://localhost:5191
// Test accounts and sample data: scripts/local/seed.mjs. Everything resets on restart.
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PROJECT = 'demo-elan-local';
const PORTS = { member: 5180, admin: 5191, api: 8888, storage: 8889, firestore: 8285, auth: 9399 };

const listening = (port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: 'localhost' });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

const busy = [];
for (const [name, port] of Object.entries(PORTS)) if (await listening(port)) busy.push(`${port} (${name})`);
if (busy.length) {
  console.error(`These ports are already in use: ${busy.join(', ')}. Stop whatever is using them, then try again.`);
  process.exit(1);
}

Object.assign(process.env, {
  GCLOUD_PROJECT: PROJECT,
  METADATA_SERVER_DETECTION: 'none',           // don't go looking for real Google credentials
  FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORTS.firestore}`,
  FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${PORTS.auth}`,
});

const children = [];
function run(command, args, env = {}) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'inherit' });
  children.push(child);
  child.on('exit', (code) => { if (!stopping) { console.error(`${command} ${args[0]} stopped (${code}).`); stop(1); } });
  return child;
}
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach(c => c.kill('SIGINT'));
  setTimeout(() => process.exit(code), 4000).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('SIGHUP', () => stop(0));
// If whatever started this goes away (npm killed, terminal closed), shut down too, so ports free up.
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent) stop(0); }, 1000).unref();

run('firebase', ['emulators:start', '--config', 'firebase.local.json', '--project', PROJECT, '--only', 'auth,firestore']);
const deadline = Date.now() + 90_000;
while (!(await listening(PORTS.firestore) && await listening(PORTS.auth))) {
  if (Date.now() > deadline) { console.error('The Firebase emulators didn’t start.'); stop(1); break; }
  await new Promise(r => setTimeout(r, 500));
}

const { startServers } = await import('./server.mjs');
await startServers({ project: PROJECT, apiPort: PORTS.api, storagePort: PORTS.storage });
const { seed } = await import('./seed.mjs');
await seed();

// Values here win over .env, so the local apps can't reach production.
const api = `http://127.0.0.1:${PORTS.api}`;
const viteEnv = {
  VITE_USE_EMULATORS: '1',
  VITE_FIRESTORE_EMULATOR_PORT: String(PORTS.firestore),
  VITE_AUTH_EMULATOR_PORT: String(PORTS.auth),
  VITE_FIREBASE_API_KEY: 'local-test-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
  VITE_FIREBASE_PROJECT_ID: PROJECT,
  VITE_FIREBASE_STORAGE_BUCKET: `${PROJECT}.appspot.com`,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
  VITE_FIREBASE_APP_ID: '1:000000000000:web:local',
  VITE_FIREBASE_VAPID_KEY: '',
  VITE_CALENDAR_FUNCTION_URL: `${api}/.netlify/functions/calendar`,
  VITE_MEDIA_FUNCTION_URL: `${api}/.netlify/functions/media`,
  VITE_LIVE_FUNCTION_URL: `${api}/.netlify/functions/live`,
  VITE_BILLING_FUNCTION_URL: `${api}/.netlify/functions/billing`,
  VITE_ACCESS_FUNCTION_URL: `${api}/.netlify/functions/access`,
  VITE_NOTIFY_URL: `${api}/notify-api`,
  VITE_NOTIFY_FALLBACK_URL: '',
  VITE_MEMBER_SITE_URL: `http://localhost:${PORTS.member}`,
  VITE_ADMIN_URL: `http://localhost:${PORTS.admin}`,
};
run('npx', ['vite', '--port', String(PORTS.member), '--strictPort'], viteEnv);
run('npx', ['vite', '--config', 'admin/vite.config.js', '--port', String(PORTS.admin), '--strictPort'], viteEnv);
console.log(`\n  Member app   http://localhost:${PORTS.member}\n  Élan Admin   http://localhost:${PORTS.admin}\n  Test logins  scripts/local/seed.mjs\n`);
