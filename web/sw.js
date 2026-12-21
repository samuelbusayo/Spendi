// Spendi service worker. scripts/build-web.mjs fills in the version and file list.
// - Precaches the app shell so Spendi opens offline.
// - Pages: network first (fresh releases), cached copy when offline.
// - Other same-origin files: cache first; hashed bundles never change.
// - Adds cross-origin isolation headers, which the browser ledger (SQLite + SharedArrayBuffer)
//   needs, for hosts that cannot set them. The ledger itself is never sent or cached here.
const VERSION = '__SPENDI_VERSION__';
const PRECACHE = __SPENDI_PRECACHE__;
const CACHE = 'spendi-' + VERSION;
const SHELL = '/index.html';
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('spendi-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isolate(response) {
  if (!response || response.type === 'opaque' || response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  // A new Response also drops the redirected flag, which Safari refuses for navigations.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await Promise.race([fetch(request), timeout(NAV_TIMEOUT_MS)]);
    if (response.ok) await cache.put(SHELL, response.clone());
    return isolate(response);
  } catch {
    return isolate(await cache.match(SHELL) || await cache.match('/') || Response.error());
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return isolate(cached);
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
  return isolate(response);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Cross-origin calls, such as the optional Insights API, go straight to the network.
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;
  event.respondWith(request.mode === 'navigate' ? page(request) : asset(request));
});
