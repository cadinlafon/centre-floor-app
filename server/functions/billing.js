import { getDb, getCallerUser, readJsonBody, json, respond } from '../lib/server.js';
import {
  FieldValue, PaymentError, applyPlan, bringCurrent, charge, getPlan, getSettings, ledger, paymentRecord, summaryOf,
} from '../lib/billingCore.js';
import { isAdminProfile } from '../../src/utils/videoVisibility.js';

// Online registration, purchases, subscriptions and the card on file.
//   (new online members join through access.js — request → approval → secure link → payment)
//   summary              member      their billing, brought up to date (renewals applied)
//   purchase             member      buy a session pack or start/switch a monthly plan
//   cancel-subscription / resume-subscription
//   update-card / remove-card
//   admin-adjust         admin       add or remove pack sessions for a member, with a note
// Prices always come from billingPlans in Firestore — never from the request.

const clean = (s, max) => String(s ?? '').trim().slice(0, max);

async function handleRequest(event) {
  const db = getDb();
  if (!db) return json(500, { ok: false, error: 'Server is not configured.' });
  let body;
  try { body = await readJsonBody(event); } catch { return json(400, { ok: false, error: 'Invalid JSON body' }); }

  try {
    const caller = await getCallerUser(db, event);
    if (!caller) return json(401, { ok: false, error: 'Please sign in.' });
    const admin = isAdminProfile(caller);
    if (!admin && caller.status !== 'approved') return json(403, { ok: false, error: 'Your account is not approved yet.' });

    const uid = caller.id;
    const billingRef = db.collection('billing').doc(uid);
    const settings = await getSettings(db);

    switch (body.action) {
      case 'summary': {
        const billing = await bringCurrent(db, uid);
        return json(200, { ok: true, billing: publicBilling(billing), available: summaryOf(billing) });
      }

      case 'purchase': {
        const plan = await getPlan(db, body.planId);
        if (!plan) return json(404, { ok: false, error: 'That plan isn’t available.' });
        const current = await bringCurrent(db, uid);
        const result = await charge({ settings, amountCents: plan.priceCents, payment: paymentFrom(body), cardOnFile: current.card || null });
        const next = applyPlan({ ...current, name: caller.name || current.name || '', email: caller.email || current.email || '' }, plan);
        if (result.card && (body.saveCard !== false || !current.card)) next.card = result.card;
        await billingRef.set({ ...next, updatedAt: FieldValue.serverTimestamp() });
        await db.collection('payments').add(paymentRecord({
          uid, name: caller.name, email: caller.email, amountCents: plan.priceCents, currency: settings.currency,
          description: plan.type === 'subscription' ? `${plan.name} — first month` : plan.name, plan, kind: plan.type, result,
        }));
        await ledger(db, uid).add({ type: 'purchase', delta: plan.type === 'pack' ? plan.sessions : 0, note: plan.name, at: FieldValue.serverTimestamp() });
        return json(200, { ok: true, billing: publicBilling(next), available: summaryOf(next) });
      }

      case 'cancel-subscription':
      case 'resume-subscription': {
        const current = await bringCurrent(db, uid);
        const sub = current.subscription;
        if (!sub || sub.status !== 'active') return json(400, { ok: false, error: 'You don’t have an active subscription.' });
        const cancel = body.action === 'cancel-subscription';
        const next = { ...current, subscription: { ...sub, cancelAtPeriodEnd: cancel } };
        await billingRef.set({ ...next, updatedAt: FieldValue.serverTimestamp() });
        await ledger(db, uid).add({ type: cancel ? 'subscription-canceled' : 'subscription-resumed', note: sub.name, at: FieldValue.serverTimestamp() });
        return json(200, { ok: true, billing: publicBilling(next), available: summaryOf(next) });
      }

      case 'update-card': {
        const result = await charge({ settings, amountCents: 1, payment: { token: body.token } }); // validates the token; nothing is recorded
        await billingRef.set({ card: result.card, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return json(200, { ok: true, card: result.card });
      }

      case 'remove-card': {
        await billingRef.set({ card: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return json(200, { ok: true });
      }

      case 'admin-adjust': {
        if (!admin) return json(403, { ok: false, error: 'Admins only.' });
        const target = clean(body.uid, 128);
        const delta = Math.trunc(Number(body.delta));
        if (!target || !delta || Math.abs(delta) > 500) return json(400, { ok: false, error: 'Enter a number of sessions.' });
        const ref = db.collection('billing').doc(target);
        const next = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const b = snap.exists ? snap.data() : {};
          const packCredits = Math.max(0, (b.packCredits || 0) + delta);
          tx.set(ref, { ...b, packCredits, updatedAt: FieldValue.serverTimestamp() });
          tx.set(ledger(db, target).doc(), { type: 'adjust', delta, note: clean(body.note, 200) || 'Adjusted by admin', by: caller.name || caller.id, at: FieldValue.serverTimestamp() });
          return { ...b, packCredits };
        });
        return json(200, { ok: true, billing: publicBilling(next), available: summaryOf(next) });
      }

      default:
        return json(400, { ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    if (err instanceof PaymentError) return json(err.status, { ok: false, error: err.message });
    throw err;
  }
}

function paymentFrom(body) {
  if (body.skipPayment) return { skip: true };
  if (body.useCardOnFile) return { cardOnFile: true };
  return { token: body.token };
}

function publicBilling(b = {}) {
  return { packCredits: b.packCredits || 0, subscription: b.subscription || null, card: b.card || null };
}

export default async function handler(event) {
  return respond('billing', handleRequest, event);
}
