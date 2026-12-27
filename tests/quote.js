// 引用カードの試験: node tests/quote.js （要 Playwright + Chromium）
const fs = require('fs'), os = require('os'), path = require('path');
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
(async () => {
  const {server, url} = await serve();
  const origin = url.replace(/\/$/, '');
  const b = await launch(), errs = [], dialogs = [];
  const ctx = await b.newContext({acceptDownloads: true}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, origin, errs, dialogs);
  const all = () => p.evaluate(async () => (await import('./js/store.js')).getAll('cards'));
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#newSource').isHidden(), '既定は思索。出典欄は出ない');

  // 引用に切り替え、出典つきで保存。出典は次の引用にも残る
  await p.click('#kindQuote');
  ok(await p.locator('#newSource').isVisible() && (await p.getAttribute('#cardNew', 'placeholder')).includes('文献'), '引用に切り替えると出典欄が出る');
  await p.fill('#newAuthor', 'ウィトゲンシュタイン'); await p.fill('#newTitle', '哲学探究'); await p.fill('#newLocator', '§43');
  await p.fill('#cardNew', '語の意味とは、言語におけるその使用である。');
  await p.click('#cardAdd'); await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 1);
  let cs = await all();
  ok(cs[0].kind === 'quote' && cs[0].source.title === '哲学探究' && cs[0].source.locator === '§43', '引用カードとして出典ごと保存');
  ok(await p.inputValue('#cardNew') === '' && await p.inputValue('#newTitle') === '哲学探究', '保存後も出典は残り、続けて引ける');
  ok(await p.locator('#recentList li.quote .qtag').count() === 1 && (await p.textContent('#recentList .src')).includes('ウィトゲンシュタイン『哲学探究』 §43'), '一覧で引用と分かる（札・出典）');
  await p.fill('#newLocator', '§66'); await p.fill('#cardNew', '考えるな、見よ！'); await p.press('#cardNew', 'Control+Enter');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 2);
  // 再読込しても種類と出典の書きかけは残る
  await p.fill('#newLocator', '§67'); await p.waitForTimeout(600);
  await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#newSource').isVisible() && await p.inputValue('#newLocator') === '§67', '再読込しても引用の状態と出典が残る');
  // 思索に戻す
  await p.click('#kindThought'); await p.fill('#cardNew', '使用とは規則に従うことか'); await p.click('#cardAdd');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 3);
  cs = await all();
  const thought = cs.find(c => c.text.startsWith('使用とは'));
  ok(thought.kind === 'thought' && !thought.source.title, '思索に戻すと出典は付かない');

  // 過去に引用した書籍：書名を入れると著者・出版社が入る
  await p.click('#kindQuote');
  await p.fill('#newTitle', ''); await p.fill('#newAuthor', ''); await p.fill('#newPublisher', ''); await p.fill('#newLocator', '');
  await p.fill('#newTitle', '論理哲学論考'); await p.fill('#newAuthor', 'ウィトゲンシュタイン'); await p.fill('#newPublisher', '岩波文庫'); await p.fill('#newLocator', '7');
  await p.fill('#cardNew', '語りえぬものについては、沈黙しなければならない。'); await p.click('#cardAdd');
  await p.waitForFunction(() => document.querySelectorAll('#recentList li').length === 4);
  ok((await all()).find(c => c.text.startsWith('語りえぬ')).source.publisher === '岩波文庫', '出版社も保存');
  ok(await p.locator('#newBook').isVisible() && await p.locator('#newBook option').count() === 3, '過去に引用した書籍（2冊）から選べる');
  await p.fill('#newTitle', ''); await p.fill('#newAuthor', ''); await p.fill('#newPublisher', '');
  await p.locator('#newTitle').pressSequentially('論理哲学論考');
  ok(await p.inputValue('#newAuthor') === 'ウィトゲンシュタイン' && await p.inputValue('#newPublisher') === '岩波文庫', '書名を入れると著者・出版社が自動で入る');
  ok((await p.textContent('#status')).includes('過去の引用から'), '自動で入れたことを知らせる');
  await p.fill('#newPublisher', '光文社古典新訳文庫');
  await p.fill('#newTitle', '論理哲学論考 '); await p.dispatchEvent('#newTitle', 'input');
  ok(await p.inputValue('#newPublisher') === '光文社古典新訳文庫', '手で直した出版社は上書きしない');
  await p.selectOption('#newBook', '哲学探究');
  ok(await p.inputValue('#newTitle') === '哲学探究' && await p.inputValue('#newAuthor') === 'ウィトゲンシュタイン' && await p.inputValue('#newPublisher') === '', '一覧から選ぶと書籍情報を入れ替える');
  ok(await p.evaluate(() => document.activeElement.id) === 'newLocator', '選んだあとは頁・節の欄へ');
  // 打って候補を出す
  const sug = () => p.locator('#newTitleSug li').allTextContents();
  await p.fill('#newTitle', ''); ok(await p.locator('#newTitleSug').isHidden(), '空欄では候補を出さない');
  await p.locator('#newTitle').pressSequentially('論'); ok((await sug()).length === 1 && (await sug())[0].includes('論理哲学論考'), '一文字打つと、書名に含む本が候補に出る');
  await p.fill('#newTitle', 'うぃとげん'); ok((await sug()).length === 2, '著者名の一部でも、ひらがなでも探せる');
  await p.fill('#newTitle', 'ウィトゲン 探究'); ok((await sug()).length === 1 && (await sug())[0].includes('哲学探究'), '空白で区切ると絞り込む');
  ok(await p.evaluate(() => document.querySelector('#newTitleSug li').offsetHeight >= 44 && document.documentElement.scrollWidth <= innerWidth), '候補は高さ44px以上で、横にはみ出さない');
  { const v = p.viewportSize(), below = () => p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return r('#newTitleSug').top - r('#newTitle').bottom; }); let good = true; for (const w of [320, 390, 820]) { await p.setViewportSize({width: w, height: 800}); await p.waitForFunction(w => document.querySelector('.tone').classList.contains('up') === (w >= 700), w); const d = await below(); good &&= d >= 0 && d < 16 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth); } await p.setViewportSize(v); ok(good, 'どの幅でも、候補は書名欄のすぐ下に出る'); }
  await p.locator('#newTitleSug li').first().click();
  ok(await p.inputValue('#newTitle') === '哲学探究' && await p.inputValue('#newAuthor') === 'ウィトゲンシュタイン' && await p.locator('#newTitleSug').isHidden() && await p.evaluate(() => document.activeElement.id) === 'newLocator', '候補を押すと書籍情報が入り、頁・節の欄へ');
  await p.fill('#newTitle', '哲学'); await p.press('#newTitle', 'ArrowDown'); await p.press('#newTitle', 'ArrowDown'); const second = await p.locator('#newTitleSug li[aria-selected=true] b').textContent(); await p.press('#newTitle', 'Enter');
  ok(await p.inputValue('#newTitle') === second && second === '論理哲学論考', '↑↓ と Enter でも選べる。書名の頭から合う本が先');
  await p.fill('#newTitle', '哲学'); await p.evaluate(() => { const t = document.querySelector('#newTitle'); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true})); });
  ok(await p.inputValue('#newTitle') === '哲学', '変換を確定する Enter では選ばない'); await p.press('#newTitle', 'Escape'); ok(await p.locator('#newTitleSug').isHidden(), 'Esc で閉じる');
  await p.fill('#newTitle', '候補にない新しい本'); ok(await p.locator('#newTitleSug').isHidden() && await p.inputValue('#newTitle') === '候補にない新しい本', '候補にない書名も、そのまま書ける');
  await p.click('#kindThought');

  // ARCHIVE の「引用」で絞り込み・出典で検索
  await p.goto(url + '#archive'); await p.waitForSelector('[data-screen=archive]:not([hidden])');
  await p.click('#folderChips .tag:has-text("引用")'); await p.waitForTimeout(300);
  ok(await p.locator('#timeline li').count() === 3, 'ARCHIVE：引用だけに絞り込める');
  await p.click('#folderChips .tag:has-text("引用")');
  await p.fill('#q', '哲学探究'); await p.waitForTimeout(300);
  ok(await p.locator('#timeline li').count() === 2, '出典の書名でも検索できる');

  // カード画面で種類と出典を直す
  const q1 = cs.find(c => c.source.locator === '§43');
  await p.goto(url + '#card/' + q1.id); await p.waitForSelector('[data-screen=card]:not([hidden])');
  ok(await p.locator('#cardSource').isVisible() && await p.inputValue('#cardLocator') === '§43', 'カード画面に出典');
  await p.fill('#cardLocator', '§43（藤本隆志訳）'); await p.waitForTimeout(900);
  ok((await all()).find(c => c.id === q1.id).source.locator === '§43（藤本隆志訳）', '出典を直せる');
  await p.goto(url + '#card/' + thought.id); await p.waitForSelector('[data-screen=card]:not([hidden])');
  await p.click('#cardKindQuote'); await p.fill('#cardTitleSrc', '探究ノート'); await p.waitForTimeout(900);
  const t2 = (await all()).find(c => c.id === thought.id);
  ok(t2.kind === 'quote' && t2.source.title === '探究ノート', 'あとから引用に変えられる');
  await p.click('#cardKindThought'); await p.waitForTimeout(500);

  // 篇・書き出しで引用と分かる
  await p.goto(url + '#build'); await p.waitForSelector('[data-screen=build]:not([hidden])');
  await p.fill('#newWorkTitle', '使用と意味'); await p.click('#newWork'); await p.waitForSelector('[data-screen=work]:not([hidden])');
  for (const [i, id] of [q1.id, thought.id].entries()) { await p.selectOption('#addCardSel', id); await p.click('#addCardBtn'); await p.waitForFunction(n => document.querySelectorAll('#sections > li').length === n, i + 1); }
  ok(await p.locator('#sections .c.quote').count() === 1 && (await p.textContent('#sections .c.quote .src')).includes('哲学探究'), '篇の節でも引用と分かる');
  await p.click('#tabEssay'); await p.click('#essaySeed'); await p.waitForSelector('#essayBody:not([hidden])');
  ok((await p.inputValue('#essayText')).startsWith('「語の意味とは、言語におけるその使用である。」（ウィトゲンシュタイン『哲学探究』 §43（藤本隆志訳））'), '随筆に展開すると「引用」（出典）の形になる');
  await p.waitForTimeout(800);
  await p.goto(url + '#export'); await p.waitForSelector('[data-screen=export]:not([hidden])');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#mdFrag')]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aws-q-')), 'f.md'); fs.copyFileSync(await d.path(), f);
  ok(fs.readFileSync(f, 'utf8').includes('> 語の意味とは、言語におけるその使用である。\n>\n> —— ウィトゲンシュタイン『哲学探究』 §43'), '断章版の Markdown では引用ブロックと出典');

  ok(errs.length === 0, '例外なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})();
