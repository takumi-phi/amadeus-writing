// 点検読書の試験: node tests/reading.js （要 Playwright + Chromium）
const fs = require('fs'), os = require('os'), path = require('path');
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch(), errs = [], dialogs = [];
  const ctx = await b.newContext({acceptDownloads: true, viewport: {width: 1024, height: 900}}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs, dialogs);
  const all = () => p.evaluate(async () => (await import('./js/store.js')).getAll('cards'));
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])');

  // WRITE の点検読書：本を決め、種類を選んで書き殴る
  await p.click('#kindReading');
  ok(await p.locator('#readTypes').isVisible() && await p.locator('#readTypes .tag').count() === 7 && await p.locator('#newSource').isVisible(), '点検読書：出典欄と種類（7つ）が出る');
  ok(await p.getAttribute('#readTypes .tag[aria-pressed=true]', 'data-note') === '主張', '既定の種類は主張');
  await tall(p, '#readTypes .tag', '点検読書');
  await p.fill('#cardNew', '発話は行為である'); await p.click('#cardAdd');
  ok((await all()).length === 0 && (await p.textContent('#status')).includes('書名'), '書名がなければ保存しない');
  await p.fill('#newTitle', '言語と行為'); await p.fill('#newAuthor', 'オースティン'); await p.fill('#newPublisher', '講談社学術文庫'); await p.fill('#newLocator', 'p.12');
  await p.click('#cardAdd'); await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 1);
  let cs = await all();
  ok(cs[0].kind === 'reading' && cs[0].note === '主張' && cs[0].source.title === '言語と行為', '主張カードとして本の出典つきで保存');
  ok(await p.inputValue('#newTitle') === '言語と行為' && await p.getAttribute('#readTypes .tag[aria-pressed=true]', 'data-note') === '主張', '書名・種類は次のカードにも残る');
  ok(await p.textContent('#recentHead') === 'この本のカード' && await p.locator('#recentList .rtag').count() === 1, 'その本のカードを下に出す');
  await p.click('#readTypes .tag[data-note=概念]');
  ok((await p.getAttribute('#cardNew', 'placeholder')).includes('概念'), '種類で書き出しの手がかりが変わる');
  await p.fill('#newLocator', ''); await p.fill('#cardNew', '遂行的発言'); await p.press('#cardNew', 'Control+Enter');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 2);
  await p.click('#readTypes .tag[data-note=引用]'); await p.fill('#newLocator', 'p.5'); await p.fill('#cardNew', '約束します'); await p.click('#cardAdd');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 3);
  cs = await all();
  const q = cs.find(c => c.text === '約束します');
  ok(q.kind === 'quote' && q.source.locator === 'p.5', '種類「引用」は引用カードとして保存');
  for (const [t, x] of [['要約', '言語行為論の入門書'], ['構成', '全12講'], ['疑問', '事実確認的発言との区別は保てるか'], ['関連', '差異論の「規定」と比べる']]) {
    await p.click('#readTypes .tag[data-note=' + t + ']'); await p.fill('#cardNew', x); await p.click('#cardAdd'); await p.waitForTimeout(250);
  }
  ok((await all()).length === 7, '7種類で書き殴れる');
  await p.waitForTimeout(500);
  await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#readTypes').isVisible() && await p.getAttribute('#readTypes .tag[aria-pressed=true]', 'data-note') === '関連' && await p.inputValue('#newTitle') === '言語と行為', '再読込しても点検読書の状態が残る');
  // 別の本では一覧が切り替わる
  await p.selectOption('#newBook', '言語と行為'); // 既存の本を選び直せる
  await p.fill('#newTitle', '存在と時間'); await p.waitForTimeout(400);
  ok(await p.locator('#recentList li').count() === 0 && (await p.textContent('#recentEmpty')).includes('この本'), '書名を変えるとその本のカードに切り替わる');
  await p.click('#kindThought'); await p.waitForTimeout(300);
  ok(await p.textContent('#recentHead') === 'RECENT' && await p.locator('#newSource').isHidden(), '思索に戻すと RECENT');

  // MENU → READ → 本
  await p.goto(url + '#menu'); await p.waitForSelector('[data-screen=menu]:not([hidden])');
  ok(await p.locator('.branch[data-to=read]').count() === 1 && await p.locator('#branches .branch').count() === 4, 'MENU に READ');
  await p.click('.branch[data-to=read]'); await p.waitForSelector('[data-screen=read]:not([hidden])');
  ok(await p.locator('#bookList li').count() === 1 && (await p.textContent('#bookList')).includes('主張 1'), 'READ：本ごとの一覧と種類ごとの枚数');
  await p.click('#bookList a'); await p.waitForSelector('[data-screen=book]:not([hidden])');
  ok(await p.textContent('#bookTitle') === '『言語と行為』' && (await p.textContent('#bookMeta')).includes('7枚'), '本の画面');
  const heads = await p.locator('#bookGroups h2').allTextContents();
  ok(heads.join() === '要約,構成,主張,引用,概念,疑問,関連', '種類ごとにまとめる（要約から）');
  await tall(p, '#bookTypes .tag', '本ごとのカード');
  await p.click('#bookTypes .tag[data-t=疑問]');
  await p.waitForFunction(() => document.querySelectorAll('#bookGroups h2').length === 1, null, {timeout: 3000}).catch(() => {});
  ok(await p.locator('#bookGroups li').count() === 1, '種類で絞り込める');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#bookMd')]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aws-r-')), 'b.md'); fs.copyFileSync(await d.path(), f);
  const md = fs.readFileSync(f, 'utf8');
  ok(md.includes('# 『言語と行為』') && md.includes('## 疑問') && md.includes('- 「約束します」（p.5）'), '本の Markdown');
  await p.click('#bookWrite'); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#readTypes').isVisible() && await p.inputValue('#newTitle') === '言語と行為' && await p.inputValue('#newPublisher') === '講談社学術文庫', '「この本で書く」で WRITE の点検読書へ');
  await p.goto(url + '#read'); await p.waitForSelector('[data-screen=read]:not([hidden])');
  await p.click('#readNew'); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.inputValue('#newTitle') === '' && await p.getAttribute('#readTypes .tag[aria-pressed=true]', 'data-note') === '要約', '「新しい本を読む」は空の書名・要約から');

  // カード画面で種類を直す・ARCHIVE で絞り込む
  const r = (await all()).find(c => c.text === '遂行的発言');
  await p.goto(url + '#card/' + r.id); await p.waitForSelector('[data-screen=card]:not([hidden])');
  ok(await p.locator('#cardNote').isVisible() && await p.inputValue('#cardNote') === '概念', 'カード画面に種類');
  await p.selectOption('#cardNote', '主張'); await p.waitForTimeout(500);
  ok((await all()).find(c => c.id === r.id).note === '主張', '種類を直せる');
  await p.goto(url + '#archive'); await p.waitForSelector('[data-screen=archive]:not([hidden])');
  await p.click('#folderChips .tag:has-text("点検読書")'); await p.waitForTimeout(300);
  ok(await p.locator('#timeline li').count() === 6, 'ARCHIVE：点検読書で絞り込める');

  // iPhone 幅
  const ph = await b.newContext({viewport: {width: 375, height: 700}, isMobile: true, hasTouch: true}); await noSplash(ph);
  const P = await ph.newPage(); watch(P, origin, errs, dialogs);
  await P.goto(url); await P.waitForSelector('[data-screen=write]:not([hidden])'); await P.click('#kindReading');
  for (const h of ['', '#menu', '#read']) { if (h) { await P.goto(url + h); await P.waitForTimeout(450); } ok(await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone幅ではみ出さない ' + (h || '# 点検読書')); }

  ok(errs.length === 0, '例外なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})();
