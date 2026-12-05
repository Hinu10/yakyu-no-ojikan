import { STORAGE_PREFIX } from '../gameInfo.ts';
// ペナントレースの経過（順位・通算成績）を端末に保存する。計算は core/pennant.ts。
import { earnedRunAverage, type BattingLine, type PitchingLine } from '../core/gameState.ts';
import { calendarDay, emptyPennant, type Pennant } from '../core/pennant.ts';
import { SEASON_YEAR } from '../core/pennant.ts';

// 年度を変えても前年の端末内のペナントを次の年へ持ち越さない（年はオフシーズンで進むので、読むたびに決める）。
const key = () => `${STORAGE_PREFIX}.pennant.${SEASON_YEAR}`;
export type SeasonStats = Record<string, BattingLine>;
export type SeasonPitching = Record<string, PitchingLine>;

export function loadPennant(): Pennant {
  try {
    const raw = localStorage.getItem(key());
    if (raw) {
      const saved = JSON.parse(raw) as Pennant;
      // 旧保存の試合日番号を、移動日を含む暦日に読み替える。勝敗と成績には触れない。
      if (!saved.calendarVersion && saved.pitched) saved.pitched = Object.fromEntries(Object.entries(saved.pitched).map(([id, list]) => [id, list.map((x) => ({ ...x, day: calendarDay(x.day) }))]));
      return { ...emptyPennant(), ...saved, calendarVersion: 2, scheduleVersion: saved.scheduleVersion };
    }
  } catch {
    // 読めなければ開幕から。
  }
  return emptyPennant();
}

export function savePennant(p: Pennant) {
  try {
    localStorage.setItem(key(), JSON.stringify(p));
  } catch {
    // 保存できなくても遊べる。
  }
}

/** 打率の表記（.285、1.000）。打数 0 は「-.---」。 */
export function formatAverage(l: BattingLine): string {
  if (!l.ab) return '-.---';
  return (l.h / l.ab).toFixed(3).replace(/^0/, '');
}

/** 防御率の表記（3.25）。投球回 0 は「-.--」。 */
export function formatEra(l: PitchingLine): string {
  const era = earnedRunAverage(l);
  return era === null ? '-.--' : era.toFixed(2);
}

/** 投球回の表記（5回1/3）。 */
export function formatInnings(outs: number): string {
  const whole = Math.floor(outs / 3);
  const rest = outs % 3;
  return rest ? `${whole}回${rest}/3` : `${whole}回`;
}
