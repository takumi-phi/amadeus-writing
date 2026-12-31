// 世界線：フォルダ（いちばん上の階層）を一つの思索とみなし、一本の線にまとめる。線が実際に交わるカードだけを収束点とする。
// 交わるのは、(1) 一枚が二つ以上の思索に入っているとき、(2) 別々の思索のカードを関係で結んだとき（あとから書いた方で交わる）。
// 語が似ているだけのものは「接近」とし、収束点に数えない。関係未確定も同じ。交わる数を、根拠の太さ（strength.js）に混ぜない。
// DOMにもIndexedDBにも依存しない純粋関数（tests/lines.js で試す）。同じカードからは、いつも同じ形になる
import {likeness, pairKey, LEVELS} from './tree.js';

export const strandsOf = c => [...new Set(c.folders.map(f => f.split('/')[0]).filter(Boolean))];

// 返り値：{cards: [書いた順], strands: [{name, cards: [番号]}], points: [{i, strands: [線の番号], own, by: [{type, a, b}]}], near: [{a, b, sa, sb, words, unsure}], loose: [フォルダのないカードの番号]}
export function buildLines(all, {rejected = [], level = 'normal'} = {}) {
  const cards = [...all].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id)), at = new Map(cards.map((c, i) => [c.id, i])), by = new Map(), loose = [];
  const names = cards.map(strandsOf); names.forEach((l, i) => { if (!l.length) loose.push(i); for (const n of l) { if (!by.has(n)) by.set(n, []); by.get(n).push(i); } });
  // 線の番号（色）は、最初のカードが書かれた順。あとから線が増えても、前からある線の色は変わらない
  const strands = [...by].map(([name, cards]) => ({name, cards})), num = new Map(strands.map((s, i) => [s.name, i])), own = names.map(l => l.map(n => num.get(n)));
  const points = new Map(), point = i => { if (!points.has(i)) points.set(i, {i, strands: new Set(own[i]), own: own[i], by: []}); return points.get(i); }, tied = new Set(), unsure = new Set();
  own.forEach((l, i) => { if (l.length > 1) point(i); });
  cards.forEach((c, i) => { for (const l of c.links) {
    const j = at.get(l.to); if (j === undefined || j === i || !own[i].length || !own[j].length || own[i].some(s => own[j].includes(s))) continue;
    if (l.type === '関係未確定') { unsure.add(pairKey(c.id, l.to)); continue; }
    tied.add(pairKey(c.id, l.to)); const p = point(Math.max(i, j)); for (const s of own[Math.min(i, j)]) p.strands.add(s); p.by.push({type: l.type, a: i, b: j});
  } });
  const list = [...points.values()].map(p => ({...p, strands: [...p.strands].sort((a, b) => a - b)})).sort((a, b) => a.i - b.i);
  // 接近：まだ交わっていない二本の線の間で、いちばん語の近い一組だけ
  const met = new Set(), key = (a, b) => Math.min(a, b) + ',' + Math.max(a, b); for (const p of list) for (const a of p.strands) for (const b of p.strands) if (a < b) met.add(key(a, b));
  const no = new Set(rejected), best = new Map(), min = LEVELS[level] ?? LEVELS.normal, filed = own.map((l, i) => l.length ? i : -1).filter(i => i >= 0), put = (i, j, s, u) => {
    for (const a of own[i]) for (const b of own[j]) if (a !== b && !met.has(key(a, b)) && !own[i].includes(b) && !own[j].includes(a)) { const o = best.get(key(a, b)); if (!o || s > o.s) best.set(key(a, b), {a: i, b: j, sa: a, sb: b, s, unsure: u}); } };
  for (const k of unsure) { const [i, j] = k.split('|').map(id => at.get(id)); if (!tied.has(k)) put(Math.min(i, j), Math.max(i, j), 2, true); }
  let like = null;
  if (min < Infinity && strands.length > 1) { like = likeness(filed.map(i => cards[i])); like.of.forEach((l, x) => { for (const [y, s] of l) { const i = filed[x], j = filed[y]; if (i < j && s >= min && !no.has(pairKey(cards[i].id, cards[j].id))) put(i, j, s, false); } }); }
  const near = [...best.values()].sort((x, y) => y.s - x.s || x.a - y.a).map(({s, ...n}) => ({...n, words: like ? like.words(filed.indexOf(n.a), filed.indexOf(n.b)) : []}));
  return {cards, own, strands, points: list, near, loose};
}

