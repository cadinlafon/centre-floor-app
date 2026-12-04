// Élan Admin lives on its own site (admin-elanfitness.web.app): the member app's admin
// tools and the Live Control Center together. Admin buttons in the member app go there.
// The member app's address. Links members open (e.g. the invite link in the approval email) must
// point here even when an admin creates them from Élan Admin — that site is admins-only.
export const MEMBER_URL = (import.meta.env.VITE_MEMBER_SITE_URL || 'https://app.elanfitnessmethod.com').replace(/\/$/, '');
// Every address the member app is served from (same build). Links to any of them stay in this app.
export const MEMBER_ORIGINS = ['https://app.elanfitnessmethod.com', 'https://centerfloorfitness.web.app', 'https://centerfloorfitness.firebaseapp.com', MEMBER_URL];
/** For a notification link: { path } to open inside this app, or { href } for another site (e.g. Élan Admin). */
export function linkTarget(link) {
  try {
    const u = new URL(link || '/home', window.location.origin);
    return u.origin === window.location.origin || MEMBER_ORIGINS.includes(u.origin) ? { path: u.pathname + u.search } : { href: u.href };
  } catch { return { path: '/home' }; }
}
export const ADMIN_URL = (import.meta.env.VITE_ADMIN_URL || 'https://admin-elanfitness.web.app').replace(/\/$/, '');

/** Member-app admin paths map one-to-one: /admin/users → <admin>/users, /admin/live → <admin>/live. */
export function adminUrl(path = '/') {
  const rest = String(path).replace(/^\/admin/, '') || '/';
  return `${ADMIN_URL}${rest.startsWith('/') ? rest : `/${rest}`}`;
}
