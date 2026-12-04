import { createHash, randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getDb, getCallerUser, readJsonBody, json, respond } from '../lib/server.js';
import {
  FieldValue, PaymentError, applyPlan, charge, getPlan, getSettings, ledger, paymentRecord,
} from '../lib/billingCore.js';
import { passwordProblems } from '../../src/features/billing/shared.js';
import { isAdminProfile } from '../../src/utils/videoVisibility.js';
import { queueNotification } from '../lib/notifyQueue.js';
import { ACCESS_IDS, membershipFor, normalizeRegistration } from '../../src/features/registration/shared.js';
import { assignHandles } from '../../src/features/chat/text.js';

// Joining Élan: request → admin approval → one-time secure link → account (+ payment for paid online).
// Access types: 'studio', 'online' (plan + payment), 'free' (no payment, live classes free).
//
//   approve   admin   approve an access request; returns a one-time link for the admin's
//                     browser to email (it also replaces any earlier link for that request)
//   deny      admin   turn a request down
//   check     public  is this link still good? (who it's for, what's being set up)
//   redeem    public  set a password (+ plan and payment for online) and create the account
//   directory member  everyone in the app, for Class Chat's member list and @mentions:
//                     names and @handles only (never emails). Handles are given out here.
//
// The link's token is 256 random bits. Only its SHA-256 hash is stored (signupInvites/{hash},
// which no browser can read), it's tied to the email that was approved, works once, and
// expires after Élan Admin → Registration's link time (72 hours unless changed). Accounts are only
// ever created here, with the Admin SDK.

const CLASSES = ['monwed', 'tuethu', 'both', 'online'];
const hashOf = (token) => createHash('sha256').update(String(token)).digest('hex');
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : 0);

