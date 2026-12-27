// 蔵書とつなぐ：Amadeus Library が GitHub の非公開リポジトリに置いた library.json を読み、出典の候補に使う。
// - 読むだけ。相手のファイルには書かない（この部品は GET しか呼ばない）
// - 鍵は自動保存と同じものを使う（鍵の対象に蔵書のリポジトリを足してもらう）
// - 書名・著者・出版社の控えは meta に置く。JSONバックアップにも送信内容にも入らない
import * as store from './store.js';
import {config, parseRepo, readFile, checkRepo} from './sync.js';

const FILE = 'library.json', KEY = 'shelf', KEPT = 'shelfBooks', EVERY = 300000;
let books = [], last = 0, running = null;
export const list = () => books;
export const info = async () => { const c = await store.getMeta(KEY); return c ? {...c, count: books.length} : null; };
export const guess = () => config() ? config().repo.split('/')[0] + '/amadeus-data' : '';

const str = v => typeof v === 'string' ? v.trim() : '';
export function parse(text) {
  const d = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (d?.app !== 'amadeus-library' || !Array.isArray(d.data?.books)) throw Error('Amadeus Library の記録ではありません。');
  return d.data.books.filter(b => str(b?.title)).sort((a, b) => str(b.updated).localeCompare(str(a.updated)))
    .map(b => ({id: 'shelf:' + str(b.id), title: str(b.title), author: str(b.author), publisher: str(b.publisher), shelf: true}));
}
const load = async () => { books = (await store.getMeta(KEPT))?.books || []; };

// 読み直す。返り値：候補が変わったか。つながらないときは前の控えを使い続ける
export function refresh(force = false) {
  if (running) return running;
  return running = (async () => {
    const c = await store.getMeta(KEY); if (!c || !config() || (!force && Date.now() - last < EVERY)) return false;
    const kept = await store.getMeta(KEPT);
    try {
      const f = await readFile(c.repo, FILE, kept?.sha); last = Date.now();
      if (!f) throw Error('蔵書を読めません。鍵の対象に ' + c.repo + ' が入っているか、Library で同期したかを確かめてください。');
      if (f.text) { books = parse(f.text); await store.setMeta(KEPT, {sha: f.sha, books}); }
      if (c.error) await store.setMeta(KEY, {repo: c.repo, error: ''});
      return !!f.text;
    } catch (e) {
      if (e.message) await store.setMeta(KEY, {repo: c.repo, error: e.message});
      if (force) throw e.message ? e : Error('GitHub につながりません。');
      return false;
    }
  })().finally(() => { running = null; });
}
export async function connect(repo) {
  const name = parseRepo(repo);
  if (!name) throw Error('リポジトリは「名前/リポジトリ名」の形で入れてください。');
  let r; try { r = await checkRepo(name); } catch (e) { throw e.message ? e : Error('GitHub につながりません。'); }
  if (!r) throw Error('リポジトリが見つかりません。鍵の設定で、対象に ' + name + ' を足してください。');
  await store.setMeta(KEPT, null); await store.setMeta(KEY, {repo: r.full_name, error: ''});
  try { await refresh(true); } catch (e) { await disconnect(); throw e; }
}
export async function disconnect() { books = []; await store.setMeta(KEY, null); await store.setMeta(KEPT, null); }
export async function start(changed) {
  await load(); if (books.length) changed();
  const go = async () => { if (!document.hidden && await refresh()) changed(); };
  addEventListener('online', go); document.addEventListener('visibilitychange', go);
  go();
}
