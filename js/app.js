import * as store from './store.js';
import * as backup from './backup.js';
import {LINK_TYPES, READ_TYPES, NOTE_TYPES, newCard, newWork, newFlow, cardTitle, parseFolders, sourceText, isQuote, isReading, hasSource, uid, now} from './schema.js';
import {buildTree, walk, treeMarkdown, kindLabel, pairKey} from './tree.js';
import {flat, locate, pathTo, nodeText, chipsFor, relatedCards, setWalked, removeNode, layout, flowMarkdown, newNode} from './flow.js';
import * as sync from './sync.js';
import * as shelf from './shelf.js';
import {askUrl, askState} from './ask.js';
import {buildLines} from './lines.js';
import {linesView} from './linesview.js';
import {VERDICTS, DETAILS, parseProposals} from './ags.js';
import {asideBox, asidesOf} from './aside.js';
import {buildField, buildSpace, addProposals, setAsides, near, fieldName} from './field.js';
import {fieldView} from './fieldview.js';
import {strengths, growth, joinAnswers, ANSWERS, GROUND} from './strength.js';
import {SPLASH, BRANCH} from './config.js';
import {fragmentsMarkdown, essayMarkdown, essaySeed, cardsMarkdown, sectionText, splitText, matchCard, booksFrom, findBook, searchBooks, cardsOfBook, readType, bookMarkdown} from './text.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms));
const status = (s, warn = false) => { $('status').textContent = s; $('status').className = 'status' + (warn ? ' warn' : ''); };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const grow = ta => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
const when = t => t ? new Date(t).toLocaleString('ja-JP', {year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'}) : '';
const dayKey = t => new Date(t).toLocaleDateString('ja-JP', {year: 'numeric', month: 'long', day: 'numeric', weekday: 'short'});
const restOf = c => { const lines = c.text.split('\n'), i = lines.findIndex(l => l.trim()); return lines.slice(i + 1).join(' ').replace(/\s+/g, ' ').trim(); };
const allCards = async () => (await store.getAll('cards')).sort((a, b) => b.created.localeCompare(a.created));
const mapOf = list => new Map(list.map(x => [x.id, x]));
const ltag = type => el('span', type, 'lt lt-' + type);
const cardLink = c => { const a = el('a', c ? cardTitle(c, 50) : '（削除されたカード）'); if (c) a.href = '#card/' + c.id; return a; };

// ---- 画面切り替え ------------------------------------------------------
function show(name) {
  for (const s of document.querySelectorAll('.screen')) {
    const on = s.dataset.screen === name;
    if (on && s.hidden) { s.hidden = false; s.classList.remove('entering'); void s.offsetWidth; s.classList.add('entering'); }
    else if (!on) s.hidden = true;
  }
  // 上端のメニューで、今いる画面を示す。本や1枚のカードを開いている間は、その親を示す
  const tab = {book: 'read', card: 'archive', work: 'build', flow: 'flows', field: 'tree', lines: 'tree'}[name] || name;
  for (const a of $('tabs').children) a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}

// ---- 編集画面の保存（Amadeus の A-R01・A-R02・A-R04 と同じ規則） ----------
// 編集中の記録 rec は保存後も差し替えず、開いたときの版 base を保存先と同じトランザクションで照合して書く。
// 競合・保存失敗で書けない入力が残るときは画面の移動を止める。
const MSG = {
  deleted: 'は別のタブで削除されました。この画面の入力は保存していません。',
  changed: 'は別のタブで先に保存されました。上書きを防ぐため、この画面の入力は保存していません。',
  error: 'を保存できませんでした（端末の保存領域を確認してください）。入力は画面に残っています。',
};
const HELD = ' 保存していない入力があるため、移動を止めました。';
let pendingMove = '';
function resumeMove() { const to = pendingMove; pendingMove = ''; if (to && to !== location.hash) location.hash = to; }

function editor(cfg) {
  // cfg: {store, prefix, noun, href(id), back, load(rec), copy(rec), beforeSave?(ed), other?(msg)}
  const ed = {rec: null, opened: null, base: '', edits: 0, saved: 0, saving: null, timer: 0, conflict: null};
  const p = cfg.prefix;
  ed.dirty = () => ed.edits !== ed.saved;
  ed.open = async id => {
    const r = await store.get(cfg.store, id);
    if (!r) return false;
    ed.rec = r; ed.opened = structuredClone(r); ed.base = r.updated; ed.edits = ed.saved = 0; ed.revDone = false;
    ed.hide();
    await cfg.load(r);
    return true;
  };
  ed.change = (immediate = false) => {
    ed.edits++;
    clearTimeout(ed.timer);
    if (ed.conflict && ed.conflict !== 'error') return; // 競合中は自動保存しない。保存失敗なら入力のたびに再試行する
    status('未保存…');
    if (immediate) ed.save(); else ed.timer = setTimeout(ed.save, 600);
  };
  ed.save = async () => {
    clearTimeout(ed.timer); ed.timer = 0;
    if (!ed.rec || (ed.conflict && ed.conflict !== 'error') || !ed.dirty()) return;
    if (ed.saving) { await ed.saving; return ed.save(); } // 保存中なら終わってから最新の入力を保存する
    const r = ed.rec, snapEdits = ed.edits, snap = structuredClone(r);
    ed.saving = (async () => {
      try {
        if (self.__slow) await wait(self.__slow);       // 試験用：保存中の入力を再現する
        const res = await store.putIfUnchanged(cfg.store, snap, ed.base);
        if (r !== ed.rec) return;                         // 保存中に別の画面へ移った
        if (res.ok) {
          ed.base = r.updated = res.updated; ed.saved = snapEdits;
          if (ed.conflict === 'error') ed.hide();
          if (cfg.afterSave) await cfg.afterSave(ed, snap);
          await backup.markChanged();
          if (ed.dirty()) { status('未保存…'); clearTimeout(ed.timer); ed.timer = setTimeout(ed.save, 600); }
          else status('保存済み · ' + new Date().toLocaleTimeString('ja-JP', {hour: '2-digit', minute: '2-digit'}));
        } else ed.show(res.reason);
      } catch (e) { if (r === ed.rec) ed.show('error'); }
    })();
    try { await ed.saving; } finally { ed.saving = null; }
  };
  ed.flush = async () => {
    if (ed.saving) await ed.saving;
    if (ed.rec && ed.dirty() && (!ed.conflict || ed.conflict === 'error')) await ed.save();
    return !ed.rec || !ed.dirty() ? 'ok' : (ed.conflict || 'error');
  };
  ed.show = (reason, held = false) => {
    if (reason) ed.conflict = reason;
    $(p + 'ConflictMsg').textContent = 'この' + cfg.noun + MSG[ed.conflict] + (held ? HELD : '');
    $(p + 'ConflictRetry').hidden = ed.conflict !== 'error';
    $(p + 'ConflictLeave').hidden = !held;
    $(p + 'Conflict').hidden = false;
    status(ed.conflict === 'error' ? '保存に失敗しました' : '競合のため保存していません', true);
  };
  ed.hide = () => { ed.conflict = null; $(p + 'Conflict').hidden = true; $(p + 'ConflictLeave').hidden = true; };
  ed.close = () => { clearTimeout(ed.timer); ed.timer = 0; ed.saved = ed.edits; ed.hide(); ed.rec = null; };
  $(p + 'ConflictRetry').onclick = async () => { await ed.save(); if (!ed.dirty()) { ed.hide(); resumeMove(); } };
  $(p + 'ConflictLeave').onclick = () => {
    if (!confirm('この画面の保存していない入力を破棄して移動しますか？\n（残したいときは「別の' + cfg.noun + 'として保存」）')) return;
    ed.close(); resumeMove();
  };
  $(p + 'ConflictCopy').onclick = async () => {    // 退避：この画面の内容を別の記録として保存する
    const t = now(), copy = {...cfg.copy(structuredClone(ed.rec)), id: uid(), created: t, updated: t};
    try { if (!(await store.put(cfg.store, copy, {touch: false}))) throw Error('書けない'); }
    catch { status('退避に失敗しました。入力は画面に残っています。', true); return; } // 退避できなければ何も捨てない
    await backup.markChanged();
    pendingMove = ''; ed.close();
    location.hash = cfg.href(copy.id);
  };
  $(p + 'ConflictReload').onclick = async () => {
    if (ed.dirty() && !confirm('この画面の保存していない入力は消えます。最新を開き直しますか？\n（残したいときは「別の' + cfg.noun + 'として保存」）')) return;
    const id = ed.rec.id; ed.rec = null; pendingMove = '';
    if (await ed.open(id)) status('最新を開き直しました'); else location.hash = cfg.back;
  };
  // 別のタブで保存・削除されたとき：入力していなければ最新に追従し、入力中なら競合として扱う
  ed.other = async msg => {
    if (msg?.store !== cfg.store) { if (!ed.dirty() && !ed.saving) await cfg.other?.(); return; }
    const mine = (!msg.id && !msg.ids) || msg.id === ed.rec.id || (msg.ids || []).includes(ed.rec.id);
    if (!mine) { if (!ed.dirty() && !ed.saving) await cfg.other?.(); return; }
    const latest = await store.get(cfg.store, ed.rec.id);
    if (latest && latest.updated === ed.base) return;
    if (ed.dirty() || ed.saving) { if (!latest) ed.show('deleted'); else if (!ed.saving) ed.show('changed'); return; }
    if (!latest) { ed.show('deleted'); return; }
    await ed.open(ed.rec.id); status('別のタブの変更を反映しました');
  };
  return ed;
}

// ---- 経路 ---------------------------------------------------------------
async function route() {
  closeFlowSheet();
  const [name, arg] = location.hash.slice(1).split('/'); if (name !== 'field' && name !== 'space') fieldFull(false);
  for (const [kind, ed] of [['card', cardEd], ['work', workEd], ['flow', flowEd]]) {
    if (ed.rec && !(name === kind && arg === ed.rec.id)) {
      if (await ed.flush() !== 'ok') { // 書けない入力が残るときは移動を取り消し、編集画面と入力を保つ
        pendingMove = location.hash || '#';
        history.replaceState(null, '', '#' + kind + '/' + ed.rec.id);
        ed.show(null, true); return;
      }
      ed.rec = null;
    }
  }
  pendingMove = '';
  resetBranches();
  $('menuLink').hidden = name === 'menu';
  switch (name) {
    case 'menu': show('menu'); $('branches').querySelector('.branch')?.focus({preventScroll: true}); break;
    case 'read': await renderRead(); show('read'); break;
    case 'book': if (await renderBook(decodeURIComponent(arg || ''))) show('book'); else location.hash = '#read'; break;
    case 'archive': if (arg === 'unfiled') folderFilter = UNFILED; if (arg === 'quotes') folderFilter = QUOTES; await renderArchive(); show('archive'); break;
    case 'card': if (cardEd.rec?.id === arg) { show('card'); break; } if (await cardEd.open(arg)) show('card'); else location.hash = '#archive'; break;
    case 'build': await renderBuild(); show('build'); break;
    case 'work': if (workEd.rec?.id === arg) { show('work'); break; } if (await workEd.open(arg)) show('work'); else location.hash = '#build'; break;
    case 'flows': await renderFlows(); show('flows'); break;
    case 'flow': if (flowEd.rec?.id === arg) { show('flow'); break; } if (await flowEd.open(arg)) { show('flow'); renderFlow(); flowHome(); } else location.hash = '#flows'; break;
    case 'tree': await renderTree(arg || ''); show('tree'); $('treeBox').querySelector('.here')?.scrollIntoView({block: 'center'}); break;
    case 'field': case 'space': show('field'); await renderField(arg || '', name === 'space'); break;
    case 'lines': show('lines'); await renderLines(); break;
    case 'discover': await renderDiscover(); await askReady(); show('discover'); break;
    case 'export': await renderExport(); show('export'); break;
    case 'settings': await renderSettings(); show('settings'); break;
    default: await renderWrite(); show('write');
  }
  await renderAlert();
}

// ---- 近傍（aside.js）：カード画面と FIELD で同じ欄を使う -------------------
const aside = asideBox({root: $('aside'), head: $('asideHead'), list: $('asideList'), type: $('asideType'), text: $('asideText'), save: $('asideSave'), cancel: $('asideCancel')}, {el, status, grow, changed: async card => {
  await backup.markChanged(); const [name] = location.hash.slice(1).split('/');
  if (name === 'card') { if (card) await renderCardSide(); return; }
  if (name !== 'field' && name !== 'space') return;
  if (card) return renderField(fieldAt, name === 'space');
  setAsides(field, await store.getAll('asides')); fview.wake();
}});

// ---- A-UI-02 Branch Resolve ---------------------------------------------
let resolving = false;
function resetBranches() {
  resolving = false;
  const b = $('branches'); b.classList.remove('resolving');
  for (const x of b.children) { x.classList.remove('chosen'); x.style.removeProperty('--dx'); x.style.removeProperty('--dy'); }
}
async function resolveBranch(btn) {
  if (resolving) return;                 // 連打・二重遷移を防ぐ
  resolving = true;
  const box = $('branches').getBoundingClientRect(), r = btn.getBoundingClientRect();
  if (!reduced.matches) {
    btn.style.setProperty('--dx', (box.left + box.width / 2 - (r.left + r.width / 2)) + 'px');
    btn.style.setProperty('--dy', (box.top + box.height / 2 - (r.top + r.height / 2)) + 'px');
  }
  btn.classList.add('chosen');
  $('branches').classList.add('resolving');
  await wait(reduced.matches ? 80 : BRANCH.fadeMs + 120);
  location.hash = '#' + btn.dataset.to;
}
$('branches').addEventListener('click', e => { const b = e.target.closest('.branch'); if (b) resolveBranch(b); });
$('branches').addEventListener('keydown', e => {
  const list = [...$('branches').children], i = list.indexOf(document.activeElement);
  const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
  if (i < 0 || !step || resolving) return;
  e.preventDefault(); list[(i + step + list.length) % list.length].focus();
});

// ---- WRITE：起動直後の画面。本文だけで一枚書ける ----------------------------
// 書きかけ（本文・種類・出典）は端末内に退避し、SAVE 前にアプリを閉じても消さない
// 引用の出典は保存後も残す（同じ文献から続けて引くため）
const DRAFT = 'writeDraft';
let draftTimer = 0, newKind = 'thought', newNote = '主張';
// ---- 出典の入力：過去に引用した書籍から著者・出版社を自動で入れる ----------------------
// 書名が過去の引用と一致したら、著者・出版社を補う（空欄か、前に自動で入れた値のままの欄だけ。手で直した値は上書きしない）。
// 「過去に引用した書籍から選ぶ」を使ったときは三つとも入れ替える
let books = [];
async function loadBooks() {
  const past = booksFrom(await store.getAll('cards')), own = shelf.list().filter(b => !findBook(past, b.title));
  books = [...past, ...own];   // 引用したことのある本を先に。蔵書はそのあと
  const uniq = k => [...new Set(books.map(b => b[k]).filter(Boolean))];
  $('bookAuthors').replaceChildren(...uniq('author').map(v => new Option(v)));
  $('bookPublishers').replaceChildren(...uniq('publisher').map(v => new Option(v)));
  for (const id of ['newBook', 'cardBook']) {
    const opts = l => l.map(b => new Option(b.title + (b.author ? '｜' + b.author : '') + (b.publisher ? '｜' + b.publisher : ''), b.id || b.title));
    const group = (label, l) => { const g = el('optgroup'); g.label = label; g.append(...opts(l)); return g; };
    $(id).replaceChildren(...(own.length ? [new Option('書籍から選ぶ（読んだ・引用した ' + past.length + '冊、蔵書 ' + own.length + '冊）', ''), ...(past.length ? [group('読んだ・引用した本', past)] : []), group('蔵書', own)]
      : [new Option('過去に読んだ・引用した書籍から選ぶ（' + past.length + '冊）', ''), ...opts(past)]));
    $(id).hidden = !books.length;
  }
}
function sourceForm(ids, onChange) {
  const f = k => $(ids[k]);
  let auto = {author: '', publisher: ''};
  const apply = (b, force) => {
    let n = 0;
    for (const k of ['author', 'publisher']) {
      const cur = f(k).value.trim();
      if (force ? cur !== b[k] : b[k] && cur !== b[k] && (!cur || cur === auto[k])) { f(k).value = b[k]; n++; }
    }
    auto = {author: b.author, publisher: b.publisher};
    return n;
  };
  const take = b => {
    f('title').value = b.title; apply(b, true); closeSug(); onChange();
    status('「' + b.title + '」の書籍情報を入れました');
    f('locator').focus({preventScroll: true});
  };
  // 書名を打つと、候補を欄のすぐ下に並べる。押すか、↑↓と Enter で選ぶ。選ばずに打ち続けてもよい
  const box = el('ul', null, 'sug'); let found = [], at = -1;
  box.id = ids.title + 'Sug'; box.hidden = true; box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', '書籍の候補'); f('title').after(box);
  for (const [k, v] of Object.entries({role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': box.id, 'aria-expanded': 'false'})) f('title').setAttribute(k, v);
  const closeSug = () => { found = []; at = -1; box.hidden = true; f('title').setAttribute('aria-expanded', 'false'); f('title').removeAttribute('aria-activedescendant'); };
  const mark = i => { at = i; [...box.children].forEach((x, k) => x.setAttribute('aria-selected', String(k === i))); if (i < 0) f('title').removeAttribute('aria-activedescendant'); else { f('title').setAttribute('aria-activedescendant', box.children[i].id); box.children[i].scrollIntoView({block: 'nearest'}); } };
  const openSug = () => {
    const now = {title: f('title').value.trim(), author: f('author').value.trim()}; found = searchBooks(books, now.title);
    if (!found.length || (found.length === 1 && found[0].title === now.title && found[0].author === now.author)) return closeSug();   // もう入っている
    at = -1; f('title').removeAttribute('aria-activedescendant');
    box.replaceChildren(...found.map((b, i) => { const li = el('li'); li.id = box.id + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false'); li.append(el('b', b.title), el('small', [b.author, b.publisher, b.shelf ? '蔵書' : ''].filter(Boolean).join(' · '))); return li; }));
    box.scrollTop = 0; box.hidden = false; f('title').setAttribute('aria-expanded', 'true');
  };
  box.addEventListener('mousedown', e => e.preventDefault());   // 押したときに書名欄から離れて、一覧が先に閉じるのを防ぐ
  box.addEventListener('click', e => { const i = [...box.children].indexOf(e.target.closest('li')); if (found[i]) take(found[i]); });
  f('title').addEventListener('blur', closeSug);
  f('title').addEventListener('keydown', e => {
    if (box.hidden || e.isComposing || e.keyCode === 229) return;   // 変換の確定の Enter では選ばない
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(e.key === 'ArrowDown' ? (at + 1) % found.length : (at <= 0 ? found.length : at) - 1); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); take(found[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); closeSug(); }
  });
  f('title').addEventListener('input', () => {
    const b = findBook(books, f('title').value);
    openSug();
    if (b && apply(b, false)) status((b.shelf ? '蔵書' : '過去の引用') + 'から著者・出版社を入れました');
    onChange();
  });
  f('book').onchange = () => {
    const b = books.find(x => (x.id || x.title) === f('book').value);
    f('book').value = '';
    if (b) take(b);
  };
  for (const k of ['author', 'publisher', 'locator']) f(k).addEventListener('input', onChange);
  return {read: () => ({author: f('author').value.trim(), title: f('title').value.trim(), publisher: f('publisher').value.trim(), locator: f('locator').value.trim()}),
    fill: s => { closeSug(); for (const k of ['author', 'title', 'publisher', 'locator']) f(k).value = s?.[k] || ''; auto = {author: '', publisher: ''}; }};
}
let recentTimer = 0;
const newForm = sourceForm({title: 'newTitle', author: 'newAuthor', publisher: 'newPublisher', locator: 'newLocator', book: 'newBook'}, () => { queueDraft(); clearTimeout(recentTimer); recentTimer = setTimeout(renderRecent, 250); });
const newSource = () => newForm.read();
const keepDraft = () => { clearTimeout(draftTimer); draftTimer = 0; return store.setMeta(DRAFT, {text: $('cardNew').value, kind: newKind, note: newNote, source: newSource()}).catch(() => {}); };
const queueDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, 400); };
// 点検読書：本を決めて、種類（要約・構成・主張・引用・概念・疑問・関連）を選んで書き殴る。書名と種類は次のカードにも残る
const READ_HINT = {要約: 'この本を一文で言うと', 構成: '部・章の構成', 主張: '著者の主張', 引用: '本文から引く一節', 概念: '重要な概念とその意味', 疑問: '疑問・批判', 関連: '自分の理論・ほかの文献との関わり'};
for (const t of READ_TYPES) { const b = el('button', t, 'tag'); b.dataset.note = t; $('readTypes').append(b); }
function setNewKind(k, note = newNote) {
  newKind = k; newNote = READ_TYPES.includes(note) ? note : '主張';
  for (const b of document.querySelectorAll('[data-screen=write] .kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === k));
  for (const b of $('readTypes').children) b.setAttribute('aria-pressed', String(b.dataset.note === newNote));
  const scr = document.querySelector('[data-screen=write]');
  $('newSource').hidden = k === 'thought'; $('readTypes').hidden = k !== 'reading';
  scr.classList.toggle('quote-mode', k === 'quote' || (k === 'reading' && newNote === '引用'));
  scr.classList.toggle('reading-mode', k === 'reading' && newNote !== '引用');
  $('cardNew').placeholder = k === 'quote' ? '文献から引く一節' : k === 'reading' ? READ_HINT[newNote] : 'いま考えていること';
  $('cardNewHint').textContent = k === 'quote' ? '引用として保存する。出典は次の引用にも残る。⌘/Ctrl + Enter でも保存。'
    : k === 'reading' ? '種類を選んで書き殴る。書名・種類は次のカードにも残る。⌘/Ctrl + Enter でも保存。' : '本文だけで保存できる。⌘/Ctrl + Enter でも保存。';
}
$('readTypes').addEventListener('click', e => { const b = e.target.closest('.tag'); if (!b) return; setNewKind('reading', b.dataset.note); queueDraft(); $('cardNew').focus({preventScroll: true}); renderRecent(); });
let draftLoaded = false;
async function renderWrite() {
  const ta = $('cardNew');
  if (!draftLoaded) {
    draftLoaded = true;
    let d = await store.getMeta(DRAFT);
    if (typeof d === 'string') d = {text: d};                 // v0.1 の書きかけ（本文だけ）
    if (d) {
      if (!ta.value) ta.value = d.text || '';
      newForm.fill(d.source);
      setNewKind(['quote', 'reading'].includes(d.kind) ? d.kind : 'thought', d.note);
    }
    grow(ta);
  }
  await loadBooks();
  await renderRecent();
}
// 点検読書の最中は、RECENT の代わりにその本のカードを出す
async function renderRecent() {
  const title = newKind === 'reading' ? newSource().title : '';
  const all = await allCards(), cards = title ? cardsOfBook(all, title).slice(0, 8) : all.slice(0, 5), ul = $('recentList');
  ul.replaceChildren(...cards.map(cardItem));
  $('recentHead').textContent = title ? 'この本のカード' : 'RECENT';
  $('bookLinkRow').hidden = !title || !cards.length;
  if (title) { $('bookLink').href = '#book/' + encodeURIComponent(title); $('bookLinkText').textContent = '『' + title + '』のカード ' + cardsOfBook(all, title).length + '枚'; }
  $('recentEmpty').textContent = title ? 'この本のカードはまだない。' : 'まだカードがありません。';
  $('recentEmpty').hidden = cards.length > 0;
}
function cardItem(c) {
  const li = el('li', null, isQuote(c) ? 'quote' : isReading(c) ? 'reading' : ''), a = cardLink(c);
  if (isQuote(c)) a.prepend(el('span', '引用', 'qtag'));
  if (isReading(c)) a.prepend(el('span', c.note, 'rtag'));
  li.append(a);
  const rest = restOf(c); if (rest) li.append(el('p', TeXText.cut(rest, 90), 's'));
  if (hasSource(c) && sourceText(c.source)) li.append(el('span', sourceText(c.source), 'src'));
  const meta = el('small', when(c.created) + (c.links.length ? ' · 関係 ' + c.links.length : ''));
  for (const f of c.folders) meta.append(' ', el('span', f, 'fold'));
  li.append(meta);
  return li;
}
async function addCard() {
  const text = $('cardNew').value.trim();
  if (!text) { status('本文が空です', true); $('cardNew').focus(); return; }
  const kind = newKind === 'reading' && newNote === '引用' ? 'quote' : newKind;
  if (newKind === 'reading' && !newSource().title) { status('点検読書は先に書名を入れてください', true); $('newTitle').focus(); return; }
  const c = newCard(text, kind === 'thought' ? {} : {kind, source: newSource(), ...(kind === 'reading' ? {note: newNote} : {})});
  try { if (!(await store.put('cards', c, {touch: false}))) throw Error('書けない'); }
  catch { status('保存できませんでした。本文は画面に残っています。', true); return; }
  $('cardNew').value = ''; grow($('cardNew'));
  await keepDraft();
  await backup.markChanged();
  status((kind === 'quote' ? '引用を一枚保存しました' : kind === 'reading' ? '点検読書（' + newNote + '）を一枚保存しました' : '一枚保存しました') + ' · ' + new Date().toLocaleTimeString('ja-JP', {hour: '2-digit', minute: '2-digit'}));
  await renderWrite(); await renderAlert();
  $('cardNew').focus({preventScroll: true});
}
for (const b of document.querySelectorAll('[data-screen=write] .kinds button')) b.onclick = () => { setNewKind(b.dataset.kind); queueDraft(); $('cardNew').focus({preventScroll: true}); renderRecent(); };
$('cardAdd').onclick = addCard;
$('cardNew').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addCard(); } });
$('cardNew').oninput = () => { grow($('cardNew')); queueDraft(); };

// ---- READ：点検読書。本ごとにカードをまとめる -------------------------------------
async function renderRead() {
  const all = await allCards(), list = booksFrom(all), ul = $('bookList'); ul.replaceChildren();
  for (const b of list) {
    const cs = cardsOfBook(all, b.title), li = el('li'), a = el('a', '『' + b.title + '』');
    a.href = '#book/' + encodeURIComponent(b.title); li.append(a);
    const n = READ_TYPES.map(t => [t, cs.filter(c => readType(c) === t).length]).filter(x => x[1]);
    li.append(el('small', [b.author, b.publisher].filter(Boolean).join(' · ') + (b.author || b.publisher ? ' — ' : '') + n.map(([t, k]) => t + ' ' + k).join(' · ') + ' · ' + when(b.used)));
    ul.append(li);
  }
  $('bookEmpty').hidden = list.length > 0;
}
$('readNew').onclick = () => { newForm.fill({}); setNewKind('reading', '要約'); queueDraft(); location.hash = '#'; setTimeout(() => $('newTitle').focus(), 50); };
let bookNow = null, bookType = '';
async function renderBook(title) {
  const all = await allCards(), b = findBook(booksFrom(all), title);
  if (!b) return false;
  if (bookNow?.title !== b.title) bookType = '';
  bookNow = b;
  const cs = cardsOfBook(all, b.title);
  $('bookTitle').textContent = '『' + b.title + '』';
  $('bookMeta').textContent = [b.author, b.publisher].filter(Boolean).join(' · ') + (b.author || b.publisher ? ' · ' : '') + cs.length + '枚';
  const types = READ_TYPES.filter(t => cs.some(c => readType(c) === t));
  if (!types.includes(bookType)) bookType = '';
  $('bookTypes').replaceChildren(...types.map(t => { const x = el('button', t + ' ' + cs.filter(c => readType(c) === t).length, 'tag'); x.dataset.t = t; x.setAttribute('aria-pressed', String(t === bookType)); return x; }));
  const box = $('bookGroups'); box.replaceChildren();
  for (const t of types) {
    if (bookType && t !== bookType) continue;
    box.append(el('h2', t));
    const ul = el('ul', null, 'list cards');
    for (const c of cs.filter(c => readType(c) === t).sort((x, y) => x.created.localeCompare(y.created))) {
      const li = el('li', null, isQuote(c) ? 'quote' : 'reading'), a = cardLink(c);
      a.textContent = c.text.trim(); a.style.whiteSpace = 'pre-wrap';
      if (c.source?.locator) a.append(el('span', c.source.locator, 'loc-tag'));
      li.append(a, el('small', when(c.created))); ul.append(li);
    }
    box.append(ul);
  }
  return true;
}
$('bookTypes').addEventListener('click', e => { const x = e.target.closest('.tag'); if (!x) return; bookType = bookType === x.dataset.t ? '' : x.dataset.t; renderBook(bookNow.title); });
$('bookWrite').onclick = () => { if (!bookNow) return; newForm.fill({title: bookNow.title, author: bookNow.author, publisher: bookNow.publisher}); setNewKind('reading'); queueDraft(); location.hash = '#'; };
$('bookMd').onclick = async () => { if (!bookNow) return; const all = await allCards(); backup.download(bookMarkdown(bookNow, cardsOfBook(all, bookNow.title)), safe(bookNow.title) + '-点検読書.md', 'text/markdown;charset=utf-8'); };

// ---- ARCHIVE：一覧・検索・タイムライン -------------------------------------
const UNFILED = '\u0000unfiled', QUOTES = '\u0000quotes', READING = '\u0000reading';
let folderFilter = '', searchTimer = 0;
const inFolder = (c, f) => f === QUOTES ? isQuote(c) : f === READING ? isReading(c) : f === UNFILED ? !c.folders.length : c.folders.some(x => x === f || x.startsWith(f + '/'));
async function renderArchive() {
  const cards = await allCards();
  const folders = [...new Set(cards.flatMap(c => c.folders.flatMap(f => f.split('/').map((_, i, a) => a.slice(0, i + 1).join('/')))))].sort((a, b) => a.localeCompare(b, 'ja'));
  if (folderFilter && folderFilter !== UNFILED && folderFilter !== QUOTES && folderFilter !== READING && !folders.includes(folderFilter)) folderFilter = '';
  const chips = $('folderChips'); chips.replaceChildren();
  const chip = (label, v) => { const b = el('button', label, 'tag'); b.dataset.f = v; b.setAttribute('aria-pressed', String(v === folderFilter)); chips.append(b); };
  if (cards.some(isReading)) chip('点検読書', READING);
  if (cards.some(isQuote)) chip('引用', QUOTES);
  if (cards.length) chip('未分類', UNFILED);
  for (const f of folders) chip(f, f);
  const q = $('q').value;
  const shown = cards.filter(c => (!folderFilter || inFolder(c, folderFilter)) && (!q.trim() || matchCard(c, q)));
  $('archiveInfo').textContent = cards.length ? shown.length + ' / ' + cards.length + '枚（作成の新しい順）' : 'まだカードがありません。';
  const tl = $('timeline'); tl.replaceChildren();
  let cur = '', ul = null;
  for (const c of shown) {
    const k = dayKey(c.created);
    if (k !== cur) { cur = k; tl.append(el('p', k, 'day')); ul = el('ul', null, 'list cards timeline'); tl.append(ul); }
    ul.append(cardItem(c));
  }
}
$('folderChips').addEventListener('click', e => { const b = e.target.closest('.tag'); if (b) { folderFilter = folderFilter === b.dataset.f ? '' : b.dataset.f; renderArchive(); } });
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderArchive, 120); });
$('q').addEventListener('keydown', e => { if (e.key === 'Escape') { $('q').value = ''; renderArchive(); } });

// ---- カード：本文・フォルダ・着想日時・関係・版の履歴 ------------------------
for (const t of LINK_TYPES) { $('linkType').append(new Option(t, t)); $('replyType').append(new Option(t, t, false, t === '反論')); }
const cardEd = editor({
  store: 'cards', prefix: 'card', noun: 'カード', back: '#archive', href: id => '#card/' + id,
  copy: c => ({...c, text: c.text + '\n（競合コピー ' + new Date().toLocaleTimeString('ja-JP', {hour: '2-digit', minute: '2-digit'}) + '）'}),
  load: async c => {
    $('cardText').value = c.text; $('cardFolders').value = c.folders.join(' '); $('cardConceived').value = c.conceived;
    await loadBooks(); cardForm.fill(c.source);
    showCardKind(c.kind, c.note);
    requestAnimationFrame(() => grow($('cardText')));
    await renderCardSide();
  },
  // 第4号議案：書き換える前の本文を版として残す（開いてから最初に本文を変えて保存したとき、一度だけ）
  afterSave: async (ed, snap) => {
    if (ed.revDone || snap.text === ed.opened.text || !ed.opened.text.trim()) return;
    ed.revDone = true;
    try { await store.put('revisions', {id: uid(), cardId: snap.id, created: ed.opened.updated, updated: now(), text: ed.opened.text}, {touch: false}); await renderRevs(); }
    catch { status('版の履歴を残せませんでした', true); }
  },
  other: () => renderCardSide(),
});
async function renderCardSide() {
  const c = cardEd.rec; if (!c) return;
  const cards = await allCards(), byId = mapOf(cards);
  const ul = $('cardLinks'); ul.replaceChildren();
  c.links.forEach((l, i) => {
    const li = el('li'); li.append(ltag(l.type), cardLink(byId.get(l.to)));
    const x = el('button', '解除', 'small-btn'); x.onclick = () => { cardEd.rec.links.splice(i, 1); cardEd.change(true); renderCardSide(); };
    li.append(x); ul.append(li);
  });
  if (!c.links.length) ul.append(el('li', 'まだ関係はない。', 'muted'));
  const sel = $('linkTo'), keep = sel.value; sel.replaceChildren(new Option('（つなぐ先のカード）', ''));
  for (const o of cards) if (o.id !== c.id) sel.append(new Option(cardTitle(o, 30), o.id));
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : '';
  const inc = $('cardIncoming'); inc.replaceChildren();
  for (const o of cards) for (const l of o.links) if (l.to === c.id) { const li = el('li'); li.append(cardLink(o), ltag(l.type), el('span', '→ このカード', 'muted small')); inc.append(li); }
  if (!inc.children.length) inc.append(el('li', 'なし', 'muted'));
  const works = (await store.getAll('works')).filter(w => w.sections.some(s => s.cards.includes(c.id)));
  const wl = $('cardWorks'); wl.replaceChildren();
  for (const w of works) { const li = el('li'), a = el('a', w.title || '無題の篇'); a.href = '#work/' + w.id; const i = w.sections.findIndex(s => s.cards.includes(c.id)); li.append(a, el('span', '§' + (i + 1), 'muted small')); wl.append(li); }
  if (!works.length) wl.append(el('li', 'まだどの篇にも入っていない。', 'muted'));
  $('cardTree').href = '#tree/' + c.id; $('cardField').href = '#field/' + c.id;
  const o = $('cardOrigin');
  if (c.origin) {
    const w = await store.get('works', c.origin.workId);
    o.replaceChildren('発端：', w ? Object.assign(el('a', w.title || '無題の篇'), {href: '#work/' + w.id}) : '（削除された篇）', c.origin.quote ? '「' + c.origin.quote + '」' : '');
    o.hidden = false;
  } else o.hidden = true;
  $('cardMeta').textContent = '作成 ' + when(c.created) + ' · 更新 ' + when(c.updated) + ' · ID ' + c.id.slice(0, 8);
  await aside.show($('cardAside'), c.id);
  await renderRevs();
}
// 別の端末との控え k にあって、いまのカード c にないもの。関係は一つずつ戻せる
function lostParts(k, c, byId, box) {
  const ul = el('ul', null, 'list lost'), add = (t, v) => ul.append(el('li', t + '：' + (v || 'なし'))), src = x => hasSource(x) ? sourceText(x.source) : '';
  const sameLink = (x, l) => x.type === l.type && x.to === l.to, kept = (x, l) => (!l.same || x.same === l.same) && joinAnswers(x.answers, l.answers).length === (x.answers || []).length;
  for (const l of k.links) if (!c.links.some(x => sameLink(x, l) && kept(x, l))) {
    const li = el('li'), b = el('button', 'この関係を戻す', 'small-btn'); li.append(ltag(l.type), byId.has(l.to) ? cardLink(byId.get(l.to)) : '（削除されたカード）');
    if (l.answers || l.same) li.append(el('small', l.answers ? '応答：' + l.answers.map(a => (a.answer || '未応答') + (a.why ? '（' + a.why + '）' : '')).join(' → ') : '「同じ前提」の印つき', 'muted'));
    b.onclick = () => { const r = cardEd.rec; if (r?.id !== c.id) return; const i = r.links.findIndex(x => sameLink(x, l)); if (i >= 0) { const answers = joinAnswers(r.links[i].answers, l.answers); r.links[i] = {...r.links[i], ...l, ...(answers.length ? {answers} : {})}; } else r.links.push({...l}); cardEd.change(true); renderCardSide(); };
    if (byId.has(l.to)) li.append(b); ul.append(li);
  }
  if (k.folders.join() !== c.folders.join()) add('フォルダ', k.folders.join(' '));
  if (k.conceived !== c.conceived) add('着想日時', k.conceived);
  if (k.kind !== c.kind || k.note !== c.note) add('種類', kindLabel(k) || '思索');
  if (src(k) !== src(c)) add('出典', src(k));
  if (ul.children.length) box.append(el('p', 'いまのカードと違うところ', 'muted small'), ul);
}
async function renderRevs() {
  const c = cardEd.rec; if (!c) return;
  const revs = (await store.getAll('revisions')).filter(r => r.cardId === c.id).sort((a, b) => b.created.localeCompare(a.created));
  const box = $('revList'), byId = mapOf(await allCards()); box.replaceChildren();
  for (const r of revs) { const d = el('details', null, 'rev');
    d.append(el('summary', r.card ? when(r.created) + ' の別の端末との控え' : when(r.created) + ' の本文（' + when(r.updated) + ' に書き換え）'), el('pre', r.text));
    if (r.card) lostParts(r.card, c, byId, d);
    box.append(d);
  }
  $('revEmpty').hidden = revs.length > 0;
}
for (const t of NOTE_TYPES) $('cardNote').append(new Option('点検読書・' + t, t));
function showCardKind(k, note) {
  const q = k === 'quote', r = k === 'reading';
  for (const b of document.querySelectorAll('[data-screen=card] .kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === (q || r ? k : 'thought')));
  $('cardSource').hidden = !q && !r; $('cardNote').hidden = !r; if (r) $('cardNote').value = note || '主張';
  $('cardTextLabel').textContent = q ? '引用する一節' : r ? (note || '主張') : '本文';
  document.querySelector('[data-screen=card]').classList.toggle('quote-mode', q);
  document.querySelector('[data-screen=card]').classList.toggle('reading-mode', r);
}
$('cardNote').onchange = () => { if (!cardEd.rec) return; cardEd.rec.note = $('cardNote').value; showCardKind('reading', cardEd.rec.note); cardEd.change(true); };
for (const b of document.querySelectorAll('[data-screen=card] .kinds button')) b.onclick = () => {
  if (!cardEd.rec || (cardEd.rec.kind || 'thought') === b.dataset.kind) return;
  cardEd.rec.kind = b.dataset.kind; cardEd.rec.note = b.dataset.kind === 'reading' ? (cardEd.rec.note || '主張') : '';
  showCardKind(b.dataset.kind, cardEd.rec.note); cardEd.change(true);
};
const cardForm = sourceForm({title: 'cardTitleSrc', author: 'cardAuthor', publisher: 'cardPublisher', locator: 'cardLocator', book: 'cardBook'},
  () => { if (cardEd.rec) { cardEd.rec.source = cardForm.read(); cardEd.change(); } });
$('cardText').oninput = () => { cardEd.rec.text = $('cardText').value; grow($('cardText')); cardEd.change(); };
$('cardFolders').oninput = () => { cardEd.rec.folders = parseFolders($('cardFolders').value); cardEd.change(); };
$('cardConceived').onchange = () => { cardEd.rec.conceived = $('cardConceived').value; cardEd.change(true); };
$('addLink').onclick = () => {
  const to = $('linkTo').value, type = $('linkType').value;
  if (!to) { status('つなぐ先のカードを選んでください', true); return; }
  if (cardEd.rec.links.some(l => l.to === to && l.type === type)) { status('同じ関係がもうあります', true); return; }
  cardEd.rec.links.push({type, to, at: now()}); cardEd.change(true); renderCardSide();
};
$('replyAdd').onclick = async () => {
  const text = $('replyText').value.trim(); if (!text || !cardEd.rec) { status('本文が空です', true); return; }
  const c = newCard(text, {links: [{type: $('replyType').value, to: cardEd.rec.id, at: now()}]});
  try { if (!(await store.put('cards', c, {touch: false}))) throw Error(); } catch { status('保存できませんでした', true); return; }
  $('replyText').value = ''; await backup.markChanged(); status('書き足しました（' + $('replyType').value + '）'); await renderCardSide();
};
$('deleteCard').onclick = async () => {
  const c = cardEd.rec;
  if (!c) return; const notes = await asidesOf(c.id);
  if (!confirm('「' + cardTitle(c) + '」を削除しますか？\n（' + (notes.length ? '近傍の書き込み' + notes.length + '件も消える。' : '') + '篇に入っている場合、その節には「削除されたカード」と表示される）')) return;
  clearTimeout(cardEd.timer); if (cardEd.saving) await cardEd.saving;
  await store.remove('cards', c.id);
  const revs = (await store.getAll('revisions')).filter(r => r.cardId === c.id);
  await store.removeMany('revisions', Object.fromEntries(revs.map(r => [r.id, now()])));
  await store.removeMany('asides', Object.fromEntries((await asidesOf(c.id)).map(a => [a.id, now()])));
  await backup.markChanged();
  cardEd.close(); location.hash = '#archive';
};

// ---- BUILD：篇 --------------------------------------------------------------
async function renderBuild() {
  const works = (await store.getAll('works')).sort((a, b) => b.updated.localeCompare(a.updated));
  const ul = $('workList'); ul.replaceChildren();
  for (const w of works) {
    const li = el('li'), a = el('a', w.title || '無題の篇'); a.href = '#work/' + w.id;
    li.append(a, el('small', w.sections.length + '節' + (w.draft ? ' · 随筆の草稿あり' : '') + ' · 更新 ' + when(w.updated)));
    ul.append(li);
  }
  $('workEmpty').hidden = works.length > 0;
}
$('newWork').onclick = async () => {
  const w = newWork($('newWorkTitle').value.trim());
  try { if (!(await store.put('works', w, {touch: false}))) throw Error(); } catch { status('篇を作れませんでした', true); return; }
  $('newWorkTitle').value = ''; await backup.markChanged();
  location.hash = '#work/' + w.id;
};

let tab = 'frag', byId = new Map(), quote = '';
const workEd = editor({
  store: 'works', prefix: 'work', noun: '篇', back: '#build', href: id => '#work/' + id,
  copy: w => ({...w, title: (w.title || '無題の篇') + '（競合コピー）'}),
  load: async w => { $('workTitle').value = w.title; $('essayText').value = w.draft; quote = ''; await renderWork(); },
  other: () => renderWork(),
});
async function renderWork() {
  const w = workEd.rec; if (!w) return;
  byId = mapOf(await allCards());
  $('tabFrag').setAttribute('aria-pressed', String(tab === 'frag')); $('tabEssay').setAttribute('aria-pressed', String(tab === 'essay'));
  $('fragPane').hidden = tab !== 'frag'; $('essayPane').hidden = tab !== 'essay';
  // 節
  const ol = $('sections'); ol.replaceChildren();
  w.sections.forEach((s, i) => {
    const li = el('li'); li.append(el('span', '§' + (i + 1), 'no'));
    for (const id of s.cards) {
      const c = byId.get(id), a = el('a', c ? c.text.trim() : '（削除されたカード）', 'c' + (c ? '' : ' gone') + (isQuote(c) ? ' quote' : ''));
      if (c) a.href = '#card/' + id;
      if (isReading(c)) a.prepend(el('span', c.note, 'rtag'));
      if (hasSource(c) && sourceText(c.source)) a.append(el('span', sourceText(c.source), 'src'));
      li.append(a);
    }
    const ops = el('div', null, 'ops');
    const op = (label, fn, dis = false) => { const b = el('button', label); b.disabled = dis; b.onclick = () => { fn(); workEd.change(true); renderWork(); }; ops.append(b); };
    op('↑', () => w.sections.splice(i - 1, 0, ...w.sections.splice(i, 1)), i === 0);
    op('↓', () => w.sections.splice(i + 1, 0, ...w.sections.splice(i, 1)), i === w.sections.length - 1);
    op('次の節と結合', () => { s.cards.push(...w.sections[i + 1].cards); w.sections.splice(i + 1, 1); }, i === w.sections.length - 1);
    op('最後の一枚を分ける', () => w.sections.splice(i + 1, 0, {id: uid(), cards: [s.cards.pop()]}), s.cards.length < 2);
    op('外す', () => w.sections.splice(i, 1));
    li.append(ops); ol.append(li);
  });
  $('secEmpty').hidden = w.sections.length > 0;
  const used = new Set(w.sections.flatMap(s => s.cards));
  const sel = $('addCardSel'); sel.replaceChildren(new Option('（カードを選ぶ）', ''));
  for (const c of byId.values()) sel.append(new Option((used.has(c.id) ? '［収録済み］' : '') + cardTitle(c, 30), c.id));
  const pos = $('insertPos'); pos.replaceChildren(new Option('先頭に', '0'));
  w.sections.forEach((_, i) => pos.append(new Option('§' + (i + 1) + ' の後に', String(i + 1))));
  pos.value = String(w.sections.length);
  const pv = $('fragPreview'); pv.replaceChildren();
  w.sections.forEach((s, i) => pv.append(el('span', '§' + (i + 1), 'no'), sectionText(s, byId)));
  if (!w.sections.length) pv.append(el('span', '（節がない）', 'muted'));
  // 随筆
  const has = !!w.draftAt;
  $('essayBody').hidden = !has;
  $('essaySeed').textContent = has ? '断章から展開し直す' : '随筆に展開';
  $('essayInfo').textContent = has ? '展開 ' + when(w.draftAt) + '。草稿の修正は元のカードや断章版に反映しない。' : '節を段落としてつないだ草稿を作る。以後は独立して推敲する。';
  if (has) requestAnimationFrame(() => grow($('essayText')));
  const df = $('draftFrom'); df.replaceChildren();
  for (const id of w.draftFrom) { const li = el('li'); li.append(cardLink(byId.get(id))); df.append(li); }
  $('askQuote').textContent = quote ? '発端：「' + quote + '」' : '草稿の一節を選んでおくと、発端として残る。';
}
$('tabFrag').onclick = () => { tab = 'frag'; renderWork(); };
$('tabEssay').onclick = () => { tab = 'essay'; renderWork(); };
$('workTitle').oninput = () => { workEd.rec.title = $('workTitle').value; workEd.change(); };
$('addCardBtn').onclick = () => {
  const id = $('addCardSel').value; if (!id) { status('カードを選んでください', true); return; }
  workEd.rec.sections.push({id: uid(), cards: [id]}); workEd.change(true); renderWork();
};
$('insertBtn').onclick = async () => {
  const text = $('insertText').value.trim(); if (!text) { status('本文が空です', true); return; }
  const c = newCard(text);
  try { if (!(await store.put('cards', c, {touch: false}))) throw Error(); } catch { status('保存できませんでした', true); return; }
  $('insertText').value = '';
  workEd.rec.sections.splice(+$('insertPos').value, 0, {id: uid(), cards: [c.id]});
  workEd.change(true); await renderWork();
};
$('essaySeed').onclick = () => {
  const w = workEd.rec;
  if (!w.sections.length) { status('先に断章集に節を加えてください', true); return; }
  if (w.draft.trim() && !confirm('今の草稿を、断章から展開した文章で置き換えますか？\n（今の草稿は消える。残したいときは先に EXPORT から随筆版を書き出す）')) return;
  w.draft = essaySeed(w, byId); w.draftAt = now(); w.draftFrom = [...new Set(w.sections.flatMap(s => s.cards))];
  $('essayText').value = w.draft; workEd.change(true); renderWork();
};
$('essayText').oninput = () => { workEd.rec.draft = $('essayText').value; grow($('essayText')); workEd.change(); };
const takeQuote = () => { const t = $('essayText'), s = t.value.slice(t.selectionStart, t.selectionEnd).trim(); if (s) { quote = [...s].slice(0, 200).join(''); $('askQuote').textContent = '発端：「' + quote + '」'; } };
for (const ev of ['select', 'mouseup', 'keyup', 'touchend']) $('essayText').addEventListener(ev, takeQuote);
$('askAdd').onclick = async () => {
  const text = $('askText').value.trim(); if (!text) { status('問いが空です', true); return; }
  const c = newCard(text, {origin: {workId: workEd.rec.id, quote}});
  try { if (!(await store.put('cards', c, {touch: false}))) throw Error(); } catch { status('保存できませんでした', true); return; }
  $('askText').value = ''; quote = ''; await backup.markChanged(); status('問いをカードにしました'); await renderWork();
};
$('deleteWork').onclick = async () => {
  const w = workEd.rec;
  if (!w || !confirm('「' + (w.title || '無題の篇') + '」を削除しますか？\n（カードは残る）')) return;
  clearTimeout(workEd.timer); if (workEd.saving) await workEd.saving;
  await store.remove('works', w.id); await backup.markChanged();
  workEd.close(); location.hash = '#build';
};

// ---- DISCOVER：提案を頼む（ask.js）と、端末内の集計 ---------------------------
// リンクは押したその場で開かせる（待ってから開くと、iPad が止めることがある）。だから画面を開いたときに先に届けておく
let asking = {};
async function renderAsk() {
  const s = await sync.info(), a = $('askGo'), repo = s.on ? s.repo : '';
  asking = askState(s, (await store.getAll('cards')).length);
  a.hidden = !!asking.setup; $('askSetup').hidden = !asking.setup;
  a.href = repo ? askUrl(repo, $('askQ').value) : '#discover';
  a.setAttribute('aria-disabled', String(!asking.go));
  $('askInfo').textContent = asking.msg; $('askInfo').className = asking.bad ? 'bad' : 'muted small';
}
async function askReady() { await flushAll(); if (sync.config()?.auto) sync.run(); await renderAsk(); }
$('askQ').oninput = () => { grow($('askQ')); const c = sync.config(); if (c) $('askGo').href = askUrl(c.repo, $('askQ').value); };
$('askGo').onclick = async e => { if (asking.go) return; e.preventDefault(); if (asking.send) { await sync.run(); await renderAsk(); if (asking.go) $('askInfo').textContent = 'カードが届いた。もう一度押すと Claude が開く。'; } };
// 返事の取り込み。結果も失敗も、押したボタンのすぐ下に出す（上端まで戻らなくてよいように）
async function takeReply(text) {
  const box = $('askTaken'), r = parseProposals(text, await store.getAll('cards')), have = new Set((await store.getAll('proposals')).map(p => p.id)), fresh = r.items.filter(p => !have.has(p.id));
  const n = fresh.length ? await keepProposals(fresh) : 0, was = r.items.length - fresh.length, go = r.items[0] && el('a', 'FIELD で見る'); if (go) go.href = '#field/' + r.items[0].from[0];
  const ul = el('ul', null, 'askplan'); for (const p of fresh) ul.append(el('li', p.text)); $('askBack').value = '';
  box.replaceChildren(el('p', (n ? '提案を' + n + '件取り込んだ。' : '新しい提案はない。') + (was ? was + '件は取り込み済み。' : '')), ...(n ? [ul] : []), ...r.bad.map(b => el('p', b, 'warn')), ...(go ? [go] : []));
}
const takeFail = m => $('askTaken').replaceChildren(el('p', m, 'warn'));
$('askPaste').onclick = async () => {
  let t; try { t = await navigator.clipboard.readText(); } catch { $('askHand').open = true; takeFail('写した文を読めなかった。下の欄に貼って「取り込む」を押す。'); $('askBack').focus({preventScroll: true}); return; }
  try { await takeReply(t); } catch (e) { takeFail(e.message); }
};
$('askTake').onclick = async () => { try { await takeReply($('askBack').value); } catch (e) { takeFail(e.message); } };
async function renderDiscover() {
  const cards = await store.getAll('cards'), works = await store.getAll('works');
  const used = new Set(works.flatMap(w => w.sections.flatMap(s => s.cards)));
  const targets = new Set(cards.flatMap(c => c.links.filter(l => l.type === '反論' || l.type === '矛盾').map(l => l.to)));
  const rows = [
    ['未分類のカード', cards.filter(c => !c.folders.length).length, '#archive/unfiled'],
    ['関係が未確定のつながり', cards.reduce((n, c) => n + c.links.filter(l => l.type === '関係未確定').length, 0), ''],
    ['反論・矛盾が向けられたカード', targets.size, ''],
    ['どの篇にも入っていないカード', cards.filter(c => !used.has(c.id)).length, ''],
    ['推敲から生まれた問い', cards.filter(c => c.origin).length, ''],
    ['点検読書カード', cards.filter(isReading).length, '#read'],
    ['引用カード', cards.filter(isQuote).length, '#archive/quotes'],
    ['出典が未記入の引用', cards.filter(c => isQuote(c) && !sourceText(c.source)).length, '#archive/quotes'],
  ];
  const ul = $('discoverList'); ul.replaceChildren();
  for (const [label, n, href] of rows) { const li = el('li'); const a = el(href ? 'a' : 'span', label); if (href) a.href = href; li.append(a, el('small', n + '件')); ul.append(li); }
}

// ---- TREE：系統樹 ----------------------------------------------------------
// 「違う」とした候補は端末の設定として覚える（カードには書かないので、JSONバックアップには入らない）
// ---- 世界線（lines.js・linesview.js）----
let lview = null;
async function renderLines() {
  lview ??= linesView({box: $('linesBox'), chips: $('linesChips'), list: $('linesList'), sel: $('linesSel')}, {el, title: cardTitle, day: t => new Date(t).toLocaleDateString('ja-JP'), link: (c, t) => { const a = el('a', t || cardTitle(c, 40)); a.href = '#card/' + c.id; return a; }});
  const m = buildLines(await store.getAll('cards'), {rejected: await store.getMeta(TREE_NO) || []});
  $('linesInfo').textContent = m.strands.length ? '思索 ' + m.strands.length + '本 · 収束点 ' + m.points.length + (m.loose.length ? ' · 線に乗っていないカード ' + m.loose.length + '枚' : '') : 'まだ線がない。カードの画面でフォルダを付けると、フォルダごとに一本の線になる。';
  lview.show(m);
}
const TREE_NO = 'treeRejected', TREE_LEVEL = 'treeLevel', DEEP = 7;  // DEEP より深い枝は字下げを止め、狭い画面からはみ出させない
let treeNow = null, treeFocus = '';
async function renderTree(focus = treeFocus) {
  treeFocus = focus;
  const cards = await store.getAll('cards'), by = mapOf(cards), rejected = await store.getMeta(TREE_NO) || [];
  const level = await store.getMeta(TREE_LEVEL); if (level) $('treeLevel').value = level;
  const t = treeNow = buildTree(cards, {level: $('treeLevel').value, rejected});
  const roots = focus && by.has(focus) ? t.roots.filter(r => walk(r).some(x => x.node.card.id === focus)) : t.roots;
  $('treeInfo').textContent = !cards.length ? 'まだカードがありません。' : focus && !roots.length ? 'このカードは、まだどのカードともつながっていない。'
    : '樹 ' + t.roots.length + ' · 確定の枝 ' + t.confirmed + ' · 候補の枝 ' + t.guessed;
  $('treeFocus').hidden = !focus; $('treeMd').disabled = !cards.length;
  $('treeReset').hidden = !rejected.length; $('treeReset').textContent = '外した候補を戻す（' + rejected.length + '）';
  $('treeBox').replaceChildren(...roots.map(r => {
    const box = el('div', null, 'tree'), ul = el('ul'), at = [ul]; box.append(ul);
    for (const {node, depth} of walk(r)) {
      const li = el('li', null, node.edge?.guess ? 'guess' : ''), kids = el('ul', null, depth >= DEEP ? 'flat' : '');
      li.append(treeNode(node, by, focus)); if (node.children.length) li.append(kids);
      at[depth].append(li); at[depth + 1] = kids;
    }
    return box;
  }));
  $('treeAlone').hidden = !!focus || !t.alone.length;
  $('treeAloneHead').textContent = 'つながりのないカード ' + t.alone.length + '枚';
  $('treeAloneList').replaceChildren(...[...t.alone].reverse().map(cardItem));
}
function treeNode(n, by, focus) {
  const d = el('div', null, 'node' + (n.card.id === focus ? ' here' : '')), c = n.card, e = n.edge;
  if (e) d.append(e.guess ? el('span', '候補', 'lt') : ltag(e.type));
  if (kindLabel(c)) d.append(el('span', kindLabel(c), isQuote(c) ? 'qtag' : 'rtag'));
  d.append(cardLink(c), el('small', when(c.created) + (n.size > 1 ? ' · ' + n.size + '枚' : '') + (e?.guess ? ' · 共通の語：' + e.words.join('・') : '')));
  for (const x of n.cross) { const s = el('small', 'ほかの関係：' + x.type + ' → '); s.append(cardLink(by.get(x.to))); d.append(s); }
  if (e?.guess) {
    const ops = el('div', null, 'ops'), sel = el('select'), yes = el('button', '採用'), no = el('button', '違う');
    sel.setAttribute('aria-label', '親のカードとの関係'); for (const t of LINK_TYPES) sel.append(new Option(t, t, false, t === '派生'));
    yes.onclick = () => adopt(c.id, e.parent, sel.value);
    no.onclick = async () => { await store.setMeta(TREE_NO, [...new Set([...(await store.getMeta(TREE_NO) || []), pairKey(c.id, e.parent)])]); status('この候補を外しました'); await renderTree(); };
    ops.append(sel, yes, no); d.append(ops);
  }
  return d;
}
async function adopt(id, to, type) {
  // 表示してから別のタブで変わっていてもよいよう、最新のカードを読み、その版を照合して関係だけを足す
  const c = await store.get('cards', id), target = await store.get('cards', to);
  let r = null;
  if (c && target) {
    try { r = await store.putIfUnchanged('cards', {...c, links: [...c.links, {type, to, at: now()}]}, c.updated); } catch { r = null; }
  }
  if (!r?.ok) { status('関係を保存できませんでした。もう一度試してください。', true); await renderTree(); return; }
  await backup.markChanged();
  status('「' + type + '」として関係を保存しました'); await renderTree(); await renderAlert();
}
$('treeLevel').onchange = async () => { await store.setMeta(TREE_LEVEL, $('treeLevel').value); await renderTree(); };
$('treeReset').onclick = async () => { await store.setMeta(TREE_NO, []); status('外した候補を戻しました'); await renderTree(); };
$('treeMd').onclick = () => { if (treeNow) backup.download(treeMarkdown(treeNow), 'aws-tree-' + backup.stamp() + '.md', 'text/markdown;charset=utf-8'); };

// ---- FLOW：条件分岐の見通し ---------------------------------------------------
async function renderFlows() {
  const list = (await store.getAll('flows')).sort((a, b) => b.updated.localeCompare(a.updated));
  $('flowList').replaceChildren(...list.map(f => {
    const li = el('li'), a = el('a', f.title || '無題のフロー'); a.href = '#flow/' + f.id;
    li.append(a, el('small', flat(f.nodes).filter(x => !x.n.to).length + '手 · 更新 ' + when(f.updated))); return li;
  }));
  $('flowEmpty').hidden = list.length > 0;
}
async function createFlow(title, nodes = []) {
  const f = newFlow(title, nodes);
  try { if (!(await store.put('flows', f, {touch: false}))) throw Error(); } catch { status('フローを作れませんでした', true); return false; }
  await backup.markChanged(); location.hash = '#flow/' + f.id; return true;
}
$('newFlow').onclick = async () => { if (await createFlow($('newFlowTitle').value.trim())) $('newFlowTitle').value = ''; };
$('cardFlow').onclick = () => { const c = cardEd.rec; if (c) createFlow(cardTitle(c, 40), [newNode(uid(), {card: c.id, t: cardTitle(c, 200)})]); };

// flUndo は編集前の nodes（JSON）。flFresh は「+」で置いたばかりの一手で、空のまま閉じたら消す
let flCards = new Map(), flUndo = [], flRedo = [], flId = null, flFresh = false, flArm = false, flTB = null;
const flowEd = editor({
  store: 'flows', prefix: 'flow', noun: 'フロー', back: '#flows', href: id => '#flow/' + id,
  copy: f => ({...f, title: (f.title || '無題のフロー') + '（競合コピー）'}),
  load: async f => { closeFlowSheet(); flUndo = []; flRedo = []; $('flowTitle').value = f.title; flCards = mapOf(await allCards()); renderFlow(); },
  other: async () => { flCards = mapOf(await allCards()); renderFlow(); },
});
const flSnap = () => { flUndo.push(JSON.stringify(flowEd.rec.nodes)); if (flUndo.length > 60) flUndo.shift(); flRedo = []; };
const flSave = (immediate = true) => { flowEd.change(immediate); renderFlow(); };
function flowMove(from, to) {
  if (!flowEd.rec || !from.length) return;
  to.push(JSON.stringify(flowEd.rec.nodes)); flowEd.rec.nodes = JSON.parse(from.pop()); flSave();
}
$('flUndo').onclick = () => flowMove(flUndo, flRedo);
$('flRedo').onclick = () => flowMove(flRedo, flUndo);
const flowHome = () => { const b = $('flBox'); b.scrollTop = 0; b.scrollLeft = flTB ? (b.scrollWidth - b.clientWidth) / 2 : 0; };
const svg = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };

function renderFlow() {
  const f = flowEd.rec, box = $('fc'); if (!f) return;
  $('flUndo').disabled = !flUndo.length; $('flRedo').disabled = !flRedo.length;
  const all = flat(f.nodes); $('flRoot').hidden = $('flMd').hidden = !all.length;
  if (!all.length) {
    const d = el('div', null, 'flempty'), b = el('button', '+ 最初の一手', 'primary'); b.id = 'flFirst'; b.onclick = () => flAdd();
    d.append(el('p', 'まだ何もない。最初の一手を置いて、そこから枝分かれさせる。', 'muted small'), b);
    box.style.width = box.style.height = ''; box.replaceChildren(d); return;
  }
  const tb = flTB = innerWidth < 761, W = tb ? 150 : 184, by = new Map(all.map(x => [x.n.id, x])), ui = new Map();
  const s = svg('svg', {'aria-hidden': 'true'}), defs = svg('defs', {}); s.append(defs);
  for (const [id, cls, w] of [['flA', '', 7], ['flG', 'go', 4.5]]) { const m = svg('marker', {id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: w, markerHeight: w, orient: 'auto'}); m.append(svg('path', {class: cls, d: 'M0 0L8 4L0 8z'})); defs.append(m); }
  box.replaceChildren(s);
  for (const x of all) {
    const n = x.n, go = n.g ? ' go' : '', u = {}; ui.set(n.id, u);
    if (x.p && (n.c || x.p.k.length > 1)) {
      u.l = el('button', n.c || null, 'fl' + go); if (!n.c) u.l.append(el('span', '条件?', 'em'));
      u.l.style.maxWidth = (tb ? W - 8 : 118) + 'px'; u.l.onclick = () => openFlowSheet(n.id, 'flC'); box.append(u.l);
    }
    if (n.to) {
      const t = by.get(n.to), up = pathTo(f.nodes, n.id).some(q => q.id === n.to);
      u.f = el('button', (up ? '↩ 戻る ' : '↪ 合流 ') + (t?.no ?? '?') + ' ' + TeXText.cut(t ? nodeText(t.n, flCards) : '', 24), 'fn jump' + go);
    } else {
      const text = nodeText(n, flCards);
      u.f = el('button', text || null, 'fn' + (n.card && flCards.has(n.card) ? ' card' : '') + go); if (!text) u.f.append(el('span', '一手を入力', 'em'));
      u.f.append(el('small', x.no + (n.card ? flCards.has(n.card) ? ' · カード' : ' · 元のカードは削除済み' : '') + (n.g ? ' · ✓ 進んだ' : '')));
      u.p = el('button', '+', 'fp'); u.p.setAttribute('aria-label', (text || '一手') + ' の次を追加'); u.p.onclick = () => flAdd(n.id); box.append(u.p);
    }
    u.f.dataset.fn = n.id; u.f.style.width = W + 'px'; u.f.onclick = () => openFlowSheet(n.id); box.append(u.f);
  }
  TeXText.show(box, renderFlow);   // 数式を先に描き、一手の幅に収まるよう縮めてから測る
  for (const m of box.querySelectorAll('.fn .tex math')) { const t = m.closest('.tex'), max = W - 32, w = Math.max(m.getBoundingClientRect().width, t.scrollWidth > t.clientWidth ? t.scrollWidth : 0); if (w > max && (t.scrollWidth > t.clientWidth || !t.classList.contains('block'))) { m.closest('.tex').classList.remove('wide'); m.style.fontSize = parseFloat(getComputedStyle(m).fontSize) * Math.max(.55, max / w) + 'px'; } }
  const size = new Map([...ui].map(([id, u]) => [id, {h: u.f.offsetHeight || 54, lw: u.l?.offsetWidth || 0, lh: u.l?.offsetHeight || 0}]));   // 大きさを測ってから並べる
  const r = layout(f.nodes, size, W, tb), at = (e, x, y) => { if (e) { e.style.left = x + 'px'; e.style.top = y + 'px'; } };
  for (const [id, u] of ui) { const q = r.at.get(id); at(u.f, q.x, q.y); at(u.p, q.px, q.py); at(u.l, q.lx, q.ly); }
  for (const p of r.paths) s.append(svg('path', {class: p.go ? 'go' : '', d: p.d, 'marker-end': 'url(#' + (p.go ? 'flG' : 'flA') + ')'}));
  box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
}
addEventListener('resize', () => { if (flowEd.rec && $('fc').offsetParent && flTB !== innerWidth < 761) { renderFlow(); flowHome(); } });

function openFlowSheet(id, focus, fresh = false) {
  const x = locate(flowEd.rec.nodes, id); if (!x) return;
  const n = x.n; if (!fresh) flSnap();
  flId = id; flFresh = fresh; flArm = false;
  $('flLoc').textContent = n.to ? '戻る・合流の矢印' : 'FLOW · ' + x.no + (x.p ? ' ← ' + (nodeText(x.p, flCards) || '一手') : ' 起点');
  $('flCw').hidden = !x.p; $('flNw').hidden = $('flWork').hidden = !!n.to; $('flJw').hidden = !n.to;
  $('flC').value = n.c; flSheetState();
  if (n.to) { $('flJ').replaceChildren(...flat(flowEd.rec.nodes).filter(y => !y.n.to).map(y => new Option(y.no + '. ' + (nodeText(y.n, flCards) || '（未記入）'), y.n.id))); $('flJ').value = n.to; }
  $('flSheet').hidden = false;
  // 指で使う画面では、候補があるときに入力欄へ移らない（キーボードが候補を隠すため）
  const first = fresh && !n.to && matchMedia('(pointer:coarse)').matches && $('flRel').querySelector('button');
  (first || $(focus && x.p ? focus : n.to ? 'flJ' : n.card ? 'flCard' : 'flT')).focus({preventScroll: true});
}
function flSheetState() {      // 編集中の一手に合わせて、カード・枝の順・候補の表示を直す
  const x = locate(flowEd.rec.nodes, flId), n = x.n, i = x.l.indexOf(n), c = !n.to && flCards.get(n.card);
  $('flChips').replaceChildren(...chipsFor(flowEd.rec.nodes, flId).map(t => { const b = el('button', t, 'tag'); b.setAttribute('aria-pressed', String(n.c === t)); b.onclick = () => { n.c = $('flC').value = t; flSheetState(); flSave(); }; return b; }));
  $('flGo').setAttribute('aria-pressed', String(n.g));
  $('flSheet').querySelector('[data-fl=up]').disabled = i === 0; $('flSheet').querySelector('[data-fl=down]').disabled = i === x.l.length - 1;
  $('flSheet').querySelector('[data-fl=del]').textContent = '削除';
  if (n.to) return;
  flRelated();
  $('flT').value = n.t; $('flT').hidden = $('flMake').hidden = !!c; $('flCardRow').hidden = !c;
  if (c) { $('flCardLink').textContent = cardTitle(c, 60); $('flCardLink').href = '#card/' + c.id; }
  $('flCard').replaceChildren(new Option('書いたカードから選ぶ', ''), ...[...flCards.values()].map(k => new Option(cardTitle(k, 30), k.id))); $('flCard').value = c ? c.id : '';
}
// 次の一手の候補。空の一手なら手前のカードと関係のあるカードをここに入れ、カードの一手ならその先に足す
function flRelated() {
  const x = locate(flowEd.rec.nodes, flId), n = x.n, here = !n.to && !n.card && !n.t.trim(), from = here ? x.p : n;
  const list = from && flCards.has(from.card) ? relatedCards(from.card, flCards, flowEd.rec.nodes) : [];
  $('flRelW').hidden = !list.length;
  if (here) $('flLoc').after($('flRelW')); else $('flSheet').querySelector('[data-fl=next]').parentElement.before($('flRelW'));   // 新しい一手では先に見えるよう上に、ほかは「+ 次の一手」の手前に
  $('flRelL').textContent = here ? '候補：手前のカードと関係のあるカード' : 'この先に足す：関係のあるカード';
  $('flRel').replaceChildren(...list.map(({card: c, why}) => {
    const b = el('button'); b.append(el('span', cardTitle(c, 60)), el('small', why.join('・')));
    b.onclick = () => {
      const m = flNodeNow(), put = {card: c.id, t: cardTitle(c, 200)};
      if (here) Object.assign(m, put); else { m.k.push(newNode(uid(), put)); status('次の一手に足しました'); }
      flSave(); flSheetState(); $('flSheet').querySelector('[data-fl=ok]').focus({preventScroll: true});
    };
    return b;
  }));
}
const flNodeNow = () => locate(flowEd.rec.nodes, flId)?.n;
function closeFlowSheet() {
  if (flId === null) return;
  const x = flowEd.rec && locate(flowEd.rec.nodes, flId), id = flId; flId = null; $('flSheet').hidden = true;
  if (!x) return;
  const n = x.n, empty = flFresh && !n.to && !n.t.trim() && !n.card && !n.c && !n.k.length;
  if (empty) { x.l.splice(x.l.indexOf(n), 1); flUndo.pop(); flowEd.change(true); }
  else if (flUndo.at(-1) === JSON.stringify(flowEd.rec.nodes)) flUndo.pop();
  renderFlow();
  const f = $('fc').querySelector('[data-fn="' + CSS.escape(id) + '"]'); f?.scrollIntoView({block: 'nearest', inline: 'nearest'}); f?.focus({preventScroll: true});
}
function flAdd(parent) {
  flSnap();
  const nodes = flowEd.rec.nodes, l = parent ? locate(nodes, parent).n.k : nodes, n = newNode(uid());
  l.push(n); flSave(); openFlowSheet(n.id, parent && l.length > 1 ? 'flC' : 'flT', true);
}
$('flRoot').onclick = () => flAdd();
$('flowTitle').oninput = () => { flowEd.rec.title = $('flowTitle').value; flowEd.change(); };
$('flC').oninput = () => { flNodeNow().c = $('flC').value.trim(); flSave(false); };
$('flT').oninput = () => { flNodeNow().t = $('flT').value; flSave(false); for (const b of $('flRel').children) b.disabled = $('flRelW').nextElementSibling === $('flCw') && !!$('flT').value.trim(); };   // 書いた文を候補で消さない。欄が動かないよう、隠さず押せなくする
$('flJ').onchange = () => { flNodeNow().to = $('flJ').value; flSave(); };
$('flCard').onchange = () => { const n = flNodeNow(), c = flCards.get($('flCard').value); n.card = c ? c.id : ''; if (c) n.t = cardTitle(c, 200); flSave(); flSheetState(); };
$('flCardOff').onclick = () => { flNodeNow().card = ''; flSave(); flSheetState(); };
// 覚え書きの一手を一枚のカードにする。手前の一手がカードなら「派生」でつなぎ、TREE にも出るようにする
async function flToCard(n) {
  const path = pathTo(flowEd.rec.nodes, n.id), prev = path.slice(0, -1).reverse().find(q => flCards.has(q.card));
  const c = newCard(n.t.trim(), {links: prev ? [{type: '派生', to: prev.card, at: now()}] : []});
  if (!(await store.put('cards', c, {touch: false}))) throw Error('書けない');
  flCards.set(c.id, c); n.card = c.id;
}
$('flMake').onclick = async () => {
  const n = flNodeNow(); if (!n.t.trim()) { status('一手が空です', true); $('flT').focus(); return; }
  $('flMake').disabled = true;
  try { await flToCard(n); } catch { status('カードを保存できませんでした', true); return; } finally { $('flMake').disabled = false; }
  await backup.markChanged(); flSave(); if (flId !== null) flSheetState(); status('一手をカードにしました');
};
// 起点からこの一手までの道を、一手＝一節の篇にする。覚え書きの一手はカードにしてから並べる
async function flToWork(id) {
  const path = pathTo(flowEd.rec.nodes, id).filter(n => flCards.has(n.card) || n.t.trim());
  if (!path.length) { status('一手が空です', true); return; }
  const w = newWork(flowEd.rec.title);
  try {
    for (const n of path) if (!flCards.has(n.card)) await flToCard(n);
    w.sections = path.map(n => ({id: uid(), cards: [n.card]}));
    if (!(await store.put('works', w, {touch: false}))) throw Error('書けない');
  } catch { flSave(); status('篇を作れませんでした', true); return; }
  setWalked(flowEd.rec.nodes, id, true); flSave(); await backup.markChanged();
  location.hash = '#work/' + w.id;
}
$('flSheet').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); closeFlowSheet(); }
  if (e.key === 'Enter' && !e.isComposing) {
    if (e.target.id === 'flC') { e.preventDefault(); if ($('flNw').hidden || $('flT').hidden) closeFlowSheet(); else $('flT').focus(); }
    else if (e.target.id === 'flT' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); closeFlowSheet(); }
  }
});
$('flSheet').addEventListener('click', async e => {
  if (e.target === $('flSheet')) { closeFlowSheet(); return; }
  const b = e.target.closest('[data-fl]'); if (!b) return;
  const nodes = flowEd.rec.nodes, x = locate(nodes, flId), n = x.n, i = x.l.indexOf(n), a = b.dataset.fl;
  // ここから先で枝を足す操作は、いまの一手を残したまま閉じてから行う
  const leave = () => { flFresh = false; closeFlowSheet(); };
  if (a === 'ok') closeFlowSheet();
  if (a === 'go') { setWalked(nodes, n.id, !n.g); flSave(); flSheetState(); }
  if (a === 'next') { leave(); flAdd(n.id); }
  if (a === 'fork') { leave(); flSnap(); n.k.push(...(n.k.length ? [newNode(uid())] : [newNode(uid()), newNode(uid())])); flSave(); status('矢印の「条件?」と一手をタップして入力'); }
  if (a === 'jump') { leave(); flSnap(); const j = {id: uid(), to: (x.p || n).id, c: '', g: false}; n.k.push(j); flSave(); openFlowSheet(j.id, '', true); }
  if (a === 'ins') { leave(); flSnap(); const m = newNode(uid(), {c: n.c, k: [n]}); n.c = ''; x.l.splice(i, 1, m); flSave(); openFlowSheet(m.id, 'flT', true); }
  if (a === 'up' || a === 'down') { const j = i + (a === 'up' ? -1 : 1); [x.l[i], x.l[j]] = [x.l[j], x.l[i]]; flSave(); flSheetState(); }
  if (a === 'del') {
    if (!n.to && n.k.length > 1 && !flArm) { flArm = true; b.textContent = 'この先の枝ごと削除？ もう一度'; return; }
    flId = null; $('flSheet').hidden = true; removeNode(nodes, n.id); flSave(); status('削除しました · UNDO で戻せます');
  }
  if (a === 'work') { const id = n.id; leave(); await flToWork(id); }
});
addEventListener('keydown', e => {   // 文字を打っている欄では、ブラウザの取り消しに任せる
  if (!location.hash.startsWith('#flow/') || flId !== null || !(e.metaKey || e.ctrlKey) || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) flowMove(flRedo, flUndo); else flowMove(flUndo, flRedo); }
});
$('flMd').onclick = () => backup.download(flowMarkdown(flowEd.rec, flCards), safe(flowEd.rec.title || '無題のフロー') + '-フロー.md', 'text/markdown;charset=utf-8');
$('deleteFlow').onclick = async () => {
  const f = flowEd.rec;
  if (!f || !confirm('「' + (f.title || '無題のフロー') + '」を削除しますか？\n（カードは残る）')) return;
  clearTimeout(flowEd.timer); if (flowEd.saving) await flowEd.saving;
  await store.remove('flows', f.id); await backup.markChanged();
  flowEd.close(); location.hash = '#flows';
};

