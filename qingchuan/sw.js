const VERSION = 'v1.1';
const CACHE = 'qingchuan-' + VERSION;
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/favicon.svg'
];
/* 两个第三方库从 jsDelivr 以 ESM 方式加载；安装时连同其依赖一起预缓存，之后离线也能打开 */
const CDN_MODULES = [
  'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm',
  'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/+esm'
];

async function precacheModule(cache, url, seen) {
  if (seen.has(url)) return;
  seen.add(url);
  let response;
  try {
    response = await fetch(url, { mode: 'cors' });
  } catch {
    return;
  }
  if (!response.ok) return;
  await cache.put(url, response.clone());
  const type = response.headers.get('content-type') || '';
  if (!/javascript/i.test(type)) return;
  const source = await response.text();
  const regex = /(?:from\s*|import\s*\()\s*["']([^"']+)["']/g;
  let match;
  while ((match = regex.exec(source))) {
    let target;
    try {
      target = new URL(match[1], url);
    } catch {
      continue;
    }
    if (target.origin === 'https://cdn.jsdelivr.net' && target.pathname.startsWith('/npm/')) {
      await precacheModule(cache, target.href, seen);
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(ASSETS);
      await Promise.allSettled(CDN_MODULES.map((url) => precacheModule(cache, url, new Set())));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/npm/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => cached || fetch(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
