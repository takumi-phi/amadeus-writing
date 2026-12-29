// 外部への自動保存：書いたものは先に端末へ保存し、つながったときに GitHub の非公開リポジトリへ送る。
// - 送るのは JSON バックアップと同じ形の1ファイル。過去の版は GitHub の履歴に残る
// - 保存先がほかの端末で進んでいたら、先に統合してから送る（store.js と同じ規則：新しい方を採り、削除は復活させない）。
//   両方で書き換えていて負けた側の内容は、カードなら「版の履歴」（カード全体）、篇・フロー・近傍の書き込みなら控えとして残す
// - 書く直前に毎回、保存先が非公開かを確かめる。公開・確かめられないときは書かない
// - 保存先に読めない記録が1件でもあれば、端末へ取り込まず、上書きもしない（手動の復元は、読めない分だけを飛ばす）
// - 鍵と接続先は端末の設定（meta）にだけ置く。JSONバックアップにも送信内容にも入れない
import * as store from './store.js';
import {buildBackup, planImport, applyImport, LAST_BACKUP, LAST_CHANGE} from './backup.js';
import {now} from './schema.js';

const API = 'https://api.github.com', FILE = 'amadeus-writing.json', CONFIG = 'sync', STATE = 'syncState';
const EVERY = 60000;                       // 書いてから送るまでの間、失敗したときに試し直す間隔
const COUNTED = ['cards', 'works', 'flows', 'proposals', 'asides'];

const V = 2;                               // STATE の版。v0.7.1 までは印の付け漏れがありえたため、古ければ一度だけ保存先と突き合わせる

let cfg = null, timer = 0, running = null, queued = false, phase = 'idle', error = '', notify = () => {}, pulled = async () => {};
export const config = () => cfg && {repo: cfg.repo, auto: cfg.auto};

class SyncError extends Error { constructor(m, retry = false) { super(m); this.retry = retry; } }
class Offline extends Error {}

async function api(path, {method = 'GET', body, token = cfg.token} = {}) {
  let r;
  try {
    r = await fetch(API + path, {method, cache: 'no-store', signal: AbortSignal.timeout?.(45000), body: body && JSON.stringify(body),
      headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'}});
  } catch { throw new Offline(); }
  if (r.ok) return r.json().catch(() => { throw new Offline(); });
  if (r.status === 404 && method === 'GET') return null;
  if ((r.status === 409 || r.status === 422) && method === 'PUT') return 'conflict';
  if (r.status === 401) throw new SyncError('鍵が無効か、期限が切れています。新しい鍵でつなぎ直してください。');
  if (r.status === 429 || r.status >= 500 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new SyncError('GitHub が混み合っています。あとで自動的に試し直します。', true);
  if (r.status === 403 || r.status === 404) throw new SyncError('このリポジトリに書き込めません。鍵の対象と Contents の権限（Read and write）を確かめてください。');
  throw new SyncError('GitHub に保存できませんでした（' + r.status + '）。', true);
}
const toB64 = s => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); };
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

export function parseRepo(s) {
  const m = String(s).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '').match(/^([A-Za-z0-9-]+)\/([\w.-]+)$/);
  return m ? m[1] + '/' + m[2] : '';
}

// 送り先：ファイルの版（sha）が前回のままなら中身は読まない
const readRemote = known => readFile(cfg.repo, FILE, known);
export const checkRepo = repo => api('/repos/' + repo);
export async function readFile(repo, file, known) {
  const f = await api('/repos/' + repo + '/contents/' + file);
  if (!f) return null;
  if (f.sha === known) return {sha: f.sha};
  let b64 = f.content;
  if (!b64 && f.size) b64 = (await api('/repos/' + repo + '/git/blobs/' + f.sha))?.content;   // 1MB を超えると中身が別になる
  if (!b64) throw new SyncError('保存先のファイルを読めませんでした。', true);
  return {sha: f.sha, text: fromB64(b64)};
}

// 公開のリポジトリには書かない。つないだ後に公開へ変えられることもあるので、書く直前に毎回確かめる
async function checkPrivate() {
  const r = await api('/repos/' + cfg.repo);
  if (r?.private === true) return;
  throw new SyncError(r?.private === false ? '保存先のリポジトリが公開されているため、送らずに止めました。GitHub で非公開に戻してください。' : '保存先が非公開と確かめられないため、送らずに止めました。リポジトリの名前と、鍵の対象を確かめてください。');
}

