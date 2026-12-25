const VERSION = 'v2.5.0';
const STATIC_CACHE = `mofu-static-${VERSION}`;
const API_CACHE = `mofu-api-${VERSION}`;

const APP_SHELL = [
  '/',
  '/styles.css?v=2.5.0',
  '/theme-init.js?v=2.5.0',
  '/qr.js?v=2.5.0',
  '/card-generator.js?v=2.5.0',
  '/app.js?v=2.5.0',
  '/widget.css?v=2.5.0',
  '/widget.js?v=2.5.0',
  '/mofu-widget.js?v=2.5.0',
  '/favicon.svg?v=2.5.0',
  '/icon-192.png?v=2.5.0',
  '/manifest.webmanifest?v=2.5.0'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(cache => cache.addAll(APP_SHELL))
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k.startsWith('mofu-') && k !== STATIC_CACHE && k !== API_CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function normalizedApiKey(url) {
  const clean = new URL(url.toString());
  clean.searchParams.delete('fresh');
  return clean.toString();
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. /api/*：嚴格 network-first，先抓最新資料；失敗才回退上次快取並標記離線
  if (url.pathname.startsWith('/api/')) {
    const cacheKey = normalizedApiKey(url);
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          if (res.status === 200) {
            const copy = res.clone();
            caches.open(API_CACHE).then(cache => cache.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(cacheKey);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set('X-MOFU-Offline-Cache', '1');
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers
            });
          }
          return new Response('離線且尚無上次快取資料', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        })
    );
    return;
  }

  // 2. HTML 導覽：嚴格 network-first，離線才回退快取的首頁殼層
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.status === 200 && url.pathname === '/') {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then(cache => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // 3. 版本化靜態檔案（?v=）：cache-first；未帶版本號檔案維持網路優先
  if (url.searchParams.has('v')) {
    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res.status === 200) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }
});