async function handleRequest(event) {
  const db = getDb();
  if (!db) return json(500, { ok: false, error: 'Server is not configured.' });
  let body;
  try { body = await readJsonBody(event); } catch { return json(400, { ok: false, error: 'Invalid JSON body' }); }

  try {
    switch (body.action) {
      case 'check': return await check(db, body);
      case 'redeem': return await redeem(db, body);
      case 'directory': {
        const caller = await getCallerUser(db, event);
        if (!isMemberProfile(caller)) return json(403, { ok: false, error: 'Members only.' });
        return await directory(db);
      }
      case 'approve':
      case 'deny': {
        const caller = await getCallerUser(db, event);
        if (!caller || !isAdminProfile(caller)) return json(403, { ok: false, error: 'Admins only.' });
        return body.action === 'approve' ? await approve(db, caller, body) : await deny(db, caller, body);
      }
      default: return json(400, { ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    if (err instanceof PaymentError) return json(err.status, { ok: false, error: err.message });
    throw err;
  }
}

const isMemberProfile = (u) => Boolean(u) && (u.status === 'approved' || isAdminProfile(u)) && u.status !== 'denied' && u.disabled !== true;

async function directory(db) {
  const snap = await db.collection('users').get();
  const people = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(isMemberProfile)
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt) || a.id.localeCompare(b.id));
  const handles = assignHandles(people);
  // Save handles that are new or changed, so they stay the same from now on.
  const changed = people.filter(p => p.handle !== handles[p.id]);
  for (let i = 0; i < changed.length; i += 400) {
    const batch = db.batch();
    changed.slice(i, i + 400).forEach(p => batch.update(db.collection('users').doc(p.id), { handle: handles[p.id] }));
    await batch.commit();
  }
  const members = people.map(p => ({ uid: p.id, name: String(p.name || 'Member').slice(0, 80), handle: handles[p.id], isAdmin: isAdminProfile(p) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return json(200, { ok: true, members });
}

async function approve(db, caller, body) {
  const ref = db.collection('accessRequests').doc(String(body.requestId || ''));
  const snap = await ref.get();
  if (!snap.exists) return json(404, { ok: false, error: 'Request not found.' });
  const req = snap.data();
  if (!['pending', 'approved'].includes(req.status)) return json(400, { ok: false, error: 'This request was already handled.' });
  // The admin can change what they're approved for (e.g. a studio request → free).
  const type = ACCESS_IDS.includes(body.type) ? body.type : ACCESS_IDS.includes(req.type) ? req.type : 'studio';
  const cls = type === 'online' ? 'online' : (CLASSES.includes(body.class) ? body.class : (CLASSES.includes(req.class) ? req.class : 'monwed'));
  const reg = normalizeRegistration((await db.doc('registrationSettings/public').get()).data());
  const email = String(req.email || '').trim().toLowerCase();
  try {
    await getAuth().getUserByEmail(email);
    return json(409, { ok: false, error: 'An account with this email already exists.' });
  } catch (err) {
    if (err.code !== 'auth/user-not-found') throw err;
  }

  const token = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + reg.linkHours * 60 * 60 * 1000;
  await db.runTransaction(async (tx) => {
    const older = await tx.get(db.collection('signupInvites').where('requestId', '==', ref.id).where('status', '==', 'pending'));
    older.docs.forEach(d => tx.update(d.ref, { status: 'replaced', replacedAt: FieldValue.serverTimestamp() }));
    tx.set(db.collection('signupInvites').doc(hashOf(token)), {
      requestId: ref.id, email, name: String(req.name || '').slice(0, 80), type, class: cls,
      preferredPlanId: type === 'online' ? req.preferredPlanId || null : null, optionName: req.optionName || null, status: 'pending', expiresAt,
      createdAt: FieldValue.serverTimestamp(), createdBy: caller.id,
    });
    tx.update(ref, { status: 'approved', type, class: cls, approvedAt: FieldValue.serverTimestamp(), approvedBy: caller.name || caller.id, linkExpiresAt: expiresAt });
  });
  await queueNotification(db, 'invite-approved', { name: req.name || email, by: caller.name || '' }, `${ref.id}-${expiresAt}`);
  return json(200, { ok: true, token, expiresAt, email, name: req.name || '' });
}

async function deny(db, caller, body) {
  const ref = db.collection('accessRequests').doc(String(body.requestId || ''));
  const snap = await ref.get();
  if (!snap.exists) return json(404, { ok: false, error: 'Request not found.' });
  await ref.update({ status: 'denied', deniedAt: FieldValue.serverTimestamp(), deniedBy: caller.name || caller.id });
  const open = await db.collection('signupInvites').where('requestId', '==', ref.id).where('status', '==', 'pending').get();
  await Promise.all(open.docs.map(d => d.ref.update({ status: 'revoked' })));
  return json(200, { ok: true });
}

async function findInvite(db, token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 64) return { problem: 'invalid' };
  const ref = db.collection('signupInvites').doc(hashOf(token));
  const snap = await ref.get();
  if (!snap.exists) return { problem: 'invalid' };
  const inv = snap.data();
  if (inv.status === 'used') return { problem: 'used' };
  if (inv.status !== 'pending') return { problem: 'invalid' };
  if (ms(inv.expiresAt) < Date.now()) return { problem: 'expired', ref, inv };
  return { ref, inv };
}

async function check(db, body) {
  const { problem, inv, ref } = await findInvite(db, body.token);
  // Someone opening an expired link probably still wants in — tell the admins (once per link).
  if (problem === 'expired') await queueNotification(db, 'invite-expired', { name: inv.name || inv.email }, ref.id);
  if (problem) return json(200, { ok: true, valid: false, reason: problem });
  return json(200, { ok: true, valid: true, name: inv.name, email: inv.email, type: inv.type, class: inv.class, optionName: inv.optionName || null, preferredPlanId: inv.preferredPlanId, expiresAt: ms(inv.expiresAt) });
}

async function redeem(db, body) {
  const found = await findInvite(db, body.token);
  if (found.problem) return json(400, { ok: false, error: found.problem === 'used' ? 'This link was already used. Sign in instead.' : found.problem === 'expired' ? 'This link has expired. Ask the studio to send a new one.' : 'This link isn’t valid.' });
  const { ref, inv } = found;
  const password = String(body.password || '');
  const problems = passwordProblems(password);
  if (problems.length) return json(400, { ok: false, error: `Password needs: ${problems.join(', ').toLowerCase()}.` });

  const settings = await getSettings(db);
  const online = inv.type === 'online';
  let plan = null;
  if (online) {
    plan = await getPlan(db, body.planId);
    if (!plan) return json(400, { ok: false, error: 'Please choose a plan.' });
  }

  // Claim the link first, so two tabs can't both use it.
  const claimed = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.data().status !== 'pending') return false;
    tx.update(ref, { status: 'redeeming', claimedAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!claimed) return json(409, { ok: false, error: 'This link is already being used.' });
  const release = () => ref.update({ status: 'pending' }).catch(() => {});

  let result = null;
  if (online) {
    try { result = await charge({ settings, amountCents: plan.priceCents, payment: body.skipPayment ? { skip: true } : { token: body.paymentToken } }); }
    catch (err) { await release(); throw err; }
  }

  let user;
  try {
    user = await getAuth().createUser({ email: inv.email, password, displayName: inv.name, emailVerified: true });
  } catch (err) {
    await release();
    if (err.code === 'auth/email-already-exists') {
      await queueNotification(db, 'invite-error', { name: inv.name || inv.email, reason: 'An account with this email already exists, so the invite couldn’t be used.' }, ref.id);
      return json(409, { ok: false, error: 'An account with this email already exists. Sign in instead.' });
    }
    throw err;
  }
  const uid = user.uid;
  try {
    await db.collection('users').doc(uid).set({
      name: inv.name, email: inv.email, role: 'student', class: inv.class, membership: membershipFor(inv.type),
      status: 'approved', registeredVia: 'invite', createdAt: FieldValue.serverTimestamp(), passwordSetAt: FieldValue.serverTimestamp(),
    });
    if (online) {
      const billing = applyPlan({ name: inv.name, email: inv.email, packCredits: 0, subscription: null, card: result.card || null }, plan);
      await db.collection('billing').doc(uid).set({ ...billing, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      await db.collection('payments').add(paymentRecord({
        uid, name: inv.name, email: inv.email, amountCents: plan.priceCents, currency: settings.currency,
        description: plan.type === 'subscription' ? `${plan.name} — first month` : plan.name, plan, kind: plan.type, result,
      }));
      await ledger(db, uid).add({ type: 'purchase', delta: plan.type === 'pack' ? plan.sessions : 0, note: `${plan.name} (joined)`, at: FieldValue.serverTimestamp() });
    }
    await ref.update({ status: 'used', usedAt: FieldValue.serverTimestamp(), uid });
    await db.collection('accessRequests').doc(inv.requestId).update({ status: 'joined', joinedAt: FieldValue.serverTimestamp(), uid }).catch(() => {});
    await queueNotification(db, 'invite-accepted', { name: inv.name || inv.email, uid }, uid);
    return json(200, { ok: true, email: inv.email });
  } catch (err) {
    await getAuth().deleteUser(uid).catch(() => {});
    await db.collection('users').doc(uid).delete().catch(() => {});
    await db.collection('billing').doc(uid).delete().catch(() => {});
    await release();
    throw err;
  }
}

export default async function handler(event) {
  return respond('access', handleRequest, event);
}
