// 雨天中止と振替試合。屋外の球場（ドームでない本拠地）の試合は、たまに雨で中止になる。
// 中止になった試合は postponed に残し、どこかの球団が規定の試合数を終えたあと（振替の期間）にまとめて行う。
// 規定の試合数を終えた球団は振替の期間には試合をしない。
import { parkOf } from './field.ts';
import { emptyRecord, gamesPlayed, pairOthers, SEASON_GAMES, type Pennant } from './pennant.ts';
import type { TeamData } from './teams.ts';

/** 屋外の球場の試合が雨で中止になる確率（NPB の屋外球場で、シーズンに数試合）。 */
export const RAIN_CHANCE = 0.04;

/** その日、home の本拠地での試合が雨で中止になるか。ドームと振替の期間は中止にしない。 */
export function rainedOut(p: Pennant, teams: TeamData[], home: string, random: () => number = Math.random): boolean {
  if (parkOf(home).dome || makeupPeriod(p, teams)) return false;
  return random() < RAIN_CHANCE;
}

/**
 * 残りは振替試合だけの期間か：どこかの球団が規定の試合数を終えたか、確定日程の日をすべて過ぎた
 * （屋外の球場が多いと、全球団が中止を抱えたまま日程の最後の日を迎えることがある）。
 */
export const makeupPeriod = (p: Pennant, teams: TeamData[]) =>
  (p.scheduleVersion === 2 && p.day >= SEASON_GAMES) || teams.some((t) => gamesPlayed(p.teams[t.id] ?? emptyRecord()) >= SEASON_GAMES);

/** 中止になった試合（先攻・後攻）を振替に残す。 */
export const postpone = (p: Pennant, away: string, home: string): Pennant => ({ ...p, postponed: [...(p.postponed ?? []), [away, home]] });

/** 振替に残っている a と b の試合を1つ消す（行ったとき）。先攻・後攻は問わない。 */
export function clearPostponed(p: Pennant, a: string, b: string): Pennant {
  const list = p.postponed ?? [];
  const i = list.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
  return i < 0 ? p : { ...p, postponed: [...list.slice(0, i), ...list.slice(i + 1)] };
}

/** 振替の期間のその日の試合：振替に残っている試合を、busy の球団と重ならず、1球団1試合になるよう古い順に組む。 */
export function makeupPairs(p: Pennant, teams: TeamData[], busy: string[] = []): [TeamData, TeamData][] {
  const used = new Set(busy);
  const out: [TeamData, TeamData][] = [];
  const find = (id: string) => teams.find((t) => t.id === id);
  for (const [away, home] of p.postponed ?? []) {
    const a = find(away);
    const h = find(home);
    if (!a || !h || used.has(away) || used.has(home)) continue;
    used.add(away);
    used.add(home);
    out.push([a, h]);
  }
  return out;
}

/** あなたの球団の振替試合の相手（無ければ null）。 */
export function makeupOpponent(p: Pennant, mine: string): { opponent: string; home: boolean } | null {
  const pair = (p.postponed ?? []).find(([a, h]) => a === mine || h === mine);
  return pair ? { opponent: pair[0] === mine ? pair[1] : pair[0], home: pair[1] === mine } : null;
}

/**
 * その日に行う、busy の球団（あなたの試合）以外の試合。ふだんは pairOthers で組み、屋外の球場の試合はたまに雨で中止にして振替に残す。
 * 振替の期間は振替に残った試合だけ（行う試合は、終わったら clearPostponed で消す）。
 */
export function dayGames(p: Pennant, teams: TeamData[], busy: string[], random: () => number = Math.random): { games: [TeamData, TeamData][]; pennant: Pennant } {
  if (makeupPeriod(p, teams)) return { games: makeupPairs(p, teams, busy), pennant: p };
  const games: [TeamData, TeamData][] = [];
  for (const [away, home] of pairOthers(p, teams, busy, random)) {
    if (rainedOut(p, teams, home.id, random)) p = postpone(p, away.id, home.id);
    else games.push([away, home]);
  }
  return { games, pennant: p };
}