// ---- FIELD：カードの場 --------------------------------------------------------
let field = null, fieldKey = '', askKey = '', fieldAt = '', fview = null;
$('fieldLevel').append(...[...$('treeLevel').options].map(o => new Option(o.text, o.value)));
async function renderField(focus, space) {
  for (const a of document.querySelectorAll('[data-screen=field] .viewseg a')) a.getAttribute('href') === (space ? '#space' : '#field') ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
  $('fieldNote').hidden = space; $('spaceNote').hidden = !space;
  const cards = await store.getAll('cards'), rejected = await store.getMeta(TREE_NO) || [], level = await store.getMeta(TREE_LEVEL) || 'normal';
  $('fieldLevel').value = level;
  const asks = (await store.getAll('proposals')).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id)), off = asks.filter(p => p.verdict === '棄却').length;
  const asides = await store.getAll('asides');
  const shown = asks.filter(p => p.verdict !== '棄却' || $('agsAll').checked), ask = JSON.stringify(shown.map(p => [p.id, p.updated]));
  $('agsAllRow').hidden = !off; $('agsAllText').textContent = '棄却した提案も出す（' + off + '）';
  const key = fieldKeyOf(level, rejected, cards);
  if (key === fieldKey) {                                                 // 変わっていなければ、見ていた向きのまま
    setAsides(field, asides);
    if (space) buildSpace(field, {rejected});
    if (ask !== askKey) { askKey = ask; const id = fieldAt; addProposals(field, shown); fieldList(); const i = field.nodes.findIndex(n => n.card.id === id); setAsides(field, asides); fview.recast(i < 0 ? null : i); }
    fview.space(space);
    const at = field.nodes.findIndex(n => n.card.id === focus); if (at >= 0) fview.select(at); else if (fieldAt && !field.nodes.find(n => n.card.id === fieldAt)?.ask) await aside.show($('fieldAside'), fieldAt); return;
  }
  if (!focus && fieldAt && aside.typing() && $('fieldAside').contains($('aside'))) focus = fieldAt;   // 近傍を書いている途中で作り直すときは、選んだ札を保つ
  fieldKey = key; field = buildField(cards, {level, rejected}); if (space) buildSpace(field, {rejected});
  askKey = ask; addProposals(field, shown); setAsides(field, asides); weigh(cards); fieldList();
  fview ??= fieldView($('fieldCanvas'), {reduced: () => reduced.matches, onSelect: fieldPanel, onAside: id => aside.light(id)});
  const at = field.nodes.findIndex(n => n.card.id === focus); fview.set(field, at < 0 ? null : at, space);
}
const fieldKeyOf = (level, rejected, cards) => JSON.stringify([level, rejected, cards.map(c => [c.id, c.updated]).sort()]);
// 強さ（strength.js）を札に持たせる。配置とつながりは変えない
function weigh(cards) { const s = strengths(cards), by = mapOf(cards); for (const n of field.nodes) if (!n.ask) { n.card = by.get(n.card.id) || n.card; n.strength = s.get(n.card.id) || null; } }
// カード from の関係を書き換える。fn は新しい関係の一覧を返す。shape: 線が増減するか（増減したら場を作り直す）
async function editLinks(from, to, fn, shape = false) {
  const c = await store.get('cards', from), links = c && fn(c.links), i = field.nodes.findIndex(n => n.card.id === to);
  if (!links) { status('関係が見つかりません。開き直してください', true); return; }
  const r = await store.putIfUnchanged('cards', {...c, links}, c.updated).catch(() => ({ok: false}));
  if (!r.ok) { status('ほかで変更されていたため、保存していません。もう一度押してください', true); return; }
  await backup.markChanged(); status('記録しました');
  if (shape) return renderField(to, location.hash.startsWith('#space'));
  const cards = await store.getAll('cards'); weigh(cards); fieldKey = fieldKeyOf(await store.getMeta(TREE_LEVEL) || 'normal', await store.getMeta(TREE_NO) || [], cards);
  if (i >= 0 && fieldAt === to) fieldPanel(i); fview.wake();
}
// 当てはまる関係だけを変える。change が null を返したら外す
const markLink = (from, to, test, change, shape) => editLinks(from, to, links => links.some(l => l.to === to && test(l)) ? links.flatMap(l => l.to === to && test(l) ? change(l) || [] : l) : null, shape);
function strengthPanel(i) {
  const c = field.nodes[i].card, s = field.nodes[i].strength, box = el('div', null, 'power'), title = id => cardTitle(field.nodes.find(n => n.card.id === id)?.card, 36);
  const jump = id => { const b = el('button', title(id), 'quiet'); b.onclick = () => fview.select(field.nodes.findIndex(n => n.card.id === id)); return b; };
  box.append(el('h3', '根拠の道筋：' + (!s?.assessed ? '未評価' : s.fallen ? '棄却した結論' : s.n + '本')));
  if (!s?.assessed) box.append(el('small', '「根拠」の関係をまだ記録していない。弱いという意味ではない。', 'muted'));
  const ground = l => l.type === GROUND;
  s?.paths.forEach((p, k) => {
    const d = el('div', null, 'path'); d.append(el('b', '①②③④⑤⑥⑦⑧⑨⑩'[k] || String(k + 1)));
    const body = el('div'); for (const id of p.cards) { const line = el('div', null, 'ground'), x = el('button', '外す', 'small-btn'); x.setAttribute('aria-label', title(id) + ' を根拠から外す'); x.onclick = () => { if (confirm('「根拠」の関係を外しますか？\n（カードは消えない）')) markLink(id, c.id, ground, () => null, true); }; line.append(jump(id), x); body.append(line); }
    if (p.cards.length > 1) body.append(el('small', p.cards.length + '枚で' + p.n + '本（共有：' + p.why + '）', 'muted'));
    const marked = p.cards.filter(id => { const l = field.nodes.find(n => n.card.id === id).card.links.find(l => ground(l) && l.to === c.id); return l?.same && p.cards.includes(l.same); });
    if (marked.length) { const b = el('button', '「同じ前提」の印を外す', 'small-btn'); b.onclick = async () => { b.disabled = true; for (const id of marked) await markLink(id, c.id, ground, ({same, ...l}) => l); }; body.append(b); }
    if (s.paths.length > 1) {
      const sel = el('select'); sel.setAttribute('aria-label', title(p.cards[0]) + ' と同じ前提の道筋'); sel.append(new Option('言い換えなら、同じ前提の道筋を選ぶ', ''));
      s.paths.forEach((o, j) => { if (j !== k) sel.append(new Option(('①②③④⑤⑥⑦⑧⑨⑩'[j] || j + 1) + ' ' + title(o.cards[0]), o.cards[0])); });
      sel.onchange = () => { if (sel.value) markLink(p.cards.find(id => !marked.includes(id)) || p.cards[0], c.id, ground, l => ({...l, same: sel.value})); }; body.append(sel);
    }
    d.append(body); box.append(d);
  });
  // 根拠をここから足す：すでにつながっている札を先に並べる
  const has = new Set([...s?.paths.flatMap(p => p.cards) || [], ...s?.out.map(o => o.id) || [], c.id]), close = new Set(near(field, i).filter(x => !x.e.ask).map(x => x.i));
  const pick = el('select'), add = el('button', '根拠にする', 'small-btn'), line = el('div', null, 'row'); pick.setAttribute('aria-label', '根拠にするカード'); pick.append(new Option('根拠になるカードを選ぶ', ''));
  for (const [t, f] of [['つながっている札', j => close.has(j)], ['ほかの札', j => !close.has(j)]]) { const g = el('optgroup'); g.label = t; field.nodes.forEach((n, j) => { if (!n.ask && !has.has(n.card.id) && f(j)) g.append(new Option(cardTitle(n.card, 30), n.card.id)); }); if (g.children.length) pick.append(g); }
  add.onclick = () => { if (!pick.value) { status('根拠になるカードを選んでください', true); return; } editLinks(pick.value, c.id, links => [...links, {type: GROUND, to: c.id, at: now()}], true); };
  line.append(pick, add); box.append(line);
  for (const o of s?.out || []) { const d = el('div', null, 'path off'), body = el('div'); body.append(jump(o.id), el('small', '数えていない：' + o.why, 'muted')); d.append(el('b', '−'), body); box.append(d); }
  if (s?.against.length) box.append(el('h3', '反論 ' + s.against.length + '件' + (s.against.some(a => !a.answer) ? '（未応答 ' + s.against.filter(a => !a.answer).length + '）' : '')), el('small', '反論の数も応答も、太さには足さない。棄却すると輪は太くならない。', 'muted'));
  for (const a of s?.against || []) {
    const d = el('div', null, 'path'), body = el('div'), row = el('div', null, 'row'), sel = el('select'), why = el('input'), save = el('button', '記録', 'small-btn');
    sel.append(new Option('未応答', '')); for (const [v, t] of [['維持', '応答して、結論を維持した'], ['修正', '結論を修正した'], ['棄却', '結論を棄却した']]) if (ANSWERS.includes(v)) sel.append(new Option(t, v));
    sel.value = a.answer; why.value = a.why; sel.setAttribute('aria-label', '反論への応答'); why.setAttribute('aria-label', '応答の理由'); why.placeholder = '理由（維持・修正・棄却のときは必要）';
    save.onclick = () => {
      const answer = sel.value, t = why.value.trim(); if (answer && !t) { status('応答の理由を書いてください', true); why.focus(); return; }
      if (answer === a.answer && t === a.why) return;
      markLink(a.id, c.id, l => l.type === a.type, l => ({...l, answers: [...l.answers || [], {answer, why: t, at: now()}]}));
    };
    row.append(sel, why, save); body.append(jump(a.id), row);
    if (a.answers.length > 1) { const h = el('details', null, 'rev'); h.append(el('summary', '応答の履歴 ' + a.answers.length + '件'), ...a.answers.map(x => el('p', when(x.at) + '　' + (x.answer || '未応答') + (x.why ? '：' + x.why : ''), 'small'))); body.append(h); } d.append(ltag(a.type), body); box.append(d);
  }
  const g = s?.assessed ? growth(field.nodes.filter(n => !n.ask).map(n => n.card), c.id) : [];
  if (g.length) box.append(el('small', '移り変わり：' + g.map(x => new Date(x.at).toLocaleDateString('ja-JP', {month: 'numeric', day: 'numeric'}) + ' ' + (x.fallen ? '棄却' : x.n + '本')).join(' → '), 'muted'));
  return box;
}
function fieldList() {
  const asks = field.nodes.length - field.count;
  $('fieldInfo').textContent = field.count ? '場 ' + field.fields.length + ' · つながり ' + field.edges.length + (field.alone ? ' · 離れた札 ' + field.alone : '') + (asks ? ' · 提案 ' + asks : '') : 'まだカードがありません。';
  const pick = $('fieldPick'); pick.replaceChildren(new Option('カードを選ぶ', ''));
  const group = (label, ids) => { if (!ids.length) return; const o = el('optgroup'); o.label = label; o.append(...ids.map(i => new Option(cardTitle(field.nodes[i].card, 30), String(i)))); pick.append(o); };
  field.members.forEach((g, f) => group('場 ' + fieldName(f), g));
  group('離れた札', field.nodes.flatMap((n, i) => n.field < 0 && !n.ask ? [i] : []));
  group('提案', field.nodes.flatMap((n, i) => n.ask ? [i] : []));
}
function fieldPanel(i) {
  const box = $('fieldSelBody'); $('fieldPick').value = i === null ? '' : String(i); $('fieldSel').hidden = i === null; fieldAt = i === null ? '' : field.nodes[i].card.id; if (i === null) return;
  if (field.nodes[i].ask) { aside.hide(); return askPanel(box, i); }
  aside.show($('fieldAside'), field.nodes[i].card.id);
  const n = field.nodes[i], c = n.card, head = el('h2'), ul = el('ul'), go = el('p', null, 'actions tight');
  if (kindLabel(c)) head.append(el('span', kindLabel(c), isQuote(c) ? 'qtag' : 'rtag')); head.append(cardTitle(c, 80));
  const o = field.fields[n.field];
  for (const {e, i: j} of near(field, i)) {
    const li = el('li'), b = el('button'), other = cardTitle(field.nodes[j].card, 40);
    if (e.ask) b.append(el('span', '提案', 'lt lt-ask'), ' ' + other);
    else if (e.guess) b.append(el('span', '候補', 'lt'), ' ' + other, el('small', ' 共通の語：' + e.words.join('・'), 'muted'));
    else { for (const t of e.types) b.append(ltag(t.type), t.from === i ? ' → ' : ' ← '); b.append(other); }
    b.onclick = () => fview.select(j); li.append(b); ul.append(li);
  }
  const kin = location.hash.startsWith('#space') ? field.space.kin(i) : [], ku = el('ul');
  for (const k of kin) { const li = el('li'), b = el('button'); b.append(cardTitle(field.nodes[k.i].card, 40), el('small', ' 共通の語：' + k.words.join('・'), 'muted')); b.onclick = () => fview.select(k.i); li.append(b); ku.append(li); }
  for (const [t, h] of [['カードを開く', '#card/'], ['系統を見る', '#tree/']]) { const a = el('a', null, 'newslink'); a.href = h + c.id; a.append(el('b', t)); go.append(a, ' '); }
  box.replaceChildren(head, el('small', o ? '場 ' + fieldName(n.field) + '（' + o.size + '枚）· ' + (n.core ? 'この場の中心' : '中心：' + cardTitle(field.nodes[o.core].card, 24)) : 'まだどのカードともつながっていない', 'muted'), ul, ...(kin.length ? [el('small', '語が近い札（つながりは未記録）', 'muted'), ku] : []), strengthPanel(i), go);
}
// 提案の札：問い、もとにしたカード、添え書き、採否。採否は拓未が選ぶ。理由は求めない
function askPanel(box, i) {
  const p = field.nodes[i].card, head = el('h2'), ul = el('ul'), dl = el('dl', null, 'askmore'), row = el('p', null, 'row verdicts');
  head.append(el('span', '提案', 'lt lt-ask'), ' ' + p.text);
  for (const {i: j} of near(field, i)) { const li = el('li'), b = el('button', cardTitle(field.nodes[j].card, 40)); b.onclick = () => fview.select(j); li.append(b); ul.append(li); }
  for (const [k, name] of Object.entries(DETAILS)) if (p.detail[k]) dl.append(el('dt', name), el('dd', p.detail[k]));
  row.setAttribute('role', 'group'); row.setAttribute('aria-label', '採否');
  for (const s of VERDICTS) { const b = el('button', s); b.setAttribute('aria-pressed', String(p.verdict === s)); b.onclick = () => judge(p, s); row.append(b); }
  const del = el('button', '提案を消す', 'quiet'); del.onclick = async () => { if (!confirm('この提案を消しますか？\n（カードは消えない。残しておくなら「棄却」を選ぶ）')) return; await store.remove('proposals', p.id); await backup.markChanged(); fieldAt = ''; await redraw(); };
  const gone = p.from.length - field.nodes[i].from.length;
  box.replaceChildren(head, el('small', (p.question ? '自分の問い：' + p.question + ' · ' : '') + '取り込み ' + new Date(p.created).toLocaleDateString('ja-JP'), 'muted'), row, el('small', 'もとにしたカード' + (gone ? '（ほかに、削除されたカード ' + gone + '枚）' : ''), 'muted'), ul, dl, del);
}
async function redraw() { const [name] = location.hash.slice(1).split('/'); if (name === 'field' || name === 'space') await renderField('', name === 'space'); }
async function judge(p, verdict) {
  const r = await store.putIfUnchanged('proposals', {...p, verdict}, p.updated).catch(() => ({ok: false}));
  if (r.ok) { await backup.markChanged(); status(verdict === '棄却' ? '棄却にしました（下の「棄却した提案も出す」で見られます）' : '「' + verdict + '」にしました'); } else status('ほかで変更されていたため、最新を表示します', true);
  await redraw();
}
$('agsAll').onchange = redraw;
let agsPlan = null;
// 取り込む提案を、未定として置く（FIELD と DISCOVER の両方から使う）
async function keepProposals(list) {
  const t = Date.now(), n = await store.putMany('proposals', list.map(({missing, ...p}, i) => { const at = new Date(t + i).toISOString(); return {...p, created: at, updated: at, verdict: '未定'}; }));
  await backup.markChanged(); return n;
}
$('agsIn').oninput = () => { agsPlan = null; $('agsPlan').replaceChildren(); $('agsAdd').hidden = true; };
$('agsCheck').onclick = async () => {
  const box = $('agsPlan'); agsPlan = null; $('agsAdd').hidden = true;
  try {
    const cards = await store.getAll('cards'), by = mapOf(cards), r = parseProposals($('agsIn').value, cards), have = new Set((await store.getAll('proposals')).map(p => p.id));
    const ul = el('ul', null, 'askplan');
    for (const p of r.items) { const li = el('li'); li.append(el('b', p.text), el('small', (have.has(p.id) ? '取り込み済み · ' : '') + 'もとのカード：' + p.from.map(id => cardTitle(by.get(id), 24)).join('／') + (p.missing.length ? ' · 見つからないID：' + p.missing.join('、') : ''), 'muted')); ul.append(li); }
    box.replaceChildren(...(r.question ? [el('p', '自分の問い：' + r.question)] : []), ul, ...r.bad.map(b => el('p', b, 'warn')));
    agsPlan = r.items.filter(p => !have.has(p.id)); $('agsAdd').hidden = !agsPlan.length; $('agsAdd').textContent = agsPlan.length + '件を取り込む';
  } catch (e) { box.replaceChildren(el('p', e.message, 'warn')); }
};
$('agsAdd').onclick = async () => {
  if (!agsPlan?.length) return; const list = agsPlan; agsPlan = null; $('agsAdd').hidden = true;
  try {
    const n = await keepProposals(list); $('agsIn').value = ''; $('agsPlan').replaceChildren(); status('提案を' + n + '件取り込みました'); await redraw(); $('fieldWrap').scrollIntoView({block: 'start', behavior: reduced.matches ? 'auto' : 'smooth'});
  } catch { status('提案を保存できませんでした', true); }
};
$('fieldPick').onchange = () => fview.select($('fieldPick').value === '' ? null : +$('fieldPick').value);
$('fieldLevel').onchange = async () => { await store.setMeta(TREE_LEVEL, $('fieldLevel').value); const [name, id] = location.hash.slice(1).split('/'); await renderField(id || '', name === 'space'); };
$('fieldIn').onclick = () => fview.zoomBy(1.3); $('fieldOut').onclick = () => fview.zoomBy(1 / 1.3); $('fieldHome').onclick = () => fview.home();
function fieldFull(on) {
  const w = $('fieldWrap'); if (w.classList.contains('full') === on) return;
  w.closest('.screen').classList.remove('entering'); w.classList.toggle('full', on); document.body.classList.toggle('noscroll', on); $('fieldFull').textContent = on ? '戻す' : '全画面';
}
$('fieldFull').onclick = () => fieldFull(!$('fieldWrap').classList.contains('full'));
document.addEventListener('keydown', e => { if (e.key === 'Escape') fieldFull(false); });

