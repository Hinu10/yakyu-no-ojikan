import { SEASON_YEAR } from './pennant.ts';
import type { TeamData } from './teams.ts';

const archived = new Map<number, TeamData[]>();

export function addArchivedRosters(year: number, teams: TeamData[]) {
  archived.set(year, teams);
}

export function seasonYears(): number[] {
  return [SEASON_YEAR, ...archived.keys()].sort((a, b) => b - a);
}

export const isCurrentSeason = (year: number) => year === SEASON_YEAR;
export const hasRoster = (year: number) => isCurrentSeason(year) || archived.has(year);
export const teamsOf = (year: number, teams: TeamData[]): TeamData[] => archived.get(year) ?? teams;
