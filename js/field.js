// FIELD：カードを立体の場に置く。つながったカードのまとまりを一つの「場」とし、いちばん多くつながる一枚（中心）へほかの札が収束する。
// つながりは TREE と同じ（記録した関係と、共通語からの候補）。DOMにもIndexedDBにも依存しない純粋関数（tests/field.js で試す）。
// 乱数は使わない。同じカードからは、いつも同じ形になる
import {buildTree, walk, likeness, pairKey} from './tree.js';

const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ h >>> 13) >>> 0; };
const GOLD = Math.PI * (3 - Math.sqrt(5));
const sphere = (i, n) => { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * GOLD; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
export const fieldName = i => i < 24 ? String.fromCharCode(945 + i + (i > 16 ? 1 : 0)) : String(i + 1);      // α β γ …（語末のςは飛ばす）

// 返り値：{nodes: [{card, field, core, degree, x, y, z}], edges: [{a, b, types: [{type, from}], guess, words}], fields: [{core, size, x, y, z, r}], radius, alone}
// field は場の番号（大きい順）。どこともつながらない札は -1 で、いちばん外側に置く
export function buildField(cards, opts) {
  const tree = buildTree(cards, opts), nodes = [...cards].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id)).map(card => ({card, field: -1, core: false, degree: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0}));
  const at = new Map(nodes.map((n, i) => [n.card.id, i])), pairs = new Map(), edges = [];
  const join = (from, to) => { const a = Math.min(from, to), b = Math.max(from, to), k = a + ',' + b; let e = pairs.get(k); if (!e) { e = {a, b, types: [], guess: false, words: []}; pairs.set(k, e); edges.push(e); } return e; };
  nodes.forEach((n, i) => { for (const l of n.card.links) { const j = at.get(l.to); if (j !== undefined && j !== i) join(i, j).types.push({type: l.type, from: i}); } });
  for (const r of tree.roots) for (const {node} of walk(r)) if (node.edge?.guess) { const e = join(at.get(node.card.id), at.get(node.edge.parent)); if (!e.types.length) { e.guess = true; e.words = node.edge.words; } }

  // つながりをたどって場に分ける
  const up = nodes.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const e of edges) { up[top(e.a)] = top(e.b); nodes[e.a].degree += e.guess ? .5 : 1; nodes[e.b].degree += e.guess ? .5 : 1; }
  const groups = new Map(); nodes.forEach((n, i) => { const t = top(i); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(i); });
  const list = [...groups.values()].filter(g => g.length > 1).sort((a, b) => b.length - a.length || a[0] - b[0]);
  const fields = []; let radius = 60;
  list.forEach((g, f) => {
    const core = g.reduce((m, i) => nodes[i].degree > nodes[m].degree ? i : m, g[0]), r = 36 + 26 * Math.cbrt(g.length);
    // 大きい場を真ん中に、残りは重ならない所まで外へずらして置く
    let p = [0, 0, 0];
    if (f) search: for (let d = r; ; d += 20) for (let i = 0; i < 40; i++) { const s = sphere((i * 7 + f * 11) % 40, 40); p = [s[0] * d, s[1] * d * .7, s[2] * d]; if (fields.every(o => Math.hypot(o.x - p[0], o.y - p[1], o.z - p[2]) > (o.r + r) * 1.05)) break search; }
    fields.push({core, size: g.length, x: p[0], y: p[1], z: p[2], r}); radius = Math.max(radius, Math.hypot(...p) + r);
    for (const i of g) {
      const n = nodes[i], h = hash(n.card.id), s = sphere(h % 997, 997), d = i === core ? 0 : r * (1.6 + (h >>> 12) % 100 / 100);
      n.field = f; n.core = i === core; n.x = p[0] + s[0] * d; n.y = p[1] + s[1] * d; n.z = p[2] + s[2] * d;
    }
  });
  const alone = nodes.filter(n => n.field < 0), shell = radius + (alone.length ? 10 : 0);
  alone.forEach((n, i) => { const s = sphere(i, alone.length), d = shell + hash(n.card.id) % 40; n.x = s[0] * d; n.y = s[1] * d * .7; n.z = s[2] * d; });
  const big = list[0]?.length || 0;
  return {nodes, edges, fields, members: list, radius: alone.length ? shell + 40 : radius, alone: alone.length, step: 0, steps: big ? Math.max(40, Math.min(200, Math.round(6e7 / (big * big)))) : 0};
}

