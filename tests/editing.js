// 編集中の保存の回帰試験（Amadeus の A-R01・A-R02・A-R04 と同じ規則）: node tests/editing.js
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch();
  const errs = [], dialogs = [];
  const ctx = await b.newContext(); await noSplash(ctx);
  const A = await ctx.newPage(); watch(A, origin, errs, dialogs);
  const get = (pg, s, id) => pg.evaluate(async ([s, id]) => (await import('./js/store.js')).get(s, id), [s, id]);
  await A.goto(url); await A.waitForSelector('[data-screen=write]:not([hidden])');
  await A.fill('#cardNew', '理解は解釈の停止によって成立する'); await A.click('#cardAdd');
  await A.waitForFunction(() => document.querySelectorAll('#recentList li').length === 1);
  const id = await A.evaluate(async () => (await (await import('./js/store.js')).getAll('cards'))[0].id);

  // A-R01：自動保存のあとの追記・保存中の追記
  await A.goto(url + '#card/' + id); await A.waitForSelector('[data-screen=card]:not([hidden])');
  await A.fill('#cardText', '理解は解釈の停止によって成立する。'); await A.waitForTimeout(850);
  await A.fill('#cardText', '理解は解釈の停止によって成立する。誤解もまた停止を伴う。'); await A.waitForTimeout(850);
  ok((await get(A, 'cards', id)).text.endsWith('誤解もまた停止を伴う。'), 'A-R01 2回目の追記も保存');
  await A.evaluate(() => { window.__slow = 400; });
  await A.fill('#cardText', '一'); await A.waitForTimeout(700);
  await A.fill('#cardText', '一二');
  ok(!(await A.textContent('#status')).startsWith('保存済み'), 'A-R01 保存中に入力したら「保存済み」にしない');
  await A.waitForTimeout(1800);
  ok((await get(A, 'cards', id)).text === '一二', 'A-R01 保存中の追記も最後まで保存');
  await A.evaluate(() => { window.__slow = 0; });
  await A.fill('#cardText', '移動直前'); await A.goto(url + '#archive'); await A.waitForTimeout(300);
  ok((await get(A, 'cards', id)).text === '移動直前', '保存待ちのまま画面を移っても残る');

  // A-R02・A-R04：同じカードを2つのタブで編集
  const B = await ctx.newPage(); watch(B, origin, errs, dialogs);
  await A.goto(url + '#card/' + id); await B.goto(url + '#card/' + id);
  await A.waitForSelector('[data-screen=card]:not([hidden])'); await B.waitForSelector('[data-screen=card]:not([hidden])');
  await A.fill('#cardFolders', '言語'); await A.waitForTimeout(200);
  await B.fill('#cardText', 'Bの本文'); await A.waitForTimeout(900);
  let c = await get(A, 'cards', id);
  ok(c.folders.join() === '言語' && c.text === '移動直前', 'A-R02 先に保存したAを上書きしない');
  ok(await B.locator('#cardConflict').isVisible(), 'A-R02 Bに競合を表示');
  await B.click('#cardBack'); await B.waitForTimeout(400);
  ok(B.url().endsWith('#card/' + id) && await B.inputValue('#cardText') === 'Bの本文' && await B.locator('#cardConflictLeave').isVisible(), 'A-R04 書けない入力があれば移動を止めて入力を保つ');
  await B.click('#cardConflictCopy'); await B.waitForTimeout(500);
  const nid = B.url().split('/').pop();
  ok(nid !== id && (await get(B, 'cards', nid)).text.startsWith('Bの本文'), '別のカードとして退避できる');

  // 篇も同じ規則
  await A.goto(url + '#build'); await A.waitForSelector('[data-screen=build]:not([hidden])');
  await A.click('#newWork'); await A.waitForSelector('[data-screen=work]:not([hidden])');
  const wid = A.url().split('/').pop();
  await B.goto(url + '#work/' + wid); await B.waitForSelector('[data-screen=work]:not([hidden])');
  await A.fill('#workTitle', 'Aの題'); await A.waitForTimeout(100);
  await B.fill('#workTitle', 'Bの題'); await B.waitForTimeout(1200);
  ok((await get(A, 'works', wid)).title === 'Aの題' && await B.locator('#workConflict').isVisible(), '篇：先の保存を上書きせず競合を表示');
  await B.click('#workConflictReload'); await B.waitForTimeout(300);
  ok(await B.inputValue('#workTitle') === 'Aの題', '篇：最新を開き直せる');

  // 入力していないタブは別タブの保存に追従する
  await A.fill('#workTitle', 'Aの題2'); await A.waitForTimeout(1200);
  ok(await B.inputValue('#workTitle') === 'Aの題2', '入力していないタブは追従');

  ok(errs.length === 0, '例外なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close();
  finish();
})();
