// 文章の中の数式の試験: node tests/math.js （要 Playwright + Chromium）
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
(async () => {
  const {server, url} = await serve(), origin = url.replace(/\/$/, ''), b = await launch(), errs = [], ctx = await b.newContext(); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs); await p.goto(url + ''); const box = '#cardNew'; await p.waitForSelector(box);
  const val = () => p.inputValue(box), find = s => p.evaluate(s => TeXText.find(s).map(x => (x.block ? 'B:' : '') + x.tex), s);
  ok((await find('式$E=mc^2$と$$x$$と\\(a\\)')).join('|') === 'E=mc^2|B:x|a', '文の中と独立した行の数式を拾う');
  ok(!(await find('$5 と $10、$100と$200、\\$5、a $x')).length, '金額や閉じていない $ は数式にしない');
  ok(await p.evaluate(() => TeXText.cut('ab$x+y$cd', 4) === 'ab$x+y$…'), '見出しは数式の途中で切らない');
  ok(await p.evaluate(() => !globalThis.katex), '数式がないうちは部品を読まない');
  await p.fill(box, '前 $x^2$ 後'); await p.waitForSelector('.tex-view .tex math'); ok(await val() === '前 $x^2$ 後', '下見に数式が出て、本文は LaTeX のまま');
  await p.click('.tex-view .tex'); ok(await p.inputValue('.tex-box textarea') === 'x^2', '下見の数式を押すと小窓で開く');
  await p.fill('.tex-box textarea', '\\frac{1}{2}'); ok(await p.locator('.tex-out math mfrac').count() === 1, '打つとすぐ数式が見える');
  await p.press('.tex-box textarea', 'Enter'); ok(await val() === '前 $\\frac{1}{2}$ 後', 'Enter で書き換わる'); await p.keyboard.press('Control+z'); ok(await val() === '前 $x^2$ 後', '取り消しが効く');
  await p.evaluate(s => { const t = document.querySelector(s); t.focus(); t.setSelectionRange(0, 0); }, box); await p.keyboard.press('Control+Shift+E'); await p.keyboard.type('\\alpha'); await p.click('.tex-box [data-a=ok]'); ok(await val() === '$\\alpha$前 $x^2$ 後', 'ショートカットで足せる');
  await p.keyboard.press('Control+Shift+E'); await p.keyboard.type('zz'); await p.keyboard.press('Escape'); ok(!(await val()).includes('zz') && !await p.locator('.tex-box').isVisible(), 'Esc でやめると何も変わらない');
  await p.fill(box, '壊れた $\\frac{a$ 式'); await p.waitForSelector('.tex-view .bad'); ok((await p.textContent('.tex-view .bad')) === '$\\frac{a$', '書き間違いは書いたまま見せる');
  await p.fill(box, '見出し $y^3$'); await p.click('#cardAdd'); await p.waitForSelector('#recentList .tex math'); ok(true, '保存した一覧にも数式で出る');
  await p.setViewportSize({width: 320, height: 800}); await p.fill(box, '長い $a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+b_1+b_2+b_3+b_4+b_5=0$ 式'); await p.waitForSelector('.tex-view .wide');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320px でも長い数式が画面からはみ出さない');
  // フロー：数式を描いた後の高さで並べ、一手の中に収める
  await p.setViewportSize({width: 390, height: 800}); await p.goto(url + '#flows'); await p.fill('#newFlowTitle', '流れ'); await p.click('#newFlow'); await p.click('#flFirst'); await p.fill('#flT', '式\n$$P(A)=\\frac{1}{1+e^{-\\Delta E/kT}}$$'); await p.click('[data-fl=ok]'); await p.waitForSelector('.fn .tex math'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => { const f = document.querySelector('.fn'), a = f.getBoundingClientRect(), m = f.querySelector('math').getBoundingClientRect(), q = document.querySelector('.fp').getBoundingClientRect(); const t = f.querySelector('.tex.block'); return t.scrollWidth <= t.clientWidth && m.right <= a.right && m.left >= a.left && q.top >= a.bottom - 1; }), 'フローの数式が一手に収まり、+ と重ならない');
  ok(!errs.length, 'エラー・CSP違反・外部通信なし ' + errs.join(' / ')); await b.close(); server.close(); finish();
})();
