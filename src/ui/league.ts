import { STORAGE_PREFIX } from '../gameInfo.ts';
// オフシーズンで次の年へ進めたリーグを端末に保存する：いまの年と名簿、オフの動き、進めた年のシーズンの記録と名簿。
// 保存が無ければ、球団データ（teams.json）の最初の年のまま。
import type { Season } from '../core/history.ts';
import type { OffseasonMove } from '../core/offseason.ts';
import type { TeamData } from '../core/teams.ts';

const KEY = `${STORAGE_PREFIX}.league`;

export interface League {
  /** いまのシーズンの年。 */
  year: number;
  /** いまのシーズンの名簿。 */
  teams: TeamData[];
  /** 直前のオフシーズンの動き。 */
  moves: OffseasonMove[];
  /** 年ごとのオフの動き（キーは翌シーズンの年）。 */
  movesByYear?: Record<number, OffseasonMove[]>;
  /** オフシーズンで進めた年のシーズンの記録（新しい年が先）。 */
  seasons: Season[];
  /** オフシーズンで進めた年の、その年の名簿（練習試合に使う）。 */
  rosters: Record<number, TeamData[]>;
  /** 選手ごとの1軍の年数（FA 権の計算に使う）。 */
  service?: Record<string, number>;
}

export function loadLeague(): League | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as League) : null;
  } catch {
    return null;
  }
}

export function saveLeague(league: League) {
  localStorage.setItem(KEY, JSON.stringify(league));
}
