// 新しい版への入れ替えの試験: node tests/update.js （要 Playwright + Chromium）。写しを配信し、途中で書き換える
const fs = require('fs'), os = require('os'), path = require('path'), {spawnSync} = require('child_process');
const {serve, launch, ok, finish, noSplash} = require('./helpers.js');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aws-up-')), src = path.join(__dirname, '..');
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons', 'scripts']) fs.cpSync(path.join(src, f), path.join(dir, f), {recursive: true});
  const mark = t => { const f = path.join(dir, 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/<title>.*<\/title>/, '<title>' + t + '</title>')); };
  const {server, url} = await serve(dir), b = await launch(), ctx = await b.newContext(); await noSplash(ctx);
  const p = await ctx.newPage(); await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  const check = () => p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); try { await r.update(); } catch {} const w = r.installing; if (w) await new Promise(d => { w.onstatechange = () => { if (w.state !== 'installing') d(); }; }); });
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller) && await p.locator('#update').isHidden(), '更新がなければ知らせない');
  // 配信の途中：sw.js だけ新しく、ほかが古い
  const old = fs.readFileSync(path.join(dir, 'index.html')); mark('NEW'); spawnSync(process.execPath, [path.join(dir, 'scripts/sw.mjs')]);
  const fresh = fs.readFileSync(path.join(dir, 'index.html')); fs.writeFileSync(path.join(dir, 'index.html'), old);
  await check(); await p.waitForTimeout(200); await p.reload(); await p.waitForSelector('[data-screen=write]:not([hidden])');
  ok(await p.locator('#update').isHidden() && await p.title() !== 'NEW', '版がそろわないうちは採用せず、今の版で動く');
  fs.writeFileSync(path.join(dir, 'index.html'), fresh); await check();
  ok(await p.waitForSelector('#update:not([hidden])', {timeout: 5000}).then(() => true, () => false), '新しい版がそろったら知らせる');
  await p.fill('#cardNew', '書きかけの一文'); await p.click('#updateNow');
  ok(await p.waitForFunction(() => document.title === 'NEW', null, {timeout: 6000}).then(() => true, () => false), '「更新する」で替わる');
  ok(await p.waitForFunction(() => document.getElementById('cardNew').value === '書きかけの一文', null, {timeout: 4000}).then(() => true, () => false), '更新しても書きかけは消えない');
  ok((await p.evaluate(() => caches.keys())).length === 1, '古い版の本体を片付ける');
  await b.close(); server.close(); fs.rmSync(dir, {recursive: true}); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
