// オフライン起動：アプリ本体を端末に置き、電波がなくても開けるようにする。原稿はここでは扱わない（IndexedDB）。
// 一覧とハッシュは npm run sw で書き込む。届いたファイルが一覧と違えば新しい版を採用せず、今の版で動き続ける
/* LIST */
const FILES = {
  "index.html": "f21b116d54fce9e7dfff4c431f94f4e8cbb6cd468dc7a0c074952fdfdb976635",
  "manifest.webmanifest": "d330e33fe57d4a205c1ffc26a5d3fcf5f0c7aea335f2753791bb93f988d99d60",
  "css/aws.css": "99d49b01d49119b741f1354f154ba8ae41255a817c7449c8150d4bc53e0ed5bd",
  "css/nixie.css": "b5fb610b7651ecf5ddab205474e4bfc08164393da5103e3d2f11db2dfb19db56",
  "css/style.css": "89781b068b3a7d5f51990d109912b19d7329ff5c52ba99833be1526d990215b6",
  "js/app.js": "bc3f98fc88edb974f584ed158f15bd5ca0988ab7b8d566efd321b57bb8768aa1",
  "js/backup.js": "a2e72888f241c436d78bd989a4b8eba67b282753721a2b1361436ee1232a91f8",
  "js/config.js": "da6f4267dc95f6057109b41e53f9c61434bedf30d0e19e98ae125808126726a3",
  "js/flow.js": "884e2f8b83b6749f373dfc6bf663dbbc2e7930703a0e6dddf9d3c67a163d3070",
  "js/merge.js": "e105250924d53cf69852527847cf22a6d73c03e863fd808f2b0a24858b019ba6",
  "js/nixie.js": "491432a2db5a1ee0fee0d851026ad4b2229fc37de9d649dc892d923e775299db",
  "js/schema.js": "27b9d7af2d0b7a03423adeb518b0cc4ba335581a720467b625ab586c40ca9933",
  "js/shelf.js": "9f7113147a9b459290cfe3eb9b6c1b1eaf3626e7b32961d7abb296f6d1e0812e",
  "js/store.js": "99863eccf0c312b53fea0e4a38b3b92c03aa327e09e26fe16a3a5014060506bc",
  "js/sync.js": "37cc936a0697e696322a93eeafe113de3bcfcafe084b2673dbd25db71102229e",
  "js/text.js": "4c054235cf4a7c0fd4d5ea4f4f0371a627857e6dbee3d4cdc9c8c2d7a9a636f5",
  "js/theme.js": "35f51ed272941a0ac8c783fb1a7f8845e6dd03d2b28e1ae973e81118f7dc13aa",
  "js/tree.js": "1b3d41c55cd77a0662bf39c43b778bca9e084125d9932ff849954c6c04fec2f5",
  "icons/icon-180.png": "4a5ea7e34c57519ebad662b63f4a0f7a9d3cfaf0c217590d23bf90f63e5d7308",
  "icons/icon-192.png": "ebc2d8ae8074883838443c007b5faa6892080ba175a1ad0fe0dc63cfedd8e9fb",
  "icons/icon-512.png": "dc6e60875d69f924799479522416779a99bb1b1a29243e29eee59dbf60640987"
};
/* END */
const PREFIX = 'amadeus-writing-app-';     // 同じ配信元のほかのアプリの保存には触らない
const CACHE = PREFIX + (() => { let h = 0; for (const c of JSON.stringify(FILES)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36); })();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

self.addEventListener('install', e => e.waitUntil((async () => {
  const got = await Promise.all(Object.entries(FILES).map(async ([f, h]) => {
    const r = await fetch(f, {cache: 'reload'});
    if (!r.ok || hex(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer())) !== h) throw Error('版がそろっていない: ' + f);
    return [f, r];
  }));
  const c = await caches.open(CACHE); await Promise.all(got.map(([f, r]) => c.put(f, r)));
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'use-new') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), base = new URL('./', self.location).href;
  if (e.request.method !== 'GET' || !u.href.startsWith(base)) return;
  const f = decodeURIComponent((u.origin + u.pathname).slice(base.length)) || 'index.html';
  if (!Object.hasOwn(FILES, f)) return;
  e.respondWith((async () => await (await caches.open(CACHE)).match(f) || fetch(e.request))());
});
