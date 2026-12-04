export const CALENDAR_ID = '9595cc2ed11dbee0d290750537c7cf020f4bbce20c0fdcec66d74aaa18868313@group.calendar.google.com';

export function getCalendarFunctionUrl() {
  const fromEnv = import.meta.env.VITE_CALENDAR_FUNCTION_URL;
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : '/.netlify/functions/calendar';
}

/** Next classes from the studio calendar, soonest first. Never throws: an
 * unreachable feed just means "nothing to show". */
export async function fetchUpcomingClasses({ limit } = {}) {
  try {
    const base = getCalendarFunctionUrl();
    const response = await fetch(limit ? `${base}${base.includes('?') ? '&' : '?'}limit=${limit}` : base);
    if (!response.ok) return { upcoming: [], timeZone: null, failed: true };
    const data = await response.json();
    return { upcoming: data.upcoming || (data.event ? [data.event] : []), timeZone: data.timeZone || null, failed: false };
  } catch {
    return { upcoming: [], timeZone: null, failed: true };
  }
}
