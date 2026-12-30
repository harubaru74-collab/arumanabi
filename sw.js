// オフライン用。アプリ本体は「まずネット、だめならキャッシュ」、フォントは「まずキャッシュ」。
// カードの中身は端末のIndexedDBに入っているので、ここでは扱わない。
const SHELL = 'shell-v1';
const FONTS = 'fonts-v1';
const FILES = ['./', 'css/app.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  'js/app.js', 'js/parse.js', 'js/tone.js', 'js/paginate.js', 'js/store.js', 'js/source.js', 'js/headlines.js', 'js/scenes.js', 'js/lucky.js',
  'data/english.json', 'data/sharoshi.json', 'data/fitness.json', 'data/ai.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== FONTS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const saved = () => cache.match(req, { ignoreSearch: true });
  // no-cache：GitHub Pagesの「10分は古いままでいい」を無視して、変わっていないかを毎回確かめる
  const net = fetch(req, { cache: 'no-cache' }).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; });
  // 電波が弱いときに待たせすぎない
  const slow = new Promise((ok) => setTimeout(ok, 3000)).then(saved);
  try {
    return (await Promise.race([net, slow])) || (await net);
  } catch {
    return (await saved()) || (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
  }
}
async function cacheFirst(req) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') cache.put(req, r.clone());
  return r;
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin === location.origin) e.respondWith(networkFirst(e.request));
  else if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith(cacheFirst(e.request));
});