// 段の並べ方：よく交わる線どうしを隣に置く。7本までは全部の並びを比べ、それより多ければ一本ずつ良い場所へ差し込む
export function orderLanes(m) {
  const n = m.strands.length, w = Array.from({length: n}, () => Array(n).fill(0)), add = (a, b, v) => { w[a][b] += v; w[b][a] += v; };
  for (const p of m.points) for (const a of p.strands) for (const b of p.strands) if (a < b) add(a, b, 1);
  for (const e of m.near) add(e.sa, e.sb, .3);
  const cost = o => { let s = 0; for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) s += w[o[i]][o[j]] * (j - i - 1); return s; };
  let best = [];
  if (n <= 7) { let low = Infinity; const go = (o, rest) => { if (!rest.length) { const c = cost(o); if (c < low - 1e-9) { low = c; best = o; } return; } for (const x of rest) go([...o, x], rest.filter(y => y !== x)); }; go([], [...Array(n).keys()]); }
  else for (let i = 0; i < n; i++) { let low = Infinity, pick = null; for (let k = 0; k <= best.length; k++) { const o = [...best.slice(0, k), i, ...best.slice(k)], c = cost(o); if (c < low - 1e-9) { low = c; pick = o; } } best = pick; }
  return best;
}

// 図の座標。横は書いた順（間隔は時間の長さではない）、縦は線ごとの段。width に収め、枚数が多ければ横に伸ばす
export function layLines(m, width, {gap = 82, top = 46, left = 26, right = 34, step: least = 14} = {}) {
  const order = orderLanes(m), lane = []; order.forEach((s, k) => { lane[s] = top + k * gap; });
  const filed = m.cards.map((_, i) => i).filter(i => m.own[i].length), rank = new Map(filed.map((i, r) => [i, r])), n = filed.length, step = Math.max(least, Math.min(120, (width - left - right) / Math.max(1, n))), W = Math.max(width, left + right + step * n);
  const at = new Map(filed.map(i => [i, {x: left + step * (rank.get(i) + .5), y: lane[m.own[i][0]], pull: false}]));
  for (const p of m.points) {
    const o = at.get(p.i), slots = p.strands.map(s => order.indexOf(s)), others = order.map((_, k) => k).filter(k => !slots.includes(k)); let y;
    if (p.own.length > 1) y = p.own.reduce((s, x) => s + order.indexOf(x), 0) / p.own.length;
    else { const me = order.indexOf(p.own[0]), them = slots.filter(k => k !== me); y = me + Math.sign(them.reduce((s, k) => s + k, 0) / them.length - me) * .4; }
    if (others.some(k => Math.abs(k - y) < .3)) y += p.i % 2 && y > .5 ? -.5 : .5;               // 交わらない線の上には置かない
    o.y = top + Math.max(-.25, Math.min(order.length - .75, y)) * gap; o.pull = true;
  }
  const lines = m.strands.map((s, k) => {
    const pts = [], y = lane[k], put = (x, y, pin) => pts.push({x, y, pin}); put(at.get(s.cards[0]).x - step * .5 - 10, y, false);
    s.cards.forEach((i, q) => { const o = at.get(i), before = pts.at(-1), next = s.cards[q + 1] === undefined ? W - right + 8 : at.get(s.cards[q + 1]).x, d = Math.max(16, Math.min(46, step * 1.6));
      if (o.pull && o.x - before.x > d * 1.3) put(o.x - d, y, false);
      put(o.x, o.y, o.pull); if (o.pull && next - o.x > d * 1.3) put(o.x + d, y, false); });
    const end = W - right + 14; if (end - pts.at(-1).x > 4) put(end, y, false);
    return {s: k, y, pts};
  });
  // 関係で交わる線：先に書いた方のカードから、あとの方へ枝を伸ばす
  const branches = m.points.flatMap(p => p.by.map(b => { const from = Math.min(b.a, b.b); return {p: p.i, from, s: m.own[from][0], type: b.type, a: at.get(from), b: at.get(p.i)}; }));
  return {W, H: top + Math.max(0, order.length - 1) * gap + 46, step, order, lane, at, lines, branches};
}
// 点を、水平に出入りするなめらかな曲線でつなぐ。off は束の中のずれ。収束点では0に絞る
export function curve(pts, off = 0) {
  const y = p => p.y + (p.pin ? 0 : off); let d = 'M' + pts[0].x.toFixed(1) + ' ' + y(pts[0]).toFixed(1);
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], m = (a.x + b.x) / 2; d += 'C' + [m, y(a), m, y(b), b.x, y(b)].map(v => v.toFixed(1)).join(' '); }
  return d;
}
