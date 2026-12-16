import { STUDIO_PATH } from './appChooser';

// Élan Admin (the member app's admin tools and the Live Control Center) is served inside this app
// at /studio, so it opens without Safari's bars. It is also still on its own site for computers.
// The member app's address. Links members open (e.g. the invite link in the approval email) must
// point here even when an admin creates them from Élan Admin — that site is admins-only.
export const MEMBER_URL = (import.meta.env.VITE_MEMBER_SITE_URL || 'https://app.elanfitnessmethod.com').replace(/\/$/, '');
// Every address the member app is served from (same build). Links to any of them stay in this app.
export const MEMBER_ORIGINS = ['https://app.elanfitnessmethod.com', 'https://centerfloorfitness.web.app', 'https://centerfloorfitness.firebaseapp.com', MEMBER_URL];
const ADMIN_ORIGINS = ['https://admin-elanfitness.web.app', 'https://admin-elanfitness.firebaseapp.com'];
const inStudio = (path) => path === STUDIO_PATH || path.startsWith(`${STUDIO_PATH}/`);

/** For a notification link: { path } to open inside this app, or { href } to load (Élan Admin, or another site). */
export function linkTarget(link) {
  try {
    const u = new URL(link || '/home', window.location.origin);
    const path = u.pathname + u.search;
    if (ADMIN_ORIGINS.includes(u.origin)) return { href: `${STUDIO_PATH}${path}` };   // older notifications
    if (u.origin !== window.location.origin && !MEMBER_ORIGINS.includes(u.origin)) return { href: u.href };
    return inStudio(u.pathname) ? { href: path } : { path };                          // /studio is its own page load
  } catch { return { path: '/home' }; }
}

/** Member-app admin paths map one-to-one: /admin/users → /studio/users, /admin/live → /studio/live. */
export function adminUrl(path = '/') {
  const rest = String(path).replace(/^\/admin/, '') || '/';
  return `${window.location.origin}${STUDIO_PATH}${rest.startsWith('/') ? rest : `/${rest}`}`;
}
