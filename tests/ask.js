// 「提案を頼む」の試験: node tests/ask.js （要 Playwright + Chromium）。GitHub と claude.ai は模擬、カードは架空
const {serve, launch, ok, finish, watch, noSplash, tall} = require('./helpers.js');
const TOKEN = 'github_pat_dummy', GH = 'https://api.github.com/', CL = 'https://claude.ai/';
// aria-disabled のリンクも、人の指と同じように押せるよう force を付ける
(async () => {
  const {server, url} = await serve(), b = await launch(), errs = [], opened = [], S = {file: null, sha: 0, off: false, pub: false, wait: 0, puts: 0};
  const ctx = await b.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'}); await noSplash(ctx);
  await ctx.route(CL + '**', r => { opened.push(r.request().url()); return r.fulfill({status: 200, contentType: 'text/html', body: 'ok'}); });
  await ctx.route(GH + '**', async r => {
    const q = r.request(), send = (status, json) => r.fulfill({status, json, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,PUT'}});
    if (q.method() === 'OPTIONS') return send(200, {}); if (S.off) return r.abort('internetdisconnected');
    if (!q.url().includes('/contents/')) return send(200, {private: !S.pub, full_name: 'me/writing'});
    if (q.method() === 'PUT') { if (S.wait) await new Promise(f => setTimeout(f, S.wait)); S.puts++; S.file = Buffer.from(q.postDataJSON().content, 'base64').toString(); return send(200, {content: {sha: 's' + ++S.sha}}); }
    return S.file ? send(200, {sha: 's' + S.sha, content: Buffer.from(S.file).toString('base64')}) : send(404, {});
  });
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs, [], [GH]);
  const go = async (h, s) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForSelector('[data-screen=' + s + ']:not([hidden])'); };
  const says = t => p.waitForFunction(t => document.querySelector('#askInfo').textContent.includes(t), t, {timeout: 8000}).then(() => true, () => false);
  const write = async t => { await go('#', 'write'); await p.fill('#cardNew', t); await p.click('#cardAdd'); await p.waitForFunction(() => !document.querySelector('#cardNew').value); };
  const press = async () => { const n = opened.length, w = ctx.waitForEvent('page', {timeout: 1500}).then(async q => { await q.waitForLoadState(); await q.close(); }, () => {}); await p.click('#askGo', {force: true}); await w; return opened.length - n; };

  await p.goto(url); await write('架空のカード一'); await p.click('[data-screen=write] a[href="#discover"]'); await p.waitForSelector('[data-screen=discover]:not([hidden])');
  ok(await says('SETTINGS') && await p.locator('#askGo').isHidden() && await p.locator('#askSetup').isVisible(), 'WRITE から行ける。自動保存をつなぐまでは、つなぎ方だけを示す');
  await go('#settings', 'settings'); await p.fill('#syncRepo', 'me/writing'); await p.fill('#syncToken', TOKEN); await p.click('#syncConnect'); await p.waitForSelector('#syncOn:not([hidden])');

  await write('架空のカード二'); S.wait = 700; await go('#discover', 'discover');
  ok(await says('届けています') && await press() === 0, '届けている間は開かない'); S.wait = 0;
  ok(await says('届いている') && S.file.includes('架空のカード二'), '画面を開くだけで、書いたばかりのカードが保存先に届く');
  await tall(p, '#askGo', 'DISCOVER'); ok(await p.evaluate(() => document.querySelector('#askGo').offsetHeight >= 44 && document.documentElement.scrollWidth <= innerWidth && parseFloat(getComputedStyle(document.querySelector('#askQ')).fontSize) >= 16), 'リンクは44px以上、入力欄は16px以上、横にはみ出さない');

  await p.fill('#askQ', '対話とは何か？ A&B #1 100%+α'); ok(await press() === 1, '一度押すだけで Claude が開く');
  const u = new URL(opened.at(-1)), q = u.searchParams.get('q');
  ok(u.pathname === '/code/new' && u.searchParams.get('repo') === 'me/writing' && [...u.searchParams.keys()].join() === 'repo,q', '保存先が選ばれた状態で開く');
  ok(q.endsWith('問い：対話とは何か？ A&B #1 100%+α') && q.includes('3件まで') && q.includes('ファイルは書き換えず'), '依頼文と問いが、記号も含めてそのまま入る');
  ok(!opened.join().includes(TOKEN) && !decodeURIComponent(opened.join()).includes('架空のカード'), '鍵もカードの本文もリンクに入れない');
  await p.fill('#askQ', '  '); await press(); ok(new URL(opened.at(-1)).searchParams.get('q').endsWith('問い：なし（カード全体から探してくれ）'), '問いが空でも頼める');

  await write('架空のカード三'); S.off = true; await go('#discover', 'discover');
  ok(await says('電波がない') && await press() === 0, '電波がなければ開かずに伝える'); S.off = false;
  await p.click('#askGo', {force: true}); ok(await says('もう一度押す') && S.file.includes('架空のカード三') && await press() === 1, 'つながってから押すと届け、もう一度押すと開く');
  await write('架空のカード四'); S.pub = true; await go('#discover', 'discover');
  ok(await says('公開されている') && await press() === 0 && !S.file.includes('架空のカード四'), '保存先が公開なら、送らず開かない'); S.pub = false;
  await go('#settings', 'settings'); await p.click('#syncNow'); await p.waitForFunction(() => document.querySelector('#syncBadge').textContent === '送信済み'); await p.click('#syncAuto'); await p.waitForFunction(() => document.querySelector('#syncAuto').textContent.includes('オフ'));
  await write('架空のカード五'); const n = S.puts; await go('#discover', 'discover'); ok(await says('押すと届ける') && S.puts === n, '自動保存を止めていれば、画面を開いただけでは送らない');
  await p.click('#askGo', {force: true}); ok(await says('もう一度押す') && S.puts === n + 1, '押せば届ける');
  // 返事の取り込み
  ok(q.includes('```json') && q.includes('一行に詰める') && q.includes('「コピー」ボタン'), '返事を、コピーボタン付きの一行の枠で頼む');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await go('#discover', 'discover');
  const rows = s => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s), cs = await rows('cards'), copy = t => p.evaluate(t => navigator.clipboard.writeText(t), t), taken = t => p.waitForFunction(t => document.querySelector('#askTaken').textContent.includes(t), t, {timeout: 5000}).then(() => true, () => false);
  const reply = JSON.stringify({ags: 1, question: '対話とは', proposals: [{text: '<b>架空の問い</b>', ids: [cs[0].id.slice(0, 8)], guess: '推測'}, {text: '根拠のない問い', ids: ['zzzzzzzz']}]});
  await copy(reply); await p.click('#askPaste'); ok(await taken('1件取り込んだ') && await taken('根拠のない問い') && await p.locator('#askTaken b').count() === 0, '枠の中身を写して一押しで取り込み、入らなかったものも示す');
  { const l = await rows('proposals'); ok(l.length === 1 && l[0].verdict === '未定' && l[0].from[0] === cs[0].id && (await rows('cards')).length === cs.length, '未定の提案として置き、カードは増えない'); }
  ok(await p.evaluate(() => { const a = document.querySelector('#askPaste').getBoundingClientRect(), b = document.querySelector('#askTaken').getBoundingClientRect(); return b.top >= a.bottom && b.top - a.bottom < 40 && document.documentElement.scrollWidth <= innerWidth; }), '結果はボタンのすぐ下に出て、横にはみ出さない'); await tall(p, '#askPaste, #askTaken a', '返事の取り込み');
  if (process.env.SHOT) await p.screenshot({path: process.env.SHOT, fullPage: true});
  await copy('返事：\n```json\n' + reply + '\n```'); await p.click('#askPaste'); ok(await taken('取り込み済み') && (await rows('proposals')).length === 1, '返事を丸ごと写しても読め、同じ提案は増えない');
  await copy('関係のない文'); await p.click('#askPaste'); ok(await taken('見つからない') && (await rows('proposals')).length === 1, '関係のない写しは断る');
  await p.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(Error('x')); }); await p.click('#askPaste'); ok(await taken('読めなかった') && await p.locator('#askBack').isVisible(), '写しを読めなければ、手で貼る欄を開く');
  await p.fill('#askBack', reply.replace('架空の問い', '別の問い')); await p.click('#askTake'); ok(await taken('1件取り込んだ') && (await rows('proposals')).length === 2, '手で貼っても取り込める');
  await p.click('#askTaken a'); await p.waitForSelector('[data-screen=field]:not([hidden])'); ok(await p.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('提案'), null, {timeout: 5000}).then(() => true, () => false), '取り込んだ提案を FIELD で見られる');
  const real = errs.filter(e => !/status of 404|ERR_INTERNET_DISCONNECTED/.test(e)); ok(!real.length, 'エラー・想定外の通信なし ' + real.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
