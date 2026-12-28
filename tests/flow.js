// FLOW の試験: node tests/flow.js （要 Playwright + Chromium）
const fs = require('fs');
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
(async () => {
  const F = await import('../js/flow.js'), {NORMALIZE, migrate} = await import('../js/schema.js');
  const N = F.newNode, sample = () => [N('a', {t: '甲', k: [N('b', {t: '乙', c: '認めるなら', k: [N('d', {t: '丁'}), {id: 'j', to: 'a', c: 'なお疑うなら', g: false}]}), N('c', {t: '丙', c: '認めないなら'})]})];
  let s = sample();
  ok(F.flat(s).map(x => x.n.id + x.no).join() === 'a1,b2,d3,j0,c4' && F.pathTo(s, 'd').map(n => n.id).join('') === 'abd', '番号と、起点からの道');
  F.setWalked(s, 'd', true); ok(s[0].g && s[0].k[0].g && !s[0].k[1].g, '進んだ印はそこまでの道に付く');
  F.setWalked(s, 'b', false); ok(s[0].g && !s[0].k[0].g && !s[0].k[0].k[0].g, '外すと先からも外れる');
  F.removeNode(s, 'd'); F.removeNode(s, 'a'); ok(s.length === 0, '枝が二つある一手は先ごと消す');
  s = [N('a', {t: '甲', k: [N('b', {c: 'もし', k: [N('c', {c: 'さらに', k: [{id: 'j', to: 'b', c: '', g: false}]})]})]})]; F.removeNode(s, 'b');
  ok(s[0].k[0].id === 'c' && s[0].k[0].c === 'もし・さらに' && s[0].k[0].k.length === 0, '一本道の途中を消すとつなぎ直し、行き先のない戻りを片付ける');
  s = sample(); s[0].k[1].c = ''; ok(F.chipsFor(s, 'c')[0] === '認めないなら', '対になる条件を先に出す');
  { const C = (id, d, links = []) => [id, {id, text: id, created: d, links: links.map(([type, to]) => ({type, to}))}];
    const m = new Map([C('a', '1', [['派生', 'z'], ['類似', 'gone']]), C('z', '0'), C('c', '3', [['反論', 'a'], ['矛盾', 'a']]), C('b', '2', [['具体例', 'a']]), C('x', '4')]), R = F.relatedCards('a', m, [N('1', {card: 'a'})]);
    ok(R.map(r => r.card.id + ':' + r.why.join('/')).join() === 'b:具体例,c:反論/矛盾,z:派生（関係の元）', '候補：そのカードへの関係が先、無関係・削除済みは出さない');
    ok(F.relatedCards('a', m, [N('1', {card: 'a', k: [N('2', {card: 'b'})]})]).length === 2 && !F.relatedCards('none', m, []).length, 'フローに置いたカードは候補から外す'); }
  for (const tb of [true, false]) {
    s = sample(); const W = tb ? 150 : 184, r = F.layout(s, new Map(F.flat(s).map(x => [x.n.id, {h: 60, lw: 60, lh: 18}])), W, tb), b = F.flat(s).map(x => r.at.get(x.n.id));
    ok(b.every((p, i) => b.every((q, j) => i === j || p.x + W <= q.x || q.x + W <= p.x || p.y + 60 <= q.y || q.y + 60 <= p.y)) && b.every(p => p.x >= 0 && p.y >= 0 && p.x + W <= r.width && p.y + 60 <= r.height), '一手どうしが重ならず枠に収まる（' + (tb ? '上→下' : '左→右') + '）');
  }
  ok(F.flowMarkdown({title: 'T', nodes: sample()}, new Map()).includes('    - 〔なお疑うなら〕→ ↩ 1 へ'), 'Markdown');
  const n = NORMALIZE.flows({id: 'f', updated: '2026-12-24T00:00:00Z', nodes: [{id: 'a', t: 3, k: [{id: 'a'}, {id: 'x', to: 'gone'}, {id: 'y', to: 'a'}]}, null]});
  ok(n.nodes.length === 1 && n.nodes[0].t === '' && n.nodes[0].k.map(k => k.id).join() === 'y', '壊れたフローを直して読む');
  ok(migrate({schema: 4, data: {}}).schema === 7, 'schema 4 のバックアップを読める');

  const {server, url} = await serve(), b = await launch(), errs = [];
  const ctx = await b.newContext({acceptDownloads: true, viewport: {width: 1100, height: 900}}); await noSplash(ctx);
  // 旧版（DB 版1）の保存庫から始め、カードが残ることを確かめる
  const p = await ctx.newPage();
  await p.goto(url + 'css/aws.css');
  await p.evaluate(() => new Promise((yes, no) => { const r = indexedDB.open('amadeus-writing', 1); r.onerror = no;
    r.onupgradeneeded = () => { for (const s of ['cards', 'revisions', 'works']) r.result.createObjectStore(s, {keyPath: 'id'}); r.result.createObjectStore('meta', {keyPath: 'key'}); r.result.createObjectStore('deleted', {keyPath: 'key'});
      r.transaction.objectStore('cards').put({id: 'old', created: '2026-12-20T00:00:00.000Z', updated: '2026-12-20T00:00:00.000Z', text: '読書は対話である', kind: 'thought', note: '', source: {}, conceived: '', folders: [], links: [], origin: null}); };
    r.onsuccess = () => { r.result.close(); yes(); }; }));
  const all = s => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s);
  const count = (sel, k) => p.waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [sel, k], {timeout: 4000}).then(() => true, () => false);
  const until = async f => { for (let i = 0; i < 40; i++) { if (await f()) return true; await p.waitForTimeout(100); } return false; };
  watch(p, url.replace(/\/$/, ''), errs);   // 準備で CSS を直接開いたときの favicon の404は数えない
  await p.goto(url + '#card/old'); await p.waitForSelector('[data-screen=card]:not([hidden])');
  ok((await all('cards')).length === 1 && await p.evaluate(async () => (await import('./js/store.js')).storageOK), '旧版の保存庫を更新してもカードが残る');
  await p.click('#cardFlow'); await p.waitForSelector('[data-screen=flow]:not([hidden])');
  ok(await count('.fn.card', 1) && (await p.textContent('.fn')).includes('読書は対話'), 'カード画面から、そのカードを起点に描く');
  await p.click('.fp'); await p.fill('#flT', '著者は返事をしない'); await p.click('[data-fl=ok]');
  await p.click('.fp >> nth=0'); ok(await p.evaluate(() => document.activeElement.id) === 'flC', '二つ目の枝は条件から');
  await tall(p, '#flChips .tag', 'フローの編集');
  await p.click('#flChips .tag:has-text("認めないなら")'); await p.fill('#flT', '返事は本文の中にある'); await p.click('[data-fl=ok]');
  ok(await count('.fn', 3) && await count('.fl', 2) && await count('.fl .em', 1), '分岐し、条件のない枝には「条件?」');
  for (const w of [390, 1200]) { // 縦並び・横並びの両方で、押せる範囲が44px以上あり、隣と重ならない
    await p.setViewportSize({width: w, height: 844}); await p.waitForTimeout(400);
    const r = await p.evaluate(() => {
      const box = e => { const r = e.getBoundingClientRect(); if (e.matches('.fn')) return [r.left, r.top, r.right, r.bottom]; const a = getComputedStyle(e, '::after'), x = parseFloat(a.left), y = parseFloat(a.top); return [r.left + x, r.top + y, r.right - x, r.bottom - y]; };
      const all = [...document.querySelectorAll('.fl,.fp,.fn')].map(e => ({e, b: box(e)})), hit = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > .5 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > .5;
      return {n: all.length, low: all.filter(x => x.b[3] - x.b[1] < 43.9).map(x => x.e.className + ' ' + (x.b[3] - x.b[1])), hit: all.flatMap((x, i) => all.slice(i + 1).filter(y => x.e.matches('.fl') !== y.e.matches('.fl') && hit(x.b, y.b)).map(y => x.e.className + '×' + y.e.className))};
    });
    ok(r.n > 5 && !r.low.length && !r.hit.length, w + 'px：フロー図の押せる範囲は44px以上で、札が隣と重ならない ' + [...r.low, ...r.hit].join('、'));
  }
  await p.setViewportSize({width: 390, height: 844}); await p.waitForTimeout(400);
  await p.click('.fl:has(.em)'); ok((await p.textContent('#flChips .tag')) === '認めるなら', '対になる条件が先頭');
  await p.click('#flChips .tag >> nth=0'); await p.click('[data-fl=jump]');
  await p.click('[data-fl=ok]'); ok(await count('.fn.jump', 1) && (await p.textContent('.fn.jump')).includes('戻る 1'), '戻る・合流の矢印');
  await p.click('#flUndo'); ok(await count('.fn.jump', 0), 'UNDO'); await p.keyboard.press('Control+y'); ok(await count('.fn.jump', 1), 'Ctrl+Y でやり直し');
  await p.click('.fp >> nth=0'); await p.keyboard.press('Escape'); ok(await count('.fn', 4), '空のまま閉じた一手は残さない');
  await p.click('.fn:has-text("返事は本文")'); await p.click('#flMake'); ok(await until(async () => (await all('cards')).length === 2), '一手をカードにする');
  const made = (await all('cards')).find(c => c.id !== 'old'); ok(made.text === '返事は本文の中にある' && made.links[0].type === '派生' && made.links[0].to === 'old', '手前のカードと「派生」でつながる');
  await p.click('#flGo'); await p.click('[data-fl=ok]'); ok(await count('.fn.go', 2) && await count('#fc svg > path.go', 1), '進んだ道が緑になる');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT, fullPage: true});
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#flMd')]); ok(fs.readFileSync(await d.path(), 'utf8').includes('〔認めないなら〕→'), 'Markdown に書き出す');
  await until(async () => (await all('flows'))[0].nodes[0].k.length === 2);
  await p.reload(); ok(await count('.fn', 4) && await count('.fn.go', 2), '再読込しても残る');
  await p.click('.fn:has-text("著者は返事")'); await p.click('#flWork'); await p.waitForSelector('[data-screen=work]:not([hidden])');
  const w = (await all('works'))[0]; ok(w.sections.length === 2 && w.sections[0].cards[0] === 'old' && (await all('cards')).length === 3, '起点からの道を篇にする（覚え書きはカードになる）');
  const plan = await p.evaluate(async () => { const B = await import('./js/backup.js'); return (await B.planImport(JSON.stringify(await B.buildBackup()))).stores.flows.records.length; }); ok(plan === 1, 'JSONバックアップに入る');
  // 関係のあるカードを候補に出す
  await p.evaluate(async () => { const s = await import('./js/store.js'), S = await import('./js/schema.js'), mk = (id, text, links = []) => s.put('cards', S.newCard(text, {id, links: links.map(([type, to]) => ({type, to, at: S.now()}))}));
    await mk('q0', '架空の問い'); await mk('q1', '架空の反論', [['反論', 'q0']]); await mk('q2', '架空の例', [['具体例', 'q0']]); await mk('q3', '例から出た考え', [['派生', 'q2']]); await mk('q4', '関係のない考え'); });
  const rel = () => p.locator('#flRel button').allTextContents(), fc = () => p.evaluate(async () => (await (await import('./js/store.js')).getAll('flows')).find(f => f.title === '架空の問い')?.nodes);
  await p.goto(url + '#card/q0'); await p.waitForSelector('[data-screen=card]:not([hidden])'); await p.click('#cardFlow'); await p.waitForSelector('[data-screen=flow]:not([hidden])'); await count('.fn', 1);
  await p.click('.fp'); ok((await rel()).join('|') === '架空の反論反論|架空の例具体例', '新しい一手に、手前のカードと関係のあるカードが出る');
  await tall(p, '#flRel button', '候補');
  await p.fill('#flT', '自分で書く'); ok(await p.locator('#flRel button:disabled').count() === 2, '自分で書き始めたら、候補で上書きできない'); await p.fill('#flT', ''); ok(await p.locator('#flRel button:enabled').count() === 2, '消せばまた選べる'); ok(await p.evaluate(() => document.querySelector('#flRelW').getBoundingClientRect().bottom < document.querySelector('#flC').getBoundingClientRect().top), '新しい一手では候補を一番上に出す');
  await p.click('#flRel button:has-text("架空の例")'); ok(await p.locator('#flCardRow').isVisible() && (await rel()).join() === '例から出た考え派生', '押すとその一手に入り、続けてその先の候補が出る');
  await p.click('#flRel button'); ok(await count('.fn.card', 3) && await p.locator('#flRelW').isHidden(), '押すとその先に一手を足す'); await p.click('[data-fl=ok]');
  await until(async () => (await fc())?.[0].k[0]?.k[0]); const n0 = (await fc())[0]; ok(n0.card === 'q0' && n0.k[0].card === 'q2' && n0.k[0].k[0].card === 'q3', '保存される');
  await p.click('#flUndo'); ok(await count('.fn', 1), 'UNDO で候補から置いた分を戻せる'); await p.click('#flRedo'); await count('.fn', 3);
  await p.click('.fn >> nth=0'); ok((await rel()).join() === '架空の反論反論', '置いたカードは候補から消え、残りは枝に足せる'); await p.click('[data-fl=ok]');
  await p.evaluate(async () => { const s = await import('./js/store.js'); for (const f of await s.getAll('flows')) if (f.title === '架空の問い') await s.remove('flows', f.id); for (const i of [0, 1, 2, 3, 4]) await s.remove('cards', 'q' + i); });
  // iPhone 幅
  await p.setViewportSize({width: 375, height: 740}); await p.goto(url + '#flows'); await p.waitForSelector('[data-screen=flows]:not([hidden])'); await p.click('#flowList a'); await p.waitForSelector('[data-screen=flow]:not([hidden])'); await count('.fn', 4);
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  ok(await wide(), 'iPhone 幅ではみ出さない');
  const ys = await p.locator('.fn').evaluateAll(l => l.map(e => e.offsetTop)); ok(ys[1] > ys[0], '狭い画面では上から下へ並ぶ');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT.replace('.png', '-sp.png')});
  await p.click('.fn:has-text("返事は本文")'); ok(await wide() && await p.locator('[data-fl=ok]').isVisible(), '編集シートが画面に収まる');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT.replace('.png', '-sheet.png')});
  await p.keyboard.press('Escape'); p.on('dialog', d => 0); await p.click('#deleteFlow'); await p.waitForSelector('[data-screen=flows]:not([hidden])');
  ok((await all('flows')).length === 0 && (await all('cards')).length === 3, 'フローを消してもカードは残る');
  ok(errs.length === 0, '例外・CSP違反・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
