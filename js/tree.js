// 系統樹：カードの関係と本文の共通語から、カードどうしの親子を組み立てる。DOMにもIndexedDBにも依存しない純粋関数（tests/tree.js で試す）
// 確定の枝＝著者が記録した関係。候補の枝＝本文に共通する語からの推定。候補は著者が採用するまで保存しない。
// 本文は端末の外へ送らない。意味は読まないので、同じことを別の語で書いたカードは候補にならない。
import {cardTitle, isQuote, isReading} from './schema.js';

export const LEVELS = {none: Infinity, few: .3, normal: .18, many: .1};   // 候補に必要な近さ（0〜1）
// 親を選ぶ順：関係が複数あるカードは、系統を最もよく表す関係の相手を親にし、残りは「ほかの関係」に出す
const RANK = ['派生', '反論', '根拠', '補足', '具体例', '矛盾', '類似', '関係未確定'];
const STOP = new Set('the and for that this with from are was not but you his her have has which what who can will its into our their they'.split(' '));
export const pairKey = (a, b) => [a, b].sort().join('|');

// 語の取り出し：漢字・カタカナ・英字の連なり。長い漢字列は二字ずつにも分ける（「言語行為論」と「言語」を結ぶため）
export function termsOf(text) {
  const m = new Map(), add = (t, n) => m.set(t, (m.get(t) || 0) + n);
  const s = String(text || '').normalize('NFKC').toLowerCase();
  for (const [w] of s.matchAll(/[\p{Script=Han}々]+|[\p{Script=Katakana}ー]{2,}|\p{Script=Latin}{3,}/gu)) {
    if (/^\p{Script=Han}/u.test(w)) {
      const c = [...w];
      if (c.length === 1) { add(w, .4); continue; }          // 一字は意味が広いので軽く数える
      add(w, 1);
      if (c.length > 2) for (let i = 0; i < c.length - 1; i++) add(c[i] + c[i + 1], .5);
    } else if (!STOP.has(w)) add(w, 1);
  }
  return m;
}

// どのカードにも出る語は軽く、珍しい語は重くして、カードどうしの近さ（余弦）を測る
function vectors(cards) {
  const tf = cards.map(c => termsOf(c.text)), df = new Map();
  for (const t of tf) for (const k of t.keys()) df.set(k, (df.get(k) || 0) + 1);
  return tf.map(t => {
    const v = new Map(); let n = 0;
    for (const [k, f] of t) { const w = (1 + Math.log(1 + f)) * f ** .5 * Math.log(1 + cards.length / df.get(k)); v.set(k, w); n += w * w; }
    n = Math.sqrt(n) || 1; for (const [k, w] of v) v.set(k, w / n);
    return v;
  });
}
// 根拠として見せる語：両方の本文に出る、いちばん長い連なり（「言語」「行為」でなく「言語行為」）を、効いている順に三つまで
function reasons(a, b, ta, tb) {
  const other = String(tb).normalize('NFKC').toLowerCase(), shared = [...a].filter(([k]) => b.has(k)), found = new Set();
  for (const [w] of String(ta).normalize('NFKC').toLowerCase().matchAll(/[\p{Script=Han}々]+/gu)) {
    const c = [...w];
    for (let i = 0; i < c.length; i++) for (let j = c.length; j > i; j--) { const t = c.slice(i, j).join(''); if (other.includes(t)) { found.add(t); break; } }
  }
  for (const [k] of shared) if (!/^\p{Script=Han}/u.test(k)) found.add(k);
  const weigh = t => shared.reduce((n, [k, w]) => n + (t.includes(k) ? w * b.get(k) : 0), 0);
  return [...found].filter(k => ![...found].some(o => o !== k && o.includes(k))).map(k => [k, weigh(k)]).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, 3).map(x => x[0]);
}

// 語の近さ（FIELD の3Dで使う）。of[i] は近い順の [相手の番号, 余弦]。relation の有無は見ない
export function likeness(list, {min = .05, keep = 8} = {}) {
  const v = vectors(list), index = new Map(), of = list.map(() => []);
  v.forEach((m, i) => {
    const score = new Map(); for (const [k, w] of m) { for (const j of index.get(k) || []) score.set(j, (score.get(j) || 0) + w * v[j].get(k)); if (!index.has(k)) index.set(k, []); index.get(k).push(i); }
    for (const [j, s] of score) if (s >= min) { of[i].push([j, s]); of[j].push([i, s]); }
  });
  return {of: of.map(a => a.sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, keep)), words: (i, j) => reasons(v[i], v[j], list[i].text, list[j].text)};
}

