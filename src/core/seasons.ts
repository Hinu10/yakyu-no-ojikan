// 選べる年度。いまのシーズン（SEASON_YEAR）はペナントの試合、過去の年度は記録に残らない練習試合で、その年の終わりの顔ぶれで戦う。
// 過去の年度は、オフシーズンで次の年へ進めたときに保存した名簿だけ（最初のシーズンの前の年はない）。
import { SEASON_YEAR } from './pennant.ts';
import type { TeamData } from './teams.ts';

/** オフシーズンで次の年へ進めた年の名簿（その年の終わりの名簿。練習試合に使う）。 */
const archived = new Map<number, TeamData[]>();
export function addArchivedRosters(year: number, teams: TeamData[]) {
  archived.set(year, teams);
}

/** 選べる年度（新しい順）：いまのシーズンと、オフシーズンで進めた年。 */
export function seasonYears(): number[] {
  return [SEASON_YEAR, ...[...archived.keys()].filter((y) => y < SEASON_YEAR).sort((a, b) => b - a)];
}

/** その年度の球団。いまのシーズンならそのまま、名簿のない年もいまの球団。 */
export function teamsOf(year: number, teams: TeamData[]): TeamData[] {
  if (year === SEASON_YEAR) return teams;
  return archived.get(year) ?? teams;
}

/** その年度の名簿があるか（いまのシーズンと、オフシーズンで進めた年）。 */
export const hasRoster = (year: number) => year === SEASON_YEAR || archived.has(year);

/** いまのシーズン（ペナントに数える試合）か。 */
export const isCurrentSeason = (year: number) => year === SEASON_YEAR;
