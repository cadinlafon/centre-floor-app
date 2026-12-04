const RELOAD_FLAG = 'elan-chunk-reload';

// A failed dynamic import / missing hashed asset means this tab is running an
// older build than what's deployed. One automatic reload fixes it; the flag
// stops that from looping if the problem is something else.
export function isStaleBuildError(error) {
  const message = String(error?.message || error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unexpected token '<'/i.test(message);
}

export function reloadOnceForStaleBuild() {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
