// 演出の調整値。Amadeus（論文執筆支援）と同じ値にそろえる
export const SPLASH = {
  enabled: true,           // A-UI-01 起動タイトル演出（タップ・キーでスキップ可）
  ms: 1900,
  oncePerLaunch: true,     // アプリを開くたびに1回。開いている間の再読込では出さない（sessionStorage）
};
// A-UI-02 Branch Resolve：選んだ項目だけ残り、ほかがフェードアウトしてから遷移
export const BRANCH = {
  fadeMs: 320,
  scale: 1.08,
  enterMs: 400,
};
