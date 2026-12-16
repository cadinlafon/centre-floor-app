// Where a tapped notification goes (public/push-handler.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/push-handler.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.elanfitnessmethod.com';

async function tap(link, { open = false } = {}) {
  const on = {};
  const out = { opened: null, navigated: null, pending: null };
  const win = { url: `${ORIGIN}/home`, focus: async () => {}, navigate: async (u) => { out.navigated = u; }, postMessage() {} };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { on[type] = fn; },
    clients: { matchAll: async () => (open ? [win] : []), openWindow: async (u) => { out.opened = u; } },
  };
  const caches = { open: async () => ({ put: async (_k, res) => { out.pending = (await res.json()).link; } }) };
  vm.runInNewContext(source, { self, caches, URL, Response });
  let done;
  on.notificationclick({ notification: { close() {}, data: { link } }, waitUntil: (p) => { done = p; } });
  await done;
  return out;
}

test('a class chat notification opens the member app at the chat, skipping the chooser', async () => {
  const r = await tap('https://centerfloorfitness.web.app/class-chat?m=1');
  assert.equal(r.opened, `${ORIGIN}/class-chat?m=1&from=push`);
  assert.equal(r.pending, '/class-chat?m=1&from=push');
});

test('an access request opens the admin access page inside the same app', async () => {
  for (const link of [`${ORIGIN}/studio/access`, 'https://admin-elanfitness.web.app/access']) {
    assert.equal((await tap(link)).opened, `${ORIGIN}/studio/access?from=push`);
    assert.equal((await tap(link, { open: true })).navigated, `${ORIGIN}/studio/access?from=push`);
  }
});

test('other websites are left alone', async () => {
  const r = await tap('https://example.com/page');
  assert.equal(r.opened, 'https://example.com/page');
  assert.equal(r.pending, null);
});
