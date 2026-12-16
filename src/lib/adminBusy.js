// Work that shouldn't be interrupted by the admin timeout (an upload, a big delete, a broadcast).
// While something is busy, and right after, Élan Admin doesn't count the time as inactivity.
let count = 0;
let endedAt = 0;

export const isAdminBusy = () => count > 0;
export const lastBusyAt = () => endedAt;

/** Returns a function that marks the work finished. */
export function markAdminBusy() {
  count += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    count -= 1;
    endedAt = Date.now();
  };
}