const same = (a, b) => JSON.stringify({...a, updated: ''}) === JSON.stringify({...b, updated: ''});
// 前回送ったあとに両方で書き換えていたら、負ける側を残す。IDは元の記録と版から決めるので、繰り返しても増えない
async function keepLosers(plan, since) {
  for (const s of COUNTED) for (const r of s === 'proposals' ? [] : plan.stores[s].records) {   // 提案は採否だけが変わるので、控えは残さず新しい方を採る
    const mine = await store.get(s, r.id);
    if (!mine || mine.updated === r.updated || same(mine, r)) continue;
    const [lose, win] = mine.updated < r.updated ? [mine, r] : [r, mine];
    if (since && lose.updated <= since) continue;
    if (s === 'cards') {
      await store.put('revisions', {id: lose.id + '@' + lose.updated, cardId: lose.id, created: lose.updated, updated: now(), text: lose.text, card: lose}, {touch: false});   // 本文が同じでも、関係などの違いを残す
    } else if (s === 'asides') {
      if (lose.text !== win.text) await store.put(s, {...lose, id: lose.id + '~' + lose.updated, updated: now()}, {touch: false});
    } else {
      const id = lose.id + '~' + lose.updated;
      if (!(await store.get(s, id))) await store.put(s, {...lose, id, updated: now(), title: (lose.title || '無題') + '（別の端末との控え）'}, {touch: false});
    }
  }
}
// 端末にあって保存先にないもの（新しい記録・新しい削除）があるか
function ahead(local, remote) {
  for (const s of Object.keys(local.data)) {
    const there = new Map((remote.data?.[s] || []).map(r => [r.id, r.updated])), gone = new Map((remote.deleted?.[s] || []).map(t => [t.id, t.deleted]));
    if (local.data[s].some(r => !there.has(r.id) || there.get(r.id) < r.updated)) return true;
    if (local.deleted[s].some(t => !gone.has(t.id) || gone.get(t.id) < t.deleted)) return true;
  }
  return false;
}

async function exchange() {
  for (let i = 0; i < 4; i++) {
    const st = await store.getMeta(STATE) || {}, remote = await readRemote(st.v === V ? st.sha : undefined);
    let merged = null;
    if (remote?.text) {
      let plan; try { plan = await planImport(remote.text); } catch (e) { throw new SyncError('保存先のファイルを読めないため、上書きせずに止めました（' + e.message + '）'); }
      if (plan.bad) throw new SyncError('保存先に読めない記録が' + plan.bad + '件あるため、取り込みも上書きもせずに止めました。GitHub の履歴から、保存先のファイルを前の版に戻してください。');
      await keepLosers(plan, st.at);
      const news = Object.values(plan.stores).some(p => p.added || p.updated || p.removed);
      if (news) { await applyImport(plan); await pulled(); }
      merged = JSON.parse(remote.text);
    }
    const at = now(), change = await store.getMeta(LAST_CHANGE) || '', b = await buildBackup();
    if (remote && !merged && !((await store.getMeta(LAST_CHANGE) || '') > (st.change || ''))) return st;
    let sha = remote?.sha;
    if (!merged || ahead(b, merged)) {
      await checkPrivate();
      const r = await api('/repos/' + cfg.repo + '/contents/' + FILE, {method: 'PUT', body: {message: 'AWS 自動保存 ' + at + '（カード' + b.data.cards.length + '枚）', content: toB64(JSON.stringify(b)), ...(sha ? {sha} : {})}});
      if (r === 'conflict') continue;                                 // 送る直前に別の端末が書いた。読み直して統合する
      sha = r.content.sha;
    }
    await store.setMeta(STATE, {v: V, sha, at, change});
    await store.setMeta(LAST_BACKUP, b.exported);
    return;
  }
  throw new SyncError('別の端末と同時に保存しているため、あとで試し直します。', true);
}