// ---- EXPORT：JSON・Markdown・取り込み -----------------------------------------
async function renderExport() {
  const s = await backup.backupState();
  $('backupInfo').textContent = s.last ? '最終バックアップ：' + new Date(s.last).toLocaleString('ja-JP') + '（' + (s.days ? s.days + '日前' : '今日') + '）' : 'JSONバックアップはまだありません。';
  $('backupInfo').className = s.warn ? 'status warn' : 'muted';
  const works = (await store.getAll('works')).sort((a, b) => b.updated.localeCompare(a.updated));
  $('mdWork').replaceChildren(...works.map(w => new Option(w.title || '無題の篇', w.id)));
  $('mdWork').disabled = $('mdFrag').disabled = $('mdEssay').disabled = !works.length;
}
$('json').onclick = async () => { await backup.exportJSON(); await renderExport(); await renderAlert(); };
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = '';
  if (!f) return;
  let plan;
  try { plan = await backup.planImport(await f.text()); }
  catch (e) { alert('JSONを読み込めませんでした。AWSのバックアップ形式を確認してください。\n' + e.message); return; }
  const names = {cards: 'カード', revisions: '版', works: '篇', flows: 'フロー', proposals: '提案', asides: '近傍'};
  let msg = plan.total + '件を読み込みます。';
  for (const [s, p] of Object.entries(plan.stores)) {
    if (!p.records.length && !p.removed) continue;
    msg += '\n' + names[s] + '：新規 ' + p.added + ' · 更新 ' + p.updated + (p.removed ? ' · 削除 ' + p.removed : '') + (p.blocked ? ' · 削除済みのため復活させない ' + p.blocked : '');
  }
  if (plan.bad) msg += '\n壊れていて読めない項目 ' + plan.bad + '件（スキップ）';
  if (!confirm(msg + '\n\n取り込みますか？')) return;
  await backup.applyImport(plan);
  status('復元しました');
  await route();
};
const safe = s => (s || '無題').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
$('mdCards').onclick = async () => { const cards = await store.getAll('cards'); backup.download(cardsMarkdown(cards, mapOf(cards)), 'aws-cards-' + backup.stamp() + '.md', 'text/markdown;charset=utf-8'); };
const mdWork = async kind => {
  const w = await store.get('works', $('mdWork').value); if (!w) return;
  const m = mapOf(await store.getAll('cards'));
  if (kind === 'essay' && !w.draftAt) { status('この篇はまだ随筆に展開していません', true); return; }
  backup.download(kind === 'essay' ? essayMarkdown(w, m) : fragmentsMarkdown(w, m), safe(w.title) + (kind === 'essay' ? '-随筆' : '-断章') + '.md', 'text/markdown;charset=utf-8');
};
$('mdFrag').onclick = () => mdWork('frag');
$('mdEssay').onclick = () => mdWork('essay');
$('importFileBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async () => { const f = $('importFile').files[0]; $('importFile').value = ''; if (f) $('importText').value = (await f.text()).replace(/^\uFEFF/, ''); };
$('importBtn').onclick = async () => {
  const parts = splitText($('importText').value, $('importMode').value);
  if (!parts.length) { status('取り込む文章がありません', true); return; }
  if (!confirm(parts.length + '枚のカードとして取り込みますか？\n1枚目：' + [...parts[0]].slice(0, 40).join(''))) return;
  const folders = parseFolders($('importFolders').value), base = Date.now();
  // 並び順を保つため、作成日時を1ミリ秒ずつずらす
  const cards = parts.map((t, i) => { const at = new Date(base + i).toISOString(); return {...newCard(t, {folders}), created: at, updated: at}; });
  const n = await store.putMany('cards', cards);
  await backup.markChanged();
  $('importText').value = '';
  status(n + '枚取り込みました');
};

// ---- 設定・警告 ---------------------------------------------------------
async function renderSettings() {
  $('setStorage').textContent = store.storageOK ? 'この端末のブラウザ内（IndexedDB）' : '使えません（一時保存のみ）';
  const p = await navigator.storage?.persisted?.().catch(() => false);
  $('setPersist').textContent = p ? '許可済み（自動削除されにくい）' : '未許可（Safariではホーム画面に追加すると通りやすい）';
  $('setMotion').textContent = reduced.matches ? '視差効果を減らす：オン（簡易遷移）' : '通常';
  $('offlineInfo').textContent = offlineReady ? '準備完了。電波がなくても、この端末で AWS を開いて書ける。' : 'serviceWorker' in navigator ? 'まだ準備ができていない。電波のある場所で一度開き、「準備完了」に変わるのを確かめる。' : 'このブラウザでは、電波がないときに開けない。';
  await renderSync(); await renderShelfLink();
}

// ---- 外部への自動保存 --------------------------------------------------------
async function renderSync() {
  const s = await sync.info(), b = $('syncBadge'), hm = t => new Date(t).toLocaleString('ja-JP', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
  b.hidden = !s.on; $('syncOn').hidden = !s.on; $('syncSetup').hidden = s.on || !store.storageOK;
  const bad = s.on && s.phase === 'error', info = $('syncInfo'); info.className = bad ? 'bad' : '';
  if (!s.on) { info.textContent = store.storageOK ? 'まだつないでいない。原稿は端末の外へ出ていない。' : '端末内に保存できないため使えない。'; return; }
  b.className = 'sync' + (bad ? ' bad' : s.pending ? ' wait' : '');
  b.textContent = bad ? '送れません' : s.phase === 'sending' ? '送信中…' : s.pending ? '未送信 ' + s.pending : '送信済み';
  info.textContent = s.repo + '：' + (bad ? s.error : s.phase === 'sending' ? '送信中…' : s.pending ? '未送信 ' + s.pending + '件。' + (!s.auto ? '自動は止めてある。' : s.phase === 'offline' ? 'つながったら自動で送る。' : 'まもなく自動で送る。') : 'すべて送信済み。') + (s.last ? ' 最後に送った時刻 ' + hm(s.last) : '');
  $('syncNow').disabled = s.phase === 'sending'; $('syncAuto').textContent = '自動：' + (s.auto ? 'オン' : 'オフ'); $('syncAuto').setAttribute('aria-pressed', String(s.auto));
}
// 蔵書とつなぐ（Amadeus Library の本を出典の候補に出す。読むだけ）
async function renderShelfLink(msg = '') {
  const on = !!sync.config(), c = on && await shelf.info(), bad = msg || (c && c.error);
  $('shelfForm').hidden = !on || !!c; $('shelfOn').hidden = !c;
  $('shelfInfo').className = bad ? 'bad' : 'muted';
  $('shelfInfo').textContent = !on ? '先に、上の「外部への自動保存」をつなぐ。' : c ? c.repo + '：蔵書 ' + c.count + '冊を出典の候補に出している。' + (c.error ? c.error : '') : msg || 'まだつないでいない。';
  if (on && !c && !$('shelfRepo').value) $('shelfRepo').value = shelf.guess();
}
$('shelfForm').onsubmit = async e => {
  e.preventDefault(); const b = $('shelfForm').querySelector('button'); b.disabled = true; $('shelfInfo').className = 'muted'; $('shelfInfo').textContent = '確かめています…';
  try { await shelf.connect($('shelfRepo').value); await loadBooks(); await renderShelfLink(); } catch (x) { await renderShelfLink(x.message); }
  b.disabled = false;
};
$('shelfNow').onclick = async () => { $('shelfNow').disabled = true; try { await shelf.refresh(true); await loadBooks(); } catch {} await renderShelfLink(); $('shelfNow').disabled = false; };
$('shelfOff').onclick = async () => { await shelf.disconnect(); await loadBooks(); await renderShelfLink(); };
$('syncConnect').onclick = async () => {
  $('syncConnect').disabled = true; $('syncInfo').className = ''; $('syncInfo').textContent = '確かめています…';
  try { await sync.connect($('syncRepo').value, $('syncToken').value); $('syncToken').value = ''; await renderSync(); await renderShelfLink(); await renderAlert(); }
  catch (e) { $('syncInfo').className = 'bad'; $('syncInfo').textContent = e.message; }
  finally { $('syncConnect').disabled = false; }
};
$('syncNow').onclick = async () => { await flushAll(); await sync.run(); await renderAlert(); };
$('syncAuto').onclick = async () => sync.setAuto($('syncAuto').getAttribute('aria-pressed') !== 'true');
$('syncOff').onclick = async () => { if (confirm('自動保存の接続を解除しますか？\n（端末のカードと、GitHub に送ったものは残る。鍵はこの端末から消える）')) { await sync.disconnect(); await shelf.disconnect(); await loadBooks(); await renderShelfLink(); } };

// ---- オフライン起動 ----------------------------------------------------------
// 新しい版は、書いている途中で入れ替えない。「更新する」を押すか、アプリを閉じて開き直したときに替わる
let offlineReady = false;
async function startOffline() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'});
    const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) $('update').hidden = false; };
    offer();
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', offer); });
    $('updateNow').onclick = async () => {
      await flushAll();
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true});
      reg.waiting?.postMessage('use-new');
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    await navigator.serviceWorker.ready; offlineReady = true;
    if (location.hash === '#settings') await renderSettings();
  } catch { /* 準備できなくても、オンラインではそのまま使える */ }
}
async function renderAlert() {
  const msgs = [];
  if (!store.storageOK) msgs.push('端末内に保存できません。ページを閉じる前に MENU → EXPORT からJSONバックアップを出力してください。');
  else {
    const s = await backup.backupState();
    if (s.warn) msgs.push(s.last ? s.days + '日以上バックアップしていません。MENU → EXPORT からJSONバックアップを出力してください。' : 'まだJSONバックアップがありません。ブラウザのデータが消えると復元できません。');
  }
  $('alert').textContent = msgs.join(' ');
  $('alert').hidden = !msgs.length;
}

