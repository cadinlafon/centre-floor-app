import { fetchCalendarText, parseCalendar, occurrencesBetween } from '../lib/calendar.js';
import { json, respond } from '../lib/server.js';

// The studio's Google Calendar as upcoming classes. Public, read-only.
const LOOKAHEAD_MS = 120 * 24 * 60 * 60 * 1000;
const FRESH_MS = 5 * 60 * 1000;   // reading and expanding the feed is the costly part, so reuse it

let cached = null;
let cachedUntil = 0;
export const resetCalendarCache = () => { cached = null; cachedUntil = 0; };

async function upcomingClasses() {
  if (cached && Date.now() < cachedUntil) return cached;
  const { events, timeZone } = parseCalendar(await fetchCalendarText());
  const now = Date.now();
  const upcoming = occurrencesBetween(events, now, now + LOOKAHEAD_MS).slice(0, 20).map(o => ({
    id: o.id,
    summary: o.summary,
    start: { dateTime: new Date(o.startMs).toISOString() },
    end: { dateTime: new Date(o.endMs).toISOString() },
  }));
  cached = { upcoming, timeZone };
  cachedUntil = now + FRESH_MS;
  return cached;
}

async function handleRequest(request) {
  if (request.method !== 'GET') return json(405, { ok: false, error: 'Method not allowed' });
  const { upcoming, timeZone } = await upcomingClasses();
  // ?limit=N (1–20) for the Home schedule table; 5 by default.
  const limit = Math.min(20, Math.max(1, Number(new URL(request.url).searchParams.get('limit')) || 5));
  const list = upcoming.filter(e => Date.parse(e.end.dateTime) > Date.now()).slice(0, limit);
  return {
    ...json(200, { ok: true, event: list[0] || null, upcoming: list, timeZone }),
    headers: { 'Cache-Control': 'public, max-age=300' },
  };
}

export default async function handler(request) {
  return respond('calendar', handleRequest, request);
}
