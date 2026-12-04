// Billing rules shared by the browser and the `billing` Netlify function, so prices,
// password rules and how session credits are used are defined exactly once.
// Pure functions only — no Firebase, no DOM.

export const STUDIO_SIGNUP_URL = 'https://mailchi.mp/12ab6c286c45/elanfitness';

/** billingSettings/public, when a field hasn't been set by an admin. */
export const DEFAULT_SETTINGS = {
  paymentsMode: 'test',          // 'test' (fake cards, skip allowed) | 'off' (online sales closed). 'stripe' comes later.
  currency: 'usd',
  chargeLiveClasses: true,       // online members use one session per live class
  studioSignupUrl: STUDIO_SIGNUP_URL,
  contactEmail: '',
  contactPhone: '',
  contactInstagram: '',
};

// ── passwords ────────────────────────────────────────────────────────────────
export const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { id: 'upper', label: 'An uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'A lowercase letter', test: (p) => /[a-z]/.test(p) },
  { id: 'number', label: 'A number', test: (p) => /\d/.test(p) },
];
export const passwordProblems = (p = '') => PASSWORD_RULES.filter(r => !r.test(String(p))).map(r => r.label);

export const isEmail = (e = '') => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e).trim());

// ── money ────────────────────────────────────────────────────────────────────
export function formatMoney(cents, currency = 'usd') {
  const n = Number(cents) || 0;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: n % 100 ? 2 : 0 }).format(n / 100);
}

