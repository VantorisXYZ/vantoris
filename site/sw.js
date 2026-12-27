/* Vantoris watchlist alerts (service worker). Shows push notifications only. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Vantoris watchlist', {
    body: d.body || 'A watched wallet changed.', icon: '/push-icon.png', badge: '/push-icon.png',
    tag: d.tag || 'vantoris', renotify: true, data: { url: d.url || '/scanner.html#watch' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  let url = '/scanner.html#watch';
  try { const u = new URL(e.notification.data.url, self.location.origin); if (u.origin === self.location.origin) url = u.href; } catch (_) {}
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url === url && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
