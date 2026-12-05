// 場内アナウンス（ウグイス嬢）のせりふ。区切りごとに1つのせりふにして、間を置いてゆっくり読む。
import type { Line } from './commentary.ts';
import type { LineupPosition } from './types.ts';

const POSITION_CALL: Record<LineupPosition, string> = {
  P: 'ピッチャー',
  C: 'キャッチャー',
  '1B': 'ファースト',
  '2B': 'セカンド',
  '3B': 'サード',
  SS: 'ショート',
  LF: 'レフト',
  CF: 'センター',
  RF: 'ライト',
  DH: '指名打者'
};

export interface Announced {
  name: string;
  number: number;
}

const pa = (...texts: string[]): Line[] => texts.map((text) => ({ speaker: 'pa', text }));
/** 場内アナウンスは名字だけで呼ぶ（外国人選手は登録名のまま）。 */
const surname = (name: string) => name.split(' ')[0];
const numberCall = (n: number) => `背番号、${n}。`;

/** 打者の紹介。背番号はその試合の最初の打席だけ読む。 */
export function batterAnnounce(order: number, position: LineupPosition, p: Announced, first: boolean): Line[] {
  return pa(`${order}番、`, `${POSITION_CALL[position]}、`, `${surname(p.name)}。`, ...(first ? [numberCall(p.number)] : []));
}

/** 代打。 */
export const pinchHitterAnnounce = (out: Announced, sub: Announced): Line[] =>
  pa('バッター、', `${surname(out.name)}に代わりまして、`, `${surname(sub.name)}。`, 'バッターは、', `${surname(sub.name)}。`, numberCall(sub.number));

/** 投手交代。 */
export const relieverAnnounce = (out: Announced, sub: Announced): Line[] =>
  pa('ピッチャー、', `${surname(out.name)}に代わりまして、`, `${surname(sub.name)}。`, 'ピッチャーは、', `${surname(sub.name)}。`, numberCall(sub.number));
