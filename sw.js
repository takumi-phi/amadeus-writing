// オフライン起動：アプリ本体を端末に置き、電波がなくても開けるようにする。原稿はここでは扱わない（IndexedDB）。
// 一覧とハッシュは npm run sw で書き込む。届いたファイルが一覧と違えば新しい版を採用せず、今の版で動き続ける
/* LIST */
const FILES = {
  "index.html": "b8f6266698e2f103d1c866fb768d7044ba96aa36f3dd17b6a158a3840062d8b6",
  "manifest.webmanifest": "d330e33fe57d4a205c1ffc26a5d3fcf5f0c7aea335f2753791bb93f988d99d60",
  "css/aws.css": "280f615c7a6bc690ac79566525fcebf6b28e673fca2c1f1ebf0389d85075d2a4",
  "css/style.css": "09735e2d06d0cdb2a1b5d85b17b47f811fbc0cc44f41809ac887917ffd12c63c",
  "js/app.js": "4f5ae85072ef44c2136118e291c5e4dfc56405049661ce88a3971cfc80789b4e",
  "js/backup.js": "e721aaf53d91825a06de6835d69dc307a92a2582dc85770add12d6fa0c590b20",
  "js/config.js": "da6f4267dc95f6057109b41e53f9c61434bedf30d0e19e98ae125808126726a3",
  "js/flow.js": "884e2f8b83b6749f373dfc6bf663dbbc2e7930703a0e6dddf9d3c67a163d3070",
  "js/merge.js": "e105250924d53cf69852527847cf22a6d73c03e863fd808f2b0a24858b019ba6",
  "js/schema.js": "27b9d7af2d0b7a03423adeb518b0cc4ba335581a720467b625ab586c40ca9933",
  "js/store.js": "09ff536e7c7f38ca667b632acb6397bd8d480d6dfa45bf5a2342731f8e093ae9",
  "js/sync.js": "0fc5789f8aa6696b845c504b7ee0dd3eb5a6199ccf1e853a33f5649e0c068378",
  "js/text.js": "4f6e9d5f41fe16b43084f69668eeea7312633c23e8f751a7f9a3a1f14913ab1c",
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
