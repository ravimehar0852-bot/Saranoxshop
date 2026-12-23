// Saranox offline support. Change the number if you change the CDN links below.
const CACHE = 'saranox-v1';
const LOCAL = ['./', 'index.html', 'style.css', 'app.js', 'firebase.js', 'firebase-config.js', 'manifest.webmanifest', 'icon.png'];
const FB = 'https://www.gstatic.com/firebasejs/13.5.1/';
const LIBS = [FB + 'firebase-app.js', FB + 'firebase-auth.js', FB + 'firebase-firestore.js',
  'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'];
const STATIC_HOSTS = ['www.gstatic.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll([...LOCAL, ...LIBS])).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

const keep = async (req, res) => {
  if (res.ok || res.type === 'opaque') await (await caches.open(CACHE)).put(req, res.clone());
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    // our own files: newest from the internet, saved copy when offline or very slow
    e.respondWith((async () => {
      const saved = await caches.match(req, { ignoreSearch: true });
      const net = fetch(req, { cache: 'no-cache' }).then(r => keep(req, r));
      if (!saved) return net;
      const slow = new Promise(done => setTimeout(() => done(saved), 4000));
      return Promise.race([net.then(r => r.ok ? r : saved), slow]).catch(() => saved);
    })());
  } else if (STATIC_HOSTS.includes(url.hostname)) {
    // libraries and fonts never change: saved copy first
    e.respondWith(caches.match(req).then(saved => saved || fetch(req).then(r => keep(req, r))));
  }
  // Firebase data requests are left alone; Firestore has its own offline storage
});
