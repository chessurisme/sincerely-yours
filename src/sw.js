/* Sincerely Yours — service worker: offline shell + background reminder check. */
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';

// The sign-in helper (/api/google-token) must always reach the network:
// registered before Workbox, this stops every other handler for /api/
// requests, so the browser fetches them directly and nothing is cached.
self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).pathname.startsWith('/api/')) e.stopImmediatePropagation();
});

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
// Vite injects the list of built files here at build time.
precacheAndRoute(self.__WB_MANIFEST);
// /privacy is a real static page, not a hash route — serve it before the SPA catch-all below.
registerRoute(
  ({ url }) => url.pathname === '/privacy' || url.pathname === '/privacy.html',
  createHandlerBoundToURL('/privacy.html'),
);
// Any other navigation (we use hash routes) serves the cached shell when offline.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

/* ---- runtime caching for third-party assets -------------------------------- */

// Font CSS changes rarely but we still want fresh @font-face rules when online.
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({ cacheName: 'google-fonts-stylesheets' }),
);
// Font files are immutable per URL, so cache them for a long time.
registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  }),
);

/* ---- reminders in the background (Chromium, installed PWA) ---------------- */

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('sincerely-yours', 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function getSetting(db, key) {
  return new Promise((resolve) => {
    try {
      const t = db.transaction('settings', 'readonly').objectStore('settings').get(key);
      t.onsuccess = () => resolve(t.result ? t.result.value : undefined);
      t.onerror = () => resolve(undefined);
    } catch (_) { resolve(undefined); }
  });
}
function setSetting(db, key, value) {
  return new Promise((resolve) => {
    try { const t = db.transaction('settings', 'readwrite'); t.objectStore('settings').put({ key, value }); t.oncomplete = () => resolve(); t.onerror = () => resolve(); }
    catch (_) { resolve(); }
  });
}
function label(hour) {
  if (hour < 5) return 'Early morning'; if (hour < 12) return 'Morning'; if (hour < 18) return 'Afternoon'; if (hour < 21) return 'Evening'; return 'Late Evening';
}

async function checkReminders() {
  const db = await openDB();
  const r = await getSetting(db, 'reminders');
  if (!r || !r.enabled || !r.times) return;
  const log = (await getSetting(db, 'reminderLog')) || {};
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const mins = now.getHours() * 60 + now.getMinutes();
  let changed = false;
  for (const t of r.times) {
    const at = t.hour * 60 + t.minute;
    // Periodic sync wakes us every ~15 min at best, so accept a 20-minute window.
    if (mins >= at && mins - at <= 20 && !log[`${t.id}:${day}`]) {
      await self.registration.showNotification('Sincerely Yours', {
        body: `${label(t.hour)} check-in. A few honest lines are enough.`,
        icon: '/assets/app-icons/icon-192.png', badge: '/assets/app-icons/icon-192.png', tag: 'sy-' + t.id,
      });
      log[`${t.id}:${day}`] = Date.now();
      changed = true;
    }
  }
  if (changed) {
    Object.keys(log).forEach((k) => { if (!k.endsWith(day)) delete log[k]; });
    await setSetting(db, 'reminderLog', log);
  }
}

self.addEventListener('periodicsync', (e) => { if (e.tag === 'sy-reminders') e.waitUntil(checkReminders()); });

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'focus' in c);
    return open ? open.focus() : self.clients.openWindow('/');
  }));
});
