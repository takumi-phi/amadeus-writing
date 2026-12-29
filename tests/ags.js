// AGSの提案の試験: node tests/ags.js （要 Playwright + Chromium）。カードも提案もすべて架空
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const ID = n => `${String(n).repeat(8)}-0000-4000-8000-00000000000${n}`;
const mk = (n, text, links = []) => { const t = new Date(Date.UTC(2026, 11, 10 + n)).toISOString(); return {id: ID(n), text, created: t, updated: t, kind: 'thought', note: '', source: {author: '', title: '', publisher: '', locator: ''}, conceived: '', folders: [], origin: null, links: links.map(([type, to]) => ({type, to: ID(to), at: ''}))}; };
const S = [mk(1, '約束は、二人の記憶のあいだに張られた糸である'), mk(2, '約束を忘れた人は、約束を破ったのか', [['反論', 1]]), mk(3, '手帳が覚えていれば、私は忘れてもよいのか', [['派生', 2]]), mk(4, '二人とも忘れた約束は、どこにあるのか', [['派生', 1]]), mk(5, '朝の珈琲がうまい')];
const J = {ags: 1, question: '約束を忘れた人は、破ったと言えるのか', proposals: [
  {text: '誰の記憶にもない約束は、残るか', ids: ['11111111', ID(4)], basis: '糸の比喩', needs: '要るものなし', done: '反例が一つ'},
  {text: '手帳に任せたのは、記憶か責任か <img src=x onerror=alert(1)>', ids: ['ID 33333333', '99999999']},
  {text: 'どこにもない札の問い', ids: ['88888888']}, {ids: ['11111111']}]};
