// FLOW：条件分岐の見通し（Amadeus Synthesis の FLOW を思索向けに移したもの）。DOMにもIndexedDBにも依存しない純粋関数（tests/flow.js で試す）
// flow.nodes = 起点の配列。一手 {id, t, card, c, g, k: [次の一手…]}。矢印の条件は行き先側の c。{id, to, c, g} は既にある一手への「戻る・合流」。
// card はカードのID（空なら t だけの覚え書き）、g は実際に考えを進めた印
import {cardTitle} from './schema.js';

// 分かれ道の条件の候補。片方の枝にあれば、対になる方を先に出す
export const PAIRS = [['認めるなら', '認めないなら'], ['成り立つなら', '成り立たないなら'], ['反論できるなら', '反論できないなら'], ['例があるなら', '反例があるなら']];
export const newNode = (id, x = {}) => ({id, t: '', card: '', c: '', g: false, k: [], ...x});

// 上から順に {n, p: 親, l: 属する配列, no: 番号}。戻る・合流の矢印には番号を振らない
export function flat(nodes) {
  const out = []; let no = 0;
  (function go(l, p) { for (const n of l) { out.push({n, p, l, no: n.to ? 0 : ++no}); if (!n.to) go(n.k, n); } })(nodes, null);
  return out;
}
export const locate = (nodes, id) => flat(nodes).find(x => x.n.id === id);
export function pathTo(nodes, id) {          // 起点からその一手までの道
  const by = new Map(flat(nodes).map(x => [x.n.id, x])), out = [];
  for (let x = by.get(id); x; x = x.p && by.get(x.p.id)) out.unshift(x.n);
  return out;
}
export const nodeText = (n, byId) => { const c = n.card && byId?.get(n.card); return c ? cardTitle(c, 60) : n.t.trim(); };
// 次の一手の候補：そのカードと関係を付けてあるカード。フローに置いたものは除く。
// そのカードへ向けた関係（反論・派生など、後から書いたもの）を先に、同じ向きなら古い順
export function relatedCards(id, byId, nodes) {
  const me = byId.get(id); if (!me) return [];
  const used = new Set(flat(nodes).map(x => x.n.card)), out = new Map();
  const add = (c, text, back) => { if (!c || c.id === id || used.has(c.id)) return; const r = out.get(c.id) || {card: c, back, why: []}; if (!r.why.includes(text)) r.why.push(text); r.back &&= back; out.set(c.id, r); };
  for (const c of byId.values()) for (const l of c.links) if (l.to === id) add(c, l.type, false);
  for (const l of me.links) add(byId.get(l.to), l.type + '（関係の元）', true);
  return [...out.values()].sort((a, b) => a.back - b.back || a.card.created.localeCompare(b.card.created));
}
export function chipsFor(nodes, id) {
  const x = locate(nodes, id); if (!x?.p) return [];
  const sib = x.p.k.filter(n => n !== x.n).map(n => n.c);
  const pair = PAIRS.flatMap(([a, b]) => sib.includes(a) ? [b] : sib.includes(b) ? [a] : []);
  return [...new Set([...pair, ...PAIRS.flat()])].filter(c => !sib.includes(c)).slice(0, 6);
}
// 進んだ印：付けるとそこまでの道にも付き、外すとその先からも外れる
export function setWalked(nodes, id, on) {
  if (on) { for (const n of pathTo(nodes, id)) n.g = true; return; }
  const x = locate(nodes, id); if (x) (function off(n) { n.g = false; (n.k || []).forEach(off); })(x.n);
}
// 行き先が消えた「戻る・合流」を片付ける
export function prune(nodes) {
  const ids = new Set(flat(nodes).filter(x => !x.n.to).map(x => x.n.id));
  (function go(l) { for (let i = l.length; i--;) if (l[i].to) { if (!ids.has(l[i].to)) l.splice(i, 1); } else go(l[i].k); })(nodes);
}
// 一手だけを消す。次が一つなら前とつなぎ直し、条件は両方残す。枝が二つ以上あれば先ごと消す
export function removeNode(nodes, id) {
  const x = locate(nodes, id); if (!x) return;
  const k = x.n.to ? [] : x.n.k, keep = k.length === 1 && k[0].to !== id ? k : [];
  if (keep.length && x.n.c) keep[0].c = [x.n.c, keep[0].c].filter(Boolean).join('・');
  x.l.splice(x.l.indexOf(x.n), 1, ...keep);
  prune(nodes);
}

