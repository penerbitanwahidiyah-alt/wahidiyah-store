const CACHE_NAME = 'wahidiyah-shell-v2';

const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
      Promise.all([
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)),
        self.skipWaiting(),
      ]),
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      Promise.all([
        caches.keys().then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith('wahidiyah-shell-') && key !== CACHE_NAME)
              .map((key) => caches.delete(key)),
          ),
        ),
        self.clients.claim(),
      ]),
    );
  });

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Navigasi halaman: jaringan dahulu, cache sebagai fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) =>
              cache.put('/', copy),
            );
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        }),
    );
    return;
  }

  // Hanya cache aset statis hasil build dan ikon.
  const isStaticAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/icon-192.png' ||
    url.pathname === '/icon-512.png' ||
    url.pathname === '/apple-touch-icon.png';
    
  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(request).then(async (cached) => {
      const networkRequest = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) =>
              cache.put(request, copy),
            );
          }
          return response;
        });

      return cached || networkRequest;
    }),
  );
});

// Background Sync hanya memberi sinyal kepada aplikasi.
// Pemrosesan transaksi tetap dilakukan oleh syncEngine di aplikasi.
self.addEventListener('sync', (event) => {
  if (event.tag === 'wahidiyah-pos-sync') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then((clients) => {
          clients.forEach((client) => {
            client.postMessage({ type: 'BACKGROUND_SYNC_TRIGGER' });
          });
        }),
    );
  }
});
