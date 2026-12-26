// 系統樹の試験: node tests/tree.js （要 Playwright + Chromium）
const fs = require('fs');
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
const mk = (id, text, n, links = [], x = {}) => ({id, text, created: new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString(), updated: new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString(), kind: 'thought', note: '', source: {author: '', title: '', publisher: '', locator: ''}, conceived: '', folders: [], origin: null, links: links.map(([type, to]) => ({type, to, at: ''})), ...x});
const SAMPLE = [
  mk('a', '読書とは過去の哲学者との対話である', 1),
  mk('b', '本に向かって「君は誤解している」と言ったら、誰の返事を待つのか', 2, [['反論', 'a']]),
  mk('c', '読書が対話なら、返事をしない著者とも対話できることになる', 3),
  mk('d', '沈黙も返事のうちに入る', 4, [['派生', 'b'], ['補足', 'a']]),
  mk('e', 'オースティンの言語行為論では、発話は行為である', 5),
  mk('f', '約束という発話は、言語行為としてどこで失敗するのか', 6),
  mk('g', '朝の珈琲がうまい', 7),
];
(async () => {
  const {buildTree, walk, termsOf, treeMarkdown, pairKey} = await import('../js/tree.js');
  const ids = r => walk(r).map(x => x.node.card.id).join('');
  let t = buildTree(SAMPLE);
  const find = id => t.roots.flatMap(walk).map(x => x.node).find(n => n.card.id === id);
  ok(t.confirmed === 2 && find('b').edge.type === '反論' && !find('b').edge.guess, '記録した関係が確定の枝になる');
  ok(find('d').edge.type === '派生' && find('d').cross.length === 1 && find('d').cross[0].to === 'a', '関係が複数なら派生を親にし、残りはほかの関係に出す');
  ok(find('c').edge.guess && find('c').edge.parent === 'a' && find('c').edge.words.includes('対話'), '共通の語から候補の枝：' + find('c').edge?.words);
  ok(find('f').edge.parent === 'e' && find('f').edge.words.join().includes('言語行為'), '長い語と短い語も結ぶ：' + find('f').edge?.words);
  ok(t.alone.length === 1 && t.alone[0].id === 'g', '共通の語がなければつながない');
  ok(buildTree(SAMPLE, {level: 'none'}).guessed === 0, '候補を出さない設定');
  ok(buildTree(SAMPLE, {rejected: [pairKey('e', 'f')]}).alone.some(c => c.id === 'f'), '外した候補は出さない');
  ok(['few', 'normal', 'many'].map(level => buildTree(SAMPLE, {level}).guessed).every((n, i, a) => !i || n >= a[i - 1]), '候補の量は段階で増える');
  t = buildTree([mk('x', '甲', 1, [['派生', 'y']]), mk('y', '乙', 2, [['派生', 'x']]), mk('z', '丙', 3, [['補足', 'z'], ['補足', 'gone']])]);
  ok(t.roots.length === 1 && ids(t.roots[0]).length === 2 && t.alone.length === 1, '輪・自分自身・削除されたカードへの関係でも壊れない');
  const chain = Array.from({length: 3000}, (_, i) => mk('n' + i, '連鎖する思索 第' + i, i, i ? [['派生', 'n' + (i - 1)]] : []));
  ok(buildTree(chain).roots[0].size === 3000, '3000枚の一本道でも組める');
  const many = Array.from({length: 2000}, (_, i) => mk('m' + i, '言語と行為の区別' + '甲乙丙丁戊己庚辛'[i % 8] + '甲乙丙丁戊己庚辛'[(i >> 3) % 8] + ' 対話 差異論 規定', i));
  const t0 = Date.now(); buildTree(many); ok(Date.now() - t0 < 6000, '2000枚の分析 ' + (Date.now() - t0) + 'ms');
  ok(!termsOf('それはこのように').size && termsOf('ウィトゲンシュタイン').size === 1, '仮名だけの語は数えない');
  ok(treeMarkdown(buildTree(SAMPLE)).includes('  - 【反論】'), 'Markdown：枝を字下げで表す');

  const {server, url} = await serve(), b = await launch(), errs = [];
  const ctx = await b.newContext({acceptDownloads: true, viewport: {width: 390, height: 844}, deviceScaleFactor: 2}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs);
  const all = () => p.evaluate(async () => (await import('./js/store.js')).getAll('cards'));
  const count = (sel, n) => p.waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [sel, n], {timeout: 4000}).then(() => true, () => false);
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])');
  await p.evaluate(async cs => { await (await import('./js/store.js')).putMany('cards', cs); }, SAMPLE);
  await p.goto(url + '#menu'); await p.click('.sublinks a[href="#tree"]'); await p.waitForSelector('[data-screen=tree]:not([hidden])');
  ok(await count('#treeBox .tree', 2) && await count('#treeBox li.guess', 2), 'MENU → TREE：樹と候補を表示');
  await tall(p, '#treeBox li.guess select', '系統樹');
  ok((await p.textContent('#treeAloneHead')).includes('1枚'), 'つながりのないカードを別に出す');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT, fullPage: true});
  ok((await all()).find(c => c.id === 'c').links.length === 0, '候補を見ただけではカードに書かない');
  const node = id => p.locator('#treeBox .node', {has: p.locator(':scope > a[href="#card/' + id + '"]')});
  await node('c').locator('select').selectOption('具体例'); await node('c').locator('button', {hasText: '採用'}).click();
  ok(await count('#treeBox li.guess', 1), '採用すると候補が確定の枝になる');
  const c = (await all()).find(x => x.id === 'c');
  ok(c.links.length === 1 && c.links[0].type === '具体例' && c.links[0].to === 'a' && c.text === SAMPLE[2].text, '選んだ関係をカードに保存し、本文は変えない');
  await node('f').locator('button', {hasText: '違う'}).click();
  ok(await count('#treeBox li.guess', 0) && await p.locator('#treeReset').isVisible(), '「違う」で候補を外す');
  await p.reload(); await p.waitForSelector('[data-screen=tree]:not([hidden])');
  ok(await count('#treeBox li.guess', 0), '外した候補は再読込しても出ない');
  await p.click('#treeReset'); ok(await count('#treeBox li.guess', 1), '外した候補を戻せる');
  await p.selectOption('#treeLevel', 'none'); ok(await count('#treeBox li.guess', 0), '候補を出さない');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#treeMd')]);
  ok(fs.readFileSync(await d.path(), 'utf8').includes('【具体例】'), 'Markdown に書き出す');
  await p.goto(url + '#card/d'); await p.waitForSelector('[data-screen=card]:not([hidden])'); await p.click('#cardTree');
  await p.waitForSelector('[data-screen=tree]:not([hidden])');
  ok(await count('#treeBox .tree', 1) && await count('#treeBox .here', 1), 'カード画面から、そのカードの系統だけを見る');
  await p.evaluate(async cs => { await (await import('./js/store.js')).putMany('cards', cs); }, chain.slice(0, 30));
  await p.goto(url + '#tree'); await p.waitForFunction(() => document.querySelectorAll('#treeBox .node').length > 30);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '深い枝でも iPhone 幅ではみ出さない');
  ok(errs.length === 0, '例外・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})();
