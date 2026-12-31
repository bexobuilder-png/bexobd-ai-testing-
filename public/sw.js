// Service Worker for BexoBD PWA Offline Fallback & Web Push Notifications
const OFFLINE_CACHE_NAME = 'bexobd-offline-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE_NAME)
      .then((cache) => cache.addAll([OFFLINE_URL, '/logo.png']))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('bexobd-offline-') && key !== OFFLINE_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // For document navigations, attempt network first and fall back to offline.html when offline
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        const cachedOffline = await cache.match(OFFLINE_URL);
        if (cachedOffline) {
          return cachedOffline;
        }
        return new Response('Offline', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
    );
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let data = {};
  try {
    data = event.data.json() || {};
  } catch {
    data = { title: 'BexoBD', body: event.data.text() || '' };
  }

  const title = data.title || 'BexoBD';
  const targetUrl = typeof data.url === 'string' && data.url.trim() ? data.url.trim() : '/dashboard';

  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: data.icon || '/favicon-192x192.png',
      badge: data.badge || '/favicon-48x48.png',
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawData = event.notification.data;
  const rawUrl =
    typeof rawData === 'string'
      ? rawData
      : rawData && typeof rawData.url === 'string'
      ? rawData.url
      : '/dashboard';

  let targetUrl = `${self.location.origin}/dashboard`;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch {
    targetUrl = `${self.location.origin}/dashboard`;
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          if (new URL(client.url).origin === self.location.origin) {
            if ('navigate' in client && typeof client.navigate === 'function') {
              return client.navigate(targetUrl).then((navigatedClient) => {
                if (navigatedClient && 'focus' in navigatedClient) {
                  return navigatedClient.focus();
                }
                return client.focus();
              });
            }
            if ('focus' in client) {
              return client.focus();
            }
          }
        } catch {
          // ignore malformed client URL
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
