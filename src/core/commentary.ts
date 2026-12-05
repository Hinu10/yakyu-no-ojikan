// 実況と解説のせりふ。試合の出来事を受けて、話す言葉だけを決める（声にするのは audio/commentary.ts）。
import type { MatchMessage } from './match.ts';

export type Speaker = 'announcer' | 'analyst' | 'pa';
export interface Line {
  speaker: Speaker;
  text: string;
}
/** 候補から1つ選ぶ（u は 0 以上 1 未満の乱数）。 */
const pick = (list: readonly string[], u: number) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
const announcer = (text: string): Line => ({ speaker: 'announcer', text });
const analyst = (text: string): Line => ({ speaker: 'analyst', text });

/** 打席に入る打者。 */
export const batterLines = (order: number, name: string): Line[] => [announcer(`${order}番、${name}。`)];

/** 攻守交代。 */
export const inningLines = (inning: number, half: 'top' | 'bottom', team: string): Line[] => [announcer(`${inning}回の${half === 'top' ? 'おもて' : 'うら'}、${team}の攻撃です。`)];

/** 打球の途中のひとこと。stage は PlaySim の Roar と同じ（1 = 安打、2 = 長打、3 = 本塁打）。 */
export function roarLines(stage: number, u: number): Line[] {
  if (stage >= 3) return [announcer(pick(['打った、大きい！', 'いった、これは大きい！', '高々と上がった！'], u))];
  if (stage === 2) return [announcer(pick(['野手の間を破った！', '長打コース！'], u))];
  return [announcer(pick(['抜けた！', '落ちた、ヒットコース！'], u))];
}

/** 投球動作に入ったところ。count は投球の前のカウント。 */
export function pitchLines(count: { balls: number; strikes: number }, onBase: boolean, u: number): Line[] {
  if (count.balls === 3 && count.strikes === 2) return [announcer('フルカウントから、投げた。')];
  if (count.strikes === 2) return [announcer(pick(['追い込んで、次の球。', 'あと1球。投げた。'], u))];
  return [announcer(onBase ? pick(['セットポジションから、投げた。', 'ランナーを見て、投げた。'], u) : pick(['振りかぶって、投げた。', 'ピッチャー、投げました。'], u))];
}

/** 判定のひとこと（ボール・ストライクなど）。球速と球種を添える。 */
export const pitchCallLines = (text: string, kmh: number, type: string): Line[] => [announcer(`${text}。${kmh}キロ、${type}。`)];

/** 走者がスタートしたところ。bases は走る走者の元の塁。 */
export const stealStartLines = (bases: readonly number[]): Line[] => [announcer(bases.length > 1 ? 'ダブルスチール！' : bases[0] === 2 ? 'ランナー、三塁へ走った！' : 'ランナー、走った！')];

/** 捕手の送球。base は投げる先の塁。 */
export const stealThrowLines = (base: number): Line[] => [announcer(`キャッチャー、${base === 3 ? '三塁' : '二塁'}へ送球！`)];

/** 結果の文を読み上げやすくする（全角の空白は間にする）。 */
const spoken = (text: string) => text.replace(/(\d+)m/g, '$1メートル').replace(/　/g, '、');

/** 結果のひとこと。話すほどの結果でなければ空。u1 は言い回し、u2 は解説が続くかに使う。 */
export function resultLines(message: MatchMessage, batter: string, u1: number, u2: number): Line[] {
  const { text, kind } = message;
  if (/盗|ダブルスチール/.test(text)) {
    const safe = text.includes('成功');
    return [announcer(spoken(text.replace(/（.*）/, ''))), ...(u2 < 0.6 ? [analyst(safe ? pick(['いいスタートでした。', 'バッテリーの隙を突きましたね。'], u1) : pick(['いい送球でしたね。', 'キャッチャーの肩が光りました。'], u1))] : [])];
  }
  if (text.includes('牽制')) {
    if (kind === 'out') return [announcer('牽制球、タッチ！　アウト！'), analyst(pick(['うまい牽制でした。ランナーは戻れませんでしたね。', '完全に逆を突きました。'], u1))];
    return u2 < 0.35 ? [analyst(pick(['ランナーを警戒していますね。', '足のあるランナーですから、簡単には走らせません。'], u1))] : [];
  }
  if (text.startsWith('申告敬遠')) {
    return [announcer(text.includes('押し出し') ? '申告敬遠で押し出し！' : 'ここは申告敬遠です。'), ...(u2 < 0.6 ? [analyst(pick(['次のバッターとの勝負を選びましたね。', '一塁を埋めて、守りやすくしました。'], u1))] : [])];
  }
  if (text.includes('ホームラン')) {
    const big = text.includes('特大');
    return [announcer(`${batter}、${spoken(text)}`), analyst(pick(big ? ['とんでもない飛距離です。', '打った瞬間でしたね。規格外の一発です。', 'スタンドの上段まで運びました。'] : ['完璧に捉えましたね。', '甘い球を逃しませんでした。', 'いいスイングでした。'], u1))];
  }
  if (kind === 'run') return [announcer(`${spoken(text)}`), ...(u2 < 0.6 ? [analyst(pick(['大きな得点ですね。', 'よくつなぎました。'], u1))] : [])];
  if (kind === 'hit') return [announcer(`${batter}、${spoken(text)}`), ...(u2 < 0.3 ? [analyst(pick(['うまく打ちましたね。', '逆らわないバッティングでした。'], u1))] : [])];
  if (kind === 'out') return [announcer(spoken(text)), ...(text.includes('三振') && u2 < 0.4 ? [analyst(pick(['最後はいい球でした。', 'バッターは手が出ませんでしたね。'], u1))] : [])];
  return [];
}