// 一段進める。中心は動かさず、つながりのばねと中心の引力で寄せ、近すぎる札は離す。終わりに近いほど小さく動かす
export function settle(f) {
  if (f.step >= f.steps) return false;
  const N = f.nodes, k = 1 - f.step / f.steps;
  for (const e of f.edges) {
    const a = N[e.a], b = N[e.b], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1, w = (e.guess ? .03 : .08) * (d - (e.guess ? 74 : 58)) / d;
    a.vx += dx * w; a.vy += dy * w; a.vz += dz * w; b.vx -= dx * w; b.vy -= dy * w; b.vz -= dz * w;
  }
  f.members.forEach((g, i) => {
    const c = f.fields[i];
    for (let p = 0; p < g.length; p++) {
      const a = N[g[p]];
      for (let q = p + 1; q < g.length; q++) {
        const b = N[g[q]], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d2 = dx * dx + dy * dy + dz * dz + 1; if (d2 > 14400) continue;
        const w = 2600 / (d2 * Math.sqrt(d2)); a.vx -= dx * w; a.vy -= dy * w; a.vz -= dz * w; b.vx += dx * w; b.vy += dy * w; b.vz += dz * w;
      }
      const dx = c.x - a.x, dz = c.z - a.z;
      a.vx += dx * .012 - dz * .02 * k; a.vy += (c.y - a.y) * .016; a.vz += dz * .012 + dx * .02 * k;      // 渦を巻きながら寄る
    }
    for (const j of g) { const n = N[j]; if (n.core) { n.x = c.x; n.y = c.y; n.z = c.z; n.vx = n.vy = n.vz = 0; continue; }
      const v = Math.hypot(n.vx, n.vy, n.vz), m = Math.min(1, 14 / (v || 1)) * (.25 + .75 * k); n.x += n.vx * m; n.y += n.vy * m; n.z += n.vz * m; n.vx *= .72; n.vy *= .72; n.vz *= .72; }
  });
  f.step++; return f.step < f.steps;
}
// 場を通る世界線の束：遠くから来て中心で絞られ、また広がる。飾りであり、つながりを表すものではない
export function streams(field, i, count) {
  const h = hash('f' + i), [ax, ay, az] = sphere(h % 61, 61), len = Math.hypot(ax, az) || 1, u = [-az / len, 0, ax / len], w = [ay * u[2], az * u[0] - ax * u[2], -ay * u[0]], out = [];
  for (let k = 0; k < count; k++) {
    const q = hash(i + ':' + k), a0 = k * GOLD, wide = .45 + (q % 100) / 130, off = ((q >>> 8) % 100 / 100 - .5) * .1, line = [];
    for (let s = -12; s <= 12; s++) { const t = s / 12, spread = field.r * (.05 + wide * Math.abs(t) ** 1.7 * 1.25), a = a0 + t * 1.5, along = field.r * (t * 1.75 + off), c = Math.cos(a) * spread, d = Math.sin(a) * spread;
      line.push({x: field.x + ax * along + u[0] * c + w[0] * d, y: field.y + ay * along + w[1] * d, z: field.z + az * along + u[2] * c + w[2] * d}); }
    out.push(line);
  }
  return out;
}
// 全部の札が入る中央と半径
export function extent(f) {
  if (!f.nodes.length) return {x: 0, y: 0, z: 0, r: 60};
  const c = {}; for (const a of ['x', 'y', 'z']) { let lo = Infinity, hi = -Infinity; for (const n of f.nodes) { lo = Math.min(lo, n[a]); hi = Math.max(hi, n[a]); } c[a] = (lo + hi) / 2; }
  c.r = Math.max(50, f.nodes.reduce((m, n) => Math.max(m, Math.hypot(n.x - c.x, n.y - c.y, n.z - c.z)), 0)); return c;
}
// 近傍：札ごとに書き込みを持たせる（配置とつながりは変えない）。光の輪の広がりは件数の対数で、12件で頭打ち
export function setAsides(f, list) {
  const by = new Map(); for (const a of [...list].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))) { if (!by.has(a.cardId)) by.set(a.cardId, []); by.get(a.cardId).push(a.id); }
  for (const n of f.nodes) n.asides = !n.ask && by.get(n.card.id) || [];
}
export const glow = n => n > 0 ? Math.min(1, Math.log2(1 + n) / Math.log2(13)) : 0;
export const near = (f, i) => [...f.edges, ...(f.asks || [])].filter(e => e.a === i || e.b === i).map(e => ({e, i: e.a === i ? e.b : e.a}));

