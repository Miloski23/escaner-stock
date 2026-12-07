/**
 * Service worker mínimo.
 * Solo sirve para que el celular ofrezca instalar la app y para que
 * la pantalla cargue aunque la señal esté mala.
 *
 * OJO: no guarda datos de inventario sin conexión. Los movimientos
 * siempre viajan a la hoja en el momento. El trabajo sin señal es
 * parte de la fase de endurecer, no de este piloto.
 */
/* Al subir este número, el navegador bota la copia guardada y
   trae la app de nuevo. Súbelo cada vez que un cambio tenga que
   llegar sí o sí a celulares que ya la tienen instalada. */
const CACHE = 'stock-app-v2';
const BASE = [
  './',
  './index.html',
  './manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(BASE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ns) => Promise.all(ns.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Nunca cachear las llamadas a la hoja: el stock tiene que ser el de ahora
  if (url.hostname.indexOf('script.google') !== -1 || url.hostname.indexOf('googleusercontent') !== -1) {
    return;
  }
  if (e.request.method !== 'GET') return;

  // La app primero desde la red; si no hay señal, lo guardado
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r && r.ok && url.origin === self.location.origin) {
          const copia = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
        }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
