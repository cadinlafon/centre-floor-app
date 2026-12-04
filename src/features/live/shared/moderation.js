// Light-touch chat hygiene. This isn't a substitute for the moderator — it just
// stops the most common problems before they reach the screen. It matches whole
// words (so "Scunthorpe" or "classic" are fine) and catches simple dodges such as
// "f*ck", "sh1t", "b.i.t.c.h", "f u c k" and "fuuuck".

const BLOCKED = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'slut', 'whore', 'nigger', 'faggot', 'bastard'];
const SUFFIXES = new Set(['', 's', 'es', 'ed', 'er', 'ers', 'ing', 'y']);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const MASK = /[*#_]/;

const collapse = (s) => s.replace(/(.)\1+/g, '$1');

function normalizeToken(token) {
  // Punctuation around a word ("SHIT!", "(damn)") is just punctuation; inside a word "!" can stand for "i".
  let t = token.toLowerCase().replace(/^[^a-z0-9@$*#]+|[^a-z0-9@$*#]+$/g, '').replace(/[.\-']/g, '');   // b.i.t.c.h → bitch
  t = [...t].map(c => LEET[c] || c).join('');
  return t.replace(/[^a-z*#_]/g, '');
}

// "f*ck" matches "fuck": same length, every non-mask character equal.
function matchesMasked(token, word) {
  if (token.length !== word.length) return false;
  for (let i = 0; i < token.length; i++) if (!MASK.test(token[i]) && token[i] !== word[i]) return false;
  return true;
}

function isBlockedToken(token) {
  if (token.length < 3) return false;
  for (const word of BLOCKED) {
    if (matchesMasked(token, word)) return true;
    if (token.startsWith(word) && SUFFIXES.has(token.slice(word.length))) return true;
  }
  const c = collapse(token);
  return BLOCKED.some(word => c === collapse(word) || (c.startsWith(collapse(word)) && SUFFIXES.has(c.slice(collapse(word).length))));
}

export function containsBlockedWord(text) {
  const raw = String(text ?? '').split(/\s+/).filter(Boolean);
  // "f u c k" → join runs of three or more single letters.
  const tokens = [];
  for (let i = 0; i < raw.length;) {
    let j = i;
    while (j < raw.length && raw[j].replace(/[^a-z0-9@$!*#]/gi, '').length === 1) j++;
    if (j - i >= 3) { tokens.push(raw.slice(i, j).join('')); i = j; } else { tokens.push(raw[i]); i += 1; }
  }
  return tokens.some(t => isBlockedToken(normalizeToken(t)));
}

/** Returns { ok, reason, text } — `text` is trimmed and collapsed. */
export function checkComment(raw, { maxLength = 300 } = {}) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'Write something first.', text };
  if (text.length > maxLength) return { ok: false, reason: `Keep it under ${maxLength} characters.`, text };
  if (containsBlockedWord(text)) return { ok: false, reason: 'Please keep the chat friendly.', text };
  if (/(.)\1{9,}/.test(text)) return { ok: false, reason: 'That looks like spam.', text };
  if ((text.match(/https?:\/\//gi) || []).length > 1) return { ok: false, reason: 'Please share one link at a time.', text };
  return { ok: true, reason: '', text };
}
