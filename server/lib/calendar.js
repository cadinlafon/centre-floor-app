// rrule ships CommonJS (Node only offers it as the default export) and ESM (bundlers only
// offer named exports), so take whichever is there.
import * as rrulePkg from 'rrule';

const { RRule } = rrulePkg['default'] || rrulePkg;

// Read by the `calendar` endpoint (next classes for the app).

export const CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID
  || '9595cc2ed11dbee0d290750537c7cf020f4bbce20c0fdcec66d74aaa18868313@group.calendar.google.com';
export const CALENDAR_FEED_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`;
export const DEFAULT_TIME_ZONE = 'America/Phoenix';
const DEFAULT_DURATION_MS = 60 * 60 * 1000;

export async function fetchCalendarText() {
  const response = await fetch(CALENDAR_FEED_URL);
  if (!response.ok) throw new Error(`Calendar feed request failed: ${response.status}`);
  return response.text();
}

function unfold(text) {
  return String(text || '').split(/\r?\n/).reduce((lines, line) => {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function parseProperty(line) {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  const [name, ...paramParts] = line.slice(0, colon).split(';');
  const params = {};
  paramParts.forEach((part) => {
    const [k, v] = part.split('=');
    if (k) params[k.toUpperCase()] = v;
  });
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

// Building a formatter is slow enough to matter across a whole calendar, so keep one per zone.
const formatters = new Map();
function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  return formatters.get(timeZone);
}

/** Wall-clock time in an IANA zone -> the real UTC instant. */
function zonedToUtc(y, mo, d, h, mi, s, timeZone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const offsetAt = (ms) => {
    const parts = Object.fromEntries(
      formatterFor(timeZone).formatToParts(new Date(ms)).map(p => [p.type, p.value]),
    );
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return asUtc - ms;
  };
  let utc = guess - offsetAt(guess);
  utc = guess - offsetAt(utc); // second pass settles DST edges
  return utc;
}

/** Returns a UTC ms timestamp, or null for all-day (date-only) values. */
function parseIcsDate(value, params, feedZone) {
  const m = String(value || '').trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (m[7] === 'Z') return Date.UTC(y, mo - 1, d, h, mi, s);
  return zonedToUtc(y, mo, d, h, mi, s, params.TZID || feedZone);
}

export function parseCalendar(icsText) {
  const lines = unfold(icsText);
  const feedZone = lines.map(parseProperty).find(p => p?.name === 'X-WR-TIMEZONE')?.value || DEFAULT_TIME_ZONE;

  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') {
      if (current?.start != null && current.summary) events.push(current);
      current = null;
      continue;
    }
    if (!current) continue;
    const prop = parseProperty(line);
    if (!prop) continue;
    if (prop.name === 'UID') current.uid = prop.value;
    else if (prop.name === 'SUMMARY') current.summary = prop.value.replace(/\\,/g, ',').replace(/\\n/gi, ' ').trim();
    else if (prop.name === 'STATUS') current.status = prop.value;
    else if (prop.name === 'RRULE') current.rrule = prop.value;
    else if (prop.name === 'DTSTART') current.start = parseIcsDate(prop.value, prop.params, feedZone);
    else if (prop.name === 'DTEND') current.end = parseIcsDate(prop.value, prop.params, feedZone);
    else if (prop.name === 'EXDATE') {
      prop.value.split(',').forEach((v) => {
        const ms = parseIcsDate(v, prop.params, feedZone);
        if (ms != null) current.exdates.push(ms);
      });
    }
  }
  return { events: events.filter(e => e.status !== 'CANCELLED'), timeZone: feedZone };
}

/**
 * Every occurrence that has not finished by `from` and starts before `to`,
 * soonest first. Expands RRULE recurrences, so a weekly class entered once in
 * Google Calendar still shows up as a "next class" each week.
 * (Not handled: per-occurrence edits via RECURRENCE-ID.)
 */
export function occurrencesBetween(events, from, to) {
  const out = [];
  for (const e of events) {
    const duration = e.end != null && e.end > e.start ? e.end - e.start : DEFAULT_DURATION_MS;
    const starts = [];
    if (e.rrule) {
      try {
        const rule = new RRule({ ...RRule.parseString(e.rrule), dtstart: new Date(e.start) });
        // Look back one duration so a class that is currently in progress still counts.
        rule.between(new Date(from - duration), new Date(to), true).forEach(d => starts.push(d.getTime()));
      } catch (err) {
        console.error('Skipping event with unreadable RRULE:', e.summary, err.message);
      }
    } else {
      starts.push(e.start);
    }
    for (const start of starts) {
      if (e.exdates.includes(start)) continue;
      if (start + duration <= from || start >= to) continue;
      out.push({
        id: `${e.uid || e.summary}_${start}`,
        summary: e.summary,
        startMs: start,
        endMs: start + duration,
      });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}