(async () => {
  const A = await import('../js/ags.js'), F = await import('../js/field.js'), {NORMALIZE, migrate} = await import('../js/schema.js');
  const reply = '提案は二つ。{これは式}\n```json\n' + JSON.stringify(J, null, 1) + '\n```\n以上。', r = A.parseProposals(reply, S);
  ok(r.items.length === 2 && r.items[0].from.join() === [ID(1), ID(4)].join(), '返事を丸ごと貼っても読め、短いIDでも照合する');
  ok(r.items[1].missing.join() === '99999999' && r.bad.length === 2, '見つからないID・もとのカードがない提案・文のない提案を知らせる');
  const no = t => { try { A.parseProposals(t, S); return ''; } catch (e) { return e.message; } }; ok(no('ただの文章').includes('見つからない') && no('{"ags":2,"proposals":[]}').includes('版') && no('{"ags":1,"proposals":[{').includes('見つからない'), '形式でない・版が違う・途中で切れたものは断る');
  ok(A.parseProposals(JSON.stringify(J).replace(/"/g, '“'), S).items.length === 2, '引用符が置き換わっていても読む');
  ok(!A.parseProposals(JSON.stringify({ags: 1, proposals: [{text: 'あ', ids: ['1111']}]}), S).items.length && !A.parseProposals(JSON.stringify({ags: 1, proposals: [{text: 'あ', ids: ['11111111']}]}), [...S, {...S[0], id: '11111111-x'}]).items.length, '短すぎるID・二枚に当たるIDは決めつけない');
  const ask = (await import('../js/ask.js')).askText('甲の問い'); ok(ask.endsWith('問い：甲の問い') && A.parseProposals(ask, S).bad.length === 1, '「提案を頼む」の依頼文に、読める形式が入っている');
  const p = NORMALIZE.proposals({id: 'x', updated: S[0].updated, text: 3, from: [1, 'a', 'a'], verdict: '変'}); ok(p.text === '' && p.from.join() === 'a' && p.verdict === '未定' && migrate({schema: 5, data: {}}).schema === 8, '壊れた欄を直して読み、schema 5 も読める');
  const f = F.buildField(S), sp = F.buildSpace(f); while (F.settle(f)); const cards = JSON.stringify(f.nodes); F.addProposals(f, r.items.map(x => ({...x, verdict: '未定'}))); F.floatProposals(f, 1);
  ok(f.nodes.length === 7 && f.asks.length === 3 && JSON.stringify(f.nodes.slice(0, 5)) === cards && f.nodes.slice(5).every(n => n.y < Math.min(...sp.at.map(a => a.y))), '3D：提案はいちばん新しい札より上。カードの配置は変えない');
  ok(Math.hypot(f.nodes[5].x - f.nodes[6].x, f.nodes[5].z - f.nodes[6].z) >= sp.R * .4 - .01, '提案どうしは離す'); F.addProposals(f, []); ok(f.nodes.length === 5 && !f.asks.length, '外せる');

  const {server, url} = await serve(), b = await launch(), errs = [], ctx = await b.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, colorScheme: 'dark'}); await noSplash(ctx); const q = await ctx.newPage(); watch(q, url.replace(/\/$/, ''), errs); let said = 0; q.on('dialog', () => said++);
  // 前の版（DB 2）の端末から上がっても、カードが残る
  await q.goto(url + 'manifest.webmanifest'); await q.evaluate(cs => new Promise((done, ng) => { const r = indexedDB.open('amadeus-writing', 2); r.onupgradeneeded = () => { for (const s of ['cards', 'revisions', 'works', 'flows']) r.result.createObjectStore(s, {keyPath: 'id'}); for (const s of ['meta', 'deleted']) r.result.createObjectStore(s, {keyPath: 'key'}); }; r.onsuccess = () => { const t = r.result.transaction('cards', 'readwrite'); cs.forEach(c => t.objectStore('cards').put(c)); t.oncomplete = () => { r.result.close(); done(); }; }; r.onerror = ng; }), S);
  await q.goto(url + '#space'); await q.waitForSelector('#fieldCanvas[data-state=settled]'); const all = s => q.evaluate(async s => (await import('./js/store.js')).getAll(s), s); ok((await all('cards')).length === 5, '前の版の保存庫を引き継ぐ');
  await q.click('#ags summary'); ok(await q.locator('#ags a[href="#discover"]').isVisible(), '「提案を頼む」へ行ける');
  await q.fill('#agsIn', reply); await q.click('#agsCheck'); await q.waitForSelector('#agsAdd:not([hidden])'); ok((await q.textContent('#agsAdd')).startsWith('2件') && (await q.textContent('#agsPlan')).includes('もとのカードがこの端末に見つからない') && (await all('proposals')).length === 0, '確かめるだけでは保存しない');
  await q.click('#agsAdd'); await q.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('提案 2')); ok((await all('proposals')).length === 2 && (await all('cards')).length === 5, '取り込んでもカードは増えない');
  await q.waitForTimeout(1600); if (process.env.SHOT) await q.screenshot({path: process.env.SHOT});
  const gold = () => q.evaluate(() => { const c = document.getElementById('fieldCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 230 && Math.abs(d[i + 1] - 154) < 20 && Math.abs(d[i + 2] - 77) < 30) n++; return n; });
  const lit = await gold(); ok(lit > 200, '橙の破線を描く（' + lit + '）');
  await q.fill('#agsIn', reply); await q.click('#agsCheck'); await q.waitForSelector('#agsPlan li'); ok(await q.locator('#agsAdd').isHidden() && (await q.textContent('#agsPlan')).includes('取り込み済み'), '同じ提案は二度入らない');
  const pick = t => q.evaluate(t => { const s = document.getElementById('fieldPick'); s.value = [...s.options].find(o => o.text.startsWith(t)).value; s.dispatchEvent(new Event('change')); }, t);
  await pick('手帳に任せた'); ok((await q.textContent('#fieldSel h2')).includes('<img') && await q.locator('#fieldSel img').count() === 0 && await q.locator('#fieldSel li').count() === 1, '提案の中の HTML は文字として出す');
  await pick('誰の記憶'); ok(await q.locator('#fieldSel li').count() === 2 && (await q.textContent('#fieldSel')).includes('反例が一つ'), 'もとのカードと添え書き');
  await q.waitForTimeout(800); if (process.env.SHOT) await q.screenshot({path: process.env.SHOT.replace('.png', '-sel.png'), fullPage: true});
  await q.click('.verdicts button:text-is("引き受ける")'); await q.waitForSelector('.verdicts button[aria-pressed=true]:text-is("引き受ける")'); ok((await all('proposals')).find(x => x.text.startsWith('誰の')).verdict === '引き受ける', '採否を保存し、選んだまま残る');
  await q.click('.verdicts button:text-is("棄却")'); await q.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('提案 1')); ok(await q.locator('#agsAllRow').isVisible() && await q.locator('#fieldSel').isHidden(), '棄却は普段は隠す'); await q.check('#agsAll'); await q.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('提案 2')); ok(true, '棄却した提案も出せる');
  await pick('約束は、二人'); ok((await q.textContent('#fieldSel')).includes('誰の記憶にもない'), 'カードからも提案へたどれる');
  const back = await q.evaluate(async () => { const B = await import('./js/backup.js'), b = await B.buildBackup(), T = await import('./js/text.js'); return {n: b.data.proposals.length, schema: b.schema, bad: (await B.planImport(JSON.stringify(b))).bad, md: T.cardsMarkdown(b.data.cards, new Map(b.data.cards.map(c => [c.id, c])))}; }); ok(back.n === 2 && back.schema === 8 && back.bad === 0 && !back.md.includes('誰の記憶'), 'バックアップに入り、Markdown の書き出しには混ざらない');
  await pick('手帳に任せた'); await q.click('#fieldSel button:has-text("提案を消す")'); await q.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('提案 1')); ok(said === 1 && (await all('proposals')).length === 1, '確かめてから消す');
  await q.click('[data-screen=field] .viewseg a[href="#field"]'); await q.waitForTimeout(1500); ok(await gold() > 80, '「空間」にも出る'); if (process.env.SHOT) await q.screenshot({path: process.env.SHOT.replace('.png', '-flat.png')});
  await q.evaluate(async id => { await (await import('./js/store.js')).remove('cards', id); }, ID(4)); await q.goto(url + '#menu'); await q.goto(url + '#space'); await q.waitForFunction(() => document.getElementById('fieldInfo').textContent.includes('つながり 2')); await pick('誰の記憶'); ok((await q.textContent('#fieldSel')).includes('削除されたカード 1枚'), 'もとのカードを消しても壊れない');
  ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'iPhone 幅ではみ出さない'); ok(!errs.length, '例外・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
