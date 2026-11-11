/* Sincerely Yours — service worker: offline shell, files shared into the app,
   background reminder check. */
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate } from "workbox-strategies";
import { db, uid } from "./models/db.js";

// The sign-in helper (/api/google-token) must always reach the network:
// registered before Workbox, this stops every other handler for /api/
// requests, so the browser fetches them directly and nothing is cached.
self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).pathname.startsWith('/api/')) e.stopImmediatePropagation();
});

/* ---- share target ------------------------------------------------------------
   The manifest's share_target posts what another app shares (files, text, a
   link) here as multipart form data. The files go straight into IndexedDB
   and a "sharedDraft" setting points at them; the page picks that up on load
   (main.js saveSharedNote) and saves it as a new note.
   Registered before Workbox so nothing else sees the POST. */
async function receiveShare(request) {
  try {
    const form = await request.formData();
    // Some apps send an empty file entry along with plain text.
    const files = form.getAll('files').filter((f) => typeof f === 'object' && f && 'size' in f && (f.size > 0 || f.name));
    const metas = [];
    for (const f of files) {
      const meta = { id: uid(), name: f.name || 'Shared file', type: f.type || '', size: f.size };
      await db.putFile({ ...meta, blob: f });
      metas.push(meta);
    }
    const field = (k) => (typeof form.get(k) === 'string' ? form.get(k).trim() : '');
    const title = field('title');
    let text = field('text');
    const link = field('url');
    // Many apps put the link in both "text" and "url"; keep it once.
    if (link && !text.includes(link)) text = [text, link].filter(Boolean).join('\n\n');
    // The browser extension says what it sent: a social post, or a page's link.
    let card = null;
    try {
      card = JSON.parse(field('card') || 'null');
    } catch (_) {}
    // A share the page hasn't picked up yet (two in quick succession) is kept
    // and added to; one left over from a page that never finished is not.
    let prev = await db.getSetting('sharedDraft', null);
    if (prev && !(prev.at && Date.now() - prev.at < 60 * 1000)) prev = { files: prev.files || [] };
    await db.setSetting('sharedDraft', {
      at: Date.now(),
      title: title || (prev && prev.title) || '',
      text: [prev && prev.text, text].filter(Boolean).join('\n\n'),
      files: [...((prev && prev.files) || []), ...metas],
      // Only a share of its own: added to another one, it's just files.
      card: prev && (prev.text || (prev.files || []).length) ? null : card,
    });
  } catch (_) {
    /* nothing usable came through; still open the app */
  }
  return Response.redirect('/?shared=1', 303);
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname === '/share-target') {
    e.stopImmediatePropagation();
    e.respondWith(receiveShare(e.request));
  }
});

// A new version waits until the page says it's a quiet moment (controllers/app.js).
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
clientsClaim();
cleanupOutdatedCaches();
// Vite injects the list of built files here at build time.
precacheAndRoute(self.__WB_MANIFEST);
// /privacy is a real static page, not a hash route — serve it before the SPA catch-all below.
registerRoute(
  ({ url }) => url.pathname === '/privacy' || url.pathname === '/privacy.html',
  createHandlerBoundToURL('/privacy.html'),
);
// /api is the Extensions API's reference, a page of its own like /privacy.
registerRoute(
  ({ url, request }) => request.mode === 'navigate' && (url.pathname === '/api' || url.pathname === '/api-docs.html'),
  createHandlerBoundToURL('/api-docs.html'),
);
// Any other navigation (we use hash routes) serves the cached shell when offline.
// Not the server's own addresses: the API, the MCP server and its sign-in.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, /^\/mcp(\/|$)/, /^\/\.well-known\//, /^\/oauth\/(register|token)$/] }));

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

// Pictures inside link cards (Wikipedia's, a README's, an article's) stay on
// their own servers; keep the ones you've opened so the card reads offline.
const cardImages = new CacheFirst({
  cacheName: 'card-images',
  matchOptions: { ignoreVary: true },
  plugins: [
    new CacheableResponsePlugin({ statuses: [0, 200] }),
    new ExpirationPlugin({ maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 180, purgeOnQuotaError: true }),
  ],
});
registerRoute(({ request, url }) => request.destination === 'image' && url.origin !== self.location.origin, cardImages);

// A font card's typeface, from Fontsource (services/link-cards/font.js).
const cardFonts = new CacheFirst({
  cacheName: 'card-fonts',
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxEntries: 300, purgeOnQuotaError: true }),
  ],
});
registerRoute(({ url }) => url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/fontsource/'), cardFonts);

// Same Space's AI code (its worker, and the engine's loader) isn't precached:
// only people who turn Same Space on need it. Kept once it has run, so it
// works offline. The engine's 14 MB (.wasm) and the models are kept by the
// worker itself (services/space/ai-worker.js), not here.
registerRoute(
  ({ url }) => url.origin === self.location.origin && (url.pathname.startsWith('/build/ai-worker-') || (url.pathname.startsWith('/space/ort/') && url.pathname.endsWith('.mjs'))),
  new CacheFirst({
    cacheName: 'sy-space-code',
    plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 6, purgeOnQuotaError: true })],
  }),
);

// The Canvas's brand icons (Simple Icons, 4 MB) aren't precached either, so
// every update stays light; the page fetches them once in a quiet moment
// (controllers/canvas/canvas.js), and they're kept here for offline after.
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/build/brand-icons-'),
  new CacheFirst({
    cacheName: 'sy-canvas-brands',
    plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 3, purgeOnQuotaError: true })],
  }),
);

/* ---- the newest cards, ready before they're needed ------------------------- */

// The page sends what the newest cards show (controllers/offline-cards.js).
// Going through the same strategies keeps these at the fresh end of the cache,
// so it's older pictures that expire first. An opaque response counts for
// several MB against the quota, so cors is tried first.
async function keep(strategy, url, event) {
  try {
    await strategy.handle({ event, request: new Request(url, { mode: 'cors', credentials: 'omit' }) });
  } catch (_) {
    await strategy.handle({ event, request: new Request(url, { mode: 'no-cors' }) }).catch(() => {});
  }
}

async function warmCards({ images = [], fonts = [] }, event) {
  const jobs = [...images.map((url) => [cardImages, url]), ...fonts.map((url) => [cardFonts, url])];
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await keep(job[0], job[1], event);
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'WARM_CARDS') e.waitUntil(warmCards(e.data, e));
});

/* ---- reminders in the background (Chromium, installed PWA) ---------------- */

// Settings come through models/db.js, the same IndexedDB wrapper the page uses, so
// both always open the database at the same version.
const getSetting = (key) => db.getSetting(key).catch(() => undefined);
const setSetting = (key, value) => db.setSetting(key, value).catch(() => {});
function label(hour) {
  if (hour < 5) return 'Early morning'; if (hour < 12) return 'Morning'; if (hour < 18) return 'Afternoon'; if (hour < 21) return 'Evening'; return 'Late Evening';
}

async function checkReminders() {
  const r = await getSetting('reminders');
  if (!r || !r.enabled || !r.times) return;
  const log = (await getSetting('reminderLog')) || {};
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
    await setSetting('reminderLog', log);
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
