/* Élan push handler — loaded into the app's service worker (sw.js) via Workbox importScripts.
 * The notifications Worker sends data-only FCM messages; this always shows a notification
 * (iOS requires one for every push) and opens the right page when it's tapped. */
/* eslint-disable no-restricted-globals */

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) { payload = { data: { body: event.data && event.data.text() } }; }
  const d = payload.data || payload;
  const n = payload.notification || {};
  const title = d.title || n.title || 'Élan';
  const options = {
    body: d.body || n.body || '',
    icon: d.icon || '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: d.tag || undefined,                 // a newer push of the same kind replaces the older one…
    renotify: false,                         // …quietly, so a busy chat doesn't buzz for every line
    data: { link: d.link || (payload.fcmOptions && payload.fcmOptions.link) || '/', itemId: d.itemId || '', category: d.category || '' },
  };
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    // Let open app windows refresh their badge right away.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach(w => w.postMessage({ type: 'elan-push', title, body: options.body, link: options.data.link, category: options.data.category }));
  })());
});

// All addresses of the member app. A link to any of them opens in the address this app was
// installed from — otherwise iOS would open Safari instead of the Home Screen app.
var MEMBER_ORIGINS = ['https://app.elanfitnessmethod.com', 'https://centerfloorfitness.web.app', 'https://centerfloorfitness.firebaseapp.com'];
// Links to the separate Élan Admin site open its copy inside this app, at /studio.
var ADMIN_ORIGINS = ['https://admin-elanfitness.web.app', 'https://admin-elanfitness.firebaseapp.com'];

// The app reads this if the phone opens it at its start page instead of the link (src/lib/appChooser.js).
async function rememberLink(path) {
  try {
    const cache = await caches.open('elan-nav');
    await cache.put('/__pending-link', new Response(JSON.stringify({ link: path, at: Date.now() })));
  } catch (e) { /* the link below still works */ }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  let target = new URL(link, self.location.origin);
  if (MEMBER_ORIGINS.indexOf(target.origin) !== -1) target = new URL(target.pathname + target.search, self.location.origin);
  if (ADMIN_ORIGINS.indexOf(target.origin) !== -1) target = new URL('/studio' + target.pathname + target.search, self.location.origin);
  const own = target.origin === self.location.origin;
  if (own) target.searchParams.set('from', 'push');        // skip "Member App or Admin?"
  event.waitUntil((async () => {
    if (own) await rememberLink(target.pathname + target.search);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Same app already open → focus it and go to the page; otherwise open a new window.
    const same = wins.find(w => new URL(w.url).origin === target.origin);
    if (same) {
      await same.focus();
      if ('navigate' in same) { try { await same.navigate(target.href); return; } catch (e) { /* fall through */ } }
      same.postMessage({ type: 'elan-open', link: target.pathname + target.search });
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