// ---- AGSの提案：まだカードではない点。カードの後ろに足し、場の計算や床の配置には加えない ----
// f.count はカードの枚数、f.asks は提案からもとのカードへの線
export function addProposals(f, list) {
  f.count ??= f.nodes.length; f.nodes.length = f.count; f.asks = []; f.floats = null;
  const at = new Map(f.nodes.map((n, i) => [n.card.id, i]));
  for (const p of list) {
    const from = p.from.map(id => at.get(id)).filter(i => i !== undefined); if (!from.length) continue;
    const b = f.nodes.length; f.nodes.push({card: p, ask: true, from, field: -1, core: false, degree: 0, x: 0, y: 0, z: 0}); for (const a of from) f.asks.push({a, b, types: [], guess: false, words: [], ask: true});
  }
}
// 提案の場所。3Dでは、いちばん新しい札より上の「まだ書かれていない層」。空間では、もとの札の外側。k は並び替えの進み（0 空間、1 3D）
export const skyOf = s => -s.H / 2 - s.R * .34;
export function floatProposals(f, k) {
  const list = f.nodes.slice(f.count ?? f.nodes.length); if (!list.length) return;
  const mid = (get, n) => { const c = {x: 0, y: 0, z: 0}; for (const i of n.from) for (const a of ['x', 'y', 'z']) c[a] += get(i)[a] / n.from.length; return c; };
  if (f.space && !f.floats) {                                            // 近すぎる提案は、床の上で離す
    f.floats = []; const {R} = f.space;
    for (const n of list) { const c = mid(i => f.space.at[i], n); let p = c; for (let j = 1; j < 60 && f.floats.some(o => Math.hypot(o.x - p.x, o.z - p.z) < R * .4); j++) { const a = j * GOLD, d = R * .13 * Math.sqrt(j) * 1.4; p = {x: c.x + Math.cos(a) * d, z: c.z + Math.sin(a) * d}; } f.floats.push({x: p.x, y: skyOf(f.space), z: p.z}); }
  }
  list.forEach((n, j) => {
    const c = mid(i => f.nodes[i], n), o = f.fields[f.nodes[n.from[0]].field] || {x: 0, y: 0, z: 0, r: 40}, s = sphere(hash(n.card.id) % 97, 97), r = o.r + 24;
    const d = [c.x - o.x, c.y - o.y, c.z - o.z].map((v, a) => v / r + s[a] * .7), l = Math.hypot(...d) || 1, p = {x: o.x + d[0] / l * r * 1.15, y: o.y + d[1] / l * r * 1.15, z: o.z + d[2] / l * r * 1.15}, q = f.floats?.[j] || p;
    for (const a of ['x', 'y', 'z']) n[a] = p[a] + (q[a] - p[a]) * k;
  });
}

