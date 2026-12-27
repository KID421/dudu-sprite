/* 有網路時拿最新版，沒網路或 3 秒沒回應就用上次存下的版本 */
const CACHE = 'dudu-sprite';
const FILES = ['./', 'css/style.css', 'js/xlsx.js', 'js/data.js', 'js/config.js', 'js/sync.js', 'js/chart.js', 'js/ui.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/m-plus-rounded-1c-latin-500-normal.woff2', 'fonts/m-plus-rounded-1c-latin-800-normal.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  const fresh = fetch(request.url, { cache: 'no-cache' }).then(async res => {
    if (res.ok) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise(done => setTimeout(done, 3000)).then(() => caches.match(key));
  e.respondWith(Promise.race([fresh, slow.then(hit => hit || fresh)])
    .catch(async () => (await caches.match(key)) || Response.error()));
});
