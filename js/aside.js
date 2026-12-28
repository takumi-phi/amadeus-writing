// 近傍：カードにするほどではない書き込み（補足・疑問・論拠など）を、一枚のカードのまわりに残す欄。
// - カードとは別の記録（asides）として保存する。カードの本文を別の端末で直しても、書き込みは消えない
// - カード画面と FIELD で同じ一つの欄を使い回す。書きかけは、カードごとに端末の設定（meta）へ退避する
import * as store from './store.js';
import {ASIDE_TYPES, JOIN, newAside, newCard, now, uid} from './schema.js';

const DRAFTS = 'asideDrafts';
const local = t => new Date(Date.parse(t) - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const asidesOf = async id => (await store.getAll('asides')).filter(a => a.cardId === id).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));

// 書き込みをカードにする。カードを先に保存してから書き込みを消すので、途中で止まっても失われない。
// カードの ID に書き込みの ID を使うので、二台で同じものをカードにしても一枚にまとまる
export async function promote(a) {
  const taken = await store.get('cards', a.id), card = newCard(a.text, {links: [{type: JOIN[a.type], to: a.cardId, at: now()}], conceived: local(a.created)});
  if (!taken) card.id = a.id;
  if (!(await store.put('cards', card, {touch: false}))) throw Error('保存できない');
  await store.remove('asides', a.id);
  return card;
}

// ui: {root, head, list, form, type, text, save, cancel}  opts: {el, status, grow, changed(card|null)}
export function asideBox(ui, {el, status, grow, changed}) {
  let at = '', edit = null, drafts = null, timer = 0, turn = 0, lit = '', busy = false;
  for (const t of ASIDE_TYPES) ui.type.append(new Option(t, t));
  // 書きかけの置き場：新しい書き込みはカードごと、直している途中のものは書き込みごと
  const stash = () => { if (!at || !drafts) return; const k = edit ? edit.id : at, same = edit && ui.text.value === edit.text && ui.type.value === edit.type; if (ui.text.value.trim() && !same) drafts[k] = {type: ui.type.value, text: ui.text.value}; else delete drafts[k]; };
  const flush = async () => { if (!timer) return; clearTimeout(timer); timer = 0; await store.setMeta(DRAFTS, drafts).catch(() => {}); };
  const queue = () => { clearTimeout(timer); timer = setTimeout(flush, 400); };
  const fill = (type, text) => { ui.type.value = type; ui.text.value = text; ui.save.textContent = edit ? '直して保存' : '書き込む'; ui.cancel.hidden = !edit; requestAnimationFrame(() => grow(ui.text)); };
  const blank = () => { edit = null; const d = drafts[at]; fill(ASIDE_TYPES.includes(d?.type) ? d.type : ui.type.value || ASIDE_TYPES[0], d?.text || ''); };

  async function list() {
    const mine = ++turn, id = at, all = await asidesOf(id); if (mine !== turn || id !== at) return;
    ui.head.textContent = '近傍' + (all.length ? ' ' + all.length + '件' : '');
    ui.list.replaceChildren(...all.map(a => {
      const li = el('li', null, a.id === lit ? 'lit' : ''), ops = el('span', null, 'asideops'); li.dataset.id = a.id;
      li.append(el('span', a.type, 'lt lt-' + a.type), el('p', a.text));
      if (edit?.id === a.id) ops.append(el('small', '下の欄で直しています', 'muted'));
      else {
        const b = (t, f) => { const x = el('button', t, 'small-btn'); x.onclick = () => once(f); ops.append(x); };
        b('直す', () => { stash(); edit = a; const d = drafts[a.id] || a; fill(d.type, d.text); ui.text.focus(); return list(); });
        b('カードにする', async () => { const c = await promote(a); await changed(c); status('カードにしました（元のカードと「' + JOIN[a.type] + '」でつないだ）'); });
        b('消す', async () => { if (!confirm('この書き込みを消しますか？\n' + a.text.slice(0, 60))) return; await store.remove('asides', a.id); await changed(null); });
      }
      li.append(ops); return li;
    }));
  }
  async function once(f) { if (busy) return; busy = true; try { await f(); await list(); } catch { status('保存できませんでした。書いた文は残してあります', true); } finally { busy = false; } }
  const save = () => once(async () => {
    const text = ui.text.value.trim(), type = ui.type.value, id = at, was = edit; if (!text) { status('本文が空です', true); return; }
    if (!(await store.get('cards', id))) { status('このカードは削除されています。書いた文は残してあります', true); return; }
    let said = '書き込みました';
    const r = was && await store.putIfUnchanged('asides', {...was, type, text}, was.updated);
    if (!r?.ok) {                                                       // 直している間に別の所で変わっていたら、上書きせず新しい一件にする
      if (!(await store.put('asides', newAside(id, type, text), {touch: false}))) throw Error();
      if (was) said = '別の所で変更されていたため、新しい一件として残しました';
    } else said = '直しました';
    if (was) { delete drafts[was.id]; queue(); }
    if (at === id) { if (was) blank(); else if (ui.text.value.trim() === text) { delete drafts[id]; queue(); fill(type, ''); } }
    await changed(null); status(said);
  });
  ui.save.onclick = save; ui.cancel.onclick = () => { delete drafts[edit?.id]; queue(); blank(); list(); };
  ui.text.oninput = () => { grow(ui.text); stash(); queue(); }; ui.type.onchange = () => { stash(); queue(); };
  ui.text.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); save(); } };

  return {
    // slot にこの欄を置き、カード id の近傍を出す。同じカードなら一覧だけを新しくし、書きかけには触らない
    async show(slot, id) {
      drafts ??= await store.getMeta(DRAFTS) || {};
      if (ui.root.parentElement !== slot) slot.append(ui.root);
      ui.root.hidden = false;
      if (id !== at) { stash(); at = id; lit = ''; blank(); }
      await list();
    },
    hide() { ui.root.hidden = true; ui.list.replaceChildren(); turn++; },
    // FIELD で光の点を押したとき：その書き込みを示す
    light(id) { lit = id; for (const li of ui.list.children) { li.classList.toggle('lit', li.dataset.id === id); if (li.dataset.id === id) li.scrollIntoView({block: 'nearest'}); } },
    typing: () => ui.root.contains(document.activeElement) || (!ui.root.hidden && !!ui.text.value.trim()),
    flush,
  };
}