// ---- 3D：三つの軸に意味を持たせる。床の上の近さ＝語の近さ、高さ＝書いた順（上ほど新しい）、線＝つながり ----
// f に {space: {at: [{x, y, z}], R, H, levels: [{y, at}], kin: i => [{i, words}]}} を足す。いちど作れば使い回す
export function buildSpace(f, {rejected = []} = {}) {
  if (f.space) return f.space;
  const N = f.count ?? f.nodes.length, list = f.nodes.slice(0, N).map(n => n.card), like = likeness(list), no = new Set(rejected), R = 50 + 15 * Math.sqrt(N), H = R * 1.15;
  const p = list.map((c, i) => { const h = hash(c.id), r = R * .8 * Math.sqrt((h % 997) / 997), a = (h >>> 10) % 6283 / 1000; return {x: Math.cos(a) * r, z: Math.sin(a) * r, vx: 0, vz: 0}; });
  const ties = []; like.of.forEach((a, i) => { for (const [j, s] of a) if (i < j || !like.of[j].some(x => x[0] === i)) ties.push([i, j, s]); });
  const loose = like.of.map((a, i) => !a.length && !ties.some(t => t[1] === i)), T = N > 1 ? Math.max(50, Math.min(260, Math.round(8e7 / (N * N)))) : 0;
  for (let t = 0; t < T; t++) {
    const k = 1 - t / T;
    for (const [i, j, s] of ties) { const a = p[i], b = p[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, w = (.02 + .16 * s) * (d - 16 - 90 * (1 - Math.min(1, s * 1.7))) / d; a.vx += dx * w; a.vz += dz * w; b.vx -= dx * w; b.vz -= dz * w; }
    for (let i = 0; i < N; i++) { const a = p[i]; if (loose[i]) continue;
      for (let j = i + 1; j < N; j++) { const b = p[j]; if (loose[j]) continue; const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz + 4; if (d2 > 1e4) continue; const w = 70 / d2 / Math.sqrt(d2) * 3; a.vx -= dx * w; a.vz -= dz * w; b.vx += dx * w; b.vz += dz * w; }
      a.vx -= a.x * .006; a.vz -= a.z * .006; }
    for (const a of p) { const v = Math.hypot(a.vx, a.vz), m = Math.min(1, 12 / (v || 1)) * (.2 + .8 * k); a.x += a.vx * m; a.z += a.vz * m; a.vx *= .7; a.vz *= .7; }
  }
  // 語の近い札どうしは内側、どの札とも語が重ならない札はいちばん外の輪に置く
  const inner = p.filter((_, i) => !loose[i]), far = Math.max(1, ...inner.map(a => Math.hypot(a.x, a.z))), k = Math.min(1.6, R * .84 / far), out = loose.filter(Boolean).length; let o = 0;
  const y = i => N > 1 ? H * (.5 - i / (N - 1)) : 0;
  const at = p.map((a, i) => { if (!loose[i]) return {x: a.x * k, y: y(i), z: a.z * k}; const g = o++ / out * Math.PI * 2 + .6; return {x: Math.cos(g) * R * .95, y: y(i), z: Math.sin(g) * R * .95}; });
  const n = Math.min(4, N), levels = Array.from({length: n}, (_, l) => { const i = n > 1 ? Math.round(l * (N - 1) / (n - 1)) : 0; return {y: y(i), at: list[i].created}; });
  const kin = i => i >= N ? [] : like.of[i].filter(([j]) => !f.edges.some(e => (e.a === i && e.b === j) || (e.a === j && e.b === i)) && !no.has(pairKey(list[i].id, list[j].id))).slice(0, 3).map(([j]) => ({i: j, words: like.words(i, j)})).filter(x => x.words.length);
  return f.space = {at, R, H, levels, kin};
}

// 見る向き：yaw・pitch で回し、奥行きで縮める。返り値の s は縮尺、z は手前ほど大きい
export function project(p, v) {
  const x = p.x - v.x, y = p.y - v.y, z = p.z - v.z, cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  const X = x * cy - z * sy, Z = x * sy + z * cy, Y = y * cp - Z * sp, D = y * sp + Z * cp, cam = v.cam || 900, s = v.zoom * cam / Math.max(cam * .13, cam - D);
  return {x: v.w / 2 + X * s, y: v.h / 2 + Y * s, s, z: D};
}
