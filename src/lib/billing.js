import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from './firebase';
import { DEFAULT_SETTINGS, checkCard, normalizePlan, sortPlans, testOutcome } from '../features/billing/shared';

function getBillingUrl() {
  const fromEnv = import.meta.env.VITE_BILLING_FUNCTION_URL;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : '/.netlify/functions/billing';
}

/** Calls the Netlify `billing` function (as the signed-in user, when there is one). */
export async function callBilling(action, payload = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const response = await fetch(getBillingUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

/**
 * TEST payment processor — stands in for Stripe Elements until Stripe is wired in.
 * Validates the card in the browser and returns a token holding only the brand,
 * last 4 and expiry (plus the test outcome). The card number never leaves the device.
 */
export function createTestToken(card) {
  const checked = checkCard(card);
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const random = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  return { ok: true, token: { id: `tok_test_${random}`, ...checked.card, outcome: testOutcome(card.number) } };
}

/** billingSettings/public with defaults filled in. Readable before sign-in. */
export function useBillingSettings() {
  const [data, setData] = useState(null);
  useEffect(() => onSnapshot(
    doc(db, 'billingSettings', 'public'),
    snap => setData(snap.exists() ? snap.data() : {}),
    () => setData({}),
  ), []);
  return useMemo(() => ({ loading: data === null, settings: { ...DEFAULT_SETTINGS, ...(data || {}) } }), [data]);
}

/** Active plans (optionally one kind), sorted for display. `all` includes inactive ones (admin). */
export function usePlans({ kind, all = false } = {}) {
  const [rows, setRows] = useState(null);
  useEffect(() => onSnapshot(
    collection(db, 'billingPlans'),
    snap => setRows(snap.docs.map(d => normalizePlan(d.id, d.data()))),
    () => setRows([]),
  ), []);
  return useMemo(() => {
    const list = (rows || []).filter(p => (all || p.active) && (!kind || p.kind === kind));
    return { loading: rows === null, plans: sortPlans(list) };
  }, [rows, kind, all]);
}

/**
 * The signed-in member's billing doc (live), plus `refresh()` which asks the server to
 * bring it up to date first (applies any monthly renewal that's due).
 */
export function useMyBilling(uid) {
  const [state, setState] = useState({ uid: null, data: null, error: '' });
  useEffect(() => {
    if (!uid) return undefined;
    callBilling('summary').catch(err => setState(s => ({ ...s, error: err.message })));
    return onSnapshot(
      doc(db, 'billing', uid),
      snap => setState(s => ({ ...s, uid, data: snap.exists() ? snap.data() : {} })),
      err => setState(s => ({ ...s, uid, data: {}, error: err.message })),
    );
  }, [uid]);
  return { loading: state.uid !== uid || state.data === null, billing: state.uid === uid ? state.data || {} : {}, error: state.error };
}
