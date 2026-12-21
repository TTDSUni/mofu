const VERSION = 'v2.1.0';
const STATIC_CACHE = `mofu-static-${VERSION}`;
const API_CACHE = `mofu-api-${VERSION}`;

const APP_SHELL = [
  '/',
  '/styles.css?v=2.1.0',
  '/theme-init.js?v=2.1.0',
  '/app.js?v=2.1.0',
  '/favicon.svg',
  '/icon-192.png',
  '/manifest.webmanifest?v=2.1.0'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k !== STATIC_CACHE && k !== API_CACHE)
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

  // API：網路優先，成功時更新離線快取；離線或網路失敗時回退上次成功資料
  if (url.pathname.startsWith('/api/')) {
    const cacheKey = normalizedApiKey(url);
    event.respondWith(
      fetch(req)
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
          return new Response('離線且尚無本機快取資料', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        })
    );
    return;
  }

  // 頁面導覽：網路優先，離線時回退快取的首頁殼層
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

  // 靜態檔案：快取優先，無快取時向網路抓取並寫入快取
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
});
