/* Service worker (FE-03). Precache list and version are injected by scripts/postbuild.mjs.
 *
 * DEF-024 / DEF-025 (separate remediation change after Batch 1):
 *  - Only the APP SHELL is ever cached: the precached files of this build (pages, their RSC payloads
 *    `<route>/index.txt`, icons, manifest, offline page) and immutable `/_next/static/` assets.
 *    These are build artifacts with no business data in them.
 *  - Everything else on our origin, including any API call and any request carrying an Authorization
 *    header, goes straight to the network and is NEVER stored. Business data lives in IndexedDB under
 *    the app's own session rules, not here.
 *  - In-app navigation offline: the RSC payload is precached, so screens open even if they were never
 *    visited online. A genuinely unknown page offline shows /offline.html, never a silent Home page.
 */
const VERSION = '__VERSION__';
const PRECACHE = self.__PRECACHE || [];
const CACHE = `afroinv-${VERSION}`;
const OFFLINE_PAGE = '/offline.html';
const PRECACHED = new Set(PRECACHE);

/**
 * Pure routing decision, unit-tested in tests/service-worker.test.ts.
 * @param {{ url: string, method: string, mode?: string, headers?: { get(name: string): string | null } }} req
 * @param {string} origin  this service worker's origin
 * @returns {'static' | 'rsc' | 'page' | 'network'}
 */
function routeFor(req, origin) {
  if (req.method !== 'GET') return 'network';
  const url = new URL(req.url);
  if (url.origin !== origin) return 'network'; // a separate API origin: never touched
  if (req.headers && req.headers.get('Authorization')) return 'network'; // authenticated: never cached
  if (url.pathname.startsWith('/_next/static/')) return 'static';
  if (req.mode === 'navigate') return 'page';
  if (url.pathname.endsWith('/index.txt') && PRECACHED.has(url.pathname)) return 'rsc';
  if (PRECACHED.has(url.pathname)) return 'static'; // icons, manifest, offline page
  return 'network'; // API calls and anything else: straight to the network, never stored
}

/** `/products/edit/index.txt` → `/products/edit/` (Next.js falls back to loading the payload URL as a page). */
function pageForPayload(pathname) {
  return pathname.endsWith('/index.txt') ? pathname.slice(0, -'index.txt'.length) : pathname;
}

self.__swTest = { routeFor, pageForPayload, PRECACHED, OFFLINE_PAGE };

/**
 * Add any precache files that aren't stored yet. Install tolerates individual failures (flaky 3G),
 * so if the connection dropped during install, the missing files are added the next time the app
 * loads a page online, instead of waiting for the next deploy (DEF-024 follow-up).
 */
async function topUpPrecache() {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  const missing = PRECACHE.filter((url) => !have.has(url));
  await Promise.all(missing.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
  return missing.length;
}
let toppingUp = null;
/** Single-flight top-up. Cheap when nothing is missing (one cache listing). */
function topUpOnce() {
  if (!toppingUp) toppingUp = topUpPrecache().catch(() => 0).finally(() => { toppingUp = null; });
  return toppingUp;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Add one by one so a single 404 doesn't abort the install on a flaky 3G connection.
    await topUpPrecache();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Old caches (including anything an older worker stored) are deleted on every new version.
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('afroinv-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function timeout(ms) { return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)); }

/** Cache first; on a miss fetch, and store only a successful shell response. */
async function cacheFirst(req, key) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch {
    return Response.error(); // explicit failure (never "undefined")
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const route = routeFor(req, self.location.origin);
  if (route === 'network') return; // browser default: network, no caching

  const url = new URL(req.url);

  // Immutable build assets and other precached shell files.
  if (route === 'static') {
    event.respondWith(cacheFirst(req, url.pathname.startsWith('/_next/static/') ? req : url.pathname));
    return;
  }

  // RSC payload for in-app navigation (`<route>/index.txt?_rsc=…`). Built with this worker's version,
  // so the precached copy is exactly what the server would send. Query string ignored.
  if (route === 'rsc') {
    event.respondWith(cacheFirst(req, url.pathname));
    return;
  }

  // Pages: network first (3 s budget on 3G), then the precached page, then the offline page.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const page = pageForPayload(url.pathname);
    try {
      const res = await Promise.race([fetch(req), timeout(3000)]);
      if (res.ok && PRECACHED.has(page) && page === url.pathname) cache.put(page, res.clone());
      // Online: fill any gaps (an interrupted install, evicted entries). Runs on every online page load,
      // single-flight; does nothing when the precache is complete.
      event.waitUntil(topUpOnce());
      return res;
    } catch {
      return (await cache.match(page, { ignoreSearch: true })) || (await cache.match(OFFLINE_PAGE)) || Response.error();
    }
  })());
});

// Background Sync: wake an open client to flush the outbox (the sync engine lives in the page).
self.addEventListener('sync', (event) => {
  if (event.tag !== 'afroinv-outbox') return;
  event.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then((cs) => cs.forEach((c) => c.postMessage({ type: 'sync' }))));
});

// Web push (FE-15 / BE-18). Payload: { title, body, url }
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Stock', {
    body: data.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: data.url || '/' }, tag: data.tag,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.openWindow(url));
});
