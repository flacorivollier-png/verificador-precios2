// Permite usar la app sin internet. Cambiar VERSION al modificar la app.
const VERSION = 'horas-extras-v5';
const ARCHIVOS = ['./', './index.html', './datos.js', './manifest.webmanifest', './logo.png', './fonts/montserrat-latin-400-normal.woff2', './fonts/montserrat-latin-600-normal.woff2', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('horas-extras-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Primero la red, para tener la última versión; sin conexión, la copia guardada.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url), propio = u.origin === location.origin;
  if (!propio && !['fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname)) return;
  e.respondWith(fetch(e.request, propio ? { cache: 'no-cache' } : undefined).then(r => {
    if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(VERSION).then(ca => ca.put(e.request, c)); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