// 一度に一つだけ動かす（同じ端末の別のタブとも重ねない）
export function run() {
  if (!cfg || !store.storageOK) return Promise.resolve();
  if (running) return running;
  clearTimeout(timer); timer = 0;
  running = (async () => {
    phase = 'sending'; notify();
    let again = false;
    try {
      const go = async () => { await reload(); if (cfg) await exchange(); };
      await (navigator.locks ? navigator.locks.request('amadeus-writing.sync', go) : go());
      phase = 'idle'; error = '';
    } catch (e) {
      if (e instanceof Offline) { phase = 'offline'; error = ''; again = true; }
      else { phase = 'error'; error = e instanceof SyncError ? e.message : '自動保存に失敗しました（' + e.message + '）'; again = !(e instanceof SyncError) || e.retry; }
    }
    running = null; notify();
    if (queued) { queued = false; if (cfg?.auto) return run(); }           // 送受信の間に来た合図の分
    if (cfg?.auto && (again || (phase === 'idle' && await dirty()))) later();
  })();
  return running;
}
async function dirty() { const st = await store.getMeta(STATE) || {}; return !st.at || (await store.getMeta(LAST_CHANGE) || '') > (st.change || ''); }
function later(ms = EVERY) { if (!timer && cfg?.auto) timer = setTimeout(() => { timer = 0; run(); }, ms); }
const auto = async () => { if (!cfg?.auto) return; if (running) queued = true; else await run(); };

// 画面に出す状態：{on, auto, repo, phase, error, pending, last}
export async function info() {
  if (!cfg) return {on: false};
  const st = await store.getMeta(STATE) || {}; let pending = 0;
  if (await dirty()) {
    const since = st.at || '', del = await store.getDeleted();
    for (const s of COUNTED) { pending += (await store.getAll(s)).filter(r => r.updated > since).length; if (since) pending += Object.values(del[s]).filter(t => t > since).length; }
    pending ||= 1;
  }
  return {on: true, auto: cfg.auto, repo: cfg.repo, phase: phase === 'idle' && !navigator.onLine ? 'offline' : phase, error, pending, last: st.at || ''};
}

async function reload() { cfg = await store.getMeta(CONFIG) || null; }
export async function connect(repo, token) {
  const name = parseRepo(repo); token = String(token).trim();
  if (!name) throw Error('リポジトリは「名前/リポジトリ名」の形で入れてください。');
  if (!token.startsWith('github_pat_')) throw Error('鍵は github_pat_ で始まるもの（リポジトリを一つに絞れる種類）を使ってください。');
  let r;
  try { r = await api('/repos/' + name, {token}); } catch (e) { throw e instanceof Offline ? Error('GitHub につながりません。電波のある場所で設定してください。') : e; }
  if (!r) throw Error('リポジトリが見つかりません。名前と、鍵の対象に選んだリポジトリを確かめてください。');
  if (r.private !== true) throw Error('このリポジトリは公開されています。原稿が誰にでも読めてしまうため、つなぎません。非公開のリポジトリを使ってください。');
  if (running) await running;
  const old = await store.getMeta(CONFIG);
  if (old?.repo !== r.full_name) await store.setMeta(STATE, null);
  await store.setMeta(CONFIG, {repo: r.full_name, token, auto: true}); await reload();
  await run();
}
export async function disconnect() { if (running) await running; clearTimeout(timer); timer = 0; await store.setMeta(CONFIG, null); await store.setMeta(STATE, null); cfg = null; phase = 'idle'; error = ''; notify(); }
export async function setAuto(on) { if (!cfg) return; await store.setMeta(CONFIG, {...cfg, auto: on}); await reload(); if (on) await run(); else { clearTimeout(timer); timer = 0; if (!running) { phase = 'idle'; error = ''; } notify(); } }

export async function start(hooks) {
  notify = hooks.notify; pulled = hooks.pulled; await reload(); notify();
  addEventListener('online', auto);
  addEventListener('offline', () => notify());
  // iPad では閉じている間は送れない。開いたとき・戻ったときに送り、離れるときも間に合えば送る
  document.addEventListener('visibilitychange', async () => { if (!document.hidden) auto(); else if (cfg?.auto) { await new Promise(r => setTimeout(r, 200)); if (await dirty()) auto(); } });
  auto();
}
export const changed = () => { if (cfg) { notify(); later(); } };
