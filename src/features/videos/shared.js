// Video rules shared by the app, the Netlify functions, the notifications Worker and tests.

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'All levels'];

const YT_ID = /^[\w-]{11}$/;

/** The video id from any usual YouTube link (watch, youtu.be, shorts, live, embed), or ''. */
export function parseYouTubeId(input) {
  const text = String(input || '').trim();
  if (YT_ID.test(text)) return text;
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return ''; }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const [, first, second] = url.pathname.split('/');
    id = first === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed', 'v'].includes(first) ? second : '';
  }
  return YT_ID.test(id || '') ? id : '';
}

export const youtubeThumb = (id) => (YT_ID.test(id || '') ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '');

const ms = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v instanceof Date ? v.getTime() : typeof v === 'number' ? v : 0);
export const publishTime = (v) => ms(v?.publishAt);

/** 'draft', 'scheduled' or 'published'. */
export function videoState(video, now = Date.now()) {
  if (video?.draft === true) return 'draft';
  return publishTime(video) > now ? 'scheduled' : 'published';
}
export const isPublished = (video, now) => videoState(video, now) === 'published';

export function formatClock(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}

/** "1:30 Warm up" per line → [{ t: 90, title: 'Warm up' }], in order. Lines without a time are ignored. */
export function parseChapters(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.trim().match(/^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)\s*[-–—:]?\s*(.+)$/);
    if (!m) continue;
    out.push({ t: (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), title: m[4].slice(0, 80) });
  }
  return out.sort((a, b) => a.t - b.t).slice(0, 40);
}
export const chaptersToText = (chapters) => (chapters || []).map(c => `${formatClock(c.t)} ${c.title}`).join('\n');

/** The optional "advanced" fields, tidied. `publishAt` is a Date (or null) for the caller to convert. */
export function videoExtras(input = {}) {
  const at = input.publishAt ? new Date(input.publishAt) : null;
  return {
    draft: input.draft === true,
    pinned: input.pinned === true,
    series: String(input.series || '').trim().slice(0, 60),
    level: LEVELS.includes(input.level) ? input.level : '',
    chapters: (Array.isArray(input.chapters) ? input.chapters : [])
      .filter(c => c && Number.isFinite(Number(c.t))).slice(0, 40)
      .map(c => ({ t: Math.max(0, Math.round(Number(c.t))), title: String(c.title || '').slice(0, 80) })),
    publishAt: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}
