// Light is the default. The choice is remembered per device.
const KEY = 'centre-floor:theme';
const listeners = new Set();

export function getTheme() {
  try {
    return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#15110e' : '#fdf6ec');
}

export function setTheme(theme) {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // Still applies for this session if storage is blocked.
  }
  applyTheme(theme);
  listeners.forEach(fn => fn());
}

export function subscribeTheme(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
