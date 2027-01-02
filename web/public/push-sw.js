/* CGL-Buddy closed-app Web Push handler (imported by Workbox SW). */
self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_e) {
    data = { title: 'CGL-Buddy', body: event.data ? event.data.text() : 'Time to practice!' };
  }

  var title = data.title || 'CGL-Buddy';
  var options = {
    body: data.body || 'Open CGL-Buddy to continue your 25–26 PYQ roadmap.',
    icon: data.icon || './icon-192.png',
    badge: data.badge || './icon-192.png',
    tag: data.tag || 'cgl-buddy-push',
    renotify: data.renotify !== false,
    data: {
      url: data.url || './',
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
        for (var i = 0; i < clientList.length; i++) {
          try {
            clientList[i].postMessage({
              type: 'cgl_push_received',
              title: title,
              body: options.body,
              tag: options.tag,
              url: options.data.url,
            });
          } catch (_e) {
            // ignore closed window
          }
        }
      }),
    ])
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var targetUrl = (event.notification.data && event.notification.data.url) || './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ('focus' in client) {
          if (targetUrl && targetUrl !== './' && 'navigate' in client) {
            try {
              client.navigate(targetUrl);
            } catch (_e) {
              // ignore navigation restrictions
            }
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
