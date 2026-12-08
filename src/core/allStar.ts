// オールスター。シーズンの中断期間に、2つの選抜チーム（1リーグなら東軍・西軍、2リーグなら両リーグ）が2試合を行う。成績はシーズンに足さない。
import type { GameState } from './gameState.ts';
import { Match } from './match.ts';
import { leagues, type Pennant } from './pennant.ts';
import { registeredTeam } from './registration.ts';
import { isForeign, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';
import type { LineupPosition } from './types.ts';

export interface AllStarGame {
  n: number;
  /** 先攻・後攻の選抜（東軍・西軍、またはリーグ）の名前。 */
  away: string;
  home: string;
  awayRuns: number;
  homeRuns: number;
  /** その試合の最も活躍した打者。 */
  mvp: { name: string; team: string } | null;
}

export interface AllStarResult {
  games: AllStarGame[];
  /** 選ばれた選手の名前（選抜ごと）。 */
  selected: Record<string, string[]>;
}

const POSITIONS: LineupPosition[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
const BENCH = 6;
const FOREIGN_MAX = 4;
const PITCHING = { starter: 4, reliever: 4, closer: 2 };

const batterVotes = (p: Pennant, b: Batter) => {
  const l = p.batting[b.id];
  return b.meet + b.power + (l ? l.h * 0.4 + l.hr * 1.5 + l.rbi * 0.3 : 0);
};
const pitcherVotes = (p: Pennant, x: Pitcher) => {
  const l = p.pitching[x.id];
  return x.control + x.breaking + (l ? l.w * 4 + (l.sv ?? 0) * 2 + (l.hld ?? 0) + l.so * 0.15 : 0);
};

/** リーグの選抜チーム。id は首位の球団のもの（球場を借りるため）で、名前だけ変える。 */
export function allStarTeam(p: Pennant, name: string, teams: TeamData[]): TeamData {
  const rosters = teams.map((t) => registeredTeam(t, p.registrations[t.id], p.day));
  const healthy = <P extends { injured?: number }>(p: P) => p.injured === undefined;
  const allB = rosters.flatMap((t) => t.batters).filter(healthy).sort((a, b) => batterVotes(p, b) - batterVotes(p, a));
  const allP = rosters.flatMap((t) => t.pitchers).filter(healthy).sort((a, b) => pitcherVotes(p, b) - pitcherVotes(p, a));
  const batters: Batter[] = [];
  const pitchers: Pitcher[] = [];
  const foreign = () => [...batters, ...pitchers].filter(isForeign).length;
  const ok = (x: Batter | Pitcher) => !isForeign(x) || foreign() < FOREIGN_MAX;
  for (const pos of POSITIONS) {
    const pick = allB.find((b) => b.position === pos && ok(b)) ?? allB.find((b) => b.position === pos);
    if (pick) batters.push(pick);
  }
  const dh = allB.find((b) => !batters.includes(b) && ok(b));
  if (dh) batters.push(dh);
  for (const b of allB) if (batters.length < POSITIONS.length + 1 + BENCH && !batters.some((x) => x.id === b.id) && ok(b)) batters.push(b);
  for (const role of ['starter', 'reliever', 'closer'] as const) {
    for (const x of allP.filter((y) => roleOf(y) === role && ok(y)).slice(0, PITCHING[role])) pitchers.push(x);
  }
  const lineup = batters.slice(0, POSITIONS.length + 1).sort((a, b) => b.meet + b.power - (a.meet + a.power)).map((b) => b.id);
  const first = pitchers.find((x) => roleOf(x) === 'starter') ?? pitchers[0];
  return { ...teams[0], nameJa: `${name}選抜`, shortName: name.replace('・リーグ', ''), batters, pitchers, lineup, dh: dh?.id, startingPitcher: first.id, farm: { batters: [], pitchers: [] }, development: { batters: [], pitchers: [] } };
}

function gameMvp(s: GameState, teams: TeamData[]): AllStarGame['mvp'] {
  const value = (id: string) => {
    const l = s.batting[id];
    return l.hr * 3 + l.h + l.rbi;
  };
  const best = Object.keys(s.batting).sort((a, b) => value(b) - value(a))[0];
  if (!best || !value(best)) return null;
  const team = teams.find((t) => [...t.batters, ...(t.farm?.batters ?? [])].some((b) => b.id === best));
  const name = s.teams.flatMap((t) => t.team.batters).find((b) => b.id === best)?.name;
  return name ? { name, team: team?.id ?? '' } : null;
}

/**
 * オールスターで戦う2つの組。2リーグならリーグどうし、1リーグなら本拠地の東西で分ける
 * （teams.json は北から並んでいるので、前半が東軍、後半が西軍）。
 */
export function allStarSides(teams: TeamData[]): [{ name: string; teams: TeamData[] }, { name: string; teams: TeamData[] }] {
  const ls = leagues(teams);
  if (ls.length >= 2) return [ls[0], ls[1]];
  const half = Math.ceil(teams.length / 2);
  return [{ name: '東軍', teams: teams.slice(0, half) }, { name: '西軍', teams: teams.slice(half) }];
}

/** オールスターの2試合を行う。 */
export function playAllStar(p: Pennant, teams: TeamData[], seed: number): AllStarResult {
  const [a, b] = allStarSides(teams);
  const stars = [allStarTeam(p, a.name, a.teams), allStarTeam(p, b.name, b.teams)];
  const games = [0, 1].map((i): AllStarGame => {
    const [away, home] = i ? stars : [stars[1], stars[0]];
    const m = new Match({ away, home, innings: 9, extraInnings: 0, mode: 'auto', difficulty: 'normal', seed: seed + i });
    m.skipToEnd();
    const s = m.state;
    const runs = (t: number) => s.teams[t].runsByInning.reduce((x, y) => x + y, 0);
    return { n: i + 1, away: away === stars[0] ? a.name : b.name, home: home === stars[0] ? a.name : b.name, awayRuns: runs(0), homeRuns: runs(1), mvp: gameMvp(s, teams) };
  });
  return { games, selected: { [a.name]: [...stars[0].batters, ...stars[0].pitchers].map((x) => x.name), [b.name]: [...stars[1].batters, ...stars[1].pitchers].map((x) => x.name) } };
}
