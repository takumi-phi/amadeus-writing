// データの形。JSONバックアップの schema 版番号もここで管理する。
// 原稿データはリポジトリに入れない（端末のIndexedDBとJSONバックアップだけに置く）。
// 設計の根拠：Notion「AWS｜第1回開発会議 議事録」第1〜4号議案
import {isDate} from './merge.js';
import {VERDICTS, DETAILS} from './ags.js';
import {GROUND, AGAINST, ANSWERS} from './strength.js';

export const APP = 'amadeus-writing';
export const SCHEMA = 9;            // JSONバックアップの形式版。形を変えたら上げ、migrate() に変換を足す（2：引用カード kind・source、3：出典に出版社 publisher、4：点検読書カード note、5：フロー flows、6：AGSの提案 proposals、7：近傍の書き込み asides、8：版にカード全体 card、9：関係「根拠」と反論への応答）
export const DB_NAME = 'amadeus-writing';
export const DB_VERSION = 4;        // IndexedDBの版。ストアを増やしたら上げる（2：flows、3：proposals、4：asides）
export const STORES = ['cards', 'revisions', 'works', 'flows', 'proposals', 'asides']; // バックアップ・統合の対象
export const BACKUP_WARN_DAYS = 7;

// 第2号議案：カードどうしの関係（あとから記録する）。関係を持つ側のカードに保存する
// カードの種類：思索（自分の文章）と引用（文献からの引用。出典を併記する）
export const KINDS = {thought: '思索', quote: '引用', reading: '点検読書'};
// 点検読書カードの種類（アドラー式の点検読書の成果物と、Biblioscope の欄から）。引用は kind 'quote' として保存する
export const READ_TYPES = ['要約', '構成', '主張', '引用', '概念', '疑問', '関連'];
export const NOTE_TYPES = READ_TYPES.filter(t => t !== '引用');
export const LINK_TYPES = ['補足', '反論', '根拠', '派生', '具体例', '類似', '矛盾', '関係未確定'];

// 近傍の書き込みの種類。独立したカードにするほどではないもの（2026-12-28 拓未の依頼）
export const ASIDE_TYPES = ['補足', '疑問', '定義', '論拠', '反証', '文献', '着想'];
// カードにするとき、元のカードとどの関係でつなぐか
export const JOIN = {補足: '補足', 疑問: '派生', 定義: '補足', 論拠: '補足', 反証: '反論', 文献: '補足', 着想: '派生'};

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

const str = v => typeof v === 'string' ? v : '';
const base = x => {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id) throw Error('IDがない');
  return {id: x.id, created: isDate(x.created) ? x.created : '', updated: isDate(x.updated) ? x.updated : ''};
};
// フォルダ：空白・読点区切り。「哲学/言語」のように / で階層を表す
export const parseFolders = s => [...new Set(String(s).split(/[\s,、，]+/).map(t => t.replace(/^\/+|\/+$/g, '').trim()).filter(Boolean))].slice(0, 20);

// 関係：根拠には same（同じ前提とみなす、もう一枚の根拠のID）、反論・矛盾には answers（応答の履歴。古い順の [{answer, why, at}]、answer が空なら未応答に戻した記録）が付くことがある
function normalizeLink(l) {
  const r = {type: l.type, to: l.to, at: isDate(l.at) ? l.at : ''};
  if (l.type === GROUND && str(l.same)) r.same = l.same;
  if (AGAINST.includes(l.type) && Array.isArray(l.answers)) {
    const list = l.answers.filter(a => a && isDate(a.at) && (a.answer === '' || ANSWERS.includes(a.answer))).map(a => ({answer: a.answer, why: str(a.why), at: a.at})).sort((a, b) => a.at.localeCompare(b.at));
    if (list.length) r.answers = list;
  }
  return r;
}

// カード：本文だけで書ける。created（作成日時）は固定、updated（最終更新）は自動、conceived（着想日時）は任意
function normalizeCard(x) {
  const c = base(x);
  c.text = str(x.text);
  c.kind = KINDS[x.kind] ? x.kind : 'thought';
  c.note = c.kind === 'reading' ? (NOTE_TYPES.includes(x.note) ? x.note : '主張') : '';
  const src = x.source && typeof x.source === 'object' ? x.source : {};
  c.source = {author: str(src.author), title: str(src.title), publisher: str(src.publisher), locator: str(src.locator)};
  c.conceived = str(x.conceived);
  c.folders = Array.isArray(x.folders) ? parseFolders(x.folders.filter(t => typeof t === 'string').join(' ')) : [];
  c.links = Array.isArray(x.links) ? x.links.filter(l => l && LINK_TYPES.includes(l.type) && typeof l.to === 'string' && l.to)
    .map(normalizeLink) : [];
  c.origin = x.origin && typeof x.origin === 'object' && typeof x.origin.workId === 'string'
    ? {workId: x.origin.workId, quote: str(x.origin.quote)} : null;
  return c;
}

// 版：編集で置き換わる前の本文。cardId のカードの、その時点（created＝旧版の最終更新）の本文を残す。
// card は、二台で別々に直して採らなかった側のカード全体（関係・フォルダ・出典なども戻せるように）。編集で残す版にはない
function normalizeRevision(x) {
  const r = base(x);
  r.cardId = str(x.cardId);
  r.text = str(x.text);
  if (x.card && typeof x.card === 'object') r.card = normalizeCard(x.card);
  return r;
}

