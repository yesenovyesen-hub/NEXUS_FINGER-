/* NEXUS 2.0 Service Worker — Real-time Web Push Notifications (Lock Screen & Notification Shade) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'NEXUS',
    body: 'Новое сообщение',
    conversationId: '',
    tag: 'nexus-message',
    timestamp: Date.now(),
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : 'NEXUS',
          body: typeof parsed.body === 'string' && parsed.body ? parsed.body : 'Новое сообщение',
          conversationId: typeof parsed.conversationId === 'string' ? parsed.conversationId : '',
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : 'nexus-message',
          timestamp: typeof parsed.timestamp === 'number' ? parsed.timestamp : Date.now(),
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // Skip duplicate OS notification only if the app tab is actively focused right now (always show explicit test push)
      const hasFocusedClient = windowClients.some(
        (client) => client.focused && client.visibilityState === 'visible'
      );
      if (hasFocusedClient && payload.tag !== 'nexus-test') return undefined;

      const targetUrl = payload.conversationId
        ? `/?conv=${encodeURIComponent(payload.conversationId)}`
        : '/';

      return self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/nexus-icon-192.png',
        badge: '/nexus-badge-96.png',
        tag: payload.tag,
        renotify: true,
        timestamp: payload.timestamp,
        vibrate: [120, 60, 120],
        data: {
          conversationId: payload.conversationId,
          url: targetUrl,
        },
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : '';
  const targetUrl = typeof data.url === 'string' && data.url ? data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'NEXUS_OPEN_CONV', conversationId });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
