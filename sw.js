// オフライン起動：アプリ本体を端末に置き、電波がなくても開けるようにする。原稿はここでは扱わない（IndexedDB）。
// 一覧とハッシュは npm run sw で書き込む。届いたファイルが一覧と違えば新しい版を採用せず、今の版で動き続ける
/* LIST */
const FILES = {
  "index.html": "6f43e1a1121eac10d18b0b6afb49d8bd3d119780b50910dcca75e377f4d82298",
  "manifest.webmanifest": "d330e33fe57d4a205c1ffc26a5d3fcf5f0c7aea335f2753791bb93f988d99d60",
  "css/aws.css": "2a85430545841ecad3388cf013e738d95ce61f5aa6154a9f85c13fdd005e2770",
  "css/math.css": "455b3c88fe3b030ad4a91e102d6f174399ee8f54ae15d9d5c305bfaee4dc1612",
  "css/nixie.css": "b5fb610b7651ecf5ddab205474e4bfc08164393da5103e3d2f11db2dfb19db56",
  "css/style.css": "89781b068b3a7d5f51990d109912b19d7329ff5c52ba99833be1526d990215b6",
  "js/ags.js": "e4bf3926713234ab3e6c5ac0e3042d66e9091a6c021fd025a0a1a1f26d9cd1be",
  "js/app.js": "76e1aa9969c3142984e046bd52e50c20419574927b0e80c66315e2f76725d80d",
  "js/aside.js": "30c7436c580a5f1f371566f629bc9c22e5cdc075f83db5ae64645c2b3bae52ce",
  "js/ask.js": "504c46f836202f38a6ab03ad04fa27d2d5b69f74944ceb50a90ed066aa86f138",
  "js/backup.js": "3129723c02c8597d80a44d543c9b8c67f72b4fbd9cde6f478728f37c5d86fc27",
  "js/config.js": "da6f4267dc95f6057109b41e53f9c61434bedf30d0e19e98ae125808126726a3",
  "js/field.js": "662842a394bf621aa201d0cd4334145039ac7a71c05edfd9c8483a0f98ec25cb",
  "js/fieldview.js": "a87742f00a44fd35b7b1f0372e66b64776d5ea8f7b1df3c9cfdfda9f2e176a88",
  "js/flow.js": "bf2038d1a884046a44e6e8b0049922f0207272c3c26cf59619fa55ba67365913",
  "js/katex.min.js": "60edffa7f5c570c7a296ede416b8edbc4c2aad03a3c74bb04ebfb8c940999af7",
  "js/math.js": "4ffa828e13ad8fd9b337fd8e12e86b808a602ae39f8bfaf99806c2a5faa2e75c",
  "js/merge.js": "e105250924d53cf69852527847cf22a6d73c03e863fd808f2b0a24858b019ba6",
  "js/nixie.js": "491432a2db5a1ee0fee0d851026ad4b2229fc37de9d649dc892d923e775299db",
  "js/schema.js": "9fc8077e1a86bc67f406e6c51c048ca6b5b441570fd65b7f09449a8d00e16808",
  "js/shelf.js": "9f7113147a9b459290cfe3eb9b6c1b1eaf3626e7b32961d7abb296f6d1e0812e",
  "js/store.js": "99863eccf0c312b53fea0e4a38b3b92c03aa327e09e26fe16a3a5014060506bc",
  "js/sync.js": "d3be181aab77af268c339343dbcf19f9283e4baeccafced5c99627cb8e6cc68b",
  "js/text.js": "4c054235cf4a7c0fd4d5ea4f4f0371a627857e6dbee3d4cdc9c8c2d7a9a636f5",
  "js/theme.js": "35f51ed272941a0ac8c783fb1a7f8845e6dd03d2b28e1ae973e81118f7dc13aa",
  "js/tree.js": "c0294bf6fa80b07dd24826e474378c1e3910d5f2b1f9ff6b87931bbae0edfc59",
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
