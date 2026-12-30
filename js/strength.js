// 理論の強さ：独立した根拠の道筋が、いくつ同じカード（結論）に集まるかを数える（2026-12-30 拓未決定「太さを理論的な強さにする」）。
// - 数えるのは、記録した「根拠」の関係だけ。共通語からの候補・ほかの関係・カードの枚数・提案は数えない
// - 根拠をさかのぼって同じ本・同じカードに行き着く道筋は、まとめて一本。言い換えは機械では分からないので、拓未が「同じ前提」と印を付ける
// - 反論は太さに混ぜない。応答（維持・修正・棄却）は、反論の関係に理由とともに残す
// - 真理性や学術的価値の評価ではない。根拠が未記録（未評価）と、少ない（弱い）は区別する
// DOMにもIndexedDBにも依存しない純粋関数（tests/strength.js で試す）
export const GROUND = '根拠', AGAINST = ['反論', '矛盾'], ANSWERS = ['維持', '修正', '棄却'], CAP = 6;

const fold = s => (s || '').normalize('NFKC').toLowerCase().replace(/[\s『』「」]/g, '');
const bookOf = c => c.kind !== 'thought' && fold(c.source?.title);

// 返り値：カードID → {n: 太さ（本数）, assessed, fallen: 結論を棄却したか, paths: [{cards: [ID], why}], out: [{id, why}], against: [{id, type, answer, why}]}
// until を渡すと、その日時までに記録した関係と応答だけで数える（日時のない古い関係は、初めからあったものとして数える）
export function strengths(cards, until = '') {
  const by = new Map(cards.filter(c => !until || c.created <= until).map(c => [c.id, c])), grounds = new Map(), against = new Map();
  const put = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const c of by.values()) for (const l of c.links) {
    if (l.to === c.id || !by.has(l.to) || (until && l.at > until)) continue;
    if (l.type === GROUND) { if (!grounds.get(l.to)?.some(g => g.id === c.id)) put(grounds, l.to, {id: c.id, same: l.same || ''}); }
    else if (AGAINST.includes(l.type)) { const open = !l.answer || (until && l.answered > until); put(against, l.to, {id: c.id, type: l.type, answer: open ? '' : l.answer, why: open ? '' : l.why || ''}); }
  }
  const fallen = id => (against.get(id) || []).some(a => a.answer === '棄却');
  // 根拠 from を、行き着く先までさかのぼる。棄却したカードと、結論 goal へ戻る輪は通らない
  const roots = (from, goal) => {
    const found = new Map(), seen = new Set([goal]), todo = [from]; let dead = false;
    while (todo.length) {
      const id = todo.pop(); if (id === goal) continue; if (seen.has(id)) continue; seen.add(id);
      if (fallen(id)) { dead = true; continue; }
      const up = grounds.get(id) || [], c = by.get(id);
      if (!up.length) { const b = bookOf(c); found.set(b ? 'book:' + b : id, b ? '同じ本『' + c.source.title.trim() + '』' : '同じカード'); } else todo.push(...up.map(g => g.id));
    }
    return {found, dead};
  };
  const out = new Map();
  for (const id of new Set([...grounds.keys(), ...against.keys()])) {
    const r = {n: 0, assessed: grounds.has(id), fallen: fallen(id), paths: [], out: [], against: against.get(id) || []}, live = [];
    for (const g of grounds.get(id) || []) {
      const {found, dead} = roots(g.id, id);
      if (found.size) live.push({...g, found}); else r.out.push({id: g.id, why: dead ? '棄却した前提に依っている' : '根拠が輪になっている'});
    }
    // 行き着く先を一つでも共有する道筋と、「同じ前提」の印を付けた道筋をまとめる
    const up = live.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i]; return i; }, why = live.map(() => new Set()), first = new Map();
    const join = (a, b, t) => { const x = top(a), y = top(b); why[a].add(t); if (x !== y) up[Math.max(x, y)] = Math.min(x, y); };
    live.forEach((g, i) => { for (const [k, t] of g.found) first.has(k) ? join(i, first.get(k), t) : first.set(k, i); });
    live.forEach((g, i) => { const j = live.findIndex(o => o.id === g.same); if (j >= 0 && j !== i) join(i, j, '「同じ前提」の印'); });
    const groups = new Map(); live.forEach((g, i) => { const t = top(i); if (!groups.has(t)) groups.set(t, {cards: [], why: new Set()}); const p = groups.get(t); p.cards.push(g.id); for (const w of why[i]) p.why.add(w); });
    r.paths = [...groups.values()].map(p => ({cards: p.cards, why: [...p.why].join('・')})); r.n = r.fallen ? 0 : r.paths.length; out.set(id, r);
  }
  return out;
}

// 太さの移り変わり：[{at, n, fallen}]。本数か棄却が変わった時点だけを返す。外した関係は記録に残らないので出ない
export function growth(cards, id) {
  const days = new Set(); for (const c of cards) for (const l of c.links) { if (l.type !== GROUND && !AGAINST.includes(l.type)) continue; if (l.at) days.add(l.at > c.created ? l.at : c.created); if (l.answered) days.add(l.answered); }
  const steps = [];
  for (const at of [...days].sort()) { const s = strengths(cards, at).get(id), last = steps.at(-1); if (!s?.assessed && !last) continue; const n = s?.n || 0, fallen = !!s?.fallen; if (!last || last.n !== n || last.fallen !== fallen) steps.push({at, n, fallen}); }
  return steps;
}

// 輪の太さ（画面の点）。未評価は 0
export const ringWidth = s => s?.assessed ? 1.5 + 1.7 * Math.min(CAP, s.n) : 0;
