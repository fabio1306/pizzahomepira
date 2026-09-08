const CACHE_NAME = 'pizza-home-colab-v1';
const ASSETS = [
  '/colaborador',
  '/img/logo.png',
  'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://unpkg.com/lucide@0.469.0'
];

// Instalação do Service Worker
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      console.log('[Service Worker] Caching static assets');
      return cache.addAll(ASSETS).catch(err => {
        console.error('[Service Worker] Cache addAll failed:', err);
      });
    })
  );
  self.skipWaiting();
});

// Ativação do Service Worker
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME) {
            console.log('[Service Worker] Removing old cache:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Interceptação de Fetch (Cache Offline Agressivo / Stale-While-Revalidate para API)
self.addEventListener('fetch', event => {
  const req = event.request;
  
  if (req.method !== 'GET') return;

  // Stale-While-Revalidate Strategy for API requests (GET only)
  if (req.url.includes('/api/')) {
      event.respondWith(
          caches.match(req).then(cachedResponse => {
              const fetchPromise = fetch(req).then(networkResponse => {
                  if (networkResponse && networkResponse.status === 200) {
                      caches.open(CACHE_NAME).then(cache => {
                          cache.put(req, networkResponse.clone());
                      });
                  }
                  return networkResponse;
              }).catch(err => {
                  console.warn('[Service Worker] API Fetch failed (offline):', err);
              });
              
              // Return cached response immediately if available, while fetching in background
              return cachedResponse || fetchPromise;
          })
      );
      return;
  }

  // Network-First with Cache fallback for static assets
  event.respondWith(
    fetch(req)
      .then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(req, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(req).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (req.mode === 'navigate') {
            return caches.match('/colaborador');
          }
        });
      })
  );
});
