// 理論の強さ（根拠の道筋）の試験: node tests/strength.js （要 Playwright + Chromium）。カードはすべて架空
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const day = n => new Date(Date.UTC(2026, 11, n)).toISOString();
const mk = (id, n, text, links = [], book = '') => ({id, text, created: day(n), updated: day(n), kind: book ? 'quote' : 'thought', note: '', source: {author: '', title: book, publisher: '', locator: ''}, conceived: '', folders: [], origin: null, links: links.map(([type, to, x = {}]) => ({type, to, at: day(n), ...x}))});
(async () => {
  const {strengths, growth, ringWidth} = await import('../js/strength.js'), {NORMALIZE, migrate, SCHEMA} = await import('../js/schema.js');
  const T = mk('T', 1, '約束は行為である'), n = (cards, id = 'T') => strengths(cards).get(id)?.n, G = '根拠';
  const books = [1, 2, 3, 4, 5].map(i => mk('q' + i, 1 + i, '引用' + i, [[G, 'T']], i % 2 ? '架空の本' : '『架空の 本』'));
  ok(n([T, ...books]) === 1 && strengths([T, ...books]).get('T').paths[0].why.includes('同じ本'), '受入1：同じ本の引用を5枚つないでも1本');
  ok(n([T, ...books, ...[1, 2].map(i => mk('w' + i, 8, '読み' + i, [[G, 'T']])).map((c, i) => c), mk('q9', 7, '引用9', [[G, 'w1'], [G, 'w2']], '架空の本')]) === 1, '受入1：思索を挟んでも、同じ本に行き着くなら1本');
  const two = [T, mk('a', 2, '前提A', [[G, 'T']]), mk('b', 3, '前提B', [[G, 'T']], '別の本')];
  ok(n(two) === 2 && strengths(two).get('T').paths.map(p => p.cards.join()).join('|') === 'a|b', '受入2：異なる前提は2本と数え、内訳を分ける');
  const marked = [T, two[2], mk('a', 2, '前提A', [[G, 'T', {same: 'b'}]])];
  ok(n(marked) === 1 && strengths(marked).get('T').paths[0].why.includes('印'), '受入1：言い換えの印でまとまる');
  const o = (x, k = 5) => mk('o', k, '反例', [['反論', 'T', x]]);
  ok(n([...two, o({})]) === 2 && n([...two, o({}), mk('o2', 6, '反例2', [['矛盾', 'T']])]) === 2 && strengths([...two, o({})]).get('T').against[0].answer === '', '反論を置いただけでは増えも減りもしない');
  ok(n([...two, o({answer: '維持', why: '理由', answered: day(6)})]) === 2 && n([...two, o({answer: '修正', why: '理由', answered: day(6)})]) === 2, '受入3：維持・修正は太さに足さない');
  const fall = [...two, o({answer: '棄却', why: '理由', answered: day(6)})];
  ok(n(fall) === 0 && strengths(fall).get('T').fallen && strengths(fall).get('T').paths.length === 2, '受入3：棄却した結論は太くせず、根拠は残る');
  ok(growth(fall, 'T').map(g => g.n + (g.fallen ? 'x' : '')).join() === '1,2,0x' && growth(fall, 'T')[2].at === day(6), '受入3：移り変わりを日付でたどれる');
  ok(n([...two, mk('p', 4, '前提Aへの反例', [['反論', 'a', {answer: '棄却', why: '理由', answered: day(5)}]])]) === 1, '棄却した前提に依る道筋は数えない');
  const loop = [mk('T', 1, '結論', [[G, 'x']]), mk('x', 2, '前提', [[G, 'T']])]; ok(n(loop) === 0 && strengths(loop).get('T').out[0].why.includes('輪'), '循環した根拠は数えない');
  ok(strengths([T, mk('z', 2, '補足', [['補足', 'T'], ['派生', 'T'], ['類似', 'T']])]).get('T') === undefined && ringWidth(null) === 0 && ringWidth({assessed: true, n: 0}) > 0, 'ほかの関係は数えない。未評価と0本は別');
  ok(ringWidth({assessed: true, n: 6}) === ringWidth({assessed: true, n: 60}), '太さは頭打ちになる');
  const many = [T, ...Array.from({length: 1500}, (_, i) => mk('m' + i, 2, '甲' + i, [[G, i ? 'm' + (i >> 1) : 'T']]))], t0 = Date.now(); strengths(many); const ms = Date.now() - t0; ok(ms < 3000, '1500枚の根拠の木 ' + ms + 'ms');
  const c = NORMALIZE.cards({...two[1], links: [{type: G, to: 'T', at: '', same: 'b', answer: '維持'}, {type: '反論', to: 'T', at: '', answer: '変', same: 'b'}, {type: '反論', to: 'T', at: '', answer: '維持', why: 3}]});
  ok(c.links[0].same === 'b' && !('answer' in c.links[0]) && !('answer' in c.links[1]) && !('same' in c.links[1]) && c.links[2].why === '' && migrate({schema: 8, data: {}}).schema === SCHEMA, '印と応答の形を整え、schema 8 も読める');

  const {server, url} = await serve(), b = await launch(), errs = [];
  const S = [T, mk('a', 2, '前提A：言えば責めを負う', [[G, 'T']]), mk('a2', 3, '前提Aの言い換え', [[G, 'T']]), mk('b', 4, '前提B：引用', [[G, 'T']], '架空の本'), mk('c', 5, '前提C：引用', [[G, 'T']], '架空の本'), mk('o', 6, '反例：冗談の約束', [['反論', 'T']]), mk('k', 7, '未評価の中心'), mk('k1', 8, '枝1', [['派生', 'k']]), mk('k2', 9, '枝2', [['派生', 'k']])];
  const ctx = await b.newContext({viewport: {width: 390, height: 844}, colorScheme: 'dark', deviceScaleFactor: process.env.SHOT ? 2 : 1}); await noSplash(ctx); const p = await ctx.newPage(), dialogs = []; watch(p, url.replace(/\/$/, ''), errs, dialogs);
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])'); await p.evaluate(async cs => { await (await import('./js/store.js')).putMany('cards', cs); }, S);
  await p.goto(url + '#field/T'); await p.waitForSelector('#fieldCanvas[data-state=settled]', {timeout: 9000});
  const text = () => p.textContent('.power'), wait = s => p.waitForFunction(s => document.querySelector('.power')?.textContent.includes(s), s, {timeout: 5000}), shot = async n => { if (process.env.SHOT) { await p.waitForTimeout(700); await p.screenshot({path: process.env.SHOT + '/power-' + n + '.png', fullPage: true}); } };
  ok((await text()).includes('道筋：3本') && (await text()).includes('同じ本『架空の本』') && (await text()).includes('未応答 1'), '札を選ぶと内訳と未応答の反論が出る');
  await shot('before'); const wide = await p.getAttribute('#fieldCanvas', 'data-rings');
  const yaw = () => p.evaluate(() => document.getElementById('fieldCanvas').dataset.state);
  await p.locator('.power .path select').first().selectOption({index: 1}); await wait('道筋：2本');
  ok((await text()).includes('「同じ前提」の印') && await p.getAttribute('#fieldCanvas', 'data-rings') !== wide && await yaw() === 'settled', '言い換えの印で1本にまとまり、輪が細くなる。場は作り直さない');
  await p.click('.power button:has-text("印を外す")'); await wait('道筋：3本'); ok(true, '印を外すと戻る');
  await p.selectOption('.power select[aria-label=反論への応答]', '棄却'); await p.click('.power button:has-text("記録")');
  ok((await text()).includes('道筋：3本') && (await p.textContent('#status')).includes('理由'), '理由なしでは応答を記録しない');
  await p.fill('.power input[aria-label=応答の理由]', '冗談には責めが生じない'); await p.click('.power button:has-text("記録")'); await wait('棄却した結論');
  ok((await text()).includes('移り変わり') && (await text()).includes('棄却'), '棄却と移り変わりが出る'); await shot('fallen');
  await p.selectOption('.power select[aria-label=反論への応答]', '維持'); await p.click('.power button:has-text("記録")'); await wait('道筋：3本'); ok(!(await text()).includes('未応答 1'), '維持に改めると戻り、未応答が消える'); await shot('kept');
  for (const w of [320, 390, 820]) { await p.setViewportSize({width: w, height: 844}); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), w + 'px で横にはみ出さない'); }
  ok(await p.evaluate(() => [...document.querySelectorAll('.power select,.power input')].every(e => parseFloat(getComputedStyle(e).fontSize) >= 16) && [...document.querySelectorAll('.power button,.power select')].every(e => e.getBoundingClientRect().height >= 44)), '入力欄16px以上・押す所44px以上');
  await p.selectOption('#fieldPick', {label: '未評価の中心'}); await wait('未評価'); ok((await text()).includes('弱いという意味ではない'), '未評価を弱いと言わない');
  if (process.env.SHOT) { await p.setViewportSize({width: 1024, height: 1100}); await p.click('#fieldHome'); for (const [h, t] of [['#field', 'dark'], ['#space', 'dark'], ['#field', 'light']]) { await p.emulateMedia({colorScheme: t, reducedMotion: 'reduce'}); await p.goto(url + h); await p.waitForTimeout(1500); await p.screenshot({path: process.env.SHOT + '/power-all' + h.slice(1) + t + '.png'}); } }
  await p.goto(url + '#card/a'); await p.waitForSelector('[data-screen=card]:not([hidden])'); ok(await p.locator('#linkType option', {hasText: '根拠'}).count() === 1, 'カード画面で「根拠」を選べる');
  const back = await p.evaluate(async () => { const B = await import('./js/backup.js'), b = await B.buildBackup(); return {schema: b.schema, l: b.data.cards.find(c => c.id === 'o').links[0]}; });
  ok(back.schema === 9 && back.l.answer === '維持' && back.l.why === '冗談には責めが生じない' && back.l.answered, '応答がバックアップに入る');
  ok(!errs.length, '例外・外部通信なし ' + errs.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.error(e); process.exit(1); });
