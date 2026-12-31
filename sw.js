// オフライン起動：アプリ本体を端末に置き、電波がなくても開けるようにする。原稿はここでは扱わない（IndexedDB）。
// 一覧とハッシュは npm run sw で書き込む。届いたファイルが一覧と違えば新しい版を採用せず、今の版で動き続ける
/* LIST */
const FILES = {
  "index.html": "009646257b0501f1e8ceaad75bd5957008aa96edc343294c543e801027079716",
  "manifest.webmanifest": "d330e33fe57d4a205c1ffc26a5d3fcf5f0c7aea335f2753791bb93f988d99d60",
  "css/aws.css": "0bfb19cea7d200e0f1100836e66cac7921a7f4af39ddd5bf8ee3ec5d115e817f",
  "css/math.css": "455b3c88fe3b030ad4a91e102d6f174399ee8f54ae15d9d5c305bfaee4dc1612",
  "css/nixie.css": "b5fb610b7651ecf5ddab205474e4bfc08164393da5103e3d2f11db2dfb19db56",
  "css/style.css": "89781b068b3a7d5f51990d109912b19d7329ff5c52ba99833be1526d990215b6",
  "js/ags.js": "e4bf3926713234ab3e6c5ac0e3042d66e9091a6c021fd025a0a1a1f26d9cd1be",
  "js/app.js": "9b3b8b3d0d26ecb9c87b0b85f7cffa89de5f919cfcc4b186112a559e50ecf7fa",
  "js/aside.js": "30c7436c580a5f1f371566f629bc9c22e5cdc075f83db5ae64645c2b3bae52ce",
  "js/ask.js": "390b8dac98aeb27cdd4198d427dbba448fcdeef182f32a72ee10a9aa2b7911d8",
  "js/backup.js": "3129723c02c8597d80a44d543c9b8c67f72b4fbd9cde6f478728f37c5d86fc27",
  "js/config.js": "da6f4267dc95f6057109b41e53f9c61434bedf30d0e19e98ae125808126726a3",
  "js/field.js": "662842a394bf621aa201d0cd4334145039ac7a71c05edfd9c8483a0f98ec25cb",
  "js/fieldview.js": "40d1d216380baa2792a7d0d2ed0fd61c349a9c3301c86a2203a4c16dfdb02d5e",
  "js/flow.js": "bf2038d1a884046a44e6e8b0049922f0207272c3c26cf59619fa55ba67365913",
  "js/katex.min.js": "60edffa7f5c570c7a296ede416b8edbc4c2aad03a3c74bb04ebfb8c940999af7",
  "js/lines.js": "d7a3f9d54521b431b9748fe40459900b2c6a020f3e0e1058490a394584265633",
  "js/linesview.js": "900f88c3aebc364a096fa8b66d0fdc7d4c371da5bda24d5bdc0fe57057953f7a",
  "js/math.js": "4ffa828e13ad8fd9b337fd8e12e86b808a602ae39f8bfaf99806c2a5faa2e75c",
  "js/merge.js": "e105250924d53cf69852527847cf22a6d73c03e863fd808f2b0a24858b019ba6",
  "js/nixie.js": "491432a2db5a1ee0fee0d851026ad4b2229fc37de9d649dc892d923e775299db",
  "js/schema.js": "6fb29b5ad63b9e11b1893edaf51c35ec1128822c1e6fd0966d3a47b7413a88e7",
  "js/shelf.js": "9f7113147a9b459290cfe3eb9b6c1b1eaf3626e7b32961d7abb296f6d1e0812e",
  "js/store.js": "99863eccf0c312b53fea0e4a38b3b92c03aa327e09e26fe16a3a5014060506bc",
  "js/strength.js": "4dea41bc2a1c1b0ad18500b31015c3ac186eb6e0fa2dd42760fe6d1fa6e26ca7",
  "js/sync.js": "6c39e53c25033b43d98f299af0739bb918643a68c09a6b2b125a49df9a2cc10b",
  "js/text.js": "4c054235cf4a7c0fd4d5ea4f4f0371a627857e6dbee3d4cdc9c8c2d7a9a636f5",
  "js/theme.js": "35f51ed272941a0ac8c783fb1a7f8845e6dd03d2b28e1ae973e81118f7dc13aa",
  "js/tree.js": "7e573ee55af1d2de3fd1fce3f0c971e5e1d2735a65f2e802898280a0f7ae2325",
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
