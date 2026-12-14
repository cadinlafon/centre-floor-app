// Per-user "what have I already seen" state, kept on this device. (Nothing
// here is sensitive, and it keeps the unread dots instant and offline-safe.)

const EVENT = 'centre-floor-read-state';
const key = (uid, name) => `centre-floor:${name}:${uid || 'guest'}`;
const MAX_READ_IDS = 300;

function load(uid, name, fallback) {
  try {
    const raw = window.localStorage.getItem(key(uid, name));
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function save(uid, name, value) {
  try {
    window.localStorage.setItem(key(uid, name), JSON.stringify(value));
  } catch {
    // Dots are best-effort if storage is blocked.
  }
  // After the current render: the chat records "first seen" while it is drawing.
  queueMicrotask(() => window.dispatchEvent(new CustomEvent(EVENT, { detail: { uid, name } })));
}

/** Calls fn whenever read state changes here or in another tab. */
export function subscribeReadState(fn) {
  const onStorage = (e) => { if (e.key?.startsWith('centre-floor:')) fn(); };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener('storage', onStorage);
  };
}

// ── Announcements ───────────────────────────────────────────────────────────
// `baseline` is when this device first looked, so a brand-new install doesn't
// start with the whole announcement history marked unread.

export function getAnnouncementState(uid) {
  const state = load(uid, 'announcements-read', null);
  if (state?.baseline) return { baseline: state.baseline, read: state.read || [] };
  const fresh = { baseline: Date.now(), read: [] };
  save(uid, 'announcements-read', fresh);
  return fresh;
}

export function markAnnouncementsRead(uid, ids) {
  const state = getAnnouncementState(uid);
  const read = [...new Set([...state.read, ...ids])].slice(-MAX_READ_IDS);
  save(uid, 'announcements-read', { baseline: state.baseline, read });
}

// ── Chat ────────────────────────────────────────────────────────────────────

export function getChatReadAt(uid, room) {
  const all = load(uid, 'chat-read', {});
  if (typeof all[room] === 'number') return all[room];
  // First time on this device: treat existing history as read.
  setChatReadAt(uid, room, Date.now());
  return Date.now();
}

export function setChatReadAt(uid, room, ms) {
  const all = load(uid, 'chat-read', {});
  if ((all[room] || 0) >= ms) return;
  save(uid, 'chat-read', { ...all, [room]: ms });
}

// ── Chat toolbar (Board / Threads / Shared) ─────────────────────────────────
// When this person last opened a panel, so its button can show a red dot for
// anything newer. First visit on a device counts as "seen now".

export function getPanelSeenAt(uid, room, panel) {
  const all = load(uid, 'chat-panels-seen', {});
  const k = `${room}:${panel}`;
  if (typeof all[k] === 'number') return all[k];
  save(uid, 'chat-panels-seen', { ...all, [k]: Date.now() });
  return Date.now();
}

export function setPanelSeenAt(uid, room, panel, ms = Date.now()) {
  const all = load(uid, 'chat-panels-seen', {});
  save(uid, 'chat-panels-seen', { ...all, [`${room}:${panel}`]: ms });
}
