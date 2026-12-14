/** Convert a Firestore Timestamp / Date / ISO string to a Date. */
export function toDate(ts) {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts?.toDate === 'function') return ts.toDate();
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A value for <input type="datetime-local"> in the browser's own time zone ('' if none). */
export function toLocalInput(ts) {
  const d = toDate(ts);
  return d ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
}
