// 世界線の試験: node tests/lines.js （計算は Node、画面は Playwright + Chromium）。カードは架空
const {serve, launch, ok, finish, watch, freshPage, tall} = require('./helpers.js');
(async () => {
  const S = await import('../js/schema.js'), W = await import('../js/lines.js'), {lineCards} = await import('./lines-cards.mjs'), cards = lineCards(S.newCard), m = W.buildLines(cards);
  const id = i => m.cards[i].id.replace('sample-', ''), names = l => l.map(s => m.strands[s].name).join('・');
  ok(m.strands.map(s => s.name).join() === '倫理,化学,言語,教育,音楽' && m.loose.map(id).join() === 'n1,n2', 'フォルダごとに一本の線になり、フォルダのないカードは乗らない');
  ok(m.points.map(p => id(p.i) + ':' + names(p.strands)).join(' ') === 'x1:化学・教育 c3:化学・言語 e4:倫理・教育 x2:倫理・言語', '収束点は、両方に入れたカードと、別の思索と関係で結んだカードだけ');
  ok(m.near.some(n => names([n.sa, n.sb].sort()) === '言語・音楽' && n.words.includes('沈黙')) && !m.points.some(p => names(p.strands).includes('音楽')), '語が似ているだけの線は接近にとどめ、収束点にしない');
  ok(JSON.stringify(W.layLines(W.buildLines([...cards].reverse()), 360).lines) === JSON.stringify(W.layLines(m, 360).lines), '渡す順が変わっても、同じ図になる');
  const no = W.buildLines(cards, {rejected: m.near.map(n => [m.cards[n.a].id, m.cards[n.b].id].sort().join('|'))}); ok(!no.near.some(n => m.near.some(o => o.a === n.a && o.b === n.b)), 'TREE で外した候補は、接近にも出ない');
  const soft = cards.map(c => ({...c, links: c.links.map(l => ({...l, type: '関係未確定'}))})), u = W.buildLines(soft); ok(u.points.length === 2 && u.near.some(n => n.unsure), '関係未確定は交わったと数えず、接近に出す');
  const same = W.buildLines([S.newCard('a', {id: 'a', folders: ['倫理/約束']}), S.newCard('b', {id: 'b', folders: ['倫理/責任'], links: [{type: '根拠', to: 'a'}]})]); ok(same.strands.length === 1 && !same.points.length, '下の階層は同じ線にまとまり、同じ線の中の関係は収束点にしない');
  for (const w of [320, 800]) { const L = W.layLines(m, w), bad = m.points.filter(p => L.order.some(s => !p.strands.includes(s) && Math.abs(L.lane[s] - L.at.get(p.i).y) < 20)); ok(!bad.length, w + 'px：収束点を、関係のない線の上に置かない'); }
  { const many = Array.from({length: 600}, (_, i) => S.newCard('架空の文 ' + i + ' 記録' + i % 37, {id: 'k' + i, created: new Date(1e12 + i * 1e6).toISOString(), folders: ['分野' + i % 12], links: i > 20 && i % 9 === 0 ? [{type: '派生', to: 'k' + (i - 13)}] : []})), t = Date.now(), L = W.layLines(W.buildLines(many), 360); ok(Date.now() - t < 4000 && L.order.length === 12 && L.lines.every(l => l.pts.every(p => Number.isFinite(p.x + p.y))), '600枚・12本でも計算できる（' + (Date.now() - t) + 'ms）'); }

  const {server, url} = await serve(), b = await launch(), errs = [], p = await freshPage(b, {viewport: {width: 390, height: 844}, serviceWorkers: 'block'}); watch(p, url.replace(/\/$/, ''), errs);
  const at = async () => { await p.evaluate(() => { location.hash = '#lines'; }); await p.waitForSelector('[data-screen=lines]:not([hidden])'); }, txt = s => p.textContent(s);
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])'); await at(); await p.waitForFunction(() => document.querySelector('#linesInfo').textContent); ok((await txt('#linesInfo')).includes('まだ線がない'), 'フォルダがなければ、作り方を示す');
  await p.evaluate(async c => { await (await import('./js/store.js')).putMany('cards', c); }, cards); await p.evaluate(() => { location.hash = '#tree'; }); await p.waitForSelector('[data-screen=tree]:not([hidden])'); await p.click('[data-screen=tree] a[href="#lines"]'); await p.waitForSelector('#linesBox svg');
  ok(await p.locator('.wlline').count() === 5 && await p.locator('.wlpoint').count() === 4 && (await txt('#linesInfo')).includes('収束点 4'), 'TREE から行け、最初は線と収束点を示す'); await tall(p, '#linesBox svg', '世界線');
  if (process.env.SHOT) { await p.waitForTimeout(700); await p.screenshot({path: process.env.SHOT + 'all.png', fullPage: true}); }
  await p.click('#linesChips button:has-text("化学")'); ok((await txt('#linesSel')).includes('触媒は自分を') && !(await txt('#linesSel')).includes('約束は、守る'), '線を選ぶと、その思索のカードだけが出る'); if (process.env.SHOT) await p.screenshot({path: process.env.SHOT + 'one.png', fullPage: true});
  await p.click('#linesChips button:has-text("化学")'); ok(await p.locator('#linesSel').isHidden(), 'もう一度押すと、全体に戻る');
  await p.locator('.wlpoint').nth(1).locator('.wlhit').click(); ok((await txt('#linesSel')).includes('の派生として結んである') && (await txt('#linesSel')).includes('名づけると'), '図の収束点を押すと、どう交わったかが出る'); if (process.env.SHOT) await p.screenshot({path: process.env.SHOT + 'point.png', fullPage: true});
  await p.locator('#linesList button', {hasText: '音楽'}).first().click(); ok((await txt('#linesSel')).includes('まだ交わっていない'), '接近は、交わっていないと示す');
  await p.locator('#linesList button', {hasText: '約束という言葉'}).click(); await p.click('#linesSel > a'); await p.waitForSelector('[data-screen=card]:not([hidden])'); ok(await p.inputValue('#cardText') === cards.find(c => c.id === 'sample-x2').text, '収束点からカードを開ける');
  for (const w of [320, 390, 834, 1194]) { await p.setViewportSize({width: w, height: 800}); await at(); await p.waitForTimeout(150); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-screen=lines] .viewseg a')].every(a => a.scrollWidth <= a.clientWidth + 1)), w + 'px：横にはみ出さない'); }
  if (process.env.SHOT) { await p.locator('#linesChips button').first().click(); await p.locator('#linesChips button').first().click(); await p.emulateMedia({colorScheme: 'dark'}); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(700); await p.screenshot({path: process.env.SHOT + 'wide.png'}); }
  ok(!errs.length, 'エラー・想定外の通信なし ' + errs.join(' / ')); await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + (e.stack || e.message)); process.exit(1); });