// ---- 別のタブ・閉じるとき --------------------------------------------------
async function onOtherTab(msg) {
  if (location.hash.startsWith('#card/') && cardEd.rec) return cardEd.other(msg);
  if (location.hash.startsWith('#work/') && workEd.rec) return workEd.other(msg);
  if (location.hash.startsWith('#flow/') && flowEd.rec) return flowEd.other(msg);
  await route();
}
const flushAll = () => Promise.all([cardEd.flush(), workEd.flush(), flowEd.flush(), aside.flush(), draftTimer ? keepDraft() : null]);
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
addEventListener('beforeunload', e => {
  if ([cardEd, workEd, flowEd].some(ed => ed.rec && ed.dirty() && ed.conflict)) { e.preventDefault(); e.returnValue = ''; }
});

// ---- A-UI-01 起動演出（?splash=1 で必ず表示） ------------------------------
const SPLASH_SEEN = 'aws.splashShown';
async function splash() {
  const force = new URLSearchParams(location.search).has('splash');
  let seen = false; try { seen = sessionStorage.getItem(SPLASH_SEEN) === '1'; } catch {}
  if (!force && (!SPLASH.enabled || (SPLASH.oncePerLaunch && seen))) return;
  try { sessionStorage.setItem(SPLASH_SEEN, '1'); } catch {}
  const s = $('splash'); s.hidden = false;
  let skip;
  const skipped = new Promise(r => { skip = r; });
  s.addEventListener('pointerdown', skip, {once: true});
  addEventListener('keydown', skip, {once: true});
  await Promise.race([wait(reduced.matches ? 400 : SPLASH.ms), skipped]);
  removeEventListener('keydown', skip);
  s.classList.add('out'); await wait(reduced.matches ? 0 : 350); s.hidden = true;
}

