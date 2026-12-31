// BILGON: sirf app ki files cache hoti hain (factory ka data nahi), taaki app jaldi khule.
const CACHE = 'bilgon-v27';
const SHELL = ['./', 'index.html', 'main.js', 'core.js', 'home.js', 'inventory.js', 'suppliers.js', 'thekedar.js', 'attendance.js', 'clean.js', 'prod.js', 'production.js', 'trash.js', 'sales.js', 'i18n.js', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'cover.jpg', 'logo-dark.png', 'wordmark-white.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(fetch(req, {cache: 'no-cache'}).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
  } else if (url.hostname === 'www.gstatic.com') {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); return res; })));
  }
});
