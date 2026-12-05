// ゲーム名と、ブラウザに保存するときの名前。ゲーム名を変えるときはここだけ直す（index.html の <title> も vite.config.ts がここから入れる）。
export const GAME_TITLE = '野球のお時間です';
/** タイトル画面のロゴの2行（1行目・大きく出す2行目）。 */
export const GAME_LOGO: [string, string] = ['野球の', 'お時間です'];
/** localStorage のキーの頭。元の baseball-simulation の保存データと混ざらないように別にする。 */
export const STORAGE_PREFIX = 'yakyu-no-ojikan';
