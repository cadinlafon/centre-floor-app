// Local stand-ins, used only by `npm run local`:
//   :8888  the server’s /api endpoints (the real code in server/) and the notifications Worker (the real code)
//   :8889  file storage that behaves like the Backblaze bucket, saving under scripts/local/.data
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '.data');

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, PUT, POST, DELETE, HEAD, OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'etag, content-length, content-range',
};

async function storage(req, res) {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const url = new URL(req.url, 'http://storage');
  const file = path.resolve(DATA, `.${decodeURIComponent(url.pathname)}`);
  if (!file.startsWith(DATA + path.sep)) { res.writeHead(403, CORS); return res.end(); }
  if (req.method === 'PUT') {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await pipeline(req, createWriteStream(file));
    await fs.writeFile(`${file}.type`, req.headers['content-type'] || 'application/octet-stream');
    res.writeHead(200, { ...CORS, etag: '"local"' });
    return res.end();
  }
  if (req.method === 'DELETE') {
    await fs.rm(file, { force: true });
    await fs.rm(`${file}.type`, { force: true });
    res.writeHead(204, CORS);
    return res.end();
  }
  const stat = await fs.stat(file).catch(() => null);
  if (!stat?.isFile()) { res.writeHead(404, CORS); return res.end('Not found'); }
  const headers = {
    ...CORS,
    'accept-ranges': 'bytes',
    'content-type': url.searchParams.get('response-content-type') || await fs.readFile(`${file}.type`, 'utf8').catch(() => 'application/octet-stream'),
  };
  const disposition = url.searchParams.get('response-content-disposition');
  if (disposition) headers['content-disposition'] = disposition;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  let start = 0;
  let end = stat.size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    end = range[1] && range[2] ? Math.min(Number(range[2]), end) : end;
    headers['content-range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['content-length'] = Math.max(0, end - start + 1);
  res.writeHead(headers['content-range'] ? 206 : 200, headers);
  if (req.method === 'HEAD' || !stat.size) return res.end();
  return pipeline(createReadStream(file, { start, end }), res).catch(() => {});
}

function toRequest(req, port) {
  const init = { method: req.method, headers: req.headers };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { init.body = Readable.toWeb(req); init.duplex = 'half'; }
  return new Request(`http://127.0.0.1:${port}${req.url}`, init);
}
async function send(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

/** Sample classes, in place of the studio's real calendar (same shape the calendar endpoint returns). */
function sampleCalendar(limit = 5) {
  const items = [];
  for (let day = 0; day < 28; day++) {
    const d = new Date();
    d.setDate(d.getDate() + day);
    const weekday = d.getDay();
    if (![1, 2, 3, 4].includes(weekday)) continue;
    d.setHours(18, 0, 0, 0);
    items.push({
      id: `local-${d.toISOString().slice(0, 10)}`,
      summary: weekday % 2 ? 'Mon/Wed Barre' : 'Tue/Thu Strength',
      start: { dateTime: d.toISOString() },
      end: { dateTime: new Date(d.getTime() + 3600_000).toISOString() },
    });
  }
  const upcoming = items.filter(i => new Date(i.end.dateTime) > new Date()).slice(0, limit);
  return { ok: true, event: upcoming[0] || null, upcoming, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

export async function startServers({ project, apiPort, storagePort }) {
  Object.assign(process.env, {
    FIREBASE_SERVICE_ACCOUNT_JSON: 'local-emulator',   // never parsed: the app is initialised right here
    B2_KEY_ID: 'local', B2_APPLICATION_KEY: 'local', B2_BUCKET_NAME: 'local-bucket',
    B2_S3_ENDPOINT: `http://127.0.0.1:${storagePort}`,
  });
  if (!getApps().length) initializeApp({ projectId: project });
  await fs.rm(DATA, { recursive: true, force: true });   // the database starts empty, so storage does too
  await fs.mkdir(DATA, { recursive: true });

  const functions = {};
  for (const name of ['media', 'access', 'data', 'billing', 'live']) {
    functions[name] = (await import(`../../server/functions/${name}.js`)).default;
  }
  const worker = await import('../../workers/notifications/src/index.js');
  const workerEnv = {
    FIREBASE_PROJECT_ID: project,
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
    ALLOWED_ORIGINS: 'http://localhost:5180,http://localhost:5191',
    APP_URL: 'http://localhost:5180', ADMIN_URL: 'http://localhost:5180/studio',
    SUBREQUEST_LIMIT: '1000',
  };

  const api = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://api').pathname;
      if (pathname.startsWith('/notify-api/')) {
        req.url = req.url.slice('/notify-api'.length);
        return await send(res, await worker.handleFetch(toRequest(req, apiPort), workerEnv));
      }
      const name = /^\/api\/([\w-]+)/.exec(pathname)?.[1];
      if (name === 'status') {
        res.writeHead(200, { ...CORS, 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, registrationPaused: process.env.LOCAL_DAILY_LIMIT === '1' }));
      }
      if (name === 'calendar') {
        res.writeHead(200, { ...CORS, 'content-type': 'application/json' });
        const limit = Math.min(20, Number(new URL(req.url, 'http://api').searchParams.get('limit')) || 5);
        return res.end(JSON.stringify(sampleCalendar(limit)));
      }
      if (functions[name]) return await send(res, await functions[name](toRequest(req, apiPort)));
      res.writeHead(404, CORS);
      return res.end();
    } catch (error) {
      console.error('[local api]', error);
      res.writeHead(500, CORS);
      return res.end(JSON.stringify({ ok: false, error: error.message }));
    }
  });
  const files = http.createServer((req, res) => {
    storage(req, res).catch((error) => { console.error('[local storage]', error); res.destroy(); });
  });
  await new Promise(r => api.listen(apiPort, '127.0.0.1', r));
  await new Promise(r => files.listen(storagePort, '127.0.0.1', r));
  // The notifications Worker's once-a-minute job (scheduled sends, reminders).
  setInterval(() => worker.handleCron(workerEnv).catch(err => console.error('[local cron]', err.message)), 30_000).unref();
}
