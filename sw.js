/* ScholarSplit service worker: instant repeat visits and offline reading.
 *
 * - App files (index.html, tailwind.css, icons.js, manifest, app icons): network-first with a short timeout, falling back
 *   to the cached copy. Edits to the app show up on the next load when online; offline or on a
 *   slow network the cached app loads immediately.
 * - Version-pinned CDN files (pdf.js, its worker/renderer/fonts/cmaps/wasm, pdf-lib) and Google Font
 *   files never change at a given URL: cache-first.
 * - Google Fonts CSS: stale-while-revalidate.
 * PDFs themselves are never cached here: they live in IndexedDB and are opened as blob: URLs.
 */
const CACHE_VERSION = 'v1';
const APP_CACHE = `scholarsplit-app-${CACHE_VERSION}`;
const CDN_CACHE = `scholarsplit-cdn-${CACHE_VERSION}`;
const APP_FILES = [
  './',
  './index.html',
  './tailwind.css',
  './icons.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];
const NETWORK_TIMEOUT_MS = 2500;

const IMMUTABLE_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.gstatic.com']);
const REVALIDATE_HOSTS = new Set(['fonts.googleapis.com']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('scholarsplit-') && k !== APP_CACHE && k !== CDN_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // Only the app files; anything else same-origin (e.g. test files) goes straight to the network
    const isAppFile = request.mode === 'navigate' || APP_FILES.some((f) => new URL(f, self.location).pathname === url.pathname);
    if (isAppFile) event.respondWith(networkFirst(request));
    return;
  }
  if (IMMUTABLE_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(request));
  } else if (REVALIDATE_HOSTS.has(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// The page tells us which pdf.js build it uses; cache it now rather than on the next visit
self.addEventListener('message', (event) => {
  const { type, urls } = event.data || {};
  if (type !== 'precache' || !Array.isArray(urls)) return;
  const allowed = urls.filter((u) => {
    try {
      return IMMUTABLE_HOSTS.has(new URL(u).hostname);
    } catch {
      return false;
    }
  });
  event.waitUntil(
    caches.open(CDN_CACHE).then((cache) =>
      Promise.all(
        allowed.map(async (u) => {
          if (await cache.match(u)) return;
          const response = await fetch(u, { mode: 'cors' }).catch(() => null);
          if (response && response.ok) await cache.put(u, response);
        })
      )
    )
  );
});

function isCacheable(response) {
  // Opaque (no-cors) responses are allowed for fonts/CSS loaded without CORS
  return response && (response.ok || response.type === 'opaque');
}

async function networkFirst(request) {
  const cache = await caches.open(APP_CACHE);
  // Navigations are cached under index.html's URL so any entry URL works offline
  const cacheKey = request.mode === 'navigate' ? new URL('./index.html', self.location).href : request;
  const network = fetch(request).then((response) => {
    if (response.ok) cache.put(cacheKey, response.clone());
    return response;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  try {
    const winner = await Promise.race([network, timeout]);
    if (winner) return winner;
  } catch {
    // Network failed: fall through to cache
  }
  const cached = await cache.match(cacheKey, { ignoreSearch: true });
  if (cached) return cached;
  return network; // nothing cached yet: wait for the network after all
}

async function cacheFirst(request) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (isCacheable(response)) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || network;
}
