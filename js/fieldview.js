// FIELD の描画と操作（canvas）。場の計算は field.js。何も保存しない
import {settle, near, project, streams, extent} from './field.js';
import {cardTitle} from './schema.js';

const HUES = [26, 168, 345, 262, 205, 48, 130, 310];
// opts: {reduced: () => 動きを減らすか, onSelect(i|null)}
export function fieldView(canvas, opts) {
  const g = canvas.getContext('2d'), v = {x: 0, y: 0, z: 0, yaw: .5, pitch: .3, zoom: 1, w: 0, h: 0};
  let f = null, sel = null, goal = null, raf = 0, spinUntil = 0, last = 0, pts = [], dpr = 1, flows = [];
  const active = () => canvas.offsetParent !== null && !document.hidden;
  const kick = () => { if (!raf && f && active()) { last = 0; raf = requestAnimationFrame(frame); } };
  const whole = () => { const e = extent(f); return {...e, zoom: Math.min(v.w * .43, v.h * .42) / e.r}; };

  function resize() { const r = canvas.getBoundingClientRect(); if (!r.width) return; dpr = Math.min(2, devicePixelRatio || 1); v.w = r.width; v.h = r.height; canvas.width = Math.round(v.w * dpr); canvas.height = Math.round(v.h * dpr); }
  function frame(t) {
    raf = 0; if (!f || !active()) return;
    const dt = last ? Math.min(50, t - last) : 16; last = t; let more = false;
    const stop = performance.now() + 9; do { more = settle(f); } while (more && opts.reduced() ? true : more && f.steps < 100 && performance.now() < stop);
    if (t < spinUntil && sel === null && !opts.reduced()) { v.yaw += dt * .00012; more = true; }
    if (goal) {
      const all = goal.i === null && whole(), to = all || f.nodes[goal.i]; if (all) goal.zoom = all.zoom; const k = opts.reduced() ? 1 : 1 - Math.pow(.004, dt / 600); let far = 0;
      for (const a of ['x', 'y', 'z']) { v[a] += (to[a] - v[a]) * k; far = Math.max(far, Math.abs(to[a] - v[a])); }
      v.zoom += (goal.zoom - v.zoom) * k;
      if (far > .3 || Math.abs(goal.zoom - v.zoom) > .003) more = true; else if (!more) goal = null;
    }
    draw(); canvas.dataset.state = f.step >= f.steps ? 'settled' : 'moving';
    if (more) raf = requestAnimationFrame(frame);
  }
  function draw() {
    const css = getComputedStyle(document.documentElement), c = k => css.getPropertyValue(k).trim(), light = document.documentElement.dataset.tone === 'light';
    const fg = c('--fg'), muted = c('--muted'), bg = c('--bg'), hi = c('--accent-hi'), L = light ? 36 : 64, tint = (i, a, l = L) => i < 0 ? (light ? `rgba(95,93,102,${a})` : `rgba(141,141,150,${a})`) : `hsla(${HUES[i % HUES.length]},${light ? 62 : 78}%,${l}%,${a})`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, v.w, v.h);
    pts = f.nodes.map(n => project(n, v));
    const mine = sel === null ? null : new Set([sel, ...near(f, sel).map(x => x.i)]);
    const depth = p => Math.max(.28, Math.min(1, .72 + p.z / (f.radius * 2.6)));
    f.fields.forEach((o, i) => {                                         // 場の広がり
      const p = project(o, v), r = o.r * 1.15 * p.s, a = (light ? .13 : .17) * (mine && f.nodes[sel].field !== i ? .35 : 1), q = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      q.addColorStop(0, tint(i, a)); q.addColorStop(.45, tint(i, a * .4)); q.addColorStop(1, tint(i, 0)); g.fillStyle = q; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
    });
    g.lineWidth = .8;
    flows.forEach((lines, i) => {
      g.strokeStyle = tint(i, 1); const dim = mine && f.nodes[sel].field !== i ? .3 : 1;
      for (const l of lines) { const q = l.map(p => project(p, v)); g.globalAlpha = (light ? .3 : .26) * dim * Math.max(.35, Math.min(1, .7 + q[12].z / 300)); g.beginPath(); g.moveTo(q[0].x, q[0].y); for (let s = 1; s < q.length - 1; s++) g.quadraticCurveTo(q[s].x, q[s].y, (q[s].x + q[s + 1].x) / 2, (q[s].y + q[s + 1].y) / 2); g.stroke(); }
    });
    for (const e of f.edges) {                                           // つながり：中心の側へたわませる。破線は候補
      const a = pts[e.a], b = pts[e.b], on = !mine || e.a === sel || e.b === sel, i = f.nodes[e.a].field, o = pts[f.fields[i].core], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, bow = (b.x - a.x) * .16;
      const against = e.types.some(t => t.type === '反論' || t.type === '矛盾');
      g.globalAlpha = on ? (mine ? 1 : (depth(a) + depth(b)) / 2) : .13; g.strokeStyle = against ? hi : tint(i, .85); g.lineWidth = e.guess ? 1 : mine && on ? 2.2 : 1.5; g.setLineDash(e.guess ? [4, 5] : []);
      g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(mx + (o.x - mx) * .14 - (b.y - a.y) * .16, my + (o.y - my) * .14 + bow, b.x, b.y); g.stroke();
    }
    g.setLineDash([]);
    const order = pts.map((_, i) => i).sort((a, b) => pts[a].z - pts[b].z);
    const size = i => Math.max(2.4, (f.nodes[i].core ? 7.5 : 4 + Math.min(3, f.nodes[i].degree * .5)) * Math.sqrt(pts[i].s));
    for (const i of order) {
      const p = pts[i], n = f.nodes[i], r = size(i); g.globalAlpha = mine && !mine.has(i) ? .2 : depth(p); g.fillStyle = tint(n.field, 1, n.core && !light ? 76 : L);
      g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
      if (n.core || i === sel) { g.strokeStyle = i === sel ? hi : tint(n.field, .8); g.lineWidth = i === sel ? 2 : 1; g.beginPath(); g.arc(p.x, p.y, r + 4, 0, 7); g.stroke(); }
    }
    // 題は、選んだ札・つながる札・中心・手前の順に、重ならないものだけ出す
    const rank = i => (i === sel ? 4000 : mine?.has(i) ? 3000 : f.nodes[i].core ? 2000 : 0) + pts[i].z, boxes = v.w < 520 ? [[v.w - 176, v.h - 58, v.w, v.h]] : [], dots = pts.length < 400 ? pts.map((p, i) => mine && !mine.has(i) ? {x: -99, y: -99} : p) : []; g.textBaseline = 'middle'; g.lineJoin = 'round'; let shown = 0;
    for (const i of (mine ? [...mine] : order.slice()).sort((a, b) => rank(b) - rank(a))) {
      if (shown >= (v.w < 520 ? 14 : 30)) break;
      const p = pts[i], big = f.nodes[i].core || i === sel; if (p.x < 0 || p.x > v.w || p.y < 0 || p.y > v.h) continue;
      g.font = `${big ? '600 13px' : '12px'} system-ui,-apple-system,"Hiragino Sans",sans-serif`;
      const r = size(i) + 7; let put = null;
      for (const len of big ? [18, 11, 7] : [13, 8]) {                   // 右・左・下・上の順に、点にも題にも重ならない所を探す。なければ短くする
        const t = cardTitle(f.nodes[i].card, len), w = g.measureText(t).width, mid = Math.max(6, Math.min(v.w - w - 6, p.x - w / 2));
        put = [[p.x + r, p.y], [p.x - r - w, p.y], [mid, p.y + r + 8], [mid, p.y - r - 8]].map(([x, y]) => ({t, x, y, box: [x - 3, y - 9, x + w + 3, y + 9]}))
          .find(({box: c}) => c[0] >= 2 && c[2] <= v.w - 2 && c[1] >= 26 && c[3] <= v.h - 2 && !boxes.some(o => o[0] < c[2] && c[0] < o[2] && o[1] < c[3] && c[1] < o[3]) && !dots.some((d, j) => j !== i && d.x > c[0] - 4 && d.x < c[2] + 4 && d.y > c[1] - 3 && d.y < c[3] + 3));
        if (put) break;
      }
      if (!put) continue;
      boxes.push(put.box); shown++; g.globalAlpha = mine || big ? 1 : Math.max(.6, depth(p)); g.strokeStyle = bg; g.lineWidth = 4; g.strokeText(put.t, put.x, put.y); g.fillStyle = big || mine ? fg : muted; g.fillText(put.t, put.x, put.y);
    }
    g.globalAlpha = 1; canvas.dataset.labels = shown;
  }

  const touch = new Map(); let moved = 0, gap = 0, mid = null;
  const hold = () => { spinUntil = 0; };
  const zoomBy = k => { hold(); goal = goal && goal.i !== null ? {...goal, zoom: Math.max(.15, Math.min(8, goal.zoom * k))} : null; v.zoom = Math.max(.15, Math.min(8, v.zoom * k)); kick(); };
  const spin = (dx, dy) => { hold(); v.yaw -= dx * .006; v.pitch = Math.max(-1.45, Math.min(1.45, v.pitch - dy * .006)); kick(); };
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

  function select(i) { sel = i; hold(); goal = {i, zoom: i === null ? whole().zoom : Math.max(v.zoom, whole().zoom * 1.5, 1.8)}; opts.onSelect(i); kick(); }
  return {
    set(field, i = null) {
      f = field; flows = f.fields.slice(0, 16).map((o, k) => streams(o, k, f.fields.length > 6 ? 16 : 26)); resize(); sel = null;
      const e = whole(); Object.assign(v, {x: e.x, y: e.y, z: e.z, zoom: v.w ? e.zoom : 1});
      if (i !== null) select(i); else { opts.onSelect(null); goal = {i: null, zoom: v.zoom}; spinUntil = performance.now() + 20000; } kick();
    },
    select, zoomBy, home() { v.yaw = .5; v.pitch = .3; select(null); }, wake: kick,
    at: i => pts[i],
  };
}
