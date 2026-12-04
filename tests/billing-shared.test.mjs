import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  passwordProblems, isEmail, formatMoney, parsePrice, normalizePlan, planSummary, luhnValid, cardBrand, checkCard,
  testOutcome, cardStatus, cardExpiryText, addMonth, advanceSubscription, availableSessions, useSession, newSubscription,
} from '../src/features/billing/shared.js';

test('password rules', () => {
  assert.deepEqual(passwordProblems('Abcdefg1'), []);
  assert.deepEqual(passwordProblems('short'), ['At least 8 characters', 'An uppercase letter', 'A number']);
  assert.ok(isEmail('a@b.co')); assert.ok(!isEmail('a@b')); assert.ok(!isEmail('a b@c.com'));
});

test('money and prices', () => {
  assert.equal(formatMoney(2500), '$25'); assert.equal(formatMoney(1999), '$19.99');
  assert.equal(parsePrice('$1,200.50'), 120050); assert.equal(parsePrice('25'), 2500);
  assert.equal(parsePrice('abc'), null); assert.equal(parsePrice('1.234'), null); assert.equal(parsePrice('-5'), null);
});

test('plans are normalized; packs have at least one session', () => {
  const p = normalizePlan('x', { name: 'Drop in', type: 'pack', sessions: 0, priceCents: '2000' });
  assert.equal(p.sessions, 1); assert.equal(p.priceCents, 2000); assert.equal(p.kind, 'online'); assert.equal(p.active, true);
  assert.equal(planSummary(p), '$20 · one session');
  assert.equal(planSummary(normalizePlan('y', { type: 'pack', sessions: 10, priceCents: 15000 })), '$150 · 10 sessions ($15 each)');
  assert.equal(planSummary(normalizePlan('z', { type: 'subscription', sessions: 0, priceCents: 9900 })), '$99/month · unlimited sessions');
});

test('cards: luhn, brand, validation never returns the full number', () => {
  assert.ok(luhnValid('4242 4242 4242 4242')); assert.ok(!luhnValid('4242 4242 4242 4241'));
  assert.equal(cardBrand('378282246310005'), 'Amex'); assert.equal(cardBrand('5555555555554444'), 'Mastercard');
  const now = new Date('2026-12-03');
  const good = checkCard({ number: '4242424242424242', exp: '12/30', cvc: '123', name: 'Mia', zip: '85001' }, now);
  assert.equal(good.ok, true); assert.deepEqual(good.card, { brand: 'Visa', last4: '4242', expMonth: 12, expYear: 2030 });
  assert.ok(!JSON.stringify(good).includes('4242424242424242'));
  const bad = checkCard({ number: '1234', exp: '11/26', cvc: '12', name: '', zip: '' }, now);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['cvc', 'exp', 'name', 'number', 'zip']);
  assert.equal(checkCard({ number: '4242424242424242', exp: '12/26', cvc: '123', name: 'M', zip: '85001' }, now).ok, true); // valid through end of Dec 2026
  assert.equal(testOutcome('4000 0000 0000 0002').ok, false); assert.equal(testOutcome('4242424242424242').ok, true);
});

test('months roll over safely (Jan 31 → Feb 28)', () => {
  assert.equal(new Date(addMonth(Date.UTC(2027, 0, 31))).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(new Date(addMonth(Date.UTC(2026, 11, 15))).toISOString().slice(0, 10), '2027-01-15');
});

test('subscriptions renew monthly, reset usage, and end when canceled at period end', () => {
  const start = Date.UTC(2026, 0, 10);
  const sub = { ...newSubscription({ id: 'm', name: 'Monthly', priceCents: 8000, sessions: 8 }, start), used: 5 };
  assert.equal(advanceSubscription(sub, start + 1000).renewals, 0);
  const later = advanceSubscription(sub, Date.UTC(2026, 2, 15));
  assert.equal(later.renewals, 2); assert.equal(later.subscription.used, 0);
  assert.equal(new Date(later.subscription.periodStart).toISOString().slice(0, 10), '2026-03-10');
  const ended = advanceSubscription({ ...sub, cancelAtPeriodEnd: true }, Date.UTC(2026, 1, 11));
  assert.equal(ended.subscription.status, 'ended'); assert.equal(ended.renewals, 0);
});

test('using sessions: subscription allowance first, then packs; unlimited never runs out', () => {
  const now = Date.UTC(2026, 5, 1);
  const sub = newSubscription({ id: 'm', name: 'M', priceCents: 1, sessions: 1 }, now);
  let b = { subscription: sub, packCredits: 1 };
  let r = useSession(b, now); assert.equal(r.source, 'subscription'); b = r.billing;
  r = useSession(b, now); assert.equal(r.source, 'pack'); b = r.billing; assert.equal(b.packCredits, 0);
  r = useSession(b, now); assert.equal(r.ok, false);
  assert.equal(availableSessions(b, now).total, 0);
  const unl = { subscription: newSubscription({ id: 'u', name: 'U', priceCents: 1, sessions: 0 }, now) };
  assert.equal(useSession(unl, now).source, 'unlimited'); assert.equal(availableSessions(unl, now).unlimited, true);
  assert.equal(useSession({ packCredits: 0 }, now).ok, false);
});

test('card expiry: expired after its month ends, "expiring" within 30 days, null without a date', () => {
  const now = new Date(2026, 11, 3).getTime();   // 3 Dec 2026
  assert.equal(cardStatus({ expMonth: 11, expYear: 2026 }, now), 'expired');
  assert.equal(cardStatus({ expMonth: 12, expYear: 2026 }, now), 'expiring');   // good until 31 Dec
  assert.equal(cardStatus({ expMonth: 1, expYear: 2027 }, now), 'ok');
  assert.equal(cardStatus({ expMonth: 12, expYear: 2026 }, new Date(2027, 0, 1).getTime()), 'expired');
  assert.equal(cardStatus({ brand: 'Visa', last4: '4242' }, now), null);
  assert.equal(cardStatus(null, now), null);
  assert.equal(cardExpiryText({ expMonth: 3, expYear: 2029 }), '03/29');
});
