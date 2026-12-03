/*
 * In It service worker: web push, and opening with no signal.
 * The page itself always comes from the network first, so a new deploy is always fresh. The saved copy is only
 * used when there is no network. Files with a hash in their name never change, so those come from the phone.
 */
const CACHE = 'in-it-v1';
const KEEP = 160;
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.add('/')).catch(() => {}));
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);

async function trim() {
  const c = await caches.open(CACHE);
  const keys = (await c.keys()).filter((r) => new URL(r.url).pathname !== '/');
  await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map((k) => c.delete(k)));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Every address serves the same page. Only a good copy of the front page is kept.
          if (res.ok && url.pathname === '/') {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put('/', copy)));
          }
          return res;
        })
        .catch(() => caches.match('/').then((hit) => hit || Response.error()))
    );
    return;
  }
  // Hashed files only (the dev server's files have no hash and are never kept).
  if (!/^\/(_expo\/static|assets)\/.*[.-][0-9a-f]{32}\./.test(url.pathname)) return;
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).then(trim));
          }
          return res;
        })
    )
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'In It', body: event.data ? event.data.text() : '' };
  }
  // Lock-screen text stays neutral: the server never sends the word porn or relapse.
  const title = data.title || 'In It';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || undefined,
      // Same kind again (a second message): replace the old one, but still make a sound.
      renotify: !!data.tag,
      data: { url: data.url || '/', id: data.id || null },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url, id } = event.notification.data || {};
  const target = (url || '/') + (id ? (url && url.includes('?') ? '&' : '?') + 'n=' + encodeURIComponent(id) : '');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
