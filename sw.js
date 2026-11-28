// Guarda los archivos de la app para que funcione sin Internet.
// Si modificás cualquier archivo, subí el número de versión.
const VERSION = 'mifinanzasnico-v2';
const ARCHIVOS = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((claves) => Promise.all(claves.filter((k) => (k.startsWith('mi-dinero-') || k.startsWith('mifinanzasnico-')) && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    if (guardado) return guardado;
    if (e.request.mode === 'navigate') {
      try { return await fetch(e.request); } catch (err) { return cache.match('index.html'); }
    }
    return fetch(e.request);
  }));
});
