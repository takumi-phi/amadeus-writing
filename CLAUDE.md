# AWS 開発メモ（エージェント向け）

- 要件の正本は Notion「AWS｜Amadeus Writing System 開発企画書（草案）」と「AWS｜第1回開発会議 議事録」。範囲外の機能を足さない。
- Amadeus（takumi-phi/amadeus）とは独立したアプリ。Amadeus 側のコード・データには手を入れない（2026-12-20 拓未決定「企画書どおり」）。
- 見た目は Amadeus を踏襲する（css/style.css は Amadeus から複製、AWS固有は css/aws.css）。起動演出のあとは WRITE（カード入力）を出し、よく使う画面は上端のメニュー（.tabs、2026-12-27 拓未の依頼）、ほかの機能は MENU に入れる（拓未決定）。
- ビルドなし・外部ライブラリなし（数式の KaTeX を除く）。AWS から AI へ直接は送らない。提案は DISCOVER の「提案を頼む」で Claude Code を開いて頼み、Claude が保存先の非公開リポジトリを読む（`js/ask.js`、2026-12-28 拓未決定）。頼んだときだけ動かし、催促・自動実行はしない。
- 外部通信は拓未が許可した（職場では使わないため。2026-12-27 拓未決定。それまでは自動保存だけに限っていた）。今使っているのは `api.github.com` だけ：非公開リポジトリへの自動保存（`js/sync.js`）と、Amadeus Library の蔵書の読み取り（`js/shelf.js`）。通信先を足すときは CSP・README・Amadeus System の `allow` もそろえる。
- 蔵書（`library.json`）は読むだけ。`js/shelf.js` から書き込まない。蔵書の控えをバックアップ・送信内容に入れない。
- 提案の取り込み（`js/ags.js`、2026-12-28 拓未の依頼）：「提案を頼む」の返事を FIELD に貼り付けて取り込み、破線で見せる。依頼文と取り込みの形式は `FORMAT` で一つにする。提案は `proposals` に置き、カード・Markdown の書き出し・枚数に混ぜない。採否は拓未が選び、理由を求めず、催促や件数の目標を出さない。
- 近傍（`js/aside.js`、2026-12-28 拓未の依頼）：カードに付く書き込みは `asides` に置き、カードの中に入れない（本文と別の端末で直しても消えないため）。FIELD の光の輪の広がりは件数だけを表し、評価や催促に使わない。
- 鍵をログ・バックアップ・送信内容に入れない。
- **index.html・js・css・icons・manifest を直したら `npm run sw` を実行し、`sw.js` も一緒にコミットする。** 忘れると、オフライン対応済みの端末に更新が届かない（`tests/offline.js` が見つける）。
- 原稿データ・JSONバックアップをコミットしない。
- データの形を変えたら `js/schema.js` の `SCHEMA` と `migrate()`、README の JSON形式を更新する。
- 変更したら `npm test` を通す。入力欄16px以上・iPhone幅で横はみ出しなしを保つ。
- 画面の明るさは `js/theme.js`（全アプリで同じファイル）が `<html data-tone>` に入れる。明るい表示の色は `css/style.css` の末尾の `:root[data-tone=light]` に集める。色を直に書かず、`var(--名前,暗い表示の色)` で書く。直すときは全アプリをそろえる。
- 時計・ニキシー管の数字・世界線は `js/nixie.js` と `css/nixie.css`（全アプリで同じファイル）。直すときは全アプリをそろえる。
- 文章の中の数式は `js/math.js`・`css/math.css`・`js/katex.min.js`（全アプリで同じファイル）。KaTeX は数式の表示だけに使う外部ライブラリの例外（2026-12-27 拓未の依頼）。保存は LaTeX のまま。MathML で出し、CSP を変えない。数式を書ける欄は `<html data-math>` に挙げる。直すときは全アプリをそろえる。
