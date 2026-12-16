// The Élan Admin lock: ways to unlock, the timeout, and the PIN (admin/src/lock/lockLogic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markAdminBusy } from '../src/lib/adminBusy.js';
import * as lock from '../admin/src/lock/lockLogic.js';

const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
globalThis.sessionStorage = store();
globalThis.localStorage = store();

const keys = { passkeys: [{ id: 'a', host: 'app.example' }], pin: { salt: 's', hash: 'h' } };
const methods = (settings, more = {}) => lock.unlockMethods({ settings: lock.securitySettings(settings), keys, host: 'app.example', passkeys: true, hasPassword: true, ...more });

test('missing settings mean locked with every method and a 5 minute timeout', () => {
  assert.deepEqual(lock.securitySettings(null), lock.DEFAULT_SECURITY);
  assert.equal(lock.securitySettings({ timeoutMinutes: 9999 }).timeoutMinutes, 240);
});

test('turned-off methods are not offered, and nobody is locked out', () => {
  assert.deepEqual(methods({ password: false, pin: false }), { passkey: true, pin: false, password: false, fallback: false });
  // Face ID only, on a device that has none yet: the password still works.
  assert.deepEqual(methods({ password: false, pin: false }, { host: 'other.example' }), { passkey: false, pin: false, password: true, fallback: true });
  assert.equal(methods({}, { pinFails: 5 }).pin, false);
});

test('the lock comes back after inactivity, but not in the middle of an upload', () => {
  const settings = lock.securitySettings({ timeoutMinutes: 5 });
  lock.recordUnlock('me');
  assert.equal(lock.hasUnlock('me'), true);
  assert.equal(lock.hasUnlock('someone-else'), false);
  const later = Date.now() + 6 * 60_000;
  assert.equal(lock.timedOut(settings), false);
  assert.equal(lock.timedOut(settings, later), true);
  assert.equal(lock.timedOut({ ...settings, timeoutEnabled: false }, later), false);
  const done = markAdminBusy();
  assert.equal(lock.timedOut(settings, later), false);
  done();
  lock.clearUnlock();
  assert.equal(lock.hasUnlock('me'), false);
});

test('only the right PIN opens it', async () => {
  const saved = await lock.hashPin('2468');
  assert.equal(await lock.verifyPin('2468', saved), true);
  assert.equal(await lock.verifyPin('1357', saved), false);
  assert.equal(lock.isValidPin('12'), false);
});
