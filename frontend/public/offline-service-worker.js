const CACHE_NAME = 'cafe-pos-app-shell-v1';
const API_PREFIX = '/api/';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch('/');
    if (!response.ok) throw new Error('Could not cache the application shell');
    const html = await response.text();
    const cache = await caches.open(CACHE_NAME);
    await cache.put('/', new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    }));

    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)]
      .map(match => new URL(match[1], self.location.origin).href);
    await Promise.all(assets.map(async asset => {
      const assetResponse = await fetch(asset);
      if (assetResponse.ok) await cache.put(asset, assetResponse);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('cafe-pos-app-shell-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith(API_PREFIX)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put('/', response.clone());
        }
        return response;
      } catch {
        const cachedShell = await caches.match('/');
        if (cachedShell) return cachedShell;
        throw new Error('Application shell is not available offline');
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
