/* Service worker de Rutas del Sur: permite jugar sin internet una vez cargado.
 * Red primero (siempre la última versión si hay conexión), copia guardada si no. */
const CACHE = 'rutas-del-sur-v7';
const ARCHIVOS = ['./', './index.html', './css/style.css', './lib/three.module.min.js', './manifest.webmanifest', './icon-180.png', './icon-512.png',
  './js/main.js', './js/data.js', './js/geo.js', './js/network.js', './js/world.js', './js/truck.js', './js/traffic.js', './js/game.js', './js/ui.js', './js/foliage.js', './lib/Sky.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('rutas-del-sur-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return res; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
