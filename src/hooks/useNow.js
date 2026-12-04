import { useEffect, useState } from 'react';

/** The current time in ms, refreshed every `intervalMs` (default 1 s). Pass
 * enabled=false when nothing is counting down, so the page isn't re-rendered for nothing. */
export function useNow(intervalMs = 1000, enabled = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
  return now;
}
