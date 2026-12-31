// 世界線の画面。計算は lines.js。最初は線と収束点だけを出し、線を選ぶとその思索のカードだけ、収束点を選ぶと交わり方を示す
import {layLines, curve} from './lines.js';
const NS = 'http://www.w3.org/2000/svg', HUES = 7;
const sv = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); e.append(...kids); return e; };
const hue = s => s < HUES ? 'wl' + (s + 1) : 'wl0';          // 8本目からは同じ灰色。名前を線に添えるので、色だけには頼らない
const cut = (t, n) => { const c = [...t]; return c.length > n ? c.slice(0, n).join('') + '…' : t; };

export function linesView({box, chips, list, sel}, {el, title, day, link}) {
  let m = null, pick = null, last = 0;                        // pick：null、{s: 線}、{p: 収束点のカード}、{n: 接近の番号}
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const choose = (p, go = true) => { pick = same(pick, p) ? null : p; draw(); if (go && pick) sel.scrollIntoView({block: 'nearest'}); };
  const dot = s => el('i', null, 'wldot ' + hue(s));
  const name = s => { const e = el('span', null, 'wlname'); e.append(dot(s), m.strands[s].name); return e; };
  const row = (i, note) => { const li = el('li'), a = link(m.cards[i]); li.append(a, el('small', day(m.cards[i].created) + (note ? ' · ' + note : ''), 'muted')); return li; };
  const pointOf = i => m.points.find(p => p.i === i);
  const how = p => [p.own.length > 1 ? 'この一枚が、両方の思索に入っている' : '', ...p.by.map(b => { const me = b.a === p.i, o = me ? b.b : b.a; return '「' + title(m.cards[o], 24) + '」' + (me ? 'の' + b.type + 'として結んである' : 'が、このカードの' + b.type + 'になっている'); })].filter(Boolean);

  function draw() {
    const w = Math.max(280, box.clientWidth), L = layLines(m, w), svg = sv('svg', {width: L.W, height: L.H, viewBox: `0 0 ${L.W} ${L.H}`, role: 'img', 'aria-label': '世界線の図。下の一覧からも選べる'}), lit = s => !pick || (pick.s !== undefined ? pick.s === s : pick.p !== undefined ? pointOf(pick.p).strands.includes(s) : [m.near[pick.n].sa, m.near[pick.n].sb].includes(s));
    last = box.clientWidth; const hit = (e, p) => { e.addEventListener('click', ev => { ev.stopPropagation(); choose(p); }); return e; };
    // 奥から：接近の破線、束、線、枝、点。線の下に地の色の縁を敷き、交わらない線は上下に通り過ぎて見えるようにする
    m.near.forEach((n, k) => { const a = L.at.get(n.a), b = L.at.get(n.b), d = curve([a, b]), on = !pick || pick.n === k; svg.append(sv('path', {d, class: 'wlnear' + (on ? '' : ' off')}), hit(sv('path', {d, class: 'wlhit thin'}), {n: k})); });
    for (const o of L.order.map(s => L.lines[s])) {
      const g = sv('g', {class: 'wlline ' + hue(o.s) + (lit(o.s) ? '' : ' off')}), d = curve(o.pts);
      g.append(sv('path', {d, class: 'halo'}), ...[-9, -5.5, 5.5, 9].map(k => sv('path', {d: curve(o.pts, k), class: 'strand'})), sv('path', {d, class: 'main'}));
      const e = o.pts.at(-1); g.append(sv('path', {d: `M${e.x - 6} ${e.y - 5}L${e.x + 1} ${e.y}L${e.x - 6} ${e.y + 5}`, class: 'main'})); svg.append(hit(g, {s: o.s}), hit(sv('path', {d, class: 'wlhit'}), {s: o.s}));
    }
    for (const b of L.branches) svg.append(sv('path', {d: curve([b.a, b.b]), class: 'wlbranch ' + (b.type === '反論' || b.type === '矛盾' ? 'against' : hue(b.s)) + (!pick || pick.p === b.p || pick.s === b.s || m.own[b.p].includes(pick.s) ? '' : ' off')}), sv('circle', {cx: b.a.x, cy: b.a.y, r: 3.5, class: 'wlcard ' + hue(b.s) + (lit(b.s) ? '' : ' off')}));
    if (pick?.s !== undefined) for (const i of m.strands[pick.s].cards) if (!pointOf(i)) { const o = L.at.get(i); svg.append(sv('circle', {cx: o.x, cy: o.y, r: 5, class: 'wlcard ' + hue(pick.s)}, sv('title', {}, title(m.cards[i], 40)))); }
    if (pick?.n !== undefined) for (const [i, s] of [[m.near[pick.n].a, m.near[pick.n].sa], [m.near[pick.n].b, m.near[pick.n].sb]]) { const o = L.at.get(i); svg.append(sv('circle', {cx: o.x, cy: o.y, r: 5, class: 'wlcard ' + hue(s)})); }
    const taken = [], free = b => b[0] >= 2 && b[2] <= L.W - 2 && taken.every(t => b[2] < t[0] || b[0] > t[2] || b[3] < t[1] || b[1] > t[3]);
    for (const p of m.points) { const o = L.at.get(p.i); taken.push([o.x - 12, o.y - 12, o.x + 12, o.y + 12]); }
    for (const o of L.lines) {                                  // 線の名前は、線の始まりのすぐ上
      const t = cut(m.strands[o.s].name, 12), len = [...t].length * 13, x = Math.max(4, Math.min(o.pts[0].x, L.W - len - 4)); taken.push([x, o.y - 30, x + len, o.y - 12]);
      svg.append(hit(sv('text', {x, y: o.y - 16, class: 'wltext' + (lit(o.s) ? '' : ' off')}, t), {s: o.s}));
    }
    for (const p of m.points) {
      const o = L.at.get(p.i), on = !pick || pick.p === p.i || (pick.s !== undefined && p.strands.includes(pick.s)), g = sv('g', {class: 'wlpoint' + (on ? '' : ' off') + (pick?.p === p.i ? ' here' : '')});
      g.append(sv('circle', {cx: o.x, cy: o.y, r: 10}), sv('circle', {cx: o.x, cy: o.y, r: 4, class: 'eye'}), sv('circle', {cx: o.x, cy: o.y, r: 22, class: 'wlhit'}));
      const t = cut(title(m.cards[p.i], 30), 9), len = [...t].length * 11.5; for (const y of [o.y + 26, o.y - 18]) { const x = Math.max(4, Math.min(o.x - len / 2, L.W - len - 4)), b = [x, y - 12, x + len, y + 3]; if (!free(b)) continue; taken.push(b); g.append(sv('text', {x, y, class: 'wlsmall'}, t)); break; }
      svg.append(hit(g, {p: p.i}));
    }
    svg.append(sv('text', {x: 4, y: L.H - 8, class: 'wlsmall dim'}, '古い'), sv('text', {x: L.W - 4, y: L.H - 8, class: 'wlsmall dim', 'text-anchor': 'end'}, '新しい'));
    svg.addEventListener('click', () => { if (pick) { pick = null; draw(); } });
    const keep = box.scrollLeft; box.replaceChildren(svg); box.scrollLeft = keep;

    chips.replaceChildren(...m.strands.map((s, k) => { const b = el('button', null, 'wlchip'); b.type = 'button'; b.append(dot(k), s.name + ' ' + s.cards.length); b.setAttribute('aria-pressed', String(pick?.s === k)); b.onclick = () => choose({s: k}, false); return b; }));
    const item = (p, head, note, cls) => { const li = el('li'), b = el('button', null, cls); b.type = 'button'; b.append(el('b', head), el('small', note, 'muted')); b.setAttribute('aria-pressed', String(same(pick, p))); b.onclick = () => choose(p); li.append(b); return li; };
    const pts = el('ul'), nr = el('ul'), nm = l => l.map(s => m.strands[s].name).join(' × ');
    pts.append(...m.points.map(p => item({p: p.i}, '◎ ' + title(m.cards[p.i], 40), nm(p.strands)))); nr.append(...m.near.map((n, k) => item({n: k}, nm([n.sa, n.sb]), n.unsure ? '関係未確定のまま結んである' : '共通する語：' + n.words.join('・'))));
    list.replaceChildren(el('h2', '収束点 ' + m.points.length), m.points.length ? pts : el('p', 'まだ交わっていない。カードを二つのフォルダに入れるか、別のフォルダのカードを関係で結ぶと現れる。', 'muted'), ...(m.near.length ? [el('h2', '接近 ' + m.near.length), el('p', '語が似ているか、関係が未確定のもの。交わったとは数えない。', 'muted small'), nr] : []));
    if (m.loose.length) { const d = el('details', null, 'rev'), u = el('ul'); d.append(el('summary', '線に乗っていないカード ' + m.loose.length), el('p', 'フォルダを付けると、その線に入る。', 'muted small'), u); u.append(...m.loose.map(i => row(i))); list.append(d); }

    sel.hidden = !pick; if (!pick) return;
    if (pick.s !== undefined) { const s = m.strands[pick.s], u = el('ul'), h = el('h2'); h.append(name(pick.s)); u.append(...s.cards.map(i => { const p = pointOf(i); return row(i, p ? '◎ ' + nm(p.strands.filter(x => x !== pick.s)) + 'と交わる' : ''); })); sel.replaceChildren(h, el('p', s.cards.length + '枚。ほかの思索のカードは出していない。', 'muted small'), u); }
    else if (pick.p !== undefined) { const p = pointOf(pick.p), c = m.cards[pick.p], u = el('ul'), who = el('p', null, 'wlwho'); who.append(...p.strands.map(name)); u.append(...p.by.map(b => row(b.a === p.i ? b.b : b.a))); sel.replaceChildren(el('h2', title(c, 40)), who, el('p', cut(c.text, 160)), ...how(p).map(t => el('p', '・' + t, 'small')), ...(p.by.length ? [u] : []), link(c, 'このカードを開く')); }
    else { const n = m.near[pick.n], u = el('ul'), who = el('p', null, 'wlwho'); who.append(name(n.sa), name(n.sb)); u.append(row(n.a), row(n.b)); sel.replaceChildren(el('h2', '接近（まだ交わっていない）'), who, el('p', n.unsure ? '「関係未確定」で結んである。関係の種類を決めると、収束点になる。' : '共通する語：' + n.words.join('・') + '。意味が近いとは限らない。関係で結ぶと、収束点になる。', 'small'), u); }
  }
  new ResizeObserver(() => { if (m && box.clientWidth && Math.abs(box.clientWidth - last) > 1) draw(); }).observe(box);
  return {show(model) { m = model; const ok = pick === null || (pick.s !== undefined ? m.strands[pick.s] : pick.p !== undefined ? pointOf(pick.p) : m.near[pick.n]); if (!ok) pick = null; if (m.strands.length) draw(); else { box.replaceChildren(); chips.replaceChildren(); list.replaceChildren(); sel.hidden = true; } }, clear() { pick = null; }};
}
