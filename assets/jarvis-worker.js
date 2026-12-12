self.addEventListener('push', event => {
  const id = event.data?.json()?.id;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return;
  event.waitUntil(self.registration.showNotification('Yume reminder', {
    body: 'Open Yume to see your reminder and play its voice message.',
    tag: 'jarvis-reminder-' + id,
    requireInteraction: true,
    vibrate: [250, 100, 250],
    data: { id }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL('/', self.location.origin);
  url.searchParams.set('reminder', event.notification.data.id);
  event.waitUntil(self.clients.openWindow(url.href));
});
