// Notification rules shared by the app and the Cloudflare notifications Worker, so
// categories, defaults and quiet hours are defined exactly once.
// The Worker enforces all of this; the app only uses it to draw the settings screen.

export const CATEGORIES = [
  { id: 'chat', label: 'Chat messages', hint: '“Class Chat — New message” (never the message itself)' },
  { id: 'mention', label: 'Mentions', hint: 'When someone @mentions you in Class Chat' },
  { id: 'video', label: 'New videos', hint: 'When a new class video is added' },
  { id: 'direct', label: 'Teacher Chat', hint: 'Private messages between a student and the teacher (never the message itself)' },
  { id: 'thread', label: 'Thread replies', hint: 'Replies in threads you started or replied to' },
  { id: 'notice', label: 'New announcements', hint: 'Notices from the studio' },
  { id: 'class', label: 'Class updates', hint: 'Cancellations and schedule changes' },
  { id: 'liveSoon', label: 'Upcoming live sessions', hint: 'Reminders before a live class starts' },
  { id: 'liveStarted', label: 'Live session started', hint: 'When a live class goes on air' },
  { id: 'general', label: 'General updates', hint: 'Other news from the studio' },
  { id: 'admin', label: 'Admin alerts', hint: 'Access requests, invitations, support', adminOnly: true },
];
export const CATEGORY_IDS = CATEGORIES.map(c => c.id);
export const categoryLabel = (id) => CATEGORIES.find(c => c.id === id)?.label || 'Notification';

export const DEFAULT_PREFS = Object.freeze({
  enabled: true,
  categories: Object.freeze(Object.fromEntries(CATEGORY_IDS.map(id => [id, true]))),
  previews: true,                                   // show message text in chat/thread pushes
  quietHours: Object.freeze({ enabled: false, start: '22:00', end: '07:00' }),
  timeZone: 'America/Phoenix',
});

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const validZone = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };

/** Whitelists and fills in a preferences object. Unknown fields are dropped. */
export function normalizePrefs(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const cats = src.categories && typeof src.categories === 'object' ? src.categories : {};
  const qh = src.quietHours && typeof src.quietHours === 'object' ? src.quietHours : {};
  return {
    enabled: src.enabled !== false,
    categories: Object.fromEntries(CATEGORY_IDS.map(id => [id, cats[id] !== false])),
    previews: src.previews !== false,
    quietHours: {
      enabled: qh.enabled === true,
      start: HHMM.test(qh.start) ? qh.start : DEFAULT_PREFS.quietHours.start,
      end: HHMM.test(qh.end) ? qh.end : DEFAULT_PREFS.quietHours.end,
    },
    timeZone: typeof src.timeZone === 'string' && src.timeZone.length <= 64 && validZone(src.timeZone) ? src.timeZone : DEFAULT_PREFS.timeZone,
  };
}

function minutesInZone(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
  const get = (t) => Number(parts.find(p => p.type === t)?.value || 0);
  return get('hour') * 60 + get('minute');
}
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** True during the person's quiet hours (handles windows that cross midnight). */
export function inQuietHours(prefs, now = Date.now()) {
  const p = normalizePrefs(prefs);
  if (!p.quietHours.enabled) return false;
  const m = minutesInZone(now, p.timeZone);
  const s = toMin(p.quietHours.start), e = toMin(p.quietHours.end);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/**
 * Should this person get a PUSH for this category right now?
 * (In-app notifications are recorded regardless — this only decides the push.)
 * Admin alerts can only reach admins; that is decided by role, never by a preference.
 */
export function wantsPush(prefs, category, { isAdmin = false, now = Date.now() } = {}) {
  const p = normalizePrefs(prefs);
  if (category === 'admin' && !isAdmin) return false;
  if (!p.enabled || p.categories[category] === false) return false;
  return !inQuietHours(p, now);
}

/** Live reminder minutes: whole numbers 1–1440, unique, largest first, at most 4. */
export function normalizeReminderMinutes(list) {
  const out = [...new Set((Array.isArray(list) ? list : []).map(n => Math.round(Number(n))).filter(n => n >= 1 && n <= 1440))]
    .sort((a, b) => b - a).slice(0, 4);
  return out.length ? out : [30, 10];
}

export const NOTICE_KINDS = [
  { id: 'general', label: 'General announcement', title: 'New Announcement' },
  { id: 'studio', label: 'Studio announcement', title: 'New Studio Announcement' },
  { id: 'important', label: 'Important notice', title: 'Important Notice' },
  { id: 'schedule', label: 'Schedule change', title: 'Schedule Change' },
  { id: 'event', label: 'Special event', title: 'Special Event' },
  { id: 'cancellation', label: 'Class cancellation', title: 'Class Cancelled' },
];
export const noticeKind = (id) => NOTICE_KINDS.find(k => k.id === id) || NOTICE_KINDS[0];
