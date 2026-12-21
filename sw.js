const CACHE_NAME = 'pizza-home-colab-v2';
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

  // APIs: só a agenda do colaborador usa cache (para funcionar offline), e sempre tentando a rede primeiro.
  // As demais APIs (sistema de gestão) nunca passam pelo cache: dados sempre atuais e protegidos por login.
  if (req.url.includes('/api/')) {
      if (!req.url.includes('/api/public/agenda/')) return;
      event.respondWith(
          fetch(req).then(networkResponse => {
              if (networkResponse && networkResponse.status === 200) {
                  const copy = networkResponse.clone();
                  caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
              }
              return networkResponse;
          }).catch(() => caches.match(req))
      );
      return;
  }

  // Páginas e arquivos fora do app do colaborador não passam pelo service worker
  const url = new URL(req.url);
  if (url.origin === self.location.origin && req.mode === 'navigate' && !url.pathname.startsWith('/colaborador')) return;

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
