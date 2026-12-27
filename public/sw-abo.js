// Essai seulement : sert sous /abo/ les fichiers choisis dans charge.html, gardés sur cet appareil.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin === location.origin && u.pathname.startsWith('/abo/')) e.respondWith(caches.open('abo').then((c) => c.match(u.pathname === '/abo/' ? '/abo/index.html' : u.pathname)).then((r) => r ?? new Response('absent', { status: 404 })));
});
