// 画面の通し試験: node tests/smoke.js （要 Playwright + Chromium）
const fs = require('fs'), os = require('os'), path = require('path');
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch();
  const errs = [], dialogs = [];
  const all = (pg, s) => pg.evaluate(async s => (await import('./js/store.js')).getAll(s), s);

  // ---- 起動演出のあと、すぐ書ける ----
  const ctx = await b.newContext({viewport: {width: 1024, height: 800}, acceptDownloads: true});
  const p = await ctx.newPage(); watch(p, origin, errs, dialogs);
  await p.goto(url);
  await p.waitForSelector('#splash:not([hidden])');
  ok(await p.locator('#splash .sub').textContent() === 'WRITING SYSTEM', '起動演出（Amadeusと同じ信号線とロゴ）');
  await p.waitForSelector('#splash', {state: 'hidden', timeout: 5000});
  ok(await p.locator('[data-screen=write]').isVisible(), '演出のあと最初に WRITE（カード）が出る');
  ok(await p.evaluate(() => document.activeElement.id) === 'cardNew', '本文欄にフォーカスがあり、すぐ書ける');
  ok(await p.locator('#menuLink').isVisible() && await p.locator('#branches').isHidden(), 'ほかの機能は MENU に格納');
  await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#splash').isHidden(), '開いている間の再読込では演出を出さない');

  // ---- 本文だけで一枚 ----
  await p.click('#cardAdd');
  ok((await all(p, 'cards')).length === 0, '空のカードは保存しない');
  await p.fill('#cardNew', '読書だってそうだ\n過去の哲学者との対話だよ');
  await p.click('#cardAdd');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 1);
  ok(await p.inputValue('#cardNew') === '', '保存すると欄が空になり、続けて書ける');
  await p.fill('#cardNew', '本に向かって「君は私を誤解している」と言ったら、私は誰の返事を待っているのだろう。');
  await p.press('#cardNew', 'Control+Enter');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 2);
  ok(true, 'Ctrl+Enter でも保存できる');
  // 書きかけは閉じても残る
  await p.fill('#cardNew', '相手が自分についてくることができる環境であるのならば');
  await p.waitForTimeout(600);
  await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.inputValue('#cardNew') === '相手が自分についてくることができる環境であるのならば', 'SAVE前の書きかけは再読込しても残る');
  await p.click('#cardAdd'); await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 3);
  await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.inputValue('#cardNew') === '', '保存した書きかけは戻ってこない');
  let cards = await all(p, 'cards');
  ok(cards.length === 3 && cards.every(c => c.folders.length === 0 && c.created), '未分類のまま、作成日時つきで保存');
  const [c1, c2, c3] = [...cards].sort((a, b) => a.created.localeCompare(b.created));

  // ---- MENU（Branch Resolve） ----
  await p.click('#menuLink'); await p.waitForSelector('[data-screen=menu]:not([hidden])');
  ok(await p.locator('#branches .branch').count() === 4, 'MENU は4択');
  await p.click('.branch[data-to=archive]');
  await p.waitForTimeout(150);
  ok(await p.evaluate(() => location.hash) === '#menu' && await p.locator('.branch.chosen').count() === 1, '選んだ項目だけ残してから遷移');
  await p.waitForSelector('[data-screen=archive]:not([hidden])');
  ok(await p.locator('#timeline li').count() === 3 && await p.locator('#timeline .day').count() === 1, 'ARCHIVE：日付ごとのタイムライン');
  await p.fill('#q', '誤解'); await p.waitForTimeout(250);
  ok(await p.locator('#timeline li').count() === 1, 'ARCHIVE：検索');
  await p.fill('#q', '');

  // ---- カード：フォルダ・関係・版の履歴 ----
  await p.goto(url + '#card/' + c1.id); await p.waitForSelector('[data-screen=card]:not([hidden])');
  await p.fill('#cardFolders', '対話 哲学/読書');
  await p.fill('#cardText', '読書だってそうだ\n過去の哲学者との対話だよ（推敲）');
  await p.waitForTimeout(900);
  let s1 = (await all(p, 'cards')).find(c => c.id === c1.id);
  ok(s1.text.endsWith('（推敲）') && s1.folders.join() === '対話,哲学/読書' && s1.created === c1.created, '本文・フォルダを自動保存し、作成日時は固定');
  let revs = await all(p, 'revisions');
  ok(revs.length === 1 && revs[0].text === c1.text && revs[0].cardId === c1.id, '書き換える前の本文を版として残す');
  await p.fill('#cardText', s1.text + '！'); await p.waitForTimeout(900);
  ok((await all(p, 'revisions')).length === 1, '同じ編集の続きでは版を増やさない');
  ok(await p.locator('#revList details').count() === 1, '版の履歴を表示');
  await p.selectOption('#linkType', '派生'); await p.selectOption('#linkTo', c2.id); await p.click('#addLink');
  await p.waitForTimeout(300);
  ok((await all(p, 'cards')).find(c => c.id === c1.id).links[0].to === c2.id, '関係をつなぐ');
  await p.fill('#replyText', '対話は相互的でなければならないのか'); await p.selectOption('#replyType', '反論'); await p.click('#replyAdd');
  await p.waitForFunction(() => [...document.querySelectorAll('#cardIncoming li')].some(l => l.textContent.includes('反論')));
  await tall(p, '.rels .small-btn', 'カード');
  ok((await all(p, 'cards')).length === 4, '書き足す：反論を別の一枚として残す');
  await p.goto(url + '#archive'); await p.waitForSelector('[data-screen=archive]:not([hidden])');
  await tall(p, '#folderChips .tag', 'カード一覧');
  await p.click('#folderChips .tag[data-f="哲学"]'); await p.waitForTimeout(300);
  ok(await p.locator('#timeline li').count() === 1, 'フォルダの上位階層で絞り込める');
  await p.click('#folderChips .tag[data-f="哲学"]');

  // ---- BUILD：断章集 ----
  await p.goto(url + '#build'); await p.waitForSelector('[data-screen=build]:not([hidden])');
  await p.fill('#newWorkTitle', '対話するという贅沢'); await p.click('#newWork');
  await p.waitForSelector('[data-screen=work]:not([hidden])');
  const wid = (await p.evaluate(() => location.hash)).split('/')[1];
  for (const [i, c] of [c1, c2, c3].entries()) { await p.selectOption('#addCardSel', c.id); await p.click('#addCardBtn'); await p.waitForFunction(n => document.querySelectorAll('#sections > li').length === n, i + 1); }
  ok(await p.locator('#sections > li').count() === 3, 'カードを節として加える');
  await tall(p, '#sections .ops button', '篇');
  await p.locator('#sections > li').nth(0).getByText('次の節と結合').click(); await p.waitForTimeout(300);
  ok(await p.locator('#sections > li').count() === 2 && await p.locator('#sections > li').nth(0).locator('.c').count() === 2, '二枚で一節にする');
  await p.locator('#sections > li').nth(1).getByText('↑').click(); await p.waitForTimeout(300);
  ok((await p.locator('#sections > li').nth(0).textContent()).includes('相手が'), '節を並べ替える');
  await p.fill('#insertText', 'それでも読書を対話と呼ぶのはなぜか'); await p.selectOption('#insertPos', '1'); await p.click('#insertBtn');
  await p.waitForFunction(() => document.querySelectorAll('#sections > li').length === 3);
  ok((await p.locator('#sections > li').nth(1).textContent()).includes('それでも'), '書き足す：二つの節の間に差し込む');
  await p.locator('#sections > li').nth(2).getByText('最後の一枚を分ける').click(); await p.waitForTimeout(300);
  ok(await p.locator('#sections > li').count() === 4, '節を分ける');
  ok((await p.textContent('#fragPreview')).includes('§4'), '断章版のプレビュー');
  await p.waitForTimeout(800);
  let w = (await all(p, 'works')).find(x => x.id === wid);
  ok(w.sections.length === 4 && w.sections[1].cards.length === 1, '篇の並びを保存');

  // ---- 随筆に展開・思索に戻す ----
  await p.click('#tabEssay'); await p.click('#essaySeed');
  await p.waitForSelector('#essayBody:not([hidden])');
  const seed = await p.inputValue('#essayText');
  ok(seed.startsWith('相手が') && seed.includes('それでも'), '随筆に展開：節を段落としてつなぐ');
  await p.fill('#essayText', seed + '\n\n貴族とは何か。');
  await p.waitForTimeout(900);
  w = (await all(p, 'works')).find(x => x.id === wid);
  ok(w.draft.endsWith('貴族とは何か。') && w.draftFrom.length === 4, '草稿を保存し、参照元を残す');
  ok(!(await all(p, 'cards')).some(c => c.text.includes('貴族')), '草稿の修正は元のカードに波及しない');
  await p.evaluate(() => { const t = document.getElementById('essayText'); t.focus(); t.setSelectionRange(t.value.length - 7, t.value.length); t.dispatchEvent(new Event('select')); });
  await p.fill('#askText', '対話以前に誰も明示していなかった思想は誰に帰属するのか'); await p.click('#askAdd');
  await p.waitForTimeout(300);
  const ask = (await all(p, 'cards')).find(c => c.origin);
  ok(ask && ask.origin.workId === wid && ask.origin.quote === '貴族とは何か。', '思索に戻す：問いをカードにし、発端の一節を残す');
  await p.goto(url + '#card/' + ask.id); await p.waitForSelector('#cardOrigin:not([hidden])');
  ok((await p.textContent('#cardOrigin')).includes('貴族とは何か。'), 'カードから発端の篇と一節へ戻れる');
  await p.goto(url + '#card/' + c1.id); await p.waitForSelector('[data-screen=card]:not([hidden])');
  ok((await p.textContent('#cardWorks')).includes('対話するという贅沢'), 'カードから収録先の篇を辿れる');

  // ---- DISCOVER・EXPORT ----
  await p.goto(url + '#discover'); await p.waitForSelector('[data-screen=discover]:not([hidden])');
  ok((await p.textContent('#discoverList')).includes('反論・矛盾が向けられたカード1件'), 'DISCOVER：端末内の集計');
  await p.goto(url + '#export'); await p.waitForSelector('[data-screen=export]:not([hidden])');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aws-'));
  const save = async (sel, name) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); const f = path.join(dir, name); fs.copyFileSync(await d.path(), f); return fs.readFileSync(f, 'utf8'); };
  const frag = await save('#mdFrag', 'f.md'), essay = await save('#mdEssay', 'e.md'), allmd = await save('#mdCards', 'c.md');
  ok(frag.includes('§4') && essay.includes('貴族とは何か。') && allmd.includes('反論 →'), 'Markdown：断章版・随筆版・全カード');
  const json = await save('#json', 'b.json');
  ok(JSON.parse(json.replace(/^\uFEFF/, '')).app === 'amadeus-writing', 'JSONバックアップ');
  await p.fill('#importText', '# 一\n本文一\n---\n二\n\n## 三\n本文三');
  await p.selectOption('#importMode', 'heading'); await p.fill('#importFolders', '取込');
  await p.click('#importBtn'); await p.waitForTimeout(300);
  const imp = (await all(p, 'cards')).filter(c => c.folders.includes('取込')).sort((a, b) => a.created.localeCompare(b.created));
  ok(imp.length === 3 && imp[0].text === '一\n本文一' && imp[2].text === '三\n本文三', '取り込み：見出しごとにカードにし、順序を保つ');

  // 別環境に復元
  const ctxR = await b.newContext(); await noSplash(ctxR);
  const R = await ctxR.newPage(); watch(R, origin, errs, dialogs);
  await R.goto(url + '#export'); await R.waitForSelector('[data-screen=export]:not([hidden])');
  await R.setInputFiles('#file', path.join(dir, 'b.json')); await R.waitForTimeout(500);
  const rc = await all(R, 'cards'), rw = await all(R, 'works'), rr = await all(R, 'revisions');
  ok(rc.length === 6 && rw.length === 1 && rr.length === 1 && rw[0].draft.endsWith('貴族とは何か。'), 'JSONから別環境に復元（カード・篇・版）');

  // ---- iPhone 幅：横にはみ出さない ----
  const ph = await b.newContext({viewport: {width: 375, height: 700}, isMobile: true, hasTouch: true}); await noSplash(ph);
  const P = await ph.newPage(); watch(P, origin, errs, dialogs);
  for (const h of ['', '#menu', '#archive', '#build', '#export']) {
    await P.goto(url + h); await P.waitForTimeout(450);
    ok(await P.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone幅ではみ出さない ' + (h || '#'));
  }
  ok(await P.evaluate(() => [...document.querySelectorAll('textarea,input,select')].every(e => parseFloat(getComputedStyle(e).fontSize) >= 16)), '入力欄は16px以上');

  ok(errs.length === 0, '例外・CSP違反・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close();
  finish();
})();
