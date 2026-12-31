# AWS｜Amadeus Writing System

思索をカードとして書きため、同じカードから断章集と連続した随筆を仕上げるための執筆アプリ。
[Amadeus（論文執筆支援）](https://github.com/takumi-phi/amadeus) とは独立したアプリで、見た目・保存規則・演出を受け継ぐ。

- 要件の正本：Notion「AWS｜Amadeus Writing System 開発企画書（草案）」と「AWS｜第1回開発会議 議事録」
- 対象：拓未本人。私用 iPad・iPhone の Safari（ホーム画面に追加して使う想定）
- 配信：GitHub Pages（`https://takumi-phi.github.io/amadeus-writing/`）

## 画面

| 画面 | 内容 |
| --- | --- |
| WRITE | 起動演出のあと最初に出る。本文だけで一枚保存（SAVE・⌘/Ctrl+Enter）。書きかけは端末内に退避 |
| MENU → ARCHIVE | カード一覧。日付ごとのタイムライン、検索、フォルダ（/ で階層）・未分類での絞り込み |
| カード | 本文・フォルダ・着想日時、近傍（カードにするほどではない書き込み。カードに変えられる）、関係（補足・反論・根拠・派生・具体例・類似・矛盾・関係未確定）、書き足す、収録先の篇、版の履歴 |
| MENU → BUILD | 篇。カードを節として並べる（一枚で一節／複数枚で一節）、並べ替え・結合・分割・差し込み、断章版プレビュー。随筆に展開した草稿は独立して推敲し、推敲中の問いを発端つきのカードに戻せる |
| MENU → FIELD | カードを立体の場に置いて見る（TREE と同じつながり）。中心の一枚へ収束する。回す・拡大・札を選んでたどる。「3D」では床の近さ＝語の近さ、高さ＝書いた順、線＝つながりとして並べる。近傍の書き込みが多い札ほど光の輪が広がり、選ぶと書き込みを点で開く。DISCOVER で頼んだ提案（AGS）の返事を貼り付けて取り込むと、もとのカードへ橙の太い破線でつなぐ。採否（引き受ける・保留・棄却）を付けられる。|
| TREE → 世界線 | フォルダを一つの思索として一本の線にまとめ、線が実際に交わるカードを収束点（◎）で示す。語が似ているだけのものは接近（破線）にとどめる。横は書いた順 |
| ASK（DISCOVER） | 提案を頼む（保存先と依頼文を入れた状態で Claude Code を開く。送信は本人が押す）。返事の最後の枠を写し、「写した返事を取り込む」で提案として置く。端末内の集計 |
| MENU → EXPORT | JSONバックアップ・復元、Markdown（全カード・断章版・随筆版）、文章の取り込み（空行・見出しごと） |

## 保存

ブラウザ内（IndexedDB `amadeus-writing`）。原稿を外部へ送るのは、SETTINGS で GitHub の非公開リポジトリにつないだときの自動保存だけ（CSP の通信先は `api.github.com` のみ）。DISCOVER の「提案を頼む」は claude.ai を開くリンクで、AWS からカードは送らない。Claude は、本人が送信を押したあとに、許可された保存先のリポジトリを読む。画面に書いた問いはリンクに入る。

- オフライン：`sw.js` がアプリ本体を端末に置く。ファイルを直したら `npm run sw` で一覧を更新する
- 自動保存（`js/sync.js`）：変更は端末に保存し、開いたとき・オンラインに戻ったとき・書いてから約1分後に `amadeus-writing.json` を送る。中身は JSON バックアップと同じ形で、「JSONから復元」でも読める。保存先が進んでいれば統合してから送る。両方で書き換えていたら新しい方を採り、もう一方はカードなら版の履歴（関係・フォルダ・出典も含むカード全体）、篇・フロー・近傍の書き込みなら控えに残す。書く直前に毎回、保存先が非公開かを確かめ、公開・確認できないときは書かない。保存先に読めない記録が1件でもあれば、取り込みも上書きもせずに止まる
- 蔵書とつなぐ（`js/shelf.js`）：Amadeus Library の保存先にある `library.json` を読み、書名・著者・出版社を出典の候補に出す。読むだけで書かない。自動保存と同じ鍵を使うので、鍵の対象に蔵書のリポジトリを足す。控えは端末にだけ置き、電波がなくても選べる。Library の側からは `amadeus-writing.json` のカードを書名で照合して表示する

編集画面の保存は Amadeus の紅莉栖班レビュー A-R01・A-R02・A-R04 の修正と同じ規則（版の照合、競合時は保存せず退避、書けない入力が残る間は移動を止める）。

JSON形式（schema 9）：`{app: 'amadeus-writing', schema: 9, exported, data: {cards, revisions, works, flows, proposals, asides}, deleted: {ストア名: [{id, deleted}]}}`

- `proposals`：`{id, created, updated, question, text, from[カードのID], detail{basis, guess, needs, done, premises, dropped}, verdict（'未定' | '引き受ける' | '保留' | '棄却'）}`。AIの提案なので、カードとは別に置く
- `asides`：近傍の書き込み `{id, created, updated, cardId, type（補足・疑問・定義・論拠・反証・文献・着想）, text}`。カードとは別に置き、カードを消すと一緒に消える。別の端末で消したカードへの書き込みは、画面には出ないが記録に残る
- `cards`：`{id, created, updated, text, kind（'thought' 思索 | 'quote' 引用）, source{author, title, publisher, locator}, conceived, folders[], links[{type, to, at, same（根拠：同じ前提とみなす根拠のID・任意）, answers（反論・矛盾：応答の履歴 [{answer, why, at}]、任意）}], origin{workId, quote}|null}`
- schema 1（v0.1）・schema 2（v0.2.0）・schema 3（v0.2.1）・schema 4（v0.4.0 まで）のバックアップも読める（schema 1 のカードは思索、schema 2 の出典は出版社が空として扱う）
- カードの kind は thought（思索）・quote（引用）・reading（点検読書）。点検読書は note に種類（要約・構成・主張・概念・疑問・関連）を持ち、出典 source に本を持つ
- `revisions`：書き換える前の本文 `{id, cardId, created（旧版の更新日時）, updated（書き換えた日時）, text, card（二台で別々に直して採らなかった側のカード全体。編集で残した版にはない）}`
- `works`：`{id, created, updated, title, sections[{id, cards[]}], draft, draftAt, draftFrom[]}`

## 保存試験（storage-test/）

`storage-test/a/` と `storage-test/b/` は、同じ github.io の下の二つのアプリが iPad で保存を共有できるかを確かめる試験ページ（第6号議案 案Cの前提）。試験用の印だけを書き、Amadeus・AWS の保存庫は件数だけを数える。

## 試験

```
npm install && npx playwright install chromium
npm test
```