// 篇：カードの並び。節は1枚または複数枚のカード（第1号議案）。節番号は並び順から振る。
// draft は随筆に展開した独立の草稿（元のカードに変更を波及させない）。draftFrom は展開時に参照したカード
function normalizeWork(x) {
  const w = base(x);
  w.title = str(x.title);
  w.sections = Array.isArray(x.sections) ? x.sections.filter(s => s && typeof s.id === 'string' && Array.isArray(s.cards))
    .map(s => ({id: s.id, cards: s.cards.filter(c => typeof c === 'string' && c)})).filter(s => s.cards.length) : [];
  w.draft = str(x.draft);
  w.draftAt = isDate(x.draftAt) ? x.draftAt : '';
  w.draftFrom = Array.isArray(x.draftFrom) ? x.draftFrom.filter(c => typeof c === 'string' && c) : [];
  return w;
}

// フロー：条件分岐の見通し。形は js/flow.js の冒頭を参照。IDの重複と、行き先のない「戻る・合流」は直して読む
function normalizeFlow(x) {
  const f = base(x), ids = new Set();
  f.title = str(x.title);
  const read = l => (Array.isArray(l) ? l : []).filter(n => n && typeof n === 'object' && typeof n.id === 'string' && n.id && !ids.has(n.id) && ids.add(n.id))
    .map(n => typeof n.to === 'string' && n.to ? {id: n.id, to: n.to, c: str(n.c), g: n.g === true} : {id: n.id, t: str(n.t), card: str(n.card), c: str(n.c), g: n.g === true, k: read(n.k)});
  const own = new Set(), note = l => l.forEach(n => { if (!n.to) { own.add(n.id); note(n.k); } });
  const tidy = l => l.filter(n => !n.to || own.has(n.to)).map(n => n.to ? n : {...n, k: tidy(n.k)});
  const nodes = read(x.nodes); note(nodes);
  f.nodes = tidy(nodes).filter(n => !n.to);
  return f;
}

// 提案：Claude との対話から取り込んだ「次の問い」（js/ags.js）。カードではないので、書き出し・検索・篇には出さない。from はもとにしたカード
function normalizeProposal(x) {
  const p = base(x);
  p.question = str(x.question); p.text = str(x.text);
  p.from = Array.isArray(x.from) ? [...new Set(x.from.filter(c => typeof c === 'string' && c))] : [];
  p.detail = Object.fromEntries(Object.keys(DETAILS).map(k => [k, str(x.detail?.[k])]));
  p.verdict = VERDICTS.includes(x.verdict) ? x.verdict : '未定';
  return p;
}

// 近傍：カード cardId に付く書き込み。カードとは別の記録にして、カード本文との書き換えの衝突を避ける。枚数・検索・篇・Markdown には出さない
function normalizeAside(x) {
  const a = base(x);
  a.cardId = str(x.cardId); a.text = str(x.text);
  a.type = ASIDE_TYPES.includes(x.type) ? x.type : '補足';
  return a;
}

export const NORMALIZE = {cards: normalizeCard, revisions: normalizeRevision, works: normalizeWork, flows: normalizeFlow, proposals: normalizeProposal, asides: normalizeAside};

export function newCard(text, extra = {}) {
  const t = now();
  return {id: uid(), created: t, updated: t, text, kind: 'thought', note: '', source: {author: '', title: '', publisher: '', locator: ''}, conceived: '', folders: [], links: [], origin: null, ...extra};
}
export function newAside(cardId, type, text) {
  const t = now();
  return {id: uid(), created: t, updated: t, cardId, type, text};
}
export function newWork(title = '') {
  const t = now();
  return {id: uid(), created: t, updated: t, title, sections: [], draft: '', draftAt: '', draftFrom: []};
}
export function newFlow(title = '', nodes = []) {
  const t = now();
  return {id: uid(), created: t, updated: t, title, nodes};
}

// 1行目（空行を飛ばす）を見出しとして使う
export const cardTitle = (c, n = 40) => {
  const line = (c?.text || '').split('\n').find(l => l.trim())?.trim() || '（空のカード）';
  const cut = globalThis.TeXText?.cut; if (cut) return cut(line, n); // 数式の途中では切らない
  return [...line].length > n ? [...line].slice(0, n).join('') + '…' : line;
};

// 出典の表記：著者『書名』箇所（空の欄は省く）
export const sourceText = s => {
  const v = k => (s?.[k] || '').trim();
  const head = [v('author'), v('title') && '『' + v('title') + '』', v('publisher') && '（' + v('publisher') + '）'].join('');
  return head + (v('locator') ? (head ? ' ' : '') + v('locator') : '');
};
export const isQuote = c => c?.kind === 'quote';
export const isReading = c => c?.kind === 'reading';
export const hasSource = c => isQuote(c) || isReading(c);   // 出典（本）を持つカード

// schema 1 → 2：カードに kind・source がないだけなので、正規化で思索・空の出典になる
// schema 2 → 3：出典に publisher がないだけなので、正規化で空の出版社になる
export function migrate(data) {
  if (data.schema === 1) data = {...data, schema: 2};
  if (data.schema === 2) data = {...data, schema: 3};
  if (data.schema === 3) data = {...data, schema: 4};          // 3 → 4：note がないだけ
  if (data.schema === 4) data = {...data, schema: 5};          // 4 → 5：フローがないだけ
  if (data.schema === 5) data = {...data, schema: 6};          // 5 → 6：提案がないだけ
  if (data.schema === 6) data = {...data, schema: 7};          // 6 → 7：近傍がないだけ
  if (data.schema === 7) data = {...data, schema: 8};          // 7 → 8：版に card がないだけ
  if (data.schema === 8) data = {...data, schema: 9};          // 8 → 9：「根拠」と応答がないだけ
  if (data.schema === SCHEMA) return data;
  throw Error('対応していない形式版です（schema ' + data.schema + '）');
}
