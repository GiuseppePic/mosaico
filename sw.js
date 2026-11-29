// Uso offline. I file dell'app si prendono SEMPRE dalla rete quando c'è connessione (così ogni
// aggiornamento arriva subito) e dalla copia salvata solo senza rete. Le librerie esterne
// (riconoscimento volti, video), che non cambiano, si prendono dalla copia salvata.
const VERSIONE = 'mosaico-v9';
const LIBRERIE = 'mosaico-lib-1';
const FILE = ['./', 'index.html', 'video.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSIONE)
  // 'reload': salta la memoria temporanea del browser, altrimenti si salverebbe la versione vecchia
  .then(c => c.addAll(FILE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks =>
  Promise.all(ks.filter(k => k !== VERSIONE && k !== LIBRERIE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== location.origin) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok) { const copia = res.clone(); caches.open(LIBRERIE).then(c => c.put(req, copia)); }
      return res;
    })));
    return;
  }
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copia = res.clone(); caches.open(VERSIONE).then(c => c.put(req, copia)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./'))));
});
