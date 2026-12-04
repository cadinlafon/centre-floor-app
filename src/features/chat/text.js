// Chat text rules shared by the app, the notifications Worker and the `access` function:
// links, @mentions and handles. Pure functions only — no Firebase, no DOM.

// http(s) links, or www.… without a scheme. Trailing punctuation isn't part of the link.
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const TRAILING = /[).,!?:;'"\]]+$/;
// @handle: letters, numbers, dots and underscores (no spaces), 2–24 characters.
const MENTION_RE = /(^|[^\w@])@([a-z0-9._]{2,24})\b/gi;

const cleanUrl = (raw) => {
  const trimmed = raw.replace(TRAILING, '');
  // Keep a closing bracket that belongs to the link, e.g. wikipedia.org/wiki/Foo_(bar)
  const opens = (trimmed.match(/\(/g) || []).length;
  const closes = (trimmed.match(/\)/g) || []).length;
  return opens > closes && raw.slice(trimmed.length).startsWith(')') ? `${trimmed})` : trimmed;
};
export const hrefOf = (u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);

/** Every link in the text, as full https?:// URLs, first one first. */
export function findUrls(text) {
  const out = [];
  for (const m of String(text || '').matchAll(URL_RE)) {
    const href = hrefOf(cleanUrl(m[0]));
    try { const u = new URL(href); if (['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.')) out.push(u.href); } catch { /* not a link */ }
  }
  return [...new Set(out)];
}

/**
 * Splits text into parts for display: { type: 'text' | 'link' | 'mention', value, href?, handle? }.
 * `handles` (a Set of lowercase handles) limits mentions to real people.
 */
export function tokenize(text, handles = null) {
  const s = String(text || '');
  const marks = [];
  for (const m of s.matchAll(URL_RE)) {
    const value = cleanUrl(m[0]);
    marks.push({ start: m.index, end: m.index + value.length, type: 'link', value, href: hrefOf(value) });
  }
  for (const m of s.matchAll(MENTION_RE)) {
    const handle = m[2].toLowerCase().replace(/\.+$/, '');
    if (handles && !handles.has(handle)) continue;
    const start = m.index + m[1].length;
    const end = start + 1 + handle.length;
    if (marks.some(x => start < x.end && end > x.start)) continue;      // inside a link
    marks.push({ start, end, type: 'mention', value: `@${handle}`, handle });
  }
  marks.sort((a, b) => a.start - b.start);
  const parts = [];
  let at = 0;
  for (const mk of marks) {
    if (mk.start < at) continue;
    if (mk.start > at) parts.push({ type: 'text', value: s.slice(at, mk.start) });
    parts.push(mk);
    at = mk.end;
  }
  if (at < s.length) parts.push({ type: 'text', value: s.slice(at) });
  return parts;
}

/** Lowercase handles mentioned in the text (no duplicates). */
export const mentionedHandles = (text) => [...new Set([...String(text || '').matchAll(MENTION_RE)].map(m => m[2].toLowerCase().replace(/\.+$/, '')))];

/** A handle from a name: "Jordyn La Fon" → "jordynlafon". Accents dropped; never empty. */
export function handleFromName(name) {
  const base = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  return base.length >= 2 ? base : `member${base}`;
}

export const validHandle = (h) => typeof h === 'string' && /^[a-z0-9._]{2,24}$/.test(h) && !/\.$/.test(h);

/**
 * Gives everyone a unique handle, keeping the ones people already have.
 * people: [{ id, name, handle? }] (oldest first wins a contested handle). Returns { id: handle }.
 */
export function assignHandles(people) {
  const taken = new Set();
  const out = {};
  for (const p of people) if (validHandle(p.handle) && !taken.has(p.handle)) { taken.add(p.handle); out[p.id] = p.handle; }
  for (const p of people) {
    if (out[p.id]) continue;
    const base = handleFromName(p.name);
    let h = base, n = 2;
    while (taken.has(h)) h = `${base}${n++}`;
    taken.add(h);
    out[p.id] = h;
  }
  return out;
}

// Presence: the app writes presence/{uid} every minute while it's open and in front.
export const PRESENCE_BEAT_MS = 60_000;
export const ACTIVE_WINDOW_MS = 150_000;
export const isActive = (p, now = Date.now()) => Boolean(p && p.state === 'active' && now - (p.at || 0) < ACTIVE_WINDOW_MS);
