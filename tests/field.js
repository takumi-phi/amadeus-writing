// FIELD の試験: node tests/field.js （要 Playwright + Chromium）
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const mk = (id, text, n, links = []) => { const t = new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString(); return {id, text, created: t, updated: t, kind: 'thought', note: '', source: {author: '', title: '', publisher: '', locator: ''}, conceived: '', folders: [], origin: null, links: links.map(([type, to]) => ({type, to, at: ''}))}; };
const S = [mk('a', '読書とは過去の哲学者との対話である', 1), mk('b', '本に「君は誤解している」と言ったら、誰の返事を待つのか', 2, [['反論', 'a']]), mk('c', '読書が対話なら、返事をしない著者とも対話できる', 3), mk('d', '沈黙も返事のうちに入る', 4, [['派生', 'b'], ['補足', 'a']]),
  mk('e', 'オースティンの言語行為論では、発話は行為である', 5), mk('f', '約束という発話は、言語行為としてどこで失敗するのか', 6), mk('h', '誓いは約束より重いか', 8, [['派生', 'f']]), mk('g', '朝の珈琲がうまい', 7), mk('i', '貴族とは何か', 9, [['補足', 'a']])];
(async () => {
  const {buildField, settle, near, project, fieldName} = await import('../js/field.js');
  const run = (cards, o) => { const f = buildField(cards, o); while (settle(f)); return f; }, f = run(S), id = x => f.nodes.findIndex(n => n.card.id === x), dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  ok(f.fields.length === 2 && f.fields[0].size === 5 && f.alone === 1, 'つながりごとに場に分ける');
  ok(f.nodes[f.fields[0].core].card.id === 'a' && f.nodes[id('a')].core, 'いちばん多くつながる一枚が中心');
  const first = buildField(S), spread = g => g.members[0].reduce((s, i) => s + dist(g.nodes[i], g.fields[0]), 0); ok(spread(f) < spread(first) * .7, '中心へ収束する');
  ok(f.nodes.every((p, i) => f.nodes.every((q, j) => i === j || dist(p, q) > 12)), '札どうしが重ならない');
  ok(f.nodes.filter(n => n.field >= 0).every(n => f.fields.every((o, k) => dist(n, f.nodes[f.fields[n.field].core]) <= dist(n, f.nodes[o.core]) || k === n.field)), 'それぞれ自分の場の中心に近い');
  ok(JSON.stringify(run(S).nodes.map(n => n.x)) === JSON.stringify(f.nodes.map(n => n.x)), 'いつも同じ形になる');
  ok(near(f, id('c')).length === 1 && near(f, id('c'))[0].e.guess && run(S, {level: 'none'}).edges.length === 5, '候補は破線、出さない設定も効く');
  ok(run([mk('x', '甲', 1, [['派生', 'y'], ['補足', 'gone'], ['補足', 'x']]), mk('y', '乙', 2, [['反論', 'x']])]).edges.length === 1 && run([]).nodes.length === 0, '輪・自分・削除されたカードへの関係、空でも壊れない');
  ok(fieldName(0) === 'α' && fieldName(17) === 'σ' && fieldName(23) === 'ω', '場の名前');
  const c = project({x: 0, y: 0, z: 0}, {x: 0, y: 0, z: 0, yaw: 1, pitch: 1, zoom: 2, w: 100, h: 80}); ok(c.x === 50 && c.y === 40 && c.s === 2, '中央に映る');
  const many = Array.from({length: 1500}, (_, i) => mk('m' + i, '甲' + i, i, i ? [['派生', 'm' + (i * 7 % i || 0)]] : [])), t0 = Date.now(), big = run(many, {level: 'none'}), ms = Date.now() - t0;
  ok(big.nodes.every(n => Number.isFinite(n.x + n.y + n.z)) && ms < 8000, '1500枚の一つの場 ' + ms + 'ms');

  const {server, url} = await serve(), b = await launch(), errs = [];
  const open = async (o, cards = S) => { const ctx = await b.newContext(o); await noSplash(ctx); const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs); await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])'); await p.evaluate(async cs => { await (await import('./js/store.js')).putMany('cards', cs); }, cards); return p; };
  const still = p => p.waitForSelector('#fieldCanvas[data-state=settled]', {timeout: 9000}), ink = p => p.evaluate(() => { const c = document.getElementById('fieldCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; });
  const p = await open({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, colorScheme: 'dark'});
  await p.goto(url + '#tree'); await p.click('[data-screen=tree] .viewseg a[href="#field"]'); await still(p);
  ok(await ink(p) > 2000 && +await p.getAttribute('#fieldCanvas', 'data-labels') >= 2, 'TREE から「空間」へ切り替えて描く');
  ok((await p.textContent('#fieldInfo')).includes('場 2'), '場の数を示す');
  await p.waitForTimeout(500); if (process.env.SHOT) await p.screenshot({path: process.env.SHOT, fullPage: true});
  const box = await p.locator('#fieldCanvas').boundingBox(); let hit = false;
  for (let y = 60; y < box.height - 70 && !hit; y += 22) for (let x = 20; x < box.width - 10 && !hit; x += 34) { await p.mouse.click(box.x + x, box.y + y); hit = await p.locator('#fieldSel').isVisible(); }
  ok(hit, '点を押すと札が選ばれる');
  await p.selectOption('#fieldPick', {label: '読書とは過去の哲学者との対話である'}); await p.waitForTimeout(700);
  ok((await p.textContent('#fieldSel')).includes('この場の中心') && await p.locator('#fieldSel li').count() === 4, '中心と、つながる札の一覧');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT.replace('.png', '-sel.png'), fullPage: true});
  await p.click('#fieldSel li button:has-text("君は誤解")'); ok((await p.textContent('#fieldSel h2')).includes('君は誤解') && (await p.textContent('#fieldSel')).includes('中心：'), '隣の札へたどれる');
  const before = await p.evaluate(() => document.getElementById('fieldCanvas').toDataURL().length); await p.mouse.move(box.x + 100, box.y + 100); await p.mouse.down(); await p.mouse.move(box.x + 200, box.y + 160, {steps: 4}); await p.mouse.up(); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.getElementById('fieldCanvas').toDataURL().length) !== before && await p.locator('#fieldSel').isVisible(), 'なぞって回しても選んだ札はそのまま');
  await p.click('#fieldHome'); ok(await p.locator('#fieldSel').isHidden(), '「全体」で戻る');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone 幅ではみ出さない');
  ok(JSON.stringify((await p.evaluate(async () => (await import('./js/store.js')).getAll('cards'))).sort((x, y) => x.id < y.id ? -1 : 1)) === JSON.stringify([...S].sort((x, y) => x.id < y.id ? -1 : 1)), 'カードは書き換えない');
  await p.goto(url + '#card/f'); await p.click('#cardField'); await p.waitForSelector('#fieldSel:not([hidden])'); ok((await p.textContent('#fieldSel h2')).includes('約束という発話'), 'カード画面からその札へ寄る');
  await p.selectOption('#fieldLevel', 'none'); ok(await p.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('つながり 5')).then(() => true, () => false), '候補を出さない');
  const q = await open({viewport: {width: 1100, height: 850}, colorScheme: 'light', reducedMotion: 'reduce'}); await q.goto(url + '#field'); await still(q); const one = await q.evaluate(() => document.getElementById('fieldCanvas').toDataURL()); await q.waitForTimeout(400);
  ok(await q.evaluate(() => document.getElementById('fieldCanvas').toDataURL()) === one, '動きを減らす設定では、すぐ落ち着いて回らない');
  if (process.env.SHOT) await q.screenshot({path: process.env.SHOT.replace('.png', '-light.png')});
  ok(!errs.length, '例外・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