/** Dollars typed by an admin ("25", "25.5", "$1,200.00") → integer cents, or null if it isn't a price. */
export function parsePrice(text) {
  const clean = String(text ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

// ── plans ────────────────────────────────────────────────────────────────────
// kind: 'online' (bought in the app) | 'studio' (shown on the landing page; signup is through the studio)
// type: 'pack' (N sessions, one payment) | 'subscription' (monthly; N sessions per month, 0 = unlimited)
export const PLAN_KINDS = { online: 'Online (in-app)', studio: 'Studio (in person)' };
export const PLAN_TYPES = { pack: 'Session pack', subscription: 'Monthly subscription' };

export function normalizePlan(id, raw = {}) {
  const type = raw.type === 'subscription' ? 'subscription' : 'pack';
  const sessions = Math.max(0, Math.floor(Number(raw.sessions) || 0));
  return {
    id,
    name: String(raw.name || 'Plan').slice(0, 80),
    description: String(raw.description || '').slice(0, 400),
    kind: raw.kind === 'studio' ? 'studio' : 'online',
    type,
    sessions: type === 'pack' ? Math.max(1, sessions) : sessions,
    priceCents: Math.max(0, Math.round(Number(raw.priceCents) || 0)),
    active: raw.active !== false,
    highlight: Boolean(raw.highlight),
    sort: Number(raw.sort) || 0,
  };
}

export function planSummary(plan, currency = 'usd') {
  const price = formatMoney(plan.priceCents, currency);
  if (plan.type === 'subscription') return `${price}/month · ${plan.sessions ? `${plan.sessions} sessions a month` : 'unlimited sessions'}`;
  return plan.sessions === 1 ? `${price} · one session` : `${price} · ${plan.sessions} sessions (${formatMoney(Math.round(plan.priceCents / plan.sessions), currency)} each)`;
}

export const sortPlans = (plans) => [...plans].sort((a, b) => a.sort - b.sort || a.priceCents - b.priceCents);

// ── cards (test processor) ───────────────────────────────────────────────────
export function luhnValid(number) {
  const digits = String(number).replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export function cardBrand(number) {
  const n = String(number).replace(/\D/g, '');
  if (/^4/.test(n)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(n)) return 'Mastercard';
  if (/^3[47]/.test(n)) return 'Amex';
  if (/^6(011|5)/.test(n)) return 'Discover';
  return 'Card';
}

/** Validates a typed card. Returns { ok, errors: {field: message}, card } with only safe fields in `card`. */
export function checkCard({ number = '', exp = '', cvc = '', name = '', zip = '' }, now = new Date()) {
  const errors = {};
  const digits = String(number).replace(/\D/g, '');
  if (!luhnValid(digits)) errors.number = 'Enter a valid card number.';
  const m = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(String(exp).trim());
  let expMonth = 0, expYear = 0;
  if (!m) errors.exp = 'Use MM/YY.';
  else {
    expMonth = Number(m[1]); expYear = Number(m[2].length === 2 ? `20${m[2]}` : m[2]);
    const endOfMonth = new Date(expYear, expMonth, 1);
    if (expMonth < 1 || expMonth > 12) errors.exp = 'Use MM/YY.';
    else if (endOfMonth <= now) errors.exp = 'This card has expired.';
  }
  const brand = cardBrand(digits);
  if (!new RegExp(brand === 'Amex' ? '^\\d{4}$' : '^\\d{3}$').test(String(cvc).trim())) errors.cvc = brand === 'Amex' ? '4 digits' : '3 digits';
  if (!String(name).trim()) errors.name = 'Name on card';
  if (!/^[A-Za-z0-9 -]{3,10}$/.test(String(zip).trim())) errors.zip = 'ZIP / postal code';
  return { ok: Object.keys(errors).length === 0, errors, card: { brand, last4: digits.slice(-4), expMonth, expYear } };
}

/**
 * Where a saved card stands: 'expired' (past the end of its expiry month), 'expiring' (within
 * `soonDays` of that), 'ok', or null when there's no card / no expiry date on it.
 */
export function cardStatus(card, now = Date.now(), soonDays = 30) {
  if (!card || !card.expMonth || !card.expYear) return null;
  const endsAt = new Date(Number(card.expYear), Number(card.expMonth), 1).getTime(); // first day after the expiry month
  const t = typeof now === 'number' ? now : new Date(now).getTime();
  if (endsAt <= t) return 'expired';
  if (endsAt - t <= soonDays * 24 * 60 * 60 * 1000) return 'expiring';
  return 'ok';
}

export const cardExpiryText = (card) => `${String(card.expMonth).padStart(2, '0')}/${String(card.expYear).slice(-2)}`;

// Test cards, mirroring Stripe's: 4000 0000 0000 0002 is declined, 4000 0000 0000 9995 has
// insufficient funds; any other valid number succeeds.
export function testOutcome(number) {
  const n = String(number).replace(/\D/g, '');
  if (n === '4000000000000002') return { ok: false, reason: 'Your card was declined.' };
  if (n === '4000000000009995') return { ok: false, reason: 'Your card has insufficient funds.' };
  return { ok: true };
}

// ── periods & credits ────────────────────────────────────────────────────────
export function addMonth(ms) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/**
 * Rolls a subscription forward to the period containing `now`.
 * Returns { subscription, renewals } — renewals is how many monthly charges are due
 * (each one becomes a payment record). Canceled-at-period-end subscriptions end instead.
 */
export function advanceSubscription(sub, now = Date.now()) {
  if (!sub || sub.status !== 'active' || !sub.periodEnd || now < sub.periodEnd) return { subscription: sub, renewals: 0 };
  if (sub.cancelAtPeriodEnd) return { subscription: { ...sub, status: 'ended', endedAt: sub.periodEnd }, renewals: 0 };
  let { periodStart, periodEnd } = sub;
  let renewals = 0;
  while (now >= periodEnd && renewals < 24) { periodStart = periodEnd; periodEnd = addMonth(periodEnd); renewals++; }
  return { subscription: { ...sub, periodStart, periodEnd, used: 0 }, renewals };
}

/** What a member can use right now. */
export function availableSessions(billing = {}, now = Date.now()) {
  const sub = advanceSubscription(billing.subscription, now).subscription;
  const subActive = sub?.status === 'active';
  const unlimited = subActive && !sub.sessions;
  const subLeft = subActive && sub.sessions ? Math.max(0, sub.sessions - (sub.used || 0)) : 0;
  const packs = Math.max(0, Math.floor(billing.packCredits || 0));
  return { unlimited, subLeft, packs, total: unlimited ? Infinity : subLeft + packs };
}

/**
 * Uses one session for a class. Subscription allowance first (it resets monthly),
 * then pack credits (they never expire). Returns { ok, billing, source } or { ok: false }.
 */
export function useSession(billing = {}, now = Date.now()) {
  const { subscription } = advanceSubscription(billing.subscription, now);
  const next = { ...billing, subscription: subscription ?? null };   // Firestore rejects undefined
  if (subscription?.status === 'active') {
    if (!subscription.sessions) return { ok: true, billing: next, source: 'unlimited' };
    if ((subscription.used || 0) < subscription.sessions) {
      return { ok: true, billing: { ...next, subscription: { ...subscription, used: (subscription.used || 0) + 1 } }, source: 'subscription' };
    }
  }
  if ((billing.packCredits || 0) > 0) return { ok: true, billing: { ...next, packCredits: billing.packCredits - 1 }, source: 'pack' };
  return { ok: false, billing: next };
}

export function newSubscription(plan, now = Date.now()) {
  return {
    planId: plan.id, name: plan.name, priceCents: plan.priceCents, sessions: plan.sessions,
    status: 'active', cancelAtPeriodEnd: false, periodStart: now, periodEnd: addMonth(now), used: 0, startedAt: now,
  };
}
