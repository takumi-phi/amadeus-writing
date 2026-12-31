// すべての試験を同時に実行する: node tests/all.js （text・merge以外は Playwright + Chromium が必要）
// 試験ごとに別のポートと別のブラウザを使うので互いに影響しない。同時に走らせる数は CPU の数まで（最大4）
const {spawn} = require('child_process'), path = require('path'), os = require('os');
const files = ['smoke', 'math', 'reading', 'flow', 'tree', 'field', 'strength', 'lines', 'quote', 'editing', 'storage', 'offline', 'shelf', 'ask', 'ags', 'aside', 'tabs', 'update', 'text', 'merge'];
const failed = [], queue = [...files];
const run = f => new Promise(done => {
  const p = spawn(process.execPath, [path.join(__dirname, f + '.js')]); let out = '';
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', code => {
    const fails = out.split('\n').filter(l => l.startsWith('FAIL')), passes = out.split('\n').filter(l => l.startsWith('PASS')).length;
    console.log((code === 0 ? 'OK   ' : 'NG   ') + f + '.js  PASS ' + passes + (fails.length ? '  ' + fails.join(' / ') : ''));
    if (code !== 0) { failed.push(f); if (!fails.length) console.log(out.slice(-800)); }
    done();
  });
});
const worker = async () => { while (queue.length) await run(queue.shift()); };
Promise.all(Array.from({length: Math.max(1, Math.min(4, os.cpus().length))}, worker)).then(() => {
  console.log(failed.length ? 'FAILURES: ' + failed.join(', ') : 'ALL OK');
  process.exit(failed.length ? 1 : 0);
});
