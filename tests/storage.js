// 保存試験ページ（試験1）の確認: node tests/storage.js
const {serve, launch, ok, finish, watch} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch(), errs = [];
  const ctx = await b.newContext();
  const A = await ctx.newPage(); watch(A, origin, errs);
  await A.goto(url + 'storage-test/a/'); await A.waitForSelector('#verdict:not(:empty)');
  ok((await A.textContent('#where')).startsWith('A（ブラウザ'), '場所の表示');
  await A.click('#mark'); await A.waitForSelector('#marks li:not(.muted)');
  const B = await ctx.newPage(); watch(B, origin, errs);
  await B.goto(url + 'storage-test/b/'); await B.waitForSelector('#verdict:not(:empty)');
  ok((await B.textContent('#verdict')).startsWith('共有できている') && (await B.textContent('#verdict')).includes('A'), '同じオリジンのBからAの記録が見える');
  ok((await B.textContent('#apps')).includes('amadeus：見えない'), 'Amadeusの保存庫がなければ「見えない」');
  const names = await B.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  ok(!names.includes('amadeus') && !names.includes('amadeus-writing'), 'Amadeus・AWS の保存庫を新しく作らない');
  // AWS で一枚書いたあとは件数だけ見える
  const W = await ctx.newPage(); watch(W, origin, errs);
  await W.goto(url); await W.waitForSelector('[data-screen=write]:not([hidden])', {timeout: 8000});
  await W.fill('#cardNew', '試験'); await W.click('#cardAdd'); await W.waitForTimeout(300);
  await B.reload(); await B.waitForSelector('#verdict:not(:empty)');
  ok((await B.textContent('#apps')).includes('amadeus-writing：見える（cards 1件・works 0件）'), 'AWS の保存庫は件数だけ示す');
  ok(errs.length === 0, '例外・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})();
