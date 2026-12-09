/* Firebase Cloud Messaging service worker — shows order and offer alerts while the site is closed.
   The page registers it with its public web config in ?c=… (no secrets: these values are in every page). */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

let cfg = {};
try {
  cfg = JSON.parse(new URL(self.location.href).searchParams.get('c') || '{}');
} catch (e) {}
if (cfg.apiKey && cfg.messagingSenderId) {
  firebase.initializeApp(cfg);
  firebase.messaging();
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.FCM_MSG && event.notification.data.FCM_MSG.data && event.notification.data.FCM_MSG.data.link) || '/';
  const scope = self.registration.scope.replace(/\/$/, '');
  const url = link.startsWith('http') ? link : scope + link;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(scope) && 'focus' in c) return c.navigate(url).then((w) => w && w.focus());
      return clients.openWindow(url);
    }),
  );
});
