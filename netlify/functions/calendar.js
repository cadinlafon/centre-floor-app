import { fetchCalendarText, parseCalendar, occurrencesBetween } from '../lib/calendar.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const LOOKAHEAD_MS = 120 * 24 * 60 * 60 * 1000;

function toEvent(o) {
  return {
    id: o.id,
    summary: o.summary,
    start: { dateTime: new Date(o.startMs).toISOString() },
    end: { dateTime: new Date(o.endMs).toISOString() },
  };
}

// Netlify invokes a named `handler` export as a classic (v1) function, which
// expects a plain { statusCode, headers, body } object back — not a Fetch
// Response (that fails with "invalid status code returned from lambda: 0").
export const handler = async (event) => {
  if (event?.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event?.httpMethod && event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      body: JSON.stringify({ ok: false, error: 'Method not allowed' }),
    };
  }

  try {
    const { events, timeZone } = parseCalendar(await fetchCalendarText());
    const now = Date.now();
    // ?limit=N (1–20) for the Home schedule table; 5 by default, as before.
    const limit = Math.min(20, Math.max(1, Number(event?.queryStringParameters?.limit) || 5));
    const upcoming = occurrencesBetween(events, now, now + LOOKAHEAD_MS).slice(0, limit).map(toEvent);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      body: JSON.stringify({ ok: true, event: upcoming[0] || null, upcoming, timeZone }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      body: JSON.stringify({ ok: false, error: error.message }),
    };
  }
};

export default handler;
