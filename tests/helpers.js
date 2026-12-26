// 試験の共通部品：静的サーバーと Chromium の起動
// 手元に Playwright の Chromium がなければ CHROME_PATH=/usr/bin/google-chrome のように指定できる
const http = require('http'), fs = require('fs'), path = require('path');
const {chromium} = require('playwright');
const TYPES = {'.webmanifest': 'application/manifest+json', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'};

async function serve(ROOT = path.join(__dirname, '..')) {
  const server = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (u === '/favicon.ico') { r.statusCode = 204; return r.end(); } // CSS を直接開くとブラウザが取りに来る。遅れて届く404を画面のエラーと数えない
    let f = path.join(ROOT, u);
    if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
    r.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {server, url: 'http://127.0.0.1:' + server.address().port + '/'};
}
const launch = () => chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const finish = () => process.exit(fail ? 1 : 0);
// ページの例外・CSP違反・外部への通信を集める
function watch(p, origin, errs, dialogs = [], allow = []) {
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  p.on('request', q => { if (!q.url().startsWith(origin) && !allow.some(a => q.url().startsWith(a)) && !q.url().startsWith('blob:') && !q.url().startsWith('data:')) errs.push('external: ' + q.url()); });
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
}
// 起動演出を飛ばす（演出そのものは smoke.js で試す）
const noSplash = ctx => ctx.addInitScript(() => { try { sessionStorage.setItem('aws.splashShown', '1'); } catch {} });
// 起動演出なしの新しい環境でページを開く
const freshPage = async (b, opts = {}) => { const c = await b.newContext(opts); await noSplash(c); return c.newPage(); };
// sel が出ている画面で、見えているボタンと選択欄がすべて高さ44px以上か。動きの途中に左右されない配置上の高さを、1回でまとめて測る
// フロー図の「＋」（.fp）と条件の札（.fl）は、見た目を小さいまま押せる範囲を ::after で広げてあるので除く（flow.js で測る）
async function tall(p, sel, name) {
  await p.waitForSelector(sel);
  const r = await p.evaluate(s => ({n: document.querySelectorAll(s).length, low: [...document.querySelectorAll('button:not(.fp):not(.fl),select')].filter(e => e.offsetParent && e.offsetHeight < 44).map(e => (e.id || e.textContent.trim().slice(0, 12)) + ' ' + e.offsetHeight)}), sel);
  ok(r.n > 0 && !r.low.length, name + '：ボタンは高さ44px以上' + (r.low.length ? '：' + r.low.join('、') : ''));
}
module.exports = {tall, serve, launch, ok, finish, watch, noSplash, freshPage};
