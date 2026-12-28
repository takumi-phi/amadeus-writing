// AGS（Gennaiautopoiesis）の提案：「提案を頼む」（js/ask.js）で Claude が出した「次の問い」を取り込み、FIELD に破線で見せる。
// アプリからAIは呼ばない。提案はカードとは別に置き（proposals）、原稿として扱わない。採否は著者が決める。
// DOMにもIndexedDBにも依存しない純粋関数（tests/ags.js で試す）
export const VERDICTS = ['未定', '引き受ける', '保留', '棄却'];
export const DETAILS = {basis: 'カードから言えること', guess: '推測', needs: '要るもの', done: '終わりの条件', premises: '前提', dropped: '捨てた案と理由'};
const str = v => typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.filter(x => typeof x === 'string').join('、').trim() : '';

// 同じ問い・同じ提案なら同じID。二度取り込んでも増えない
const hash = (s, h) => { for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = Math.imul(h ^ h >>> 15, 2246822507); return ((h ^ h >>> 13) >>> 0).toString(16).padStart(8, '0'); };
export const proposalId = (question, text) => 'ags-' + hash(question + '\n' + text, 2166136261) + hash(text + '\n' + question, 84696351);

// 依頼文に入れる、取り込み用の形式（js/ask.js）
export const FORMAT = '{"ags":1,"question":"俺の問い","proposals":[{"text":"提案する問い","ids":["根拠のカードのid"],"basis":"カードから言えること","guess":"推測","needs":"要るもの","done":"終わりの条件","premises":"前提","dropped":"捨てた案と理由"}]}';

// 貼り付けた文章から JSON を探す。返事を丸ごと貼っても読めるように、「"ags"」を含む { … } を拾う
function findJSON(text) {
  const t = String(text).replace(/^\uFEFF/, '');
  for (const s of [t, t.replace(/[“”]/g, '"')]) for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i + 1)) {
    let deep = 0, quote = false, j = i;
    for (; j < s.length; j++) { const c = s[j]; if (quote) { if (c === '\\') j++; else if (c === '"') quote = false; } else if (c === '"') quote = true; else if (c === '{') deep++; else if (c === '}' && !--deep) break; }
    if (j >= s.length) continue;
    try { const o = JSON.parse(s.slice(i, j + 1)); if (o && 'ags' in o && Array.isArray(o.proposals)) return o; } catch { /* 次の { を試す */ }
  }
  return null;
}

// 返り値：{question, items: [{id, question, text, from: [カードのID], detail, missing: [見つからないID]}], bad: [読めなかった理由]}
// 書き出したMarkdownのIDは先頭8文字なので、8文字以上で一枚に決まれば、そのカードとみなす
export function parseProposals(text, cards) {
  const o = findJSON(text); if (!o) throw Error('取り込む JSON が見つからない。返事の最後のコードブロックを、{ から } まで貼り付けてほしい。');
  if (o.ags !== 1) throw Error('この形式の版（' + String(o.ags).slice(0, 20) + '）は読めない。');
  const find = v => { const k = str(v).replace(/^ID\s*/i, '').replace(/…$/, ''); if (k.length < 8) return null; const m = cards.filter(c => c.id === k), n = m.length ? m : cards.filter(c => c.id.startsWith(k)); return n.length === 1 ? n[0].id : null; };
  const question = str(o.question), items = [], bad = [];
  o.proposals.slice(0, 20).forEach((p, i) => {
    const t = str(p?.text), name = i + 1 + '件目'; if (!t) { bad.push(name + '：問いの文がない'); return; }
    const ids = Array.isArray(p.ids) ? p.ids : [], from = [...new Set(ids.map(find).filter(Boolean))], missing = ids.filter(v => !find(v)).map(v => str(v) || '（読めないID）');
    if (!from.length) { bad.push(name + '「' + [...t].slice(0, 24).join('') + '」：もとのカードがこの端末に見つからない'); return; }
    const id = proposalId(question, t); if (items.some(x => x.id === id)) return;
    items.push({id, question, text: t, from, detail: Object.fromEntries(Object.keys(DETAILS).map(k => [k, str(p[k])])), missing});
  });
  if (o.proposals.length > 20) bad.push('21件目より後は読まなかった');
  return {question, items, bad};
}
