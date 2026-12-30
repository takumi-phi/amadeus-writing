// FIELD の描画と操作（canvas）。場の計算は field.js。何も保存しない
import {settle, near, project, streams, extent, floatProposals, skyOf, glow} from './field.js';
import {cardTitle} from './schema.js';
import {ringWidth} from './strength.js';

const HUES = [26, 168, 345, 262, 205, 48, 130, 310];
const BUDS = 40;                                                         // 近傍の点を並べる上限（一覧には全部出る）
// opts: {reduced: () => 動きを減らすか, onSelect(i|null), onAside(id)}
export function fieldView(canvas, opts) {
  const g = canvas.getContext('2d'), v = {x: 0, y: 0, z: 0, yaw: .5, pitch: .3, zoom: 1, w: 0, h: 0};
  let deep = false, move = null, kin = [], mix = 0;                            // deep: 3Dの並び
  let f = null, sel = null, goal = null, raf = 0, spinUntil = 0, last = 0, pts = [], dpr = 1, flows = [], buds = [];
  const lamps = new Map();                                               // 光の輪。色ごとに一度だけ描き、大きさを変えて貼る
  const lamp = (color, a) => { const k = color(a); let c = lamps.get(k); if (!c) { c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), q = x.createRadialGradient(64, 64, 0, 64, 64, 63); for (const [t, s] of [[0, 1], [.4, .55], [.8, .2], [.96, .13], [1, 0]]) q.addColorStop(t, color(a * s)); x.fillStyle = q; x.fillRect(0, 0, 128, 128); lamps.set(k, c); } return c; };
  const active = () => canvas.offsetParent !== null && !document.hidden;
  const kick = () => { if (!raf && f && active()) { last = 0; raf = requestAnimationFrame(frame); } };
  const whole = () => { if (deep) { const {R, H} = f.space, up = f.asks?.length ? -skyOf(f.space) + R * .06 : H / 2, down = H / 2 + R * .12, r = Math.hypot(R, (up + down) / 2); v.cam = r * 2.7; return {x: 0, y: (down - up) / 2 + R * .1, z: 0, r, zoom: Math.min(v.w * .47, v.h * .46) / r}; } const e = extent(f); v.cam = Math.max(900, e.r * 3); return {...e, zoom: Math.min(v.w * .43, v.h * .42) / e.r}; };

  function resize() { const r = canvas.getBoundingClientRect(); if (!r.width) return; dpr = Math.min(2, devicePixelRatio || 1); v.w = r.width; v.h = r.height; canvas.width = Math.round(v.w * dpr); canvas.height = Math.round(v.h * dpr); }
  function frame(t) {
    raf = 0; if (!f || !active()) return;
    const dt = last ? Math.min(50, t - last) : 16; last = t; let more = false;
    if (move) {                                                          // 並びを変えるときは、札が動いて行き先へ着く
      move.t = opts.reduced() ? 1 : Math.min(1, move.t + dt / 1100); const k = move.t < .5 ? 4 * move.t ** 3 : 1 - (2 - 2 * move.t) ** 3 / 2;
      move.from.forEach((_, i) => { const n = f.nodes[i]; for (const a of ['x', 'y', 'z']) n[a] = move.from[i][a] + (move.to[i][a] - move.from[i][a]) * k; });
      mix = deep ? k : 1 - k;
      if (move.turn) { v.yaw += (move.turn.yaw - v.yaw) * k; v.pitch += (move.turn.pitch - v.pitch) * k; }
      if (move.t < 1) more = true; else move = null;
    }
    const stop = performance.now() + 9; if (!deep && !move) do { more = settle(f); } while (more && opts.reduced() ? true : more && f.steps < 100 && performance.now() < stop);
    floatProposals(f, mix);
    if (t < spinUntil && sel === null && !opts.reduced()) { v.yaw += dt * (deep ? .0002 : .00012); more = true; }
    if (goal) {
      const all = goal.i === null && whole(), to = all || f.nodes[goal.i]; if (all) goal.zoom = all.zoom; const k = opts.reduced() ? 1 : 1 - Math.pow(.004, dt / 600); let far = 0;
      for (const a of ['x', 'y', 'z']) { v[a] += (to[a] - v[a]) * k; far = Math.max(far, Math.abs(to[a] - v[a])); }
      v.zoom += (goal.zoom - v.zoom) * k;
      if (far > .3 || Math.abs(goal.zoom - v.zoom) > .003) more = true; else if (!more) goal = null;
    }
    draw(); canvas.dataset.state = !move && f.step >= f.steps ? 'settled' : 'moving';
    if (more) raf = requestAnimationFrame(frame);
  }
  function draw() {
    const css = getComputedStyle(document.documentElement), c = k => css.getPropertyValue(k).trim(), light = document.documentElement.dataset.tone === 'light';
    const gold = c('--nixie') || '#ff9a4d', fg = c('--fg'), muted = c('--muted'), bg = c('--bg'), hi = c('--accent-hi'), L = light ? 36 : 64, tint = (i, a, l = L) => i < 0 ? (light ? `rgba(95,93,102,${a})` : `rgba(141,141,150,${a})`) : `hsla(${HUES[i % HUES.length]},${light ? 62 : 78}%,${l}%,${a})`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, v.w, v.h);
    pts = f.nodes.map(n => project(n, v));
    const mine = sel === null ? null : new Set([sel, ...near(f, sel).map(x => x.i), ...kin]);
    const flat = !deep && !move;
    const depth = p => Math.max(.28, Math.min(1, .72 + p.z / ((deep ? f.space.R : f.radius) * 2.6)));
    const dates = deep ? floor(bg, muted, light, tint, mine, gold) : [];
    if (flat) f.fields.forEach((o, i) => {                                         // 場の広がり
      const p = project(o, v), r = o.r * 1.15 * p.s, a = (light ? .13 : .17) * (mine && f.nodes[sel].field !== i ? .35 : 1), q = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      q.addColorStop(0, tint(i, a)); q.addColorStop(.45, tint(i, a * .4)); q.addColorStop(1, tint(i, 0)); g.fillStyle = q; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
    });
    g.lineWidth = .8;
    if (flat) flows.forEach((lines, i) => {
      g.strokeStyle = tint(i, 1); const dim = mine && f.nodes[sel].field !== i ? .3 : 1;
      for (const l of lines) { const q = l.map(p => project(p, v)); g.globalAlpha = (light ? .3 : .26) * dim * Math.max(.35, Math.min(1, .7 + q[12].z / 300)); g.beginPath(); g.moveTo(q[0].x, q[0].y); for (let s = 1; s < q.length - 1; s++) g.quadraticCurveTo(q[s].x, q[s].y, (q[s].x + q[s + 1].x) / 2, (q[s].y + q[s + 1].y) / 2); g.stroke(); }
    });
    for (const e of f.edges) {                                           // つながり：中心の側へたわませる。破線は候補
      const a = pts[e.a], b = pts[e.b], on = !mine || e.a === sel || e.b === sel, i = f.nodes[e.a].field, o = pts[f.fields[i].core], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, bow = (b.x - a.x) * .16;
      const against = e.types.some(t => t.type === '反論' || t.type === '矛盾');
      g.globalAlpha = on ? (mine ? 1 : (depth(a) + depth(b)) / 2) : .13; g.strokeStyle = against ? hi : tint(i, .85); g.lineWidth = e.guess ? 1 : mine && on ? 2.2 : 1.5; g.setLineDash(e.guess ? [4, 5] : []);
      if (deep) {                                                        // 3D：書いた時から立ちのぼり、次の札へ渡る
        const A = f.nodes[e.a], B = f.nodes[e.b], h = (B.y - A.y) * .55, p = project({x: A.x, y: A.y + h, z: A.z}, v), q = project({x: B.x, y: B.y - h, z: B.z}, v);
        g.beginPath(); g.moveTo(a.x, a.y); g.bezierCurveTo(p.x, p.y, q.x, q.y, b.x, b.y); g.stroke(); continue;
      }
      g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(mx + (o.x - mx) * .14 - (b.y - a.y) * .16, my + (o.y - my) * .14 + bow, b.x, b.y); g.stroke();
    }
    for (const e of f.asks || []) {                                      // 提案ともとの札。太い破線の橙で、候補（細い破線）と見分ける
      const n = f.nodes[e.b], a = pts[e.a], b = pts[e.b], on = !mine || e.a === sel || e.b === sel, held = n.card.verdict === '保留', A = f.nodes[e.a], h = (n.y - A.y) * .5;
      g.globalAlpha = on ? held ? .45 : .95 : .12; g.strokeStyle = gold; g.lineWidth = held ? 1.2 : mine && on ? 2.4 : 1.8; g.setLineDash([9, 6]); g.beginPath(); g.moveTo(b.x, b.y);
      if (mix > .5) { const p = project({x: n.x, y: n.y - h, z: n.z}, v), q = project({x: A.x, y: A.y + h, z: A.z}, v); g.bezierCurveTo(p.x, p.y, q.x, q.y, a.x, a.y); } else g.quadraticCurveTo((a.x + b.x) / 2 + (b.y - a.y) * .12, (a.y + b.y) / 2 - (b.x - a.x) * .12, a.x, a.y);
      g.stroke();
    }
    if (deep && sel !== null) { g.strokeStyle = muted; g.lineWidth = 1.2; g.globalAlpha = .9; g.setLineDash([1, 5]); g.lineCap = 'round'; for (const i of kin) { g.beginPath(); g.moveTo(pts[sel].x, pts[sel].y); g.lineTo(pts[i].x, pts[i].y); g.stroke(); } g.lineCap = 'butt'; }
    g.setLineDash([]);
    const order = pts.map((_, i) => i).sort((a, b) => pts[a].z - pts[b].z);
    const askSize = i => Math.max(5, 8 * Math.sqrt(pts[i].s)), size = i => f.nodes[i].ask ? askSize(i) : Math.max(2.4, (f.nodes[i].core ? 7.5 : 4 + Math.min(3, f.nodes[i].degree * .5)) * Math.sqrt(pts[i].s));
    canvas.dataset.rings = f.nodes.map(n => ringWidth(n.strength)).filter(Boolean).sort().join();
    buds = []; canvas.dataset.lit = f.nodes.filter(n => n.asides?.length).length;
    for (const i of order) {                                             // 光の輪は札より先に敷く。広いほど近傍の書き込みが多い
      const k = glow(f.nodes[i].asides?.length); if (!k) continue; const p = pts[i], r = size(i) + (5 + 21 * k) * Math.sqrt(p.s); if (p.x < -r || p.x > v.w + r || p.y < -r || p.y > v.h + r) continue;
      g.globalAlpha = mine && !mine.has(i) ? .25 : 1; g.drawImage(lamp(a => tint(f.nodes[i].field, a), light ? .5 : .6), p.x - r, p.y - r, r * 2, r * 2);
    }
    for (const i of order) {
      if (f.nodes[i].ask) {                                              // 提案：中が空の、破線の丸。引き受けたら中に点を入れる
        const p = pts[i], vd = f.nodes[i].card.verdict, r = askSize(i); g.globalAlpha = mine && !mine.has(i) ? .2 : vd === '保留' || vd === '棄却' ? .5 : 1; g.fillStyle = bg; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
        g.strokeStyle = gold; g.lineWidth = 1.8; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); if (vd === '引き受ける') { g.fillStyle = gold; g.beginPath(); g.arc(p.x, p.y, r * .45, 0, 7); g.fill(); }
        if (i === sel) { g.strokeStyle = hi; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, r + 4, 0, 7); g.stroke(); } continue;
      }
      const p = pts[i], n = f.nodes[i], r = size(i); g.globalAlpha = mine && !mine.has(i) ? .2 : depth(p); g.fillStyle = tint(n.field, 1, n.core && !light ? 76 : L);
      if (deep && pts.length < 500) { const q = g.createRadialGradient(p.x - r * .35, p.y - r * .4, r * .1, p.x, p.y, r); q.addColorStop(0, tint(n.field, 1, light ? 66 : 90)); q.addColorStop(.45, tint(n.field, 1)); q.addColorStop(1, tint(n.field, 1, light ? 24 : 30)); g.fillStyle = q; }
      g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
      // 輪の太さは、独立した根拠の道筋の数。中心でも根拠が未記録なら点線、棄却した結論は薄い細線。赤い点は未応答の反論
      const s = n.strength, w = ringWidth(s) * Math.min(1.4, Math.sqrt(p.s)), out = r + 3 + w;
      if (w || n.core) { g.strokeStyle = tint(n.field, s?.fallen ? .4 : .85); g.lineWidth = w || 1; g.setLineDash(w ? [] : [2, 4]); g.beginPath(); g.arc(p.x, p.y, w ? r + 3 + w / 2 : r + 4, 0, 7); g.stroke(); g.setLineDash([]); }
      if (i === sel) { g.strokeStyle = hi; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, Math.max(r + 4, out + 3), 0, 7); g.stroke(); }
      if (s?.against.some(a => !a.answer) && (s.assessed || n.core)) { g.fillStyle = hi; g.strokeStyle = bg; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x + out * .72, p.y - out * .72, 3.5, 0, 7); g.fill(); g.stroke(); }
    }
    let halo = 0;                                                        // 選んだ札の近傍を開く：破線の輪に、書き込みを一つずつ点で置く
    if (sel !== null && f.nodes[sel].asides?.length) {
      const p = pts[sel], ids = f.nodes[sel].asides.slice(-BUDS); let at = 0; halo = Math.max(42, size(sel) + 26 + ringWidth(f.nodes[sel].strength), Math.min(76, ids.length * 26 / Math.PI / 2 + .1)); g.globalAlpha = 1; g.lineWidth = 1.2;
      for (;; halo += 24) {
        const row = ids.slice(at, at + Math.floor(Math.PI * 2 * halo / 26)); at += row.length;
        g.strokeStyle = tint(f.nodes[sel].field, .7); g.setLineDash([3, 5]); g.beginPath(); g.arc(p.x, p.y, halo, 0, 7); g.stroke(); g.setLineDash([]);
        row.forEach((id, k) => { const a = -Math.PI / 2 + k / row.length * Math.PI * 2, b = {id, x: p.x + Math.cos(a) * halo, y: p.y + Math.sin(a) * halo}; buds.push(b); g.fillStyle = tint(f.nodes[sel].field, 1, light ? 30 : 82); g.strokeStyle = bg; g.beginPath(); g.arc(b.x, b.y, 5, 0, 7); g.fill(); g.stroke(); });
        if (at >= ids.length) break;
      }
    }
    // 題は、選んだ札・つながる札・中心・手前の順に、重ならないものだけ出す
    const rank = i => (i === sel ? 4000 : mine?.has(i) ? 3000 : f.nodes[i].ask ? 2500 : f.nodes[i].core ? 2000 : 0) + pts[i].z, boxes = [...dates, ...buds.map(b => [b.x - 6, b.y - 6, b.x + 6, b.y + 6]), [v.w - 270, v.h - 58, v.w, v.h]], dots = pts.length < 400 ? pts.map((p, i) => mine && !mine.has(i) ? {x: -99, y: -99} : p) : []; g.textBaseline = 'middle'; g.lineJoin = 'round'; let shown = 0;
    for (const i of (mine ? [...mine] : order.slice()).sort((a, b) => rank(b) - rank(a))) {
      if (shown >= (v.w < 520 ? 14 : 30)) break;
      const p = pts[i], big = f.nodes[i].core || f.nodes[i].ask || i === sel; if (p.x < 0 || p.x > v.w || p.y < 0 || p.y > v.h) continue;
      g.font = `${big ? '600 13px' : '12px'} system-ui,-apple-system,"Hiragino Sans",sans-serif`;
      const r = (i === sel && halo ? halo + 5 : size(i) + ringWidth(f.nodes[i].strength)) + 7; let put = null;
      for (const len of big ? [18, 11, 7] : [13, 8]) {                   // 右・左・下・上の順に、点にも題にも重ならない所を探す。なければ短くする
        const t = cardTitle(f.nodes[i].card, len), w = g.measureText(t).width, mid = Math.max(6, Math.min(v.w - w - 6, p.x - w / 2));
        put = [[p.x + r, p.y], [p.x - r - w, p.y], [mid, p.y + r + 8], [mid, p.y - r - 8]].map(([x, y]) => ({t, x, y, box: [x - 3, y - 9, x + w + 3, y + 9]}))
          .find(({box: c}) => c[0] >= 2 && c[2] <= v.w - 2 && c[1] >= 26 && c[3] <= v.h - 2 && !boxes.some(o => o[0] < c[2] && c[0] < o[2] && o[1] < c[3] && c[1] < o[3]) && !dots.some((d, j) => j !== i && d.x > c[0] - 4 && d.x < c[2] + 4 && d.y > c[1] - 3 && d.y < c[3] + 3));
        if (put) break;
      }
      if (!put) continue;
      boxes.push(put.box); shown++; g.globalAlpha = mine || big ? 1 : Math.max(.6, depth(p)); g.strokeStyle = bg; g.lineWidth = 4; g.strokeText(put.t, put.x, put.y); g.fillStyle = f.nodes[i].ask ? gold : big || mine ? fg : muted; g.fillText(put.t, put.x, put.y);
    }
    g.globalAlpha = 1; canvas.dataset.labels = shown;
  }

  // 3Dの床と高さの目盛り。高さごとの輪に日付を添え、札から床へ影を落とす。返り値は日付の文字の場所
  function floor(bg, muted, light, tint, mine, gold) {
    const {R, H, levels} = f.space, ring = (y, r) => { g.beginPath(); for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2, p = project({x: Math.cos(a) * r, y, z: Math.sin(a) * r}, v); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); } }, base = H / 2 + R * .12, boxes = [];
    g.lineWidth = 1; g.strokeStyle = muted;
    ring(base, R); g.fillStyle = muted; g.globalAlpha = .05; g.fill(); g.globalAlpha = .4; g.stroke();
    g.globalAlpha = .16; for (const r of [.33, .66]) { ring(base, R * r); g.stroke(); }
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 6, p = project({x: Math.cos(a) * R, y: base, z: Math.sin(a) * R}, v), q = project({x: -Math.cos(a) * R, y: base, z: -Math.sin(a) * R}, v); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); }
    f.nodes.forEach((n, i) => { if (n.ask) return; const on = !mine || mine.has(i), p = pts[i], q = project({x: n.x, y: base, z: n.z}, v); g.strokeStyle = g.fillStyle = tint(n.field, 1); g.globalAlpha = on ? mine ? .5 : f.nodes.length > 250 ? .06 : .2 : .05; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.globalAlpha = on ? .4 : .1; g.beginPath(); g.ellipse(q.x, q.y, 4 * q.s ** .5, Math.max(.6, 4 * q.s ** .5 * Math.abs(Math.sin(v.pitch))), 0, 0, 7); g.fill(); });
    g.font = '11px system-ui,-apple-system,sans-serif'; g.textBaseline = 'middle'; g.fillStyle = g.strokeStyle = muted; let day = '';
    if (f.asks?.length) {
      const y = skyOf(f.space), p = project({x: -Math.cos(v.yaw) * R, y, z: Math.sin(v.yaw) * R}, v), w = g.measureText('提案').width, x = Math.max(6, p.x - w - 6);
      ring(y, R); g.strokeStyle = g.fillStyle = gold; g.globalAlpha = .45; g.setLineDash([3, 6]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; g.fillText('提案', x, p.y); boxes.push([x - 2, p.y - 8, x + w + 2, p.y + 8]); g.fillStyle = g.strokeStyle = muted;
    }
    for (const l of levels) {
      ring(l.y, R); g.globalAlpha = .2; g.stroke();
      const d = new Date(l.at), t = d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate(), w = g.measureText(t).width, p = project({x: -Math.cos(v.yaw) * R, y: l.y, z: Math.sin(v.yaw) * R}, v), x = Math.max(6, p.x - w - 6), b = [x - 2, p.y - 8, x + w + 2, p.y + 8];
      if (t === day) continue; day = t;                                  // 同じ日が続くときは一度だけ
      if (boxes.some(o => o[1] < b[3] && b[1] < o[3])) continue;
      boxes.push(b); g.globalAlpha = 1; g.strokeStyle = bg; g.lineWidth = 4; g.lineJoin = 'round'; g.strokeText(t, x, p.y); g.fillText(t, x, p.y); g.strokeStyle = muted; g.lineWidth = 1;
    }
    g.globalAlpha = 1; return boxes;
  }

  const touch = new Map(); let moved = 0, gap = 0, mid = null;
  const hold = () => { spinUntil = 0; };
  const zoomBy = k => { hold(); goal = goal && goal.i !== null ? {...goal, zoom: Math.max(.15, Math.min(8, goal.zoom * k))} : null; v.zoom = Math.max(.15, Math.min(8, v.zoom * k)); kick(); };
  const spin = (dx, dy) => { hold(); if (move) move.turn = null; v.yaw -= dx * .006; v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch - dy * .006)); kick(); };
  const pinch = () => { const [a, b] = [...touch.values()]; return {gap: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}; };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); if (!touch.size) moved = 0; touch.set(e.pointerId, {x: e.clientX, y: e.clientY}); if (touch.size === 2) { mid = pinch(); gap = mid.gap; moved = 99; } hold(); });
  canvas.addEventListener('pointermove', e => {
    const p = touch.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (touch.size === 1) { moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) spin(dx, dy); }
    else if (touch.size === 2) {                                         // 二本指：広げて拡大、ずらして移動
      const m = pinch(); zoomBy(m.gap / gap); gap = m.gap; goal = null; const X = -(m.x - mid.x) / v.zoom, Y = -(m.y - mid.y) / v.zoom, cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch), Z = -Y * sp;
      v.x += X * cy + Z * sy; v.y += Y * cp; v.z += -X * sy + Z * cy; mid = m; kick();
    }
  });
  const end = e => {
    if (!touch.delete(e.pointerId) || e.type !== 'pointerup' || touch.size || moved > 6) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, d = 26;
    const bud = buds.map(b => [Math.hypot(b.x - x, b.y - y), b.id]).sort((a, b) => a[0] - b[0])[0]; if (bud && bud[0] < 13 && !(Math.hypot(pts[sel].x - x, pts[sel].y - y) < bud[0])) return opts.onAside?.(bud[1]);
    pts.forEach((p, i) => { const k = Math.hypot(p.x - x, p.y - y) - p.z * .002; if (k < d) { d = k; best = i; } });
    select(best);
  };
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * .0015)); }, {passive: false});
  canvas.addEventListener('keydown', e => {
    const k = {ArrowLeft: () => spin(-24, 0), ArrowRight: () => spin(24, 0), ArrowUp: () => spin(0, -24), ArrowDown: () => spin(0, 24), '+': () => zoomBy(1.2), ';': () => zoomBy(1.2), '-': () => zoomBy(1 / 1.2), Escape: () => select(null)}[e.key];
    if (k && !e.metaKey && !e.ctrlKey) { e.preventDefault(); k(); }
  });
  new ResizeObserver(() => { resize(); if (f && v.w) kick(); }).observe(canvas);
  new MutationObserver(kick).observe(document.documentElement, {attributes: true, attributeFilter: ['data-tone']});
  document.addEventListener('visibilitychange', kick);

  function select(i) { sel = i; kin = deep && i !== null ? f.space.kin(i).map(x => x.i) : []; hold(); goal = {i, zoom: i === null ? whole().zoom : Math.max(v.zoom, whole().zoom * 1.5, deep ? 0 : 1.8)}; opts.onSelect(i); kick(); }
  return {
    set(field, i = null, space = false) {
      f = field; move = null; deep = false; mix = 0; v.yaw = space ? .7 : .5; v.pitch = space ? -.38 : .3; floatProposals(f, 0); flows = f.fields.slice(0, 16).map((o, k) => streams(o, k, f.fields.length > 6 ? 16 : 26)); resize(); sel = null;
      const e = whole(); Object.assign(v, {x: e.x, y: e.y, z: e.z, zoom: v.w ? e.zoom : 1});
      if (i !== null) select(i); else { opts.onSelect(null); goal = {i: null, zoom: v.zoom}; spinUntil = performance.now() + 20000; } kick();
      if (space) this.space(true);
    },
    // 提案を足し引きしたあとに呼ぶ。向きと大きさは保つ
    recast(i = null) { pts = f.nodes.map(n => project(n, v)); floatProposals(f, mix); const z = v.zoom; select(i); if (i !== null) goal.zoom = z; },
    // 3Dの並びと場の並びを行き来する。選んだ札はそのまま。f.space は先に buildSpace で作っておく
    space(on) {
      if (on === deep) return kick();
      if (!f.home) { while (settle(f)); f.home = f.nodes.slice(0, f.count).map(({x, y, z}) => ({x, y, z})); }
      deep = on; move = {t: 0, from: f.nodes.slice(0, f.count).map(({x, y, z}) => ({x, y, z})), to: on ? f.space.at : f.home};
      v.zoom = Math.min(v.zoom, whole().zoom * 1.5); select(sel); move.turn = {yaw: on ? .7 : .5, pitch: on ? -.38 : .3}; if (sel !== null) goal.zoom = whole().zoom * 1.5; else spinUntil = performance.now() + 21000; kick();
    },
    select, zoomBy, home() { v.yaw = deep ? .7 : .5; v.pitch = deep ? -.38 : .3; select(null); }, wake: kick,
    at: i => pts[i],
  };
}
