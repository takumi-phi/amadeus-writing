// オフライン起動用の sw.js に、配信するファイルの一覧とハッシュを書き込む: npm run sw
// js・css・index.html・アイコンを直したら必ず実行する（tests/offline.js が食い違いを見つける）
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, readdirSync} from 'node:fs';
const root = new URL('../', import.meta.url), ls = (d, ext) => readdirSync(new URL(d, root)).filter(f => ext.test(f)).sort().map(f => d + f);
const files = ['index.html', 'manifest.webmanifest', ...ls('css/', /\.css$/), ...ls('js/', /\.js$/), ...ls('icons/', /\.png$/)];
const sha = b => createHash('sha256').update(b).digest('hex');
const list = Object.fromEntries(files.map(f => [f, sha(readFileSync(new URL(f, root)))]));
const at = new URL('sw.js', root), old = readFileSync(at, 'utf8');
const next = old.replace(/\/\* LIST \*\/[\s\S]*?\/\* END \*\//, () => '/* LIST */\nconst FILES = ' + JSON.stringify(list, null, 2) + ';\n/* END */');
if (process.argv.includes('--check')) { if (next !== old) { console.error('sw.js が古い。npm run sw を実行してください'); process.exit(1); } }
else { writeFileSync(at, next); console.log(files.length + ' files'); }
