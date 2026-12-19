// 文章の変換の単体試験（ブラウザ不要）: node tests/text.js
const {ok, finish} = require('./helpers.js');
(async () => {
  const {splitText, fragmentsMarkdown, essaySeed, essayMarkdown, cardsMarkdown, matchCard} = await import('../js/text.js');
  const {NORMALIZE, parseFolders, cardTitle} = await import('../js/schema.js');
  ok(JSON.stringify(splitText('一\n\n二\n続き\n\n\n三', 'blank')) === JSON.stringify(['一', '二\n続き', '三']), '空行ごとに分ける');
  ok(JSON.stringify(splitText('# 題\n本文\n## 次\n二\n---\n三', 'heading')) === JSON.stringify(['題\n本文', '次\n二', '三']), '見出し・区切り線ごとに分け、# を外す');
  ok(splitText('\uFEFFa\r\n\r\nb', 'whole').length === 1 && splitText('\uFEFFa\r\n\r\nb', 'blank')[0] === 'a', 'BOM・改行コードを整える');
  ok(splitText('  \n\n ', 'blank').length === 0, '空の文章は0枚');
  const c = (id, text) => ({id, text, created: '2026-12-20T00:00:0' + id.length + '.000Z', updated: '', folders: [], links: [], conceived: ''});
  const cards = [c('a', '読書は対話だ'), c('bb', '本に「君は誤解している」と言ったら'), c('ccc', '相手がついてこられるなら')];
  const by = new Map(cards.map(x => [x.id, x]));
  const w = {title: '対話するという贅沢', sections: [{id: 's1', cards: ['a', 'bb']}, {id: 's2', cards: ['ccc', 'gone']}], draft: '草稿', draftAt: '2026-12-20T01:00:00.000Z', draftFrom: ['a', 'ccc']};
  const f = fragmentsMarkdown(w, by);
  ok(f.includes('§1\n\n読書は対話だ\n\n本に') && f.includes('§2\n\n相手が') && f.includes('（削除されたカード）'), '断章版：節番号は並びから、複数枚の節、削除されたカード');
  ok(essaySeed(w, by).startsWith('読書は対話だ\n\n本に'), '随筆の種：節を段落としてつなぐ');
  ok(essayMarkdown(w, by).includes('草稿') && essayMarkdown(w, by).includes('相手がついてこられるなら'), '随筆版：草稿と参照元');
  ok(cardsMarkdown(cards, by).indexOf('読書') < cardsMarkdown(cards, by).indexOf('相手'), 'カード一覧は作成順');
  ok(JSON.stringify(parseFolders('哲学/言語 、 対話 /哲学/言語/')) === JSON.stringify(['哲学/言語', '対話']), 'フォルダの区切りと重複');
  const n = NORMALIZE.cards({id: 'x', updated: '2026-12-20T00:00:00.000Z', text: 't', links: [{type: '反論', to: 'y'}, {type: '謎', to: 'z'}], folders: ['a', 3]});
  ok(n.links.length === 1 && n.folders.length === 1 && n.origin === null, 'カードの正規化：未知の関係・不正な値を捨てる');
  const wn = NORMALIZE.works({id: 'w', sections: [{id: 's', cards: []}, {id: 't', cards: ['a']}]});
  ok(wn.sections.length === 1, '空の節は捨てる');
  ok(cardTitle({text: '\n\n  一行目\n二'}) === '一行目', '見出しは空行を飛ばした1行目');
  ok(matchCard({text: '理解は解釈の停止', folders: ['言語']}, '停止 言語') && !matchCard({text: '理解', folders: []}, '誤解'), '検索：すべての語を含む');
  finish();
})();