// 返り値：{roots: [node], alone: [card], confirmed, guessed}
// node = {card, children, edge: null | {type, guess, parent, score, words}, cross: [{type, to}], size, latest}
export function buildTree(cards, {level = 'normal', rejected = []} = {}) {
  const list = [...cards].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  const byId = new Map(list.map(c => [c.id, c])), parent = new Map(), edge = new Map(), cross = new Map();
  const loops = (child, to) => { for (let x = to; x; x = parent.get(x)) if (x === child) return true; return false; };

  for (const c of list) {
    const links = c.links.filter(l => l.to !== c.id && byId.has(l.to)).sort((a, b) => RANK.indexOf(a.type) - RANK.indexOf(b.type));
    const up = links.find(l => !loops(c.id, l.to));          // 互いに関係を向けたカードで輪にしない
    if (up) { parent.set(c.id, up.to); edge.set(c.id, {type: up.type, guess: false}); }
    cross.set(c.id, links.filter(l => l !== up).map(l => ({type: l.type, to: l.to})));
  }
  const confirmed = parent.size, min = LEVELS[level] ?? LEVELS.normal;
  if (min < Infinity) {
    const no = new Set(rejected), v = vectors(list), index = new Map();   // 語 → それまでに書かれたカード
    const linked = new Set(list.flatMap(c => c.links.map(l => pairKey(c.id, l.to))));
    list.forEach((c, i) => {
      if (!parent.has(c.id)) {
        const score = new Map();
        for (const [k, w] of v[i]) for (const j of index.get(k) || []) score.set(j, (score.get(j) || 0) + w * v[j].get(k));
        const best = [...score].filter(([, s]) => s >= min).sort((a, b) => b[1] - a[1] || a[0] - b[0])
          .find(([j]) => { const p = pairKey(c.id, list[j].id); return !no.has(p) && !linked.has(p) && !loops(c.id, list[j].id); });
        if (best) { parent.set(c.id, list[best[0]].id); edge.set(c.id, {type: '', guess: true, parent: list[best[0]].id, score: best[1], words: reasons(v[i], v[best[0]], c.text, list[best[0]].text)}); }
      }
      for (const k of v[i].keys()) { if (!index.has(k)) index.set(k, []); index.get(k).push(i); }
    });
  }
  const nodes = new Map(list.map(c => [c.id, {card: c, children: [], edge: edge.get(c.id) || null, cross: cross.get(c.id), size: 1, latest: c.created}]));
  for (const c of list) if (parent.has(c.id)) nodes.get(parent.get(c.id)).children.push(nodes.get(c.id));
  const tops = list.filter(c => !parent.has(c.id)).map(c => nodes.get(c.id));
  // 再帰せずに枚数と最終日時を集める（長い一本道でも止まらない）
  for (const r of tops) { const order = [r]; for (let i = 0; i < order.length; i++) order.push(...order[i].children);
    for (const n of order.reverse()) for (const k of n.children) { n.size += k.size; if (k.latest > n.latest) n.latest = k.latest; } }
  return {roots: tops.filter(n => n.size > 1).sort((a, b) => b.size - a.size || b.latest.localeCompare(a.latest)),
    alone: tops.filter(n => n.size === 1).map(n => n.card), confirmed, guessed: parent.size - confirmed};
}
// 前から順に {node, depth} を並べる
export function walk(root) {
  const out = [], stack = [[root, 0]];
  while (stack.length) { const [node, depth] = stack.pop(); out.push({node, depth}); for (const k of [...node.children].reverse()) stack.push([k, depth + 1]); }
  return out;
}
export const kindLabel = c => isQuote(c) ? '引用' : isReading(c) ? c.note : '';

export function treeMarkdown(tree) {
  const out = ['# 系統樹', '', '確定の枝 ' + tree.confirmed + ' · 候補の枝 ' + tree.guessed + '（候補は本文の共通語からの推定）', ''];
  for (const r of tree.roots) {
    out.push('## ' + cardTitle(r.card, 60) + '（' + r.size + '枚）', '');
    for (const {node: n, depth} of walk(r)) {
      const e = n.edge, k = kindLabel(n.card);
      out.push('  '.repeat(depth) + '- ' + (depth ? (e.guess ? '（候補：' + e.words.join('・') + '）' : '【' + e.type + '】') : '') + (k ? '［' + k + '］' : '') + cardTitle(n.card, 60));
    }
    out.push('');
  }
  if (tree.alone.length) out.push('## つながりのないカード', '', ...tree.alone.map(c => '- ' + cardTitle(c, 60)), '');
  return out.join('\n');
}
