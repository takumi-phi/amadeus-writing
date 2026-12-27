// 蔵書との連携の試験: node tests/shelf.js （要 Playwright + Chromium）。GitHub は模擬、本は架空
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
const TOKEN = 'github_pat_dummy', GH = 'https://api.github.com/';
(async () => {
  const {server, url} = await serve(), b = await launch(), errs = [], reqs = [];
  const bk = (id, title, author, publisher, updated) => ({id, title, author, publisher, updated, note: '蔵書のメモ'});
  const S = {lib: true, off: false, big: false, sha: 1, wr: null, data: {app: 'amadeus-library', schema: 2, data: {books: [bk('1', '架空の論理学 上', '山本一郎 / 佐藤二郎 訳', '架空書房', '2026-12-01T00:00:00.000Z'), bk('2', '全集', '甲野', 'A社', '2026-12-03T00:00:00.000Z'), bk('3', '全集', '乙野', 'B社', '2026-12-02T00:00:00.000Z'), bk('4', '', '書名なし', '', '2026-12-04T00:00:00.000Z')], links: []}, deleted: {}}};
  const ctx = await b.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'}); await noSplash(ctx);
  await ctx.route(GH + '**', async r => {
    const q = r.request(), u = new URL(q.url()), send = (status, json) => r.fulfill({status, json, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,PUT'}});
    if (q.method() === 'OPTIONS') return send(200, {}); if (S.off) return r.abort('internetdisconnected');
    reqs.push([q.method(), u.pathname, q.postData() || '']);
    const [, , owner, name, ...rest] = u.pathname.split('/'), path = rest.join('/'), b64 = t => Buffer.from(t).toString('base64');
    if (name === 'writing') { if (!path) return send(200, {private: true, full_name: 'me/writing'}); if (q.method() === 'PUT') { S.wr = Buffer.from(q.postDataJSON().content, 'base64').toString(); return send(200, {content: {sha: 'w' + reqs.length}}); } return S.wr ? send(200, {sha: 'w', content: b64(S.wr)}) : send(404, {}); }
    if (name !== 'amadeus-data' || !S.lib) return send(404, {});
    if (!path) return send(200, {private: true, full_name: owner + '/' + name});
    const t = JSON.stringify(S.data); if (path.startsWith('git/blobs/')) return send(200, {content: b64(t)});
    return send(200, {sha: 'l' + S.sha, size: t.length, content: S.big ? '' : b64(t)});
  });
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs, [], [GH]);
  const info = t => p.waitForFunction(t => document.querySelector('#shelfInfo').textContent.includes(t), t, {timeout: 8000}).then(() => true, () => false);
  const go = async (h, s) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForSelector('[data-screen=' + s + ']:not([hidden])'); };
  await p.goto(url); await p.waitForSelector('[data-screen=write]:not([hidden])');
  await go('#settings', 'settings'); ok(await info('先に') && await p.locator('#shelfForm').isHidden() && !reqs.length, '自動保存をつなぐまでは使えず、通信もしない');
  await p.fill('#syncRepo', 'me/writing'); await p.fill('#syncToken', TOKEN); await p.click('#syncConnect'); await p.waitForSelector('#shelfForm:not([hidden])');
  ok(await p.inputValue('#shelfRepo') === 'me/amadeus-data' && !reqs.some(r => r[1].includes('amadeus-data')), '蔵書のリポジトリ名を先に入れておく。押すまで読みに行かない');
  S.lib = false; await p.click('#shelfForm button'); ok(await info('対象に me/amadeus-data を足して'), '鍵の対象に入っていなければ、足し方を伝える'); S.lib = true;
  await p.click('#shelfForm button'); ok(await info('蔵書 3冊'), 'つなぐと蔵書を読む（書名のない本は除く）'); await tall(p, '#shelfOn', '蔵書のボタン');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '横にはみ出さない');

  await p.reload(); await p.waitForSelector('[data-screen=settings]:not([hidden])'); ok(await info('蔵書 3冊') && await p.locator('#shelfOn').isVisible(), 'SETTINGS で開き直しても、つながりが出る');
  await go('#', 'write'); await p.click('#kindQuote'); ok(await p.locator('#newBook optgroup[label=蔵書] option').count() === 3, '出典の候補に蔵書が出る');
  await p.selectOption('#newBook', 'shelf:1'); ok(await p.inputValue('#newTitle') === '架空の論理学 上' && await p.inputValue('#newAuthor') === '山本一郎 / 佐藤二郎 訳' && await p.inputValue('#newPublisher') === '架空書房', '選ぶと書名・著者・出版社が入る');
  await p.selectOption('#newBook', 'shelf:3'); ok(await p.inputValue('#newAuthor') === '乙野', '同じ書名の本も選び分けられる');
  await p.selectOption('#newBook', 'shelf:1'); await p.fill('#cardNew', '架空の引用文'); await p.click('#cardAdd'); await p.waitForFunction(() => document.querySelector('#newBook optgroup')?.label.includes('引用した本'));
  ok(await p.locator('#newBook optgroup[label=蔵書] option').count() === 2, '引用した本は「引用した本」に移り、二重に出ない');
  await p.fill('#newAuthor', ''); await p.fill('#newPublisher', ''); await p.fill('#newTitle', '全集'); ok(await p.inputValue('#newAuthor') === '甲野', '書名を打っても蔵書から補う');

  await p.fill('#newTitle', '全'); ok(await p.locator('#newTitleSug li').count() === 2 && (await p.locator('#newTitleSug li').allTextContents()).every(x => x.includes('蔵書')), '打つと蔵書も候補に出る'); await p.locator('#newTitleSug li', {hasText: '乙野'}).click(); ok(await p.inputValue('#newAuthor') === '乙野', '同じ書名の本も候補から選び分けられる');
  S.data.data.books.push(bk('5', '新しく買った本', '丙野', 'C社', '2026-12-05T00:00:00.000Z')); S.sha++; S.big = true;
  await p.reload(); ok(await p.waitForFunction(() => [...document.querySelectorAll('#newBook option')].some(o => o.text.includes('新しく買った本'))).then(() => true, () => false), '開き直すと、増えた蔵書が候補に入る（1MB を超えるファイルも）');
  S.off = true; await p.reload(); ok(await p.waitForFunction(() => [...document.querySelectorAll('#newBook option')].some(o => o.text.includes('新しく買った本'))).then(() => true, () => false), '電波がなくても、前に読んだ蔵書から選べる'); S.off = false;
  S.data = {app: 'other'}; S.sha++; await go('#settings', 'settings'); await p.click('#shelfNow'); ok(await info('記録ではありません') && (await p.textContent('#shelfInfo')).includes('4冊'), '別のファイルなら伝え、前の控えを残す');

  await p.click('#syncNow'); await p.waitForFunction(() => document.querySelector('#syncBadge').textContent === '送信済み');
  ok(!reqs.some(r => r[0] !== 'GET' && r[1].includes('amadeus-data')), '蔵書には一度も書き込まない');
  ok(S.wr.includes('架空の引用文') && !S.wr.includes('新しく買った本') && !S.wr.includes('蔵書のメモ') && !await p.evaluate(async () => JSON.stringify(await (await import('./js/backup.js')).buildBackup()).includes('新しく買った本')), '蔵書の控えを、原稿の保存先にもバックアップにも入れない');
  await p.click('#shelfOff'); ok(await info('まだつないでいない') && await p.evaluate(async () => !await (await import('./js/store.js')).getMeta('shelfBooks')), '解除すると控えも消える');
  const real = errs.filter(e => !/status of 404|ERR_INTERNET_DISCONNECTED/.test(e)); ok(!real.length, 'エラー・想定外の通信なし ' + real.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
