/* Claquet service worker.
 * Estratégia pensada para o app se atualizar sozinho a cada deploy:
 * - Navegações (HTML): sempre rede primeiro, nunca guardadas em cache (dependem de login).
 * - /_next/static: arquivos com hash no nome, seguros para cache permanente.
 * - Ícones e avatares: cache com revalidação em segundo plano.
 * - API, Clerk, socket.io e qualquer origem externa: nunca interceptados.
 */
const CACHE_VERSION = 'cinematch-v1';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const OFFLINE_URL = '/offline.html';
const MAX_ASSET_CACHE_ENTRIES = 120;

async function trimAssetCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_ASSET_CACHE_ENTRIES) {
      const excess = keys.length - MAX_ASSET_CACHE_ENTRIES;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch {
    // ignore
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, '/icons/icon-192.png']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(CACHE_VERSION))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io') ||
    url.pathname.startsWith('/.well-known/') ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(OFFLINE_URL)) || Response.error();
      }),
    );
    return;
  }

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).then(() => trimAssetCache(cache)).catch(() => {});
        }
        return response;
      }),
    );
    return;
  }

  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/avatars/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              cache.put(request, response.clone()).then(() => trimAssetCache(cache)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
  }
});
