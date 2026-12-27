// 文章の変換。DOMにもIndexedDBにも依存しない純粋関数（tests/text.js で試す）
import {cardTitle, sourceText, isQuote, isReading, hasSource, READ_TYPES} from './schema.js';

const day = t => t ? new Date(t).toLocaleString('ja-JP', {year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'}) : '';

// 節番号は篇の並びから振る（§1, §2 …）。カードの識別番号は固定のまま
// 引用カードは引用と分かる形にする：文章では「…」（出典）、Markdown では引用ブロックと出典
export function cardBody(c, md = false) {
  if (!c) return '（削除されたカード）';
  const t = c.text.trim();
  if (isReading(c)) {
    const src = sourceText(c.source);
    return md ? '**［' + c.note + '］** ' + t + (src ? '\n\n—— ' + src : '') : '［' + c.note + '］' + t + (src ? '（' + src + '）' : '');
  }
  if (!isQuote(c)) return t;
  const src = sourceText(c.source);
  if (md) return t.split('\n').map(l => '> ' + l).join('\n') + (src ? '\n>\n> —— ' + src : '');
  return '「' + t + '」' + (src ? '（' + src + '）' : '');
}
export const sectionText = (sec, byId, md = false) => sec.cards.map(id => cardBody(byId.get(id), md)).join('\n\n');

// 断章版：節番号を振って並べる
export function fragmentsMarkdown(work, byId) {
  const out = ['# ' + (work.title || '無題の篇'), ''];
  work.sections.forEach((s, i) => out.push('§' + (i + 1), '', sectionText(s, byId, true), ''));
  return out.join('\n').trimEnd() + '\n';
}

// 随筆に展開するときの最初の草稿：節を段落としてつなぐ。以後は独立して推敲する
export const essaySeed = (work, byId) => work.sections.map(s => sectionText(s, byId)).join('\n\n');

export function essayMarkdown(work, byId) {
  const src = work.draftFrom.map(id => byId.get(id)).filter(Boolean);
  return ['# ' + (work.title || '無題の篇'), '', work.draft.trim(), '', '---', '',
    '参照元のカード（展開 ' + day(work.draftAt) + '）', '', ...src.map(c => '- ' + cardTitle(c, 60) + '（' + c.id.slice(0, 8) + '）'), ''].join('\n');
}

// 全カードの書き出し。作成順。関係・フォルダ・日時を併記する
export function cardsMarkdown(cards, byId) {
  const out = ['# カード（' + cards.length + '枚）', ''];
  for (const c of [...cards].sort((a, b) => a.created.localeCompare(b.created))) {
    out.push('## ' + cardTitle(c, 60), '');
    const meta = ['ID ' + c.id.slice(0, 8), '作成 ' + day(c.created)];
    if (isQuote(c)) meta.unshift('引用');
    if (isReading(c)) meta.unshift('点検読書・' + c.note);
    if (c.conceived) meta.push('着想 ' + day(c.conceived));
    if (c.folders.length) meta.push('フォルダ ' + c.folders.join(' '));
    out.push('<small>' + meta.join(' · ') + '</small>', '', cardBody(c, true), '');
    for (const l of c.links) out.push('- ' + l.type + ' → ' + (byId.get(l.to) ? cardTitle(byId.get(l.to), 40) : '（削除されたカード）'));
    if (c.links.length) out.push('');
  }
  return out.join('\n');
}

// 取り込み：書きためた文章をカードに分ける。
// mode：blank＝空行で区切る ／ heading＝Markdownの見出し（#）または区切り線（---）ごと ／ whole＝全体で1枚
export function splitText(text, mode) {
  const t = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let parts;
  if (mode === 'whole') parts = [t];
  else if (mode === 'heading') {
    parts = []; let cur = [];
    for (const line of t.split('\n')) {
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { parts.push(cur.join('\n')); cur = []; continue; }
      if (/^#{1,6}\s/.test(line) && cur.some(l => l.trim())) { parts.push(cur.join('\n')); cur = []; }
      cur.push(line.replace(/^#{1,6}\s+/, ''));
    }
    parts.push(cur.join('\n'));
  } else parts = t.split(/\n\s*\n/);
  return parts.map(p => p.trim()).filter(Boolean);
}

// 検索：空白区切りの語をすべて含むカード（本文・フォルダ）
export function matchCard(c, q) {
  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (c.text + '\n' + c.folders.join(' ') + '\n' + sourceText(c.source)).toLowerCase();
  return terms.every(t => hay.includes(t));
}

// 過去に引用した書籍の一覧：書名ごとにまとめ、著者・出版社は直近の引用で記入されていた値を使う。直近に使った順
const key = t => String(t || '').trim().toLowerCase();
export function booksFrom(cards) {
  const m = new Map();
  for (const c of [...cards].filter(hasSource).sort((a, b) => (a.updated || '').localeCompare(b.updated || ''))) {
    const s = c.source || {}, k = key(s.title);
    if (!k) continue;
    const b = m.get(k) || {title: s.title.trim(), author: '', publisher: '', used: '', count: 0};
    if ((s.author || '').trim()) b.author = s.author.trim();
    if ((s.publisher || '').trim()) b.publisher = s.publisher.trim();
    b.title = s.title.trim(); b.used = c.updated || b.used; b.count++;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.used.localeCompare(a.used));
}
export const findBook = (books, title) => key(title) ? books.find(b => key(b.title) === key(title)) : undefined;

// 本ごとのカード：書名（正規化）が一致する引用・点検読書カード
export const cardsOfBook = (cards, title) => cards.filter(c => hasSource(c) && key(c.source?.title) === key(title));
export const readType = c => isQuote(c) ? '引用' : c.note;

// 本の点検読書を Markdown にまとめる：種類ごと（要約・構成・主張・引用・概念・疑問・関連）、各種類の中は作成順
export function bookMarkdown(book, cards) {
  const out = ['# 『' + book.title + '』', ''];
  const meta = [book.author, book.publisher].filter(Boolean).join('（') + (book.author && book.publisher ? '）' : '');
  if (meta) out.push(meta, '');
  for (const t of READ_TYPES) {
    const list = cards.filter(c => readType(c) === t).sort((a, b) => a.created.localeCompare(b.created));
    if (!list.length) continue;
    out.push('## ' + t, '');
    for (const c of list) {
      const loc = (c.source?.locator || '').trim(), lines = c.text.trim().split('\n');
      out.push('- ' + (t === '引用' ? '「' + lines.join('\n  ') + '」' : lines.join('\n  ')) + (loc ? '（' + loc + '）' : ''));
    }
    out.push('');
  }
  return out.join('\n');
}

// 書名欄の候補：打った文字を含む本。空白で区切ると、すべてを含む本に絞る。著者・出版社でも探せる
// 全角・半角、大文字・小文字、ひらがな・カタカナ、記号と空白の違いは無視する
const fold = t => String(t || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/[^\p{L}\p{N}ー]/gu, '');
export function searchBooks(books, text, max = 8) {
  const words = String(text || '').split(/\s+/).map(fold).filter(Boolean), whole = fold(text), out = [];
  if (!words.length) return out;
  for (const b of books) {
    const t = fold(b.title), all = [t, fold(b.author), fold(b.publisher)];
    if (!t.includes(whole) && !words.every(w => all.some(x => x.includes(w)))) continue;
    out.push([t.startsWith(whole) ? 0 : t.includes(whole) ? 1 : t.includes(words[0]) ? 2 : 3, b]);   // 書名の頭から合う本を先に
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, max).map(x => x[1]);
}
