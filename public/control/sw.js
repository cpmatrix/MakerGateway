const CACHE_NAME = 'makergateway-control-static-v1';
const PUBLIC_ASSETS = [
  '/control/style.css',
  '/control/app.js',
  '/control/pwa.js',
  '/control/manifest.webmanifest',
  '/control/icons/icon-180.png',
  '/control/icons/icon-192.png',
  '/control/icons/icon-512.png',
  '/control/offline.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PUBLIC_ASSETS.map((url) => new Request(url, { credentials: 'omit', cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('makergateway-control-static-') && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return;

  if (PUBLIC_ASSETS.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      let response;
      try {
        response = await fetch(request, { cache: 'no-cache' });
      } catch (error) {
        const cached = await cache.match(url.pathname);
        if (cached) return cached;
        throw error;
      }
      if (response.ok && !response.redirected) {
        try {
          await cache.put(url.pathname, response.clone());
        } catch (_) {
          console.warn('MakerGateway: aggiornamento cache statica non riuscito.');
        }
      }
      return response;
    })());
  } else if (request.mode === 'navigate' && ['/control', '/control/'].includes(url.pathname)) {
    event.respondWith((async () => {
      try {
        return await fetch(request, { cache: 'no-store' });
      } catch (_) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/control/offline.html')) || Response.error();
      }
    })());
  }
});