// 並べ方。a＝枝が並ぶ向き、b＝進む向き。親は枝全体の帯の中央に置くので重ならない。
// size: id → {h: 一手の高さ, lw, lh: 条件の札の幅と高さ}、W: 一手の幅、tb: 上から下へ（狭い画面）
export function layout(nodes, size, W, tb) {
  const z = new Map(), paths = []; let deep = 0;
  const s = n => size.get(n.id) || {h: 54, lw: 0, lh: 0};
  const band = n => {
    const q = s(n), own = tb ? W + 14 : Math.max(q.h, q.lh ? 2 * (q.lh + 8) : 0) + 20, kb = (n.k || []).reduce((a, c) => a + band(c), 0);
    const r = {w: Math.max(own, kb), kb}; z.set(n.id, r); return r.w;
  };
  const put = (n, a0, b, par) => {
    const q = z.get(n.id), {h, lw, lh} = s(n), len = tb ? h : W;
    q.a = a0 + q.w / 2; q.b = b; q.h = h; deep = Math.max(deep, b + len + 34);
    q.x = tb ? q.a - W / 2 : b; q.y = tb ? b : q.a - h / 2;
    q.px = tb ? q.a - 14 : b + W + 4; q.py = tb ? b + h + 4 : q.a - 14;
    if (par) {
      const from = par.b + (tb ? par.h : W), turn = from + 40, da = q.a - par.a, r = Math.min(8, Math.abs(da) / 2), g = Math.sign(da), pt = (a, b) => tb ? a + ' ' + b : b + ' ' + a;
      paths.push({id: n.id, go: !!n.g, d: 'M' + pt(par.a, from) + (r < 1 ? '' : 'L' + pt(par.a, turn - r) + 'Q' + pt(par.a, turn) + ' ' + pt(par.a + g * r, turn) + 'L' + pt(q.a - g * r, turn) + 'Q' + pt(q.a, turn) + ' ' + pt(q.a, turn + r)) + 'L' + pt(q.a, b - 2)});
      q.lx = tb ? q.a - lw / 2 : turn + (b - 8 - turn - lw) / 2; q.ly = tb ? turn + 10 : q.a - lh - 4;
    }
    let a = a0 + (q.w - q.kb) / 2;
    for (const c of n.k || []) { const k = s(c); put(c, a, b + len + (tb ? 70 + (k.lh ? k.lh + 4 : 0) : 176), q); a += z.get(c.id).w; }
  };
  let a = 0;
  for (const n of nodes) { const w = band(n); put(n, a, 0, null); a += w + (tb ? 10 : 14); }
  return {at: z, paths: paths.sort((x, y) => x.go - y.go), width: tb ? a : deep, height: tb ? deep : a};
}

export function flowMarkdown(flow, byId) {
  const out = ['# ' + (flow.title || '無題のフロー'), ''], all = flat(flow.nodes), no = new Map(all.map(x => [x.n.id, x.no]));
  (function go(l, d) {
    for (const n of l) {
      out.push('  '.repeat(d) + '- ' + (n.c ? '〔' + n.c + '〕→ ' : '') + (n.to ? '↩ ' + no.get(n.to) + ' へ' : no.get(n.id) + '. ' + (nodeText(n, byId) || '（未記入）')) + (n.g ? ' ✓' : ''));
      if (!n.to) go(n.k, d + 1);
    }
  })(flow.nodes, 0);
  return out.join('\n') + '\n';
}