// ---- 起動：演出の裏で WRITE を用意し、終わったらすぐ書ける状態にする -----------
document.documentElement.style.setProperty('--fade', BRANCH.fadeMs + 'ms');
document.documentElement.style.setProperty('--enter', BRANCH.enterMs + 'ms');
document.documentElement.style.setProperty('--scale', BRANCH.scale);
addEventListener('hashchange', route);
store.onChange(onOtherTab);

await store.open();
status(store.storageOK ? '端末内保存が利用できます' : '端末内保存を確認できません。一時保存のみです', !store.storageOK);
backup.whenChanged(sync.changed);
startOffline();
await Promise.all([splash(), route()]);
if (!location.hash || location.hash === '#') $('cardNew').focus({preventScroll: true});
// 最初の画面を出してから送り始める。ほかの端末の分を取り込んだら、開いている画面に反映する（入力中のものは替えない）
await sync.start({notify: () => { renderSync(); if (location.hash === '#discover') renderAsk(); }, pulled: () => onOtherTab({store: location.hash.startsWith('#work/') ? 'works' : location.hash.startsWith('#flow/') ? 'flows' : 'cards'})});
renderShelfLink();   // SETTINGS で開いたときは、接続を読み込む前に描いているので描き直す
await shelf.start(() => { loadBooks(); if (location.hash === '#settings') renderShelfLink(); });
