// A scheduled class stays visible for this long after its start time, in case the
// instructor is a little late. After that it's treated as missed.
export const SCHEDULED_GRACE_MS = 3 * 60 * 60 * 1000;

export function splitCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** "2d 4h", "1h 05m", "4m 32s", "32s" — for tight spaces like the Home banner. */
export function formatCompact(ms) {
  const { days, hours, minutes, seconds } = splitCountdown(ms);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

/** The next scheduled class that hasn't been missed, soonest first. */
export function pickUpcoming(scheduledList, now) {
  return scheduledList.find(s => s.scheduledFor && now < s.scheduledFor + SCHEDULED_GRACE_MS) || null;
}
