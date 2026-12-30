// 近傍（カードのまわりの書き込み）と光の輪の試験: node tests/aside.js （要 Playwright + Chromium）。カードはすべて架空
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
const at = n => new Date(Date.UTC(2026, 11, 10, n)).toISOString();
const mk = (id, n, text, links = []) => ({id, text, created: at(n), updated: at(n), kind: 'thought', note: '', source: {author: '', title: '', publisher: '', locator: ''}, conceived: '', folders: [], origin: null, links: links.map(([type, to]) => ({type, to, at: ''}))});
const S = [mk('a', 1, '約束は、二人の記憶のあいだに張られた糸である'), mk('b', 2, '約束を忘れた人は、約束を破ったのか', [['反論', 'a']]), mk('c', 3, '手帳が覚えていれば、私は忘れてもよいのか', [['派生', 'a']]), mk('d', 4, '朝の珈琲がうまい')];
(async () => {
  const F = await import('../js/field.js'), {NORMALIZE, migrate, ASIDE_TYPES} = await import('../js/schema.js'), {JOIN, LINK_TYPES} = await import('../js/schema.js');
  const n = NORMALIZE.asides({id: 'x', updated: at(1), type: '変', text: 3, cardId: null}); ok(n.type === '補足' && n.text === '' && n.cardId === '' && migrate({schema: 6, data: {}}).schema === 9, '壊れた欄を直して読み、schema 6 も読める');
  ok(ASIDE_TYPES.every(t => LINK_TYPES.includes(JOIN[t])), 'どの種類も、カードの関係につなげる');
  const g = [0, 1, 3, 7, 12, 500].map(F.glow); ok(g[0] === 0 && g.every((x, i) => !i || x >= g[i - 1]) && g[4] === 1 && g[5] === 1, '光の広がりは対数で増え、12件で止まる');
  const f = F.buildField(S), was = JSON.stringify(f.nodes.map(x => [x.x, x.y, x.z])); F.setAsides(f, [{id: '2', cardId: 'a', created: at(9)}, {id: '1', cardId: 'a', created: at(8)}, {id: '3', cardId: 'なし', created: at(8)}]); ok(f.nodes[0].asides.join() === '1,2' && !f.nodes[1].asides.length && JSON.stringify(f.nodes.map(x => [x.x, x.y, x.z])) === was, '札の配置は変えない');

  const {server, url} = await serve(), b = await launch(), errs = [], ctx = await b.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, colorScheme: process.env.TONE || 'dark'}); await noSplash(ctx); const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs); const asked = []; p.on('dialog', d => asked.push(d.message()));
  // 前の版（DB 3）から上がる
  await p.goto(url + 'manifest.webmanifest'); await p.evaluate(cs => new Promise((done, ng) => { const r = indexedDB.open('amadeus-writing', 3); r.onupgradeneeded = () => { for (const s of ['cards', 'revisions', 'works', 'flows', 'proposals']) r.result.createObjectStore(s, {keyPath: 'id'}); for (const s of ['meta', 'deleted']) r.result.createObjectStore(s, {keyPath: 'key'}); }; r.onsuccess = () => { const t = r.result.transaction('cards', 'readwrite'); cs.forEach(c => t.objectStore('cards').put(c)); t.oncomplete = () => { r.result.close(); done(); }; }; r.onerror = ng; }), S);
  const all = (s, q = p) => q.evaluate(async s => (await import('./js/store.js')).getAll(s), s), until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await p.waitForTimeout(40); } return false; }, li = '#aside li';
  const add = async (type, text) => { const c = (await all('asides')).length; await p.selectOption('#asideType', type); await p.fill('#asideText', text); await p.click('#asideSave'); await until(async () => (await all('asides')).length === c + 1); await p.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [li, c + 1]); };
  await p.goto(url + '#card/a'); await p.waitForSelector('[data-screen=card]:not([hidden]) #aside:not([hidden])'); ok((await all('cards')).length === 4, '前の版の保存庫を引き継ぐ');
  const card0 = JSON.stringify((await all('cards')).find(c => c.id === 'a'));
  await add('疑問', '糸は、片方が死んでも張られているか <img src=x onerror=alert(1)>'); await add('反証', '独り言の約束がある');
  ok((await p.textContent('#asideHead')) === '近傍 2件' && await p.locator('#aside img').count() === 0 && await p.inputValue('#asideText') === '', 'カードの画面で書き込む。HTML は文字として出す');
  ok(JSON.stringify((await all('cards')).find(c => c.id === 'a')) === card0 && (await all('cards')).length === 4, 'カード自体は書き換えず、枚数も増えない');
  await p.click('#asideSave'); await p.waitForTimeout(100); ok((await all('asides')).length === 2, '空では保存しない');
  // 直す。途中で離れても残る
  await p.fill('#asideText', '新しい書きかけ'); await p.click(li + ':nth-child(1) button:text-is("直す")'); await p.fill('#asideText', '糸は、片方が死んでも残るか'); await p.waitForTimeout(500);
  await p.goto(url + '#card/b'); await p.waitForFunction(() => document.getElementById('asideHead').textContent === '近傍' && !document.getElementById('asideText').value); ok(true, '別のカードに混ざらない');
  await p.goto(url + '#card/a'); await p.reload(); await p.waitForFunction(() => document.getElementById('asideText').value === '新しい書きかけ'); ok(true, '書きかけは、離れても閉じても残る');
  await p.click(li + ':nth-child(1) button:text-is("直す")'); ok(await p.inputValue('#asideText') === '糸は、片方が死んでも残るか', '直している途中の文も残る');
  await p.click('#asideSave'); await until(async () => (await all('asides')).some(a => a.text === '糸は、片方が死んでも残るか')); await p.waitForFunction(() => document.getElementById('asideText').value === '新しい書きかけ'); ok((await all('asides')).length === 2, '直して保存すると、件数は変わらず、書きかけに戻る');
  await p.click(li + ':nth-child(2) button:text-is("直す")'); await p.evaluate(async () => { const s = await import('./js/store.js'), a = (await s.getAll('asides')).find(x => x.type === '反証'); await s.putIfUnchanged('asides', {...a, text: '別の所で直した'}, a.updated); }); await p.fill('#asideText', 'こちらで直した'); await p.click('#asideSave'); await until(async () => (await all('asides')).length === 3);
  { const t = (await all('asides')).map(a => a.text); ok(t.includes('別の所で直した') && t.includes('こちらで直した'), '直す間に別の所で変わっていたら、両方残す'); }
  await p.fill('#asideText', ''); await tall(p, '#aside li button', 'カード'); if (process.env.SHOT) { await p.locator('#cardAside').screenshot({path: process.env.SHOT.replace('.png', '-card.png')}); }

  // FIELD
  await p.evaluate(async t => { await (await import('./js/store.js')).putMany('asides', [...Array(9)].map((_, i) => ({id: 'c' + i, cardId: i < 8 ? 'c' : 'b', type: '着想', text: '架空の着想' + i, created: t, updated: t}))); }, at(20));
  await p.goto(url + '#space'); await p.waitForSelector('#fieldCanvas[data-state=settled]'); ok(await p.getAttribute('#fieldCanvas', 'data-lit') === '3', '書き込みのある札だけが光る'); if (process.env.SHOT) { await p.waitForTimeout(1200); await p.locator('.fieldbox').screenshot({path: process.env.SHOT}); }
  const pick = t => p.evaluate(t => { const s = document.getElementById('fieldPick'); s.value = [...s.options].find(o => o.text.startsWith(t)).value; s.dispatchEvent(new Event('change')); }, t);
  await pick('手帳が'); await p.waitForFunction(s => document.querySelectorAll(s).length === 8, li); await p.waitForTimeout(1500); if (process.env.SHOT) await p.locator('.fieldbox').screenshot({path: process.env.SHOT.replace('.png', '-sel.png')});
  await p.locator('#fieldCanvas').scrollIntoViewIfNeeded(); let hit = false;
  for (const r of [42, 45, 50, 55, 60]) { if (hit) break; const o = await p.locator('#fieldCanvas').boundingBox(); await p.mouse.click(o.x + o.width / 2, o.y + o.height / 2 - r); await p.waitForTimeout(60); hit = await p.locator('#aside li.lit').count() === 1; } ok(hit && (await p.textContent('#fieldSel h2')).includes('手帳が'), '輪の点を押すと、その書き込みを示す（札は選んだまま）');
  await add2(); async function add2() { await p.fill('#asideText', 'FIELD から書いた'); await p.click('#asideSave'); await p.waitForFunction(s => document.querySelectorAll(s).length === 9, li); } ok((await all('asides')).some(a => a.cardId === 'c' && a.text === 'FIELD から書いた') && !(await p.locator('#fieldSel').isHidden()), 'FIELD からも書き込める');
  await tall(p, '#fieldSel #aside li button', 'FIELD');
  // 書いている途中に、ほかの端末のカードが届く
  await p.fill('#asideText', '途中の文'); const q = await ctx.newPage(); await q.goto(url + '#menu'); await q.evaluate(async t => { const s = await import('./js/store.js'), c = (await s.getAll('cards'))[0]; await s.putMany('cards', [{...c, id: 'e', text: '届いた一枚', links: [], created: t, updated: t}]); }, at(30)); await p.waitForFunction(() => [...document.getElementById('fieldPick').options].some(o => o.text.startsWith('届いた')));
  ok(await p.inputValue('#asideText') === '途中の文' && (await p.textContent('#fieldSel h2')).includes('手帳が') && await p.locator('#fieldSel').isVisible(), '書いている途中に届いても、札も文もそのまま'); await q.close(); await p.fill('#asideText', '');
  // カードにする
  await p.click(li + ':has-text("架空の着想3") button:text-is("カードにする")'); await until(async () => (await all('cards')).length === 6); const made = (await all('cards')).find(c => c.text === '架空の着想3');
  ok(made.id === 'c3' && made.links.length === 1 && made.links[0].type === '派生' && made.links[0].to === 'c' && made.conceived && !(await all('asides')).some(a => a.id === 'c3'), 'カードにすると、元のカードとつながり、書いた日時を着想日時に残す');
  await p.waitForFunction(() => document.querySelector('#fieldSel h2')?.textContent.includes('手帳が') && [...document.querySelectorAll('#fieldSelBody li')].some(l => l.textContent.includes('架空の着想3'))); ok(await until(async () => (await p.locator(li).count()) === 8), '選んだまま、新しい札がつながって出る');
  await p.click(li + ':has-text("架空の着想4") button:text-is("消す")'); ok(await until(async () => !(await all('asides')).some(a => a.id === 'c4')) && asked.length === 1, '確かめてから消す');
  const back = await p.evaluate(async () => { const B = await import('./js/backup.js'), b = await B.buildBackup(), T = await import('./js/text.js'); return {n: b.data.asides.length, schema: b.schema, bad: (await B.planImport(JSON.stringify(b))).bad, md: T.cardsMarkdown(b.data.cards, new Map(b.data.cards.map(c => [c.id, c])))}; }); ok(back.n === 11 && back.schema === 9 && !back.bad && !back.md.includes('架空の着想5'), 'バックアップに入り、Markdown には混ざらない（' + back.n + '）');
  // カードを消すと、近傍も消える
  await p.goto(url + '#card/c'); await p.waitForFunction(s => document.querySelectorAll(s).length === 7, li); await p.click('#deleteCard'); await until(async () => !(await all('cards')).some(c => c.id === 'c')); await p.waitForFunction(() => location.hash === '#archive'); ok(asked.at(-1).includes('近傍の書き込み7件') && !(await all('asides')).some(a => a.cardId === 'c'), 'カードを消す前に件数を示し、近傍も消す');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone 幅ではみ出さない'); ok(!errs.length, '例外・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
