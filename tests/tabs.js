// 上端の切り替えメニュー：移動・今いる画面の印・幅ごとの収まり
const {launch, serve, noSplash, ok, finish} = require('./helpers.js');
(async () => {
  const {server, url} = await serve(), b = await launch(), c = await b.newContext({serviceWorkers: 'block'}); await noSplash(c);
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const cur = () => p.evaluate(() => [...document.querySelectorAll('.tabs [aria-current=page]')].map(a => a.textContent).join());
  const at = async s => { await p.waitForSelector(`[data-screen=${s}]:not([hidden])`); };
  await p.goto(url + '#menu'); await at('menu'); ok(await cur() === '', 'MENU ではどれにも印を付けない');
  for (const [name, s] of [['READ', 'read'], ['ARCHIVE', 'archive'], ['BUILD', 'build'], ['TREE', 'tree'], ['FLOW', 'flows'], ['ASK', 'discover'], ['WRITE', 'write']]) { await p.click(`.tabs a:text-is("${name}")`); await at(s); ok(await cur() === name && await p.evaluate(() => document.querySelectorAll('.screen:not([hidden])').length) === 1, name + ' を押すと移り、印が付く'); }
  await p.click('.tabs a:text-is("WRITE")'); await at('write'); await p.fill('#cardNew', '架空のカード'); await p.click('#cardAdd'); await p.waitForSelector('#recentList li a'); await p.click('#recentList li a'); await at('card'); ok(await cur() === 'ARCHIVE', '1枚のカード：親の ARCHIVE に印');
  await p.fill('#cardText', '架空のカードを直した'); await p.click('.tabs a:text-is("TREE")'); await at('tree');
  ok(await p.evaluate(async () => (await (await import('./js/store.js')).getAll('cards'))[0].text) === '架空のカードを直した', '書きかけのカードは、メニューで移っても保存される');
  for (const w of [320, 390, 744, 834, 961, 1024, 1194, 1366]) {
    await p.setViewportSize({width: w, height: 700}); await p.waitForFunction(w => document.querySelector('.tone').classList.contains('up') === (w >= 700), w);
    const r = await p.evaluate(() => { const box = e => e.getBoundingClientRect(), T = [...document.querySelectorAll('.tabs a')], others = [...document.querySelectorAll('.bar > :not(.tabs):not(.status)')].filter(e => e.offsetWidth);
      const hit = T.some(t => others.some(o => { const a = box(t), z = box(o); return a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1; }));
      return {over: document.documentElement.scrollWidth - innerWidth, h: Math.min(...T.map(t => box(t).height)), w: Math.min(...T.map(t => box(t).width)), cut: T.some(t => t.scrollWidth > t.clientWidth + 1), hit}; });
    ok(r.over <= 0 && r.h >= 43.9 && r.w >= 36 && !r.cut && !r.hit, w + 'px：全部見えて、押せる大きさで、重ならない' + (r.over > 0 || r.hit || r.cut ? JSON.stringify(r) : ''));
  }
  ok(!errs.length, 'エラーなし' + errs.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
