// ポストシーズン。両リーグのCSを勝ち上がった2球団で、クラウンシリーズを1試合ずつ戦う。
// 旧保存データの第8戦打ち切りだけは互換性のため残す。
import { addLines, addPitchingLines, emptyLine, emptyPitchingLine, type BattingLine, type GameState, type PitchingLine } from './gameState.ts';
import { emptyRecord, leagues, seasonOver, standings, winPct, SEASON_YEAR, type GameResult, type Pennant } from './pennant.ts';
import { Match } from './match.ts';
import { roleOf, type PitcherRole, type TeamData } from './teams.ts';

/** 日本シリーズにあたる、両リーグのファイナルを勝ち上がった球団どうしのシリーズ。 */
export const SERIES_NAME = 'クラウンシリーズ';
/** 先に4勝したほうが優勝。 */
export const SERIES_WINS = 4;
/** 旧保存データの打ち切り回数。新しいシリーズは4勝するまで続く。 */
export const SERIES_MAX_GAMES = 8;

export interface SeriesGame extends GameResult {
  /** 何戦目か（1 から）。 */
  n: number;
  /** 先攻・後攻のイニングごとの得点と安打。以前の保存データや過去のシーズンの記録には無い。 */
  innings?: [number[], number[]];
  hits?: [number, number];
  /** その試合の打者ごと（id）の成績。打席に入った順に並ぶ。 */
  batting?: Record<string, BattingLine>;
}

/** リーグのファイナル（リーグ優勝チームにアドバンテージ1勝）。結果だけを残す。 */
export interface FinalResult {
  league: string;
  winner: string;
  loser: string;
  /** 勝ち上がった球団と敗れた球団の勝ち数（アドバンテージを含む）。 */
  wins: [number, number];
  advantage?: number;
}

export interface FirstStageResult {
  league: string;
  winner: string;
  loser: string;
  wins: [number, number];
}

export interface Postseason {
  /** 2: 第8戦以降も決着まで行う。省略は旧保存データの方式。 */
  rulesVersion?: 2;
  firstStages?: FirstStageResult[];
  finals: FinalResult[];
  /** クラウンシリーズの2球団。first が第1・2・6・7戦の本拠地。新ルールでは第8戦も first。 */
  first: string;
  second: string;
  games: SeriesGame[];
  /** シリーズの選手ごと（id）の成績。シーズンの成績とは別に数える。以前の保存データには無い。 */
  batting?: Record<string, BattingLine>;
  pitching?: Record<string, PitchingLine>;
  /** 成績に出てくる選手の名前と球団。 */
  players?: Record<string, { name: string; team: string; role?: PitcherRole }>;
}

/** n 戦目の本拠地。 */
export const seriesHome = (ps: Postseason, n: number) => ([1, 2, 6, 7].includes(n) || (ps.rulesVersion === 2 && n >= 8 && n % 2 === 0) ? ps.first : ps.second);

export interface SeriesStatus {
  /** first・second の勝ち数。 */
  wins: [number, number];
  ties: number;
  /** 決まっていなければ null。 */
  winner: string | null;
  /** 次の試合（終わっていれば null）。 */
  next: { n: number; away: string; home: string } | null;
}

export function seriesStatus(ps: Postseason): SeriesStatus {
  const wins: [number, number] = [0, 0];
  let ties = 0;
  for (const g of ps.games) {
    if (g.awayRuns === g.homeRuns) ties++;
    else wins[(g.awayRuns > g.homeRuns ? g.away : g.home) === ps.first ? 0 : 1]++;
  }
  const played = ps.games.length;
  const over = Math.max(...wins) >= SERIES_WINS || (ps.rulesVersion !== 2 && played >= SERIES_MAX_GAMES);
  // 旧保存だけは第8戦で打ち切る。新ルールは4勝まで続ける。
  const winner = over ? (wins[0] >= wins[1] ? ps.first : ps.second) : null;
  if (over) return { wins, ties, winner, next: null };
  const n = played + 1;
  const home = seriesHome(ps, n);
  return { wins, ties, winner, next: { n, home, away: home === ps.first ? ps.second : ps.first } };
}

