// Cache per l'uso offline; aumentare VERSIONE a ogni modifica dei file dell'app.
const VERSIONE = 'mosaico-v8';
const LIBRERIE = 'mosaico-lib-1';   // riconoscimento volti e lettura/scrittura video, scaricati al primo uso
const FILE = ['./', 'index.html', 'video.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks =>
  Promise.all(ks.filter(k => k !== VERSIONE && k !== LIBRERIE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const esterno = new URL(e.request.url).origin !== location.origin;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (esterno && res.ok) { const copia = res.clone(); caches.open(LIBRERIE).then(c => c.put(e.request, copia)); }
    return res;
  })));
});
