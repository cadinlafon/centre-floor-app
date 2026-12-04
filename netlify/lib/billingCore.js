// Server side of billing. Everything that changes money or session credits happens
// here, with the Admin SDK — Firestore rules make billing/ and payments/ read-only
// to members, so the browser can never grant itself sessions.
//
// Payments today go through a TEST processor: the browser validates the card and
// hands over a fake token (brand + last 4 only — the card number never reaches us).
// When Stripe is wired in, `charge()` is the one function that changes.
import { FieldValue } from 'firebase-admin/firestore';
import {
  DEFAULT_SETTINGS, advanceSubscription, availableSessions, cardStatus, newSubscription, normalizePlan, useSession,
} from '../../src/features/billing/shared.js';

export { FieldValue };

export { DEFAULT_SETTINGS };

export async function getSettings(db) {
  const snap = await db.doc('billingSettings/public').get();
  return { ...DEFAULT_SETTINGS, ...(snap.exists ? snap.data() : {}) };
}

export async function getPlan(db, planId) {
  if (!planId) return null;
  const snap = await db.collection('billingPlans').doc(String(planId)).get();
  if (!snap.exists) return null;
  const plan = normalizePlan(snap.id, snap.data());
  return plan.active && plan.kind === 'online' ? plan : null;
}

export class PaymentError extends Error {
  constructor(message, status = 402) { super(message); this.status = status; }
}

/** A token from the browser's test processor: only safe card details plus the test outcome. */
function readTestToken(token) {
  if (!token || typeof token !== 'object' || !/^tok_test_[a-z0-9]{8,}$/i.test(String(token.id || ''))) return null;
  const last4 = String(token.last4 || '');
  if (!/^\d{4}$/.test(last4)) return null;
  return {
    card: { brand: String(token.brand || 'Card').slice(0, 20), last4, expMonth: Number(token.expMonth) || 0, expYear: Number(token.expYear) || 0 },
    ok: token.outcome?.ok !== false,
    reason: String(token.outcome?.reason || 'Your card was declined.').slice(0, 120),
  };
}

/**
 * Takes a payment. Returns { status, card, provider } or throws PaymentError.
 * `payment` is { skip: true } | { token } | { cardOnFile: true }.
 */
export async function charge({ settings, amountCents, payment = {}, cardOnFile = null }) {
  if (settings.paymentsMode !== 'test') throw new PaymentError('Online payments aren’t open yet. Please contact the studio.', 503);
  if (amountCents === 0 || payment.skip) {
    if (payment.skip && amountCents > 0 && settings.paymentsMode !== 'test') throw new PaymentError('Skipping payment is only allowed in test mode.', 403);
    return { status: amountCents === 0 ? 'free' : 'skipped', card: null, provider: 'test' };   // nothing was charged to any card
  }
  if (payment.cardOnFile) {
    if (!cardOnFile) throw new PaymentError('There’s no card on file. Add one first.', 400);
    // An expired card can't be charged — renewals then go past due and the member is asked for a new card.
    if (cardStatus(cardOnFile) === 'expired') throw new PaymentError('Your saved card has expired. Please add a new card on the Billing page.', 402);
    return { status: 'succeeded', card: cardOnFile, provider: 'test' };
  }
  const t = readTestToken(payment.token);
  if (!t) throw new PaymentError('Card details are missing.', 400);
  if (!t.ok) throw new PaymentError(t.reason);
  return { status: 'succeeded', card: t.card, provider: 'test' };
}

export function paymentRecord({ uid, name, email, amountCents, currency, description, plan, kind, result }) {
  return {
    uid, name: name || '', email: email || '', amountCents, currency, description, kind,
    planId: plan?.id || null, planName: plan?.name || null,
    status: result.status, provider: result.provider,
    card: result.card ? { brand: result.card.brand, last4: result.card.last4 } : null,
    createdAt: FieldValue.serverTimestamp(),
  };
}

/** Applies a purchased plan to a billing doc (pure). */
export function applyPlan(billing, plan, now = Date.now()) {
  if (plan.type === 'subscription') return { ...billing, subscription: newSubscription(plan, now) };
  return { ...billing, packCredits: (billing.packCredits || 0) + plan.sessions };
}

export const ledger = (db, uid) => db.collection('billing').doc(uid).collection('ledger');

/**
 * Rolls a member's monthly subscription forward if a period has ended, charging the
 * card on file for each renewal. Runs lazily — whenever the member's billing is read
 * or used — so there's no scheduler to keep alive. (With Stripe, its webhooks do this.)
 */
export async function bringCurrent(db, uid, now = Date.now()) {
  const ref = db.collection('billing').doc(uid);
  const settings = await getSettings(db);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const billing = snap.exists ? snap.data() : {};
    const { subscription, renewals } = advanceSubscription(billing.subscription, now);
    if (subscription === billing.subscription) return billing;
    let next = { ...billing, subscription };
    for (let i = 0; i < renewals; i++) {
      let result;
      try {
        result = await charge({ settings, amountCents: subscription.priceCents, payment: { cardOnFile: Boolean(billing.card) || undefined, skip: !billing.card }, cardOnFile: billing.card || null });
      } catch {
        next = { ...next, subscription: { ...subscription, status: 'past_due' } };
        break;
      }
      tx.set(db.collection('payments').doc(), paymentRecord({
        uid, name: billing.name, email: billing.email, amountCents: subscription.priceCents, currency: settings.currency,
        description: `${subscription.name} — monthly renewal`, plan: { id: subscription.planId, name: subscription.name }, kind: 'renewal', result,
      }));
    }
    if (subscription.status === 'ended') tx.set(ledger(db, uid).doc(), { type: 'subscription-ended', note: subscription.name, at: FieldValue.serverTimestamp() });
    tx.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp() });
    return next;
  });
}

export function summaryOf(billing, now = Date.now()) {
  const a = availableSessions(billing, now);
  return { ...a, total: a.unlimited ? null : a.total };
}

/**
 * Charges one session when an online member first gets into a live class.
 * Idempotent per class: a marker at liveSessions/{id}/charges/{uid} (written in the
 * same transaction) means rejoining the same class never costs a second session.
 * Returns { charged, source } or { charged: false, needsCredits: true }.
 */
export async function chargeClass(db, { uid, sessionId, title }, now = Date.now()) {
  await bringCurrent(db, uid, now);
  const billingRef = db.collection('billing').doc(uid);
  const marker = db.collection('liveSessions').doc(sessionId).collection('charges').doc(uid);
  return db.runTransaction(async (tx) => {
    const [m, b] = await Promise.all([tx.get(marker), tx.get(billingRef)]);
    if (m.exists) return { charged: false, already: true };
    const used = useSession(b.exists ? b.data() : {}, now);
    if (!used.ok) return { charged: false, needsCredits: true };
    tx.set(billingRef, { ...used.billing, updatedAt: FieldValue.serverTimestamp() });
    tx.set(marker, { uid, source: used.source, at: FieldValue.serverTimestamp() });
    tx.set(ledger(db, uid).doc(), { type: 'class', delta: used.source === 'unlimited' ? 0 : -1, source: used.source, note: title || 'Live class', sessionId, at: FieldValue.serverTimestamp() });
    return { charged: true, source: used.source };
  });
}
