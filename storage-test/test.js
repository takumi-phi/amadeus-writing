// 試験1：同じ github.io の下にある二つのアプリ（Safari本体・ホーム画面に追加したアプリ）が、
// 端末内の保存（IndexedDB）を共有できるかを調べる。書くのは試験用の印（ダミー）だけ。
// Amadeus・AWS の保存庫は、あれば件数だけを数える（中身は読まない・新しく作らない）。
const $ = id => document.getElementById(id);
const label = document.body.dataset.label;
const mode = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'ホーム画面アプリ' : 'ブラウザ';
$('where').textContent = label + '（' + mode + '）';
const req = r => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
const openTest = () => { const r = indexedDB.open('aws-storage-test', 1); r.onupgradeneeded = () => r.result.createObjectStore('marks', {keyPath: 'id'}); return req(r); };

async function show() {
  const db = await openTest();
  const marks = await req(db.transaction('marks').objectStore('marks').getAll());
  db.close();
  const ul = $('marks'); ul.replaceChildren();
  for (const m of marks.sort((a, b) => b.at.localeCompare(a.at))) {
    const li = document.createElement('li');
    li.textContent = m.label + '（' + m.mode + '）が ' + new Date(m.at).toLocaleString('ja-JP') + ' に記録';
    if (m.label === label && m.mode === mode) li.className = 'self';
    ul.append(li);
  }
  if (!marks.length) ul.append(Object.assign(document.createElement('li'), {textContent: 'まだ記録がない', className: 'muted'}));
  const other = marks.filter(m => !(m.label === label && m.mode === mode));
  $('verdict').textContent = other.length ? '共有できている：ほかの場所で書いた記録が見える（' + other.map(m => m.label + '・' + m.mode).join('、') + '）'
    : 'ほかの場所の記録はまだ見えない。もう一方でも「記録する」を押してから、ここを開き直して確かめる。';
  // Amadeus・AWS の保存庫（件数のみ）
  const names = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : null;
  const out = [];
  for (const [name, stores] of [['amadeus', ['documents', 'memos']], ['amadeus-writing', ['cards', 'works']]]) {
    if (!names) { out.push(name + '：この端末では確かめられない'); continue; }
    if (!names.includes(name)) { out.push(name + '：見えない'); continue; }
    try {
      const d = await req(indexedDB.open(name));
      const n = []; for (const s of stores) if (d.objectStoreNames.contains(s)) n.push(s + ' ' + await req(d.transaction(s).objectStore(s).count()) + '件');
      d.close(); out.push(name + '：見える（' + n.join('・') + '）');
    } catch { out.push(name + '：開けない'); }
  }
  $('apps').textContent = out.join(' ／ ');
}
$('mark').onclick = async () => {
  const db = await openTest(), tx = db.transaction('marks', 'readwrite');
  tx.objectStore('marks').put({id: label + ':' + mode, label, mode, at: new Date().toISOString()});
  await new Promise(r => { tx.oncomplete = r; }); db.close();
  await show();
};
$('clear').onclick = async () => { if (!confirm('試験の記録をこの場所から消しますか？')) return; await req(indexedDB.deleteDatabase('aws-storage-test')); await show(); };
show();
