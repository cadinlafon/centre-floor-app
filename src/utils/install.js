// Add-to-Home-Screen helpers (see components/InstallPrompt.jsx).

export const INSTALL_OPEN_EVENT = 'centre-floor:open-install';

/** 'iphone' (iOS Safari), 'android' (Android browser) or null (desktop, other iOS browsers). */
export function detectInstallDevice() {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(ua);
  if (ios && safari) return 'iphone';
  if (/android/i.test(ua)) return 'android';
  return null;
}

export function isInstalled() {
  return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

// Chrome offers its own install dialog through `beforeinstallprompt`; keep it for our button.
let deferred = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
  window.addEventListener('appinstalled', () => { deferred = null; });
}
export const capturedInstallEvent = () => deferred;
export const clearInstallEvent = () => { deferred = null; };

/** Opens the install walkthrough from anywhere (profile menu). */
export const openInstallPrompt = () => window.dispatchEvent(new Event(INSTALL_OPEN_EVENT));
