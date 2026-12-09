/* Fairway 2026 Service Worker — Anti-Stale Strategy
 * HTML/JSON/JS/CSS: Network-first (cache: 'no-store'), offline cache fallback only.
 * Images & Fonts: Cache-first under build-stamped cache key; old caches purged on activate.
 */
const BUILD = '20261209-0942';
const CACHE_NAME = 'fairway-' + BUILD;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('fairway-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isCacheFirstAsset(url) {
  const path = url.pathname.toLowerCase();
  if (/\.(?:webp|png|jpe?g|gif|svg|ico|woff2?|ttf|otf)$/.test(path)) {
    return url.origin === self.location.origin ||
      url.hostname === 'cdn.jsdelivr.net' ||
      url.hostname === 'fonts.gstatic.com';
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (isCacheFirstAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          });
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // HTML, JSON, JS, CSS, XML: always network-first with cache bypass so updates appear immediately
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