/** 終わった試合をシリーズに足す。試合の状態 s を渡せば、イニングごとの得点と選手の成績も残す。シリーズが終わっていれば足さない。 */
export function addSeriesGame(ps: Postseason, g: GameResult, s?: GameState): Postseason {
  const { next } = seriesStatus(ps);
  if (!next) return ps;
  if (!s) return { ...ps, games: [...ps.games, { n: next.n, ...g }] };
  const game: SeriesGame = { n: next.n, ...g, innings: [[...s.teams[0].runsByInning], [...s.teams[1].runsByInning]], hits: [s.teams[0].hits, s.teams[1].hits], batting: structuredClone(s.batting) };
  const batting = { ...ps.batting };
  const pitching = { ...ps.pitching };
  const players = { ...ps.players };
  for (const [id, line] of Object.entries(s.batting)) batting[id] = addLines(batting[id] ?? emptyLine(), { ...line, g: 1 });
  for (const [id, line] of Object.entries(s.pitching)) pitching[id] = addPitchingLines(pitching[id] ?? emptyPitchingLine(), { ...line, g: 1 });
  for (const t of s.teams) {
    for (const p of t.team.batters) if (s.batting[p.id]) players[p.id] = { name: p.name, team: t.team.id };
    for (const p of t.team.pitchers) if (s.batting[p.id] || s.pitching[p.id]) players[p.id] = { name: p.name, team: t.team.id, role: roleOf(p) };
  }
  return { ...ps, games: [...ps.games, game], batting, pitching, players };
}

/**
 * クラウンシリーズを始める。新しい完了済みシーズンならCSを行い、年度で最初の本拠地を決める。
 * 試験用など未完了のシーズンは渡されたファイナルかリーグ首位を使う。
 */
export function startPostseason(p: Pennant, teams: TeamData[], finals: FinalResult[] = []): Postseason {
  const played = !finals.length && seasonOver(p, teams) ? playClimaxSeries(p, teams) : { firstStages: [] as FirstStageResult[], finals };
  const [a, b] = leagues(teams).map((l) => played.finals.find((f) => f.league === l.name)?.winner ?? standings(p, l.teams)[0].team.id);
  const pct = (id: string) => winPct(p.teams[id] ?? emptyRecord());
  // 偶数年はサンライズ・リーグの本拠地から。以後は年度ごとに交替する。
  const hostLeague = SEASON_YEAR % 2 === 0 ? 'サンライズ・リーグ' : 'サンセット・リーグ';
  const home = teams.find((t) => t.id === a)?.league === hostLeague ? a : b;
  const [first, second] = seasonOver(p, teams) ? [home, home === a ? b : a] : pct(a) >= pct(b) ? [a, b] : [b, a];
  return { rulesVersion: 2, firstStages: played.firstStages, finals: played.finals, first, second, games: [] };
}

/** CSはレギュラーシーズンと別に9回制で行い、勝敗だけを保存する。 */
export function playClimaxSeries(p: Pennant, teams: TeamData[]): { firstStages: FirstStageResult[]; finals: FinalResult[] } {
  const firstStages: FirstStageResult[] = [];
  const finals: FinalResult[] = [];
  const find = (id: string) => teams.find((t) => t.id === id)!;
  for (const league of leagues(teams)) {
    const rows = standings(p, league.teams);
    const [leader, second, third] = rows.map((r) => r.team);
    let seed = SEASON_YEAR * 1000 + teams.findIndex((t) => t.id === leader.id) * 31;
    const play = (away: string, home: string) => {
      const m = new Match({ away: find(away), home: find(home), innings: 9, mode: 'auto', seed: seed++ });
      m.skipToEnd();
      return m.state.winner === null ? null : m.state.winner === 1 ? home : away;
    };
    const fs: [number, number] = [0, 0];
    for (let n = 0; n < 3 && fs[0] < 2 && fs[1] < 2; n++) {
      const winner = play(third.id, second.id);
      if (winner === second.id) fs[0]++;
      else if (winner === third.id) fs[1]++;
    }
    const challenger = fs[0] >= fs[1] ? second : third;
    firstStages.push({ league: league.name, winner: challenger.id, loser: challenger === second ? third.id : second.id, wins: challenger === second ? fs : [fs[1], fs[0]] });
    const gap = standings(p, league.teams).find((r) => r.team.id === challenger.id)!.gamesBehind;
    const advantage = gap >= 10 || winPct(p.teams[challenger.id] ?? emptyRecord()) < 0.5 ? 2 : 1;
    const wins: [number, number] = [advantage, 0];
    const target = advantage === 2 ? 5 : 4;
    const max = advantage === 2 ? 7 : 6;
    for (let n = 0; n < max && wins[0] < target && wins[1] < target; n++) {
      const winner = play(challenger.id, leader.id);
      if (winner === leader.id) wins[0]++;
      else if (winner === challenger.id) wins[1]++;
    }
    const champion = wins[0] >= wins[1] ? leader : challenger;
    finals.push({ league: league.name, winner: champion.id, loser: champion === leader ? challenger.id : leader.id, wins: champion === leader ? wins : [wins[1], wins[0]], advantage });
  }
  return { firstStages, finals };
}
