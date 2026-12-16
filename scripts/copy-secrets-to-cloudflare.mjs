// Gives the Cloudflare Worker the server's secrets:
//   npm run secrets:cloudflare
// Most are copied from Netlify. Netlify never shows the Backblaze key again, so a new one is
// made with the `b2` tool. Values go straight from one command to the other: never printed,
// never written to disk. Safe to run again.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const SITE = 'df22c907-4609-4b5b-b6a1-697a37aa2068';
const NAMES = [
  'B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT',
  'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET',
];
// Only for recording live classes, with a Backblaze key limited to recordings/.
const OPTIONAL = ['LIVE_RECORDING_B2_KEY_ID', 'LIVE_RECORDING_B2_APP_KEY'];
const B2_ACCOUNT = join(homedir(), '.b2_elan_account_info');
const WORKER = new URL('../workers/notifications/', import.meta.url).pathname;

// A cache of its own: files in ~/.npm owned by another user make npx fail.
const wrangler = (args, input) => spawnSync('npx', ['--yes', 'wrangler@4', ...args], {
  cwd: WORKER, input, encoding: 'utf8',
  env: { ...process.env, npm_config_cache: join(tmpdir(), 'elan-npm-cache'), WRANGLER_HIDE_BANNER: 'true' },
});
const fail = (message, detail = '') => {
  console.error(`\n${message}`);
  if (detail.trim()) console.error(detail.trim().split('\n').slice(-6).join('\n'));
  process.exit(1);
};

const read = (name) => {
  try {
    const value = execFileSync('npx', ['--yes', 'netlify-cli', 'env:get', name, '--context', 'production', '--site', SITE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // Netlify answers "No value set…" for a missing one and hides values marked secret behind asterisks.
    return !value || /^no value set/i.test(value) || /^\*+/.test(value) ? null : value;
  } catch {
    return null;
  }
};

/** A new Backblaze key that can only use the app's bucket. */
function newStorageKey(bucket) {
  if (!existsSync(B2_ACCOUNT)) return { error: 'The b2 tool isn’t signed in.' };
  const result = spawnSync('b2', ['key', 'create', '--bucket', bucket, 'elan-server', 'listBuckets,readBuckets,listFiles,readFiles,writeFiles,deleteFiles'],
    { encoding: 'utf8', env: { ...process.env, B2_ACCOUNT_INFO: B2_ACCOUNT } });
  const made = /^(\S+) (\S+)$/m.exec(result.stdout || '');
  if (result.status !== 0 || !made) return { error: (result.stderr || result.error?.message || 'b2 gave no key.').trim().split('\n').pop() };
  return { id: made[1], key: made[2] };
}

console.log('Checking Cloudflare…');
const list = wrangler(['secret', 'list']);
if (list.status !== 0) fail('Couldn’t reach the Worker. Run `npx wrangler login`, then this again.', list.stderr || '');
let onWorker = [];
try { onWorker = JSON.parse(list.stdout.slice(list.stdout.indexOf('['))).map(s => s.name); } catch { /* treat as none */ }

console.log('Reading the settings from Netlify…');
const found = {};
for (const name of NAMES) {
  const value = read(name);
  if (value) found[name] = value;
  console.log(`  ${value ? '✓' : '✗'} ${name}`);
}

let storageProblem = '';
if (onWorker.includes('B2_APPLICATION_KEY')) {
  // The Worker's key and its ID belong together; don't replace one of them with Netlify's old one.
  delete found.B2_KEY_ID;
  delete found.B2_APPLICATION_KEY;
} else if (!found.B2_APPLICATION_KEY) {
  if (!found.B2_BUCKET_NAME) storageProblem = 'The bucket name couldn’t be read.';
  else {
    console.log('\nNetlify won’t show the Backblaze key, so making a new one…');
    const made = newStorageKey(found.B2_BUCKET_NAME);
    if (made.error) storageProblem = made.error;
    else { found.B2_KEY_ID = made.id; found.B2_APPLICATION_KEY = made.key; console.log('  ✓ new key “elan-server”'); }
  }
  if (storageProblem) delete found.B2_KEY_ID;
}

if (Object.keys(found).length) {
  console.log('\nSaving them on the Cloudflare Worker…');
  const saved = wrangler(['secret', 'bulk'], JSON.stringify(found));
  if (saved.status !== 0) fail('Cloudflare didn’t accept them.', saved.stderr || '');
}

const have = new Set([...onWorker, ...Object.keys(found)]);
const missing = NAMES.filter(n => !have.has(n));
if (storageProblem) {
  fail(`No Backblaze key yet: ${storageProblem}\nSign the tool in again, then rerun this:\n  B2_ACCOUNT_INFO=~/.b2_elan_account_info b2 account authorize`);
}
if (missing.length) fail(`Still missing: ${missing.join(', ')}`);
console.log('\nDone. The server has everything it needs.');
if (OPTIONAL.some(n => !have.has(n))) console.log('(Recording of live classes was never set up, so those two keys were skipped.)');
