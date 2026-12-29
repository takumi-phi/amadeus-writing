// オフライン起動と外部への自動保存の試験: node tests/offline.js （要 Playwright + Chromium）。GitHub は偽物で受ける
const {spawnSync} = require('child_process'), path = require('path');
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const TOKEN = 'github_pat_TEST';
(async () => {
  ok(spawnSync(process.execPath, [path.join(__dirname, '../scripts/sw.mjs'), '--check']).status === 0, 'sw.js の一覧が最新（違えば npm run sw）');
  const {server, url} = await serve(), b = await launch(), errs = [];
  // 偽の GitHub。down なら電波なし
  const gh = {down: false, private: true, file: null, puts: 0, tries: 0, repo: 0, race: null, big: false, status: 0, n: 0, hold: null};
  const enc = s => Buffer.from(s).toString('base64'), write = o => { gh.file = {sha: 's' + (++gh.n), text: typeof o === 'string' ? o : JSON.stringify(o)}; };
  const data = () => JSON.parse(gh.file.text).data;
  const device = async (opts = {}) => {
    const ctx = await b.newContext({viewport: {width: 390, height: 844}, ...opts}); await noSplash(ctx);
    await ctx.route('https://api.github.com/**', async r => {
      const q = r.request(), p = new URL(q.url()).pathname, cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'};
      if (gh.down) return r.abort('internetdisconnected');
      const j = (status, o) => r.fulfill({status, headers: cors, contentType: 'application/json', body: JSON.stringify(o)});
      if (q.method() === 'OPTIONS') return r.fulfill({status: 204, headers: cors});
      if (gh.status) return j(gh.status, {});
      if (q.headers().authorization !== 'Bearer ' + TOKEN) return j(401, {});
      if (p === '/repos/me/notes') return gh.repo === 'cut' ? r.abort('connectionreset') : gh.repo ? j(gh.repo, {}) : j(200, {full_name: 'me/notes', private: gh.private});
      if (p.includes('/git/blobs/')) return j(200, {content: enc(gh.file.text)});
      if (!p.startsWith('/repos/me/notes/contents/')) return j(404, {});
      if (q.method() === 'GET') { // hold があれば、読んだ時点の中身を、放すまで返さない
        const f = gh.file; if (gh.hold) { gh.hold.hit = true; await gh.hold.wait; }
        return f ? j(200, {sha: f.sha, size: 9, content: gh.big ? '' : enc(f.text)}) : j(404, {});
      }
      const body = q.postDataJSON(); gh.tries++;
      if (gh.race) { const f = gh.race; gh.race = null; f(); }
      if ((gh.file?.sha || undefined) !== body.sha) return j(409, {});
      gh.puts++; write(Buffer.from(body.content, 'base64').toString()); return j(200, {content: {sha: gh.file.sha}});
    });
    const p = await ctx.newPage(); return {ctx, p};
  };
  const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise(r => setTimeout(r, 60)); } return false; };
  const badge = (p, t) => until(async () => (await p.textContent('#syncBadge')).includes(t));
  const write1 = async (p, t) => { await p.goto(url + '#'); await p.waitForSelector('[data-screen=write]:not([hidden])'); await p.fill('#cardNew', t); await p.click('#cardAdd'); await until(async () => await p.inputValue('#cardNew') === ''); };
  const connect = async (p, repo = 'me/notes', token = TOKEN) => { await p.goto(url + '#settings'); await p.waitForSelector('#syncSetup:not([hidden])'); await p.fill('#syncRepo', repo); await p.fill('#syncToken', token); await p.click('#syncConnect'); };
  const all = (p, s) => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s);
  const nudge = p => p.evaluate(() => dispatchEvent(new Event('online')));

  // 筋書き：自宅で設定 → 職場でオフライン記入 → 帰宅してつながる
  const A = await device(), p = A.p; watch(p, url.replace(/\/$/, ''), errs, [], ['https://api.github.com']);
  await p.goto(url + '#settings');
  ok(await until(async () => (await p.textContent('#offlineInfo')).includes('準備完了')), 'オフライン起動の準備ができる');
  ok(await p.locator('#syncBadge').isHidden() && (await p.textContent('#syncInfo')).includes('外へ出ていない'), 'つなぐまでは何も送らない');
  await connect(p, 'me/notes', 'ghp_x'); ok(await until(async () => (await p.textContent('#syncInfo')).includes('github_pat_')), '権限の広い鍵は受け付けない');
  gh.private = false; await connect(p); ok(await until(async () => (await p.textContent('#syncInfo')).includes('公開されています')) && !gh.file, '公開リポジトリにはつながない');
  gh.private = true; await connect(p, 'https://github.com/me/notes/'); ok(await badge(p, '送信済み') && gh.puts === 1, '非公開リポジトリにつなぎ、最初の控えを送る');
  ok(!gh.file.text.includes('github_pat_') && await p.inputValue('#syncToken') === '', '鍵は送信内容に入らず、欄にも残らない');

  gh.down = true; await A.ctx.setOffline(true);
  await p.close(); const w = await A.ctx.newPage(); watch(w, url.replace(/\/$/, ''), [], [], []);
  await w.goto(url); ok(await w.waitForSelector('[data-screen=write]:not([hidden])').then(() => true, () => false), '職場：電波なしでアプリを開き直せる');
  await w.click('#kindReading'); await w.fill('#newTitle', '言語と行為'); await w.fill('#cardNew', '発話は行為である'); await w.click('#cardAdd'); await until(async () => (await all(w, 'cards')).length === 1);
  await w.fill('#cardNew', '約束は行為か'); await w.click('#cardAdd'); await until(async () => (await all(w, 'cards')).length === 2);
  ok(await badge(w, '未送信 2') && gh.puts === 1, '職場：カードは端末に保存し、「未送信 2」と出す');
  ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone 幅ではみ出さない');
  if (process.env.SHOT) await w.screenshot({path: process.env.SHOT});
  await w.close(); const h0 = await A.ctx.newPage(); await h0.goto(url); ok(await until(async () => (await all(h0, 'cards')).length === 2), '職場：閉じて開き直してもカードが残る');
  gh.down = false; await A.ctx.setOffline(false);
  ok(await badge(h0, '送信済み') && data().cards.length === 2 && data().cards.some(c => c.source.title === '言語と行為'), '自宅：開いたまま Wi-Fi につながると自動で送る');
  await A.ctx.setOffline(true); gh.down = true; await write1(h0, '帰り道の一枚'); await h0.close(); gh.down = false; await A.ctx.setOffline(false);
  const h = await A.ctx.newPage(); watch(h, url.replace(/\/$/, ''), errs, [], ['https://api.github.com']); await h.goto(url); ok(await badge(h, '送信済み') && data().cards.length === 3, '自宅：閉じていた場合は、次に開いたときに送る');
  const n = gh.puts; await nudge(h); await badge(h, '送信済み'); await h.waitForTimeout(300); ok(gh.puts === n, '変わっていなければ送らない');

  // 保存した直後に閉じる：カードを書いた瞬間に終わっても、次に開いたときに送る
  const card = async (P, id) => P.evaluate(async id => { const s = await import('./js/store.js'), c = (await s.getAll('cards'))[0], t = new Date().toISOString(); await s.put('cards', {...c, id, text: id, created: t, updated: t}, {touch: false}); }, id);
  await card(h, '閉じる寸前'); await h.goto(url + 'css/aws.css'); await h.goto(url);
  ok(await until(async () => data().cards.some(c => c.id === '閉じる寸前')), '保存した直後に閉じても、次に開いたときに送る');
  // 前の版で送り残したカード：印は「送信済み」のまま、保存先にだけない
  await badge(h, '送信済み'); await h.goto(url + 'css/aws.css');
  { const d = JSON.parse(gh.file.text); d.data.cards = d.data.cards.filter(c => c.id !== '閉じる寸前'); gh.file.text = JSON.stringify(d); }
  await h.evaluate(() => new Promise((ok, ng) => { const r = indexedDB.open('amadeus-writing'); r.onerror = ng; r.onsuccess = () => { const t = r.result.transaction('meta', 'readwrite'), m = t.objectStore('meta'), g = m.get('syncState'); g.onsuccess = () => { const {v, ...old} = g.result.value; m.put({key: 'syncState', value: old}); }; t.oncomplete = () => { r.result.close(); ok(); }; }; }));
  await h.goto(url); ok(await until(async () => data().cards.some(c => c.id === '閉じる寸前')), '前の版で送り残したカードも、更新後に送る');
  await badge(h, '送信済み');
  ok(await h.evaluate(async () => { // 編集・削除も、記録と同じ書き込みで印が付く。書かなかったときは付かない
    const s = await import('./js/store.js'), mark = () => s.getMeta('lastChange'), id = '閉じる寸前 2'; let c = {...(await s.getAll('cards'))[0], id, updated: new Date().toISOString()}, m = await mark(), n;
    const moved = async want => { n = await mark(); const r = want ? n > m : n === m; m = n; return r; };
    await s.put('cards', c, {touch: false}); if (!await moved(true)) return false;
    const r = await s.putIfUnchanged('cards', {...c, text: '編集'}, c.updated); if (!r.ok || !await moved(true)) return false;
    if ((await s.putIfUnchanged('cards', c, '古い版')).ok || !await moved(false)) return false;
    await s.remove('cards', id); return moved(true);
  }), '編集・削除でも「変更あり」の印が同時に付く');
  // 片付け：後の枚数の確認に影響させない
  await h.evaluate(async () => { await (await import('./js/store.js')).remove('cards', '閉じる寸前'); }); await nudge(h); await until(async () => !data().cards.some(c => c.id === '閉じる寸前')); await badge(h, '送信済み');

  // 二台目
  const B = await device(), q = B.p; await q.goto(url); await write1(q, 'iPhone で書いた'); gh.big = true; await connect(q); ok(await badge(q, '送信済み') && (await all(q, 'cards')).length === 4 && data().cards.length === 4, '二台目：つなぐと両方のカードがそろう（1MB 超の読み方でも）'); gh.big = false;
  const id = (await all(h, 'cards')).find(c => c.text === '約束は行為か').id;
  const edit = async (P, t) => { await P.goto(url + '#card/' + id); await P.waitForSelector('[data-screen=card]:not([hidden])'); await P.fill('#cardText', t); await until(async () => (await all(P, 'cards')).find(c => c.id === id).text === t); await P.waitForTimeout(100); await P.goto(url + '#menu'); };
  gh.down = true; await edit(h, 'iPad の改稿'); await edit(q, 'iPhone の改稿'); gh.down = false;
  await nudge(h); await until(async () => data().cards.find(c => c.id === id).text === 'iPad の改稿'); await nudge(q); await until(async () => data().cards.find(c => c.id === id).text === 'iPhone の改稿'); await nudge(h);
  ok(await until(async () => (await all(h, 'cards')).find(c => c.id === id).text === 'iPhone の改稿') && data().revisions.some(r => r.cardId === id && r.text === 'iPad の改稿'), '両方で書き換えたら新しい方を採り、もう一方は版の履歴に残す');
  await badge(h, '送信済み');
  // 本文が同じでも、採らなかった側の関係・フォルダを控えに残し、画面から関係を戻せる
  const other = (await all(h, 'cards')).find(c => c.id !== id && c.text !== 'iPhone で書いた').id;
  const change = (P, a) => P.evaluate(async ([id, a]) => { const s = await import('./js/store.js'), c = await s.get('cards', id); await s.putIfUnchanged('cards', {...c, ...a}, c.updated); }, [id, a]);
  gh.down = true; await change(h, {links: [{type: '反論', to: other, at: new Date().toISOString()}], folders: ['消える側']}); await h.waitForTimeout(20); await change(q, {folders: ['残る側']}); gh.down = false;
  await nudge(h); await until(async () => data().cards.find(c => c.id === id).links.length === 1); await nudge(q); await until(async () => data().cards.find(c => c.id === id).folders[0] === '残る側'); await nudge(h);
  const held = () => data().revisions.find(r => r.cardId === id && r.card?.folders[0] === '消える側');
  ok(await until(async () => (await all(h, 'cards')).find(c => c.id === id).folders[0] === '残る側') && held()?.card.links[0]?.to === other, '関係だけの違いでも、採らなかった側のカード全体を版の履歴に残す');
  await h.goto(url + '#card/' + id); await h.waitForSelector('#revList .lost', {state: 'attached'}); await h.evaluate(() => { for (const d of document.querySelectorAll('#revList details, details:has(#revList)')) d.open = true; });
  ok((await h.textContent('#revList .lost')).includes('フォルダ：消える側'), '控えと、いまのカードとの違いを画面に出す');
  await h.click('#revList .lost button'); ok(await until(async () => (await all(h, 'cards')).find(c => c.id === id).links[0]?.to === other) && await until(async () => !(await h.locator('#revList .lost button').count())), '「この関係を戻す」で戻る'); await h.goto(url + '#menu'); await nudge(h); await until(async () => data().cards.find(c => c.id === id).links.length === 1); await nudge(q); await until(async () => (await all(q, 'cards')).find(c => c.id === id).links.length === 1);
  // 近傍：片方で本文を直し、もう片方で書き込んでも両方残る。同じ書き込みを両方で直したら、負けた側を控えに残す
  const wr = (P, a) => P.evaluate(async a => { await (await import('./js/store.js')).putMany('asides', [{type: '疑問', cardId: a.card, id: a.id, text: a.text, created: '2026-12-01T00:00:00.000Z', updated: new Date().toISOString()}]); }, a), asides = () => data().asides || [];
  gh.down = true; await wr(h, {card: id, id: 'n1', text: '職場で書いた疑問'}); await edit(q, '家で直した本文'); gh.down = false; await nudge(h); await until(async () => asides().length === 1); await nudge(q);
  ok(await until(async () => data().cards.find(c => c.id === id).text === '家で直した本文' && asides().length === 1) && await until(async () => (await all(q, 'asides')).length === 1), '本文と近傍を別の端末で書いても、両方残る');
  await nudge(h); await until(async () => (await all(h, 'cards')).find(c => c.id === id).text === '家で直した本文'); await badge(h, '送信済み'); await badge(q, '送信済み');
  gh.down = true; await wr(h, {card: id, id: 'n1', text: '甲'}); await q.waitForTimeout(20); await wr(q, {card: id, id: 'n1', text: '乙'}); gh.down = false; await nudge(h); await until(async () => asides().some(a => a.text === '甲')); await nudge(q);
  ok(await until(async () => ['甲', '乙'].every(t => asides().some(a => a.text === t))), '同じ書き込みを両方で直しても、どちらの文も残る'); await badge(q, '送信済み'); await nudge(h); await badge(h, '送信済み');
  // 送る直前に割り込まれる
  gh.race = () => { const d = JSON.parse(gh.file.text); d.data.cards.push({...d.data.cards[0], id: 'other', text: '割り込み'}); write(d); };
  gh.down = true; await write1(h, '同時に書いた'); gh.down = false; await nudge(h);
  ok(await until(async () => data().cards.some(c => c.text === '同時に書いた')) && data().cards.some(c => c.id === 'other'), '送る直前に割り込まれても、どちらも消さない');
  // 入力中に取り込んでも消えない
  { const d = JSON.parse(gh.file.text); d.data.cards.push({...d.data.cards[0], id: 'x2', text: '別の端末から'}); write(d); }
  await h.goto(url + '#'); await h.waitForSelector('[data-screen=write]:not([hidden])'); await h.fill('#cardNew', '書きかけ'); await nudge(h);
  ok(await until(async () => (await all(h, 'cards')).some(c => c.id === 'x2')) && await h.inputValue('#cardNew') === '書きかけ', '取り込んでも書きかけは消えない');
  // 壊れたファイル・鍵切れ
  await badge(h, '送信済み');
  // 送受信の最中に、保存先が替わり、もう一度の合図が来る
  let release; gh.hold = {hit: false, wait: new Promise(r => { release = r; })}; await nudge(h); await until(async () => gh.hold.hit);
  const keep = gh.file; write('{"app":"amadeus-writing","schema":99,"data":{}}'); const bad = gh.file, before = gh.puts; await nudge(h); gh.hold = null; release();
  ok(await badge(h, '送れません') && gh.puts === before && gh.file === bad, '読めないファイルは上書きしない'); gh.file = keep;
  gh.status = 401; await nudge(h); await h.goto(url + '#settings'); ok(await until(async () => (await h.textContent('#syncInfo')).includes('期限')), '鍵切れを知らせる'); gh.status = 0;
  await h.click('#syncAuto'); ok(await until(async () => (await h.textContent('#syncAuto')).includes('オフ')), '自動を止められる');
  const m = gh.puts; await write1(h, '自動オフの一枚'); await nudge(h); await h.waitForTimeout(400); ok(gh.puts === m && await badge(h, '未送信'), '止めている間は送らない');
  await h.goto(url + '#settings'); if (process.env.SHOT) { await h.waitForTimeout(600); await h.screenshot({path: process.env.SHOT.replace('.png', '-set.png'), fullPage: true}); }
  await h.click('#syncNow'); ok(await until(async () => data().cards.some(c => c.text === '自動オフの一枚')), '「今すぐ送る」で送る');
  h.on('dialog', () => {}); await h.click('#syncOff'); ok(await until(async () => await h.locator('#syncSetup').isVisible()) && await h.evaluate(async () => !(await (await import('./js/store.js')).getMeta('sync'))), '解除すると鍵が端末から消える');
  if (process.env.SHOT) await h.screenshot({path: process.env.SHOT.replace('.png', '-setup.png'), fullPage: true});

  // 書く直前の確認：つないだ後に公開へ変わった・確かめられない・壊れた記録が混じった、のどれでも書き込まない
  gh.file = null; const C = await device(), c = C.p; watch(c, url.replace(/\/$/, ''), errs, [], ['https://api.github.com']);
  await connect(c); await badge(c, '送信済み');
  // 走っている分があれば待ち、そのあとに必ず1回送受信してから状態を返す
  const sync = () => c.evaluate(async () => { const s = await import('./js/sync.js'); await s.run(); await s.run(); return s.info(); });
  const stopped = async (name, want, phase = 'error') => {
    const t = gh.tries, f = gh.file, x = f?.text, s = await sync();
    ok(gh.tries === t && gh.file === f && f?.text === x && s.phase === phase && s.error.includes(want) && s.pending > 0, name + '：PUT 0回、未送信のまま残る' + (s.phase === phase ? '' : '（' + s.phase + '）'));
  };
  await write1(c, '公開化のあとに書いた');
  gh.private = false; await stopped('保存先が公開に変わった（ファイルあり）', '公開');
  { const f = gh.file; gh.file = null; await stopped('保存先が公開に変わった（ファイルなし）', '公開'); gh.file = f; }
  gh.private = undefined; await stopped('公開設定が応答にない', '非公開と確かめられない');
  gh.private = true;
  gh.repo = 404; await stopped('公開設定の照会が 404', '非公開と確かめられない');
  gh.repo = 403; await stopped('公開設定の照会が 403', '');
  gh.repo = 500; await stopped('公開設定の照会が 500', '');
  gh.repo = 'cut'; await stopped('公開設定の照会で通信が切れた', '', 'offline');
  gh.repo = 0; ok((await sync()).pending === 0 && data().cards.some(x => x.text === '公開化のあとに書いた'), '非公開と確かめられれば、止めていた分を送る');
  await write1(c, '競合のあいだに公開化');
  gh.race = () => { gh.private = false; write(gh.file.text); };
  { const t = gh.tries, s = await sync(); ok(gh.tries === t + 1 && s.phase === 'error' && !data().cards.some(x => x.text === '競合のあいだに公開化'), '競合して送り直すときも、公開設定を確かめ直す'); }
  gh.private = true; await sync();
  // 壊れた記録：同じファイルの正しい記録も取り込まず、保存先に触らない
  await write1(c, '端末の新しい一枚');
  const good = gh.file.text, spoil = f => { const d = JSON.parse(good); d.data.cards.push({...d.data.cards[0], id: 'remote-ok', text: '保存先の新しい一枚', updated: new Date().toISOString()}); f(d); write(d); };
  const clean = async name => ok(!(await all(c, 'cards')).some(x => x.id === 'remote-ok'), name + '：端末にも反映しない');
  for (const [name, f] of [
    ['壊れた記録が1件', d => d.data.cards.push({id: 'broken', text: '更新日時がない'})],
    ['カードの一覧が配列でない', d => { d.data.works = 'こわれた'; }],
    ['削除の記録が壊れている', d => d.deleted.cards.push({id: 'gone'})],
    ['削除の一覧が配列でない', d => { d.deleted.cards = {}; }],
  ]) { spoil(f); await stopped(name, '読めない記録が1件'); await clean(name); }
  spoil(() => {}); await sync();
  ok(data().cards.some(x => x.text === '端末の新しい一枚') && data().cards.some(x => x.id === 'remote-ok') && (await all(c, 'cards')).some(x => x.id === 'remote-ok'), '保存先が直れば、両方をそろえて再開する');
  ok(await c.evaluate(async () => { // 手動の復元は今までどおり、読めない分だけを飛ばす
    const {planImport, buildBackup} = await import('./js/backup.js'), d = await buildBackup(); d.data.cards.push({id: 'broken'}); const n = d.data.cards.length - 1;
    const p = await planImport(JSON.stringify(d)); return p.bad === 1 && p.stores.cards.records.length === n; }), '手動の復元は、壊れた記録だけを飛ばして読める');
  const real = errs.filter(e => !/Failed to load resource/.test(e)); ok(!real.length, '例外・CSP違反・ほかへの通信なし' + (real.length ? '：' + real.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
