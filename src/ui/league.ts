// オフシーズンで次の年へ進めたリーグを端末に保存する：いまの年と名簿、オフの動き、進めた年のシーズンの記録と名簿。
// 保存が無ければ、球団データ（teams.json）の初年度のまま。
import type { Season } from '../core/history.ts';
import type { OffseasonMove } from '../core/offseason.ts';
import type { TeamData } from '../core/teams.ts';

const KEY = 'yakyu-no-ojikan.league';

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
    return raw ? JSON.parse(raw) as League : null;
  } catch {
    return null;
  }
}

export function saveLeague(league: League) {
  localStorage.setItem(KEY, JSON.stringify(league));
}

const CLUBS_KEY = 'yakyu-no-ojikan.clubs';
const SETTINGS_KEY = 'yakyu-no-ojikan.settings';

/**
 * 球団の顔ぶれ（teams.json の球団 id）が前に遊んだときと変わっていたら、前の球団で進めたリーグ・ペナント・途中の試合を消す。
 * 設定は残し、選んでいた球団と相手がもういなければ消して既定に戻す。消したら true。
 */
export function resetIfClubsChanged(ids: string[]): boolean {
  try {
    const signature = [...ids].sort().join(',');
    if (localStorage.getItem(CLUBS_KEY) === signature) return false;
    const stale = Object.keys(localStorage).filter((k) => k.startsWith('yakyu-no-ojikan.') && k !== CLUBS_KEY && k !== SETTINGS_KEY);
    for (const k of stale) localStorage.removeItem(k);
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      // 打順の編集と年度も前の球団・リーグのものなので消す。
      const { team, opponent, lineups: _lineups, year: _year, ...rest } = JSON.parse(raw) as Record<string, unknown>;
      const keep = { ...rest, ...(ids.includes(team as string) ? { team } : {}), ...(ids.includes(opponent as string) ? { opponent } : {}) };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(keep));
    }
    localStorage.setItem(CLUBS_KEY, signature);
    return stale.length > 0;
  } catch {
    return false;
  }
}
