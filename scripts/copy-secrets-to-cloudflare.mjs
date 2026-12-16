// Copies the server's secrets from Netlify to the Cloudflare Worker, once:
//   npm run secrets:cloudflare
// The values go straight from one command to the other. They are never printed or written to disk.
import { execFileSync, spawnSync } from 'node:child_process';

const SITE = 'df22c907-4609-4b5b-b6a1-697a37aa2068';
const NAMES = [
  'B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT',
  'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET',
  'LIVE_RECORDING_B2_KEY_ID', 'LIVE_RECORDING_B2_APP_KEY',
];
const WORKER = new URL('../workers/notifications/', import.meta.url).pathname;

const read = (name) => {
  try {
    const value = execFileSync('npx', ['--yes', 'netlify-cli', 'env:get', name, '--context', 'production', '--site', SITE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // Netlify answers "No value set…" for a missing one and hides values marked secret behind asterisks.
    return !value || /^no value set/i.test(value) || /^\*+/.test(value) ? null : value;
  } catch {
    return null;
  }
};

console.log('Reading the settings from Netlify…');
const found = {};
const missing = [];
for (const name of NAMES) {
  const value = read(name);
  if (value) found[name] = value; else missing.push(name);
  console.log(`  ${value ? '✓' : '✗'} ${name}`);
}

if (Object.keys(found).length) {
  console.log('\nSaving them on the Cloudflare Worker…');
  const result = spawnSync('npx', ['--yes', 'wrangler@4', 'secret', 'bulk'], { cwd: WORKER, input: JSON.stringify(found), stdio: ['pipe', 'inherit', 'inherit'] });
  if (result.status !== 0) { console.error('Cloudflare didn’t accept them. Run `npx wrangler login` and try again.'); process.exit(1); }
}

if (missing.length) {
  console.log('\nThese couldn’t be read from Netlify. Add each one that you use by hand (it asks for the value):');
  for (const name of missing) console.log(`  cd ${WORKER} && npx wrangler secret put ${name}`);
}
console.log('\nDone.');
