import { FIRST_SEASON } from '../game.ts';
// ペナントレース。球団の勝敗と、選手の通算成績（打撃・投手）を積み上げ、順位表とタイトル争いを作る。
// 保存は ui/season.ts。ここは計算だけ。

import { addLines, addPitchingLines, battingAverage, earnedRunAverage, emptyLine, emptyPitchingLine, onBasePct, score, type BattingLine, type GameState, type PitchingLine } from './gameState.ts';
import { nextConditions, type Conditions } from './condition.ts';
import { addNotices, rosterMoves, syncRoster, type Notice, type Registrations } from './registration.ts';
import { allBatters, allPitchers, isStarBatter, type TeamData } from './teams.ts';
import type { Postseason } from './postseason.ts';
import type { AllStarResult } from './allStar.ts';
import type { MiniLeague } from './farm.ts';
import type { Transfer } from './transfers.ts';
import { recordUsage, type PitchingUsage } from './rest.ts';

/** 1シーズンの試合数（各球団）。1リーグ6球団で、ほかの5球団と6試合ずつ（3連戦を2回ずつ）。 */
export const SEASON_GAMES = 30;
/**
 * いま遊んでいるシーズンの年。前の年までの結果は core/history.ts（src/data/history.json）と、オフシーズンで進めた年の端末内の記録（ui/league.ts）。
 * オフシーズンで次の年へ進めたら、起動時に setSeasonYear で変える。
 */
export let SEASON_YEAR = FIRST_SEASON;
export function setSeasonYear(year: number) {
  SEASON_YEAR = year;
}
/** 交流戦の期間（何日目から何日間か。日は0から数える）。1リーグなので交流戦はない（2リーグに戻すときのために仕組みは残す）。 */
export const INTERLEAGUE = { from: 0, days: 0 };
/** その日（day 日目、0 から）が交流戦か。 */
export const isInterleague = (day: number) => day >= INTERLEAGUE.from && day < INTERLEAGUE.from + INTERLEAGUE.days;

/** オールスターは、この節のあと。前後を合わせて4日の中断が入る。 */
export const ALL_STAR = { afterDay: 21, breakDays: 4 };

/** リーグごとの球団（teams.json に出てくる順）。 */
export function leagues(teams: TeamData[]): { name: string; teams: TeamData[] }[] {
  const names = [...new Set(teams.map((t) => t.league))];
  return names.map((name) => ({ name, teams: teams.filter((t) => t.league === name) }));
}

/** その球団と同じリーグの球団。 */
export const leagueTeams = (teams: TeamData[], id: string) => {
  const league = teams.find((t) => t.id === id)?.league;
  return teams.filter((t) => t.league === league);
};

export interface TeamRecord {
  w: number;
  l: number;
  t: number;
  /** 得点・失点。 */
  rs: number;
  ra: number;
  /** 消化した規定イニングの合計。規定打席・規定投球回の計算に使う。 */
  innings: number;
}

/** 交流戦の成績。TQB のために、攻撃と守備のアウト数も持つ。 */
export interface InterleagueRecord extends TeamRecord {
  outsFor: number;
  outsAgainst: number;
}

/** 1試合の結果（他球場の結果の表示に使う）。 */
export interface GameResult {
  away: string;
  home: string;
  awayRuns: number;
  homeRuns: number;
}

export interface Pennant {
  /** 2: 確定日程（いまは30試合）。省略した旧保存は従来の組み合わせを継続する。 */
  scheduleVersion?: 2;
  /** 投手の登板日を移動日込みの暦日に変換済み。 */
  calendarVersion?: 2;
  teams: Record<string, TeamRecord>;
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  /** 対戦した回数（キーは球団 id を並べたもの）。他球場の組み合わせを決めるのに使う。 */
  meetings: Record<string, number>;
  /** 直近の節の結果。 */
  lastRound: GameResult[];
  /** 選手の調子（選手 id ごと、-1〜1）。1節ごとに変わる。 */
  condition: Conditions;
  /** 消化した節（日）の数。 */
  day: number;
  /** 球団ごとの出場選手登録（無い球団は開幕時のまま）。 */
  registrations: Registrations;
  /** 公示（古い順）。 */
  notices: Notice[];
  /** シーズンが終わったあとのファイナルとダイヤモンドシリーズ。無ければまだ始まっていない。 */
  postseason?: Postseason;
  /** 直近の節に投げた投手（連投・登板間隔の休みに使う。core/rest.ts）。以前の保存には無い。 */
  pitched?: PitchingUsage;
  /** 雨で中止になり、まだ行っていない試合（先攻・後攻）。core/rain.ts。 */
  postponed?: [string, string][];
  /** 対戦の勝ち数（キーは「勝った球団|負けた球団」）。順位の同率判定に使う。 */
  headToHead?: Record<string, number>;
  /** 交流戦の成績。 */
  interleague?: Record<string, InterleagueRecord>;
  /** 前年の順位（同率の最後の決め手）。 */
  prevRank?: Record<string, number>;
  allStar?: AllStarResult;
  /** 2軍の公式戦。 */
  farm?: MiniLeague;
  /** 開幕前のオープン戦。 */
  preseason?: MiniLeague;
  /** シーズン中の移籍。起動時に名簿へ当て直す。 */
  transfers?: Transfer[];
  /** 最初の公式戦を開始した。旧保存では「開幕」ボタンを押した状態。 */
  opened?: true;
}

/** 開幕したか。旧保存でも、すでに公式戦を進めていれば開幕済み。 */
export const seasonOpened = (p: Pennant): boolean => !!p.opened || p.day > 0;

export const emptyPennant = (): Pennant => ({ scheduleVersion: 2, calendarVersion: 2, teams: {}, batting: {}, pitching: {}, meetings: {}, lastRound: [], condition: {}, day: 0, registrations: {}, notices: [] });
export const emptyRecord = (): TeamRecord => ({ w: 0, l: 0, t: 0, rs: 0, ra: 0, innings: 0 });

const pairKey = (a: string, b: string) => [a, b].sort().join('|');
/** 原則3連戦。交流戦の開始・終了は3試合単位に揃えてある。 */
export const CARD_GAMES = 3;
/** 2カード（6試合）ごとに1日、移動と休養の日を挟む。 */
export const calendarDay = (gameDay: number) => gameDay + Math.floor(gameDay / (CARD_GAMES * 2)) + (gameDay >= ALL_STAR.afterDay ? ALL_STAR.breakDays : 0);
export const gamesPlayed = (r: TeamRecord) => r.w + r.l + r.t;
/** 勝率（引き分けは数えない）。 */
export const winPct = (r: TeamRecord) => (r.w + r.l ? r.w / (r.w + r.l) : 0);

/** 全球団が規定の試合数を終えたらシーズン終了。 */
export function seasonOver(p: Pennant, teams: TeamData[]): boolean {
  return teams.every((t) => gamesPlayed(p.teams[t.id] ?? emptyRecord()) >= SEASON_GAMES);
}

/** 終わった試合を足した新しいペナントを返す。 */
export function addGame(p: Pennant, s: GameState): Pennant {
  const next: Pennant = { ...p, teams: { ...p.teams }, batting: { ...p.batting }, pitching: { ...p.pitching }, meetings: { ...p.meetings } };
  const [away, home] = s.teams.map((t) => t.team.id);
  const runs = [score(s, 0), score(s, 1)];
  s.teams.forEach((t, i) => {
    const r = { ...(next.teams[t.team.id] ?? emptyRecord()) };
    const mine = runs[i];
    const theirs = runs[1 - i];
    if (mine > theirs) r.w += 1;
    else if (mine < theirs) r.l += 1;
    else r.t += 1;
    r.rs += mine;
    r.ra += theirs;
    r.innings += s.innings;
    next.teams[t.team.id] = r;
  });
  const key = pairKey(away, home);
  next.meetings[key] = (next.meetings[key] ?? 0) + 1;
  if (runs[0] !== runs[1]) {
    const k = runs[0] > runs[1] ? `${away}|${home}` : `${home}|${away}`;
    next.headToHead = { ...p.headToHead, [k]: (p.headToHead?.[k] ?? 0) + 1 };
  }
  if (s.teams[0].team.league !== s.teams[1].team.league) {
    const outsBy = (i: number) => s.teams[i].team.pitchers.reduce((n, x) => n + (s.pitching[x.id]?.outs ?? 0), 0);
    const inter = { ...p.interleague };
    s.teams.forEach((t, i) => {
      const r = { ...(inter[t.team.id] ?? { ...emptyRecord(), outsFor: 0, outsAgainst: 0 }) };
      const [mine, theirs] = [runs[i], runs[1 - i]];
      if (mine > theirs) r.w += 1;
      else if (mine < theirs) r.l += 1;
      else r.t += 1;
      r.rs += mine;
      r.ra += theirs;
      r.outsFor += outsBy(1 - i);
      r.outsAgainst += outsBy(i);
      inter[t.team.id] = r;
    });
    next.interleague = inter;
  }
  // 打席に立つか盗塁した野手、マウンドに上がった投手は、その試合に出場したと数える。
  for (const [id, line] of Object.entries(s.batting)) next.batting[id] = addLines(next.batting[id] ?? emptyLine(), { ...line, g: 1 });
  for (const [id, line] of Object.entries(s.pitching)) next.pitching[id] = addPitchingLines(next.pitching[id] ?? emptyPitchingLine(), { ...line, g: 1 });
  return next;
}

/**
 * 1節（1日）の試合を終えたあと、その日の成績も踏まえて全選手の調子を進め、出場選手登録を入れ替える（公示）。
 * teams は teams.json の球団（登録を反映する前）。
 */
export function advanceDay(p: Pennant, teams: TeamData[], games: GameState[], random: () => number = Math.random): Pennant {
  const batting = Object.assign({}, ...games.map((g) => g.batting));
  const pitching = Object.assign({}, ...games.map((g) => g.pitching));
  const condition = nextConditions(p.condition, teams, batting, pitching, random);
  const day = p.day + 1;
  const moves = rosterMoves(p.registrations, teams, condition, day, random);
  const pitched = recordUsage(p.pitched ?? {}, calendarDay(p.day), pitching);
  return { ...p, condition, day, registrations: moves.registrations, notices: addNotices(p.notices, moves.notices), pitched };
}

/** teams.json の1軍の入れ替えを、途中のペナントの登録に反映する（順位・成績・公示はそのまま）。 */
export function syncRosters(p: Pennant, teams: TeamData[]): Pennant {
  const registrations = { ...p.registrations };
  for (const t of teams) {
    const reg = registrations[t.id];
    if (!reg) continue;
    // 公示で2軍から上がった選手（最初の公示が登録）。抹消されてから戻った1軍の選手は含めない。
    const first = new Map<string, Notice['kind']>();
    for (const n of p.notices) if (n.team === t.id && n.kind !== 'sign' && !first.has(n.id)) first.set(n.id, n.kind);
    const promoted = new Set([...first].filter(([, kind]) => kind === 'up').map(([id]) => id));
    let synced = syncRoster(t, reg, promoted);
    // 旧保存で主力打者が不調を理由に2軍へ落ちていた場合、健康なら現在の先発名簿へ戻す。
    for (const starter of t.batters.filter((b) => t.lineup.includes(b.id) && isStarBatter(b))) {
      if (synced.active.includes(starter.id) || (synced.injuredUntil?.[starter.id] ?? -Infinity) > p.day) continue;
      const substitute = t.batters.find((b) => b.id !== starter.id && b.position === starter.position && synced.active.includes(b.id) && !t.lineup.includes(b.id));
      const full = synced.active.length >= t.batters.length + t.pitchers.length;
      if (full && !substitute) continue;
      const { [starter.id]: _, ...removedOn } = synced.removedOn;
      synced = { ...synced, active: [...synced.active.filter((id) => !full || id !== substitute?.id), starter.id], removedOn };
    }
    registrations[t.id] = synced;
  }
  return { ...p, registrations };
}

/** その節（day）に出た公示。 */
export const noticesOn = (p: Pennant, day: number) => p.notices.filter((n) => n.day === day);

/** その日に組みたい相手か（交流戦なら他リーグ、ふだんは同じリーグ）。 */
const wanted = (day: number, a: TeamData, b: TeamData) => (a.league === b.league) !== isInterleague(day);

/** 1シーズンの、同じリーグの球団・他リーグの球団それぞれとの対戦数。 */
export const MEETINGS = { league: 6, interleague: 0 };

/** 6球団の1回総当たり（5節）を作る。 */
export function leagueRound(teams: TeamData[], round: number): [TeamData, TeamData][] {
  const order = [...teams];
  for (let i = 0; i < round; i++) order.splice(1, 0, order.pop()!);
  return [[order[0], order[5]], [order[1], order[4]], [order[2], order[3]]];
}

/**
 * 確定日程。3連戦で総当たりを繰り返し、3連戦で割り切れない残りは1試合ずつ（いまは各組6試合＝3連戦を2回ずつ）。
 * 6球団のリーグが1つでも2つでも組める（2リーグなら交流戦は各組3試合）。
 */
export function scheduledPairs(day: number, teams: TeamData[]): [TeamData, TeamData][] | null {
  const ls = leagues(teams);
  if (!ls.length || ls.length > 2 || ls.some((l) => l.teams.length !== 6) || day < 0 || day >= SEASON_GAMES) return null;
  if (ls.length === 2 && isInterleague(day)) {
    const card = Math.floor((day - INTERLEAGUE.from) / CARD_GAMES);
    return ls[0].teams.map((a, i) => {
      const b = ls[1].teams[(i + card) % 6];
      return ((card + i + SEASON_YEAR) % 2 ? [a, b] : [b, a]) as [TeamData, TeamData];
    });
  }
  const leagueDay = day < INTERLEAGUE.from ? day : day - INTERLEAGUE.days;
  // 3連戦で回せる日数（5節×3試合の倍数）。残りの日は1試合ずつで総当たりにする。
  const carded = SEASON_GAMES - (SEASON_GAMES % (CARD_GAMES * 5));
  const card = leagueDay < carded ? Math.floor(leagueDay / CARD_GAMES) : leagueDay;
  const round = card % 5;
  return ls.flatMap((league, li) => leagueRound(league.teams, round).map(([a, b], i) => ((card + i + li) % 2 ? [a, b] : [b, a]) as [TeamData, TeamData]));
}

/**
 * あなたの試合と同じ日の残りの組み合わせ。新しいシーズンは確定日程を使う。
 * 旧保存や、ユーザーが日程外の対戦をした場合だけ対戦回数による組み合わせに戻る。
 */
export function pairOthers(p: Pennant, teams: TeamData[], playing: string[], random: () => number = Math.random): [TeamData, TeamData][] {
  const scheduled = p.scheduleVersion === 2 ? scheduledPairs(p.day, teams) : null;
  if (scheduled && scheduled.every(([a, b]) => playing.includes(a.id) === playing.includes(b.id))) {
    return scheduled.filter(([a]) => !playing.includes(a.id));
  }
  const rest = teams.filter((t) => !playing.includes(t.id));
  const cost = (a: TeamData, b: TeamData) => {
    const m = p.meetings[pairKey(a.id, b.id)] ?? 0;
    const cap = a.league === b.league ? MEETINGS.league : MEETINGS.interleague;
    return (wanted(p.day, a, b) ? 0 : 10000) + (m >= cap ? 1000 : 0) + m * m;
  };
  let best: [TeamData, TeamData][] = [];
  let bestCost = Infinity;
  let ties = 0;
  const search = (left: TeamData[], acc: [TeamData, TeamData][], sum: number) => {
    if (sum > bestCost) return;
    if (left.length < 2) {
      // 同じ点のときは、出てきた順に等しい確率で選ぶ。
      if (sum < bestCost) {
        bestCost = sum;
        best = [...acc];
        ties = 1;
      } else if (random() < 1 / ++ties) best = [...acc];
      return;
    }
    const [a, ...others] = left;
    for (const b of others) {
      acc.push([a, b]);
      search(others.filter((t) => t !== b), acc, sum + cost(a, b));
      acc.pop();
    }
  };
  search(rest, [], 0);
  return best.map(([a, b]) => (random() < 0.5 ? [a, b] : [b, a]));
}

/** 日程どおりの次の相手（その日に組みたい相手のうち、対戦の少ない球団。同じなら試合数の少ない球団）。 */
export function nextOpponent(p: Pennant, teams: TeamData[], mine: TeamData): TeamData {
  const scheduled = p.scheduleVersion === 2 ? scheduledPairs(p.day, teams)?.find(([a, b]) => a.id === mine.id || b.id === mine.id) : undefined;
  if (scheduled) return scheduled[0].id === mine.id ? scheduled[1] : scheduled[0];
  const pool = teams.filter((t) => t !== mine && wanted(p.day, mine, t));
  const meet = (t: TeamData) => p.meetings[pairKey(mine.id, t.id)] ?? 0;
  const played = (t: TeamData) => gamesPlayed(p.teams[t.id] ?? emptyRecord());
  return (pool.length ? pool : teams.filter((t) => t !== mine)).reduce((a, t) => (meet(t) < meet(a) || (meet(t) === meet(a) && played(t) < played(a)) ? t : a));
}

export interface StandingRow {
  team: TeamData;
  record: TeamRecord;
  /** 首位とのゲーム差。首位は 0。 */
  gamesBehind: number;
}

/** 順位表（勝率順。同率なら勝ち数、得失点差の順）。 */
export function standings(p: Pennant, teams: TeamData[]): StandingRow[] {
  const rows = teams.map((team) => ({ team, record: p.teams[team.id] ?? emptyRecord() }));
  const tied = (a: (typeof rows)[number], b: (typeof rows)[number]) => winPct(a.record) === winPct(b.record) && a.record.w === b.record.w;
  // 勝率→勝利数→並んだ球団どうしの対戦成績→交流戦を除く勝率→前年の順位。
  const direct = (x: (typeof rows)[number]) => {
    const others = rows.filter((o) => o !== x && tied(o, x));
    const won = others.reduce((n, o) => n + (p.headToHead?.[`${x.team.id}|${o.team.id}`] ?? 0), 0);
    const lost = others.reduce((n, o) => n + (p.headToHead?.[`${o.team.id}|${x.team.id}`] ?? 0), 0);
    return won + lost ? won / (won + lost) : 0.5;
  };
  const leaguePct = (x: (typeof rows)[number]) => {
    const il = p.interleague?.[x.team.id];
    return winPct({ ...x.record, w: x.record.w - (il?.w ?? 0), l: x.record.l - (il?.l ?? 0) });
  };
  const prev = (x: (typeof rows)[number]) => p.prevRank?.[x.team.id] ?? 99;
  rows.sort((a, b) => winPct(b.record) - winPct(a.record) || b.record.w - a.record.w || direct(b) - direct(a) || leaguePct(b) - leaguePct(a) || prev(a) - prev(b));
  const top = rows[0].record;
  return rows.map((r) => ({ ...r, gamesBehind: (top.w - top.l - (r.record.w - r.record.l)) / 2 }));
}

/**
 * 優勝マジック：首位が残り試合で何勝すれば、ほかの球団が全勝しても勝率で上回れないか。
 * 点灯しない（残りを全勝しても足りない）ときは null、優勝が決まっていれば 0。直接対決で相手が減る分は見ないので、実際より大きいことがある。
 */
export function magicNumber(p: Pennant, teams: TeamData[]): { team: TeamData; magic: number } | null {
  const [top, ...rest] = standings(p, teams);
  if (!rest.length || !gamesPlayed(top.record)) return null;
  const left = (r: TeamRecord) => Math.max(0, SEASON_GAMES - gamesPlayed(r));
  const best = Math.max(...rest.map((x) => winPct({ ...x.record, w: x.record.w + left(x.record) })));
  for (let m = 0; m <= left(top.record); m++) {
    if (winPct({ ...top.record, w: top.record.w + m, l: top.record.l + left(top.record) - m }) > best) return { team: top.team, magic: m };
  }
  return null;
}

/** 交流戦の TQB（1アウトあたりの得点率の差）。 */
const tqb = (r: InterleagueRecord) => (r.outsFor ? r.rs / r.outsFor : 0) - (r.outsAgainst ? r.ra / r.outsAgainst : 0);

/** 交流戦の順位：勝率→勝利数→直接対決→TQB。 */
export function interleagueStandings(p: Pennant, teams: TeamData[]): { team: TeamData; record: InterleagueRecord }[] {
  const rows = teams.map((team) => ({ team, record: p.interleague?.[team.id] ?? { ...emptyRecord(), outsFor: 0, outsAgainst: 0 } }));
  const beat = (a: TeamData, b: TeamData) => p.headToHead?.[`${a.id}|${b.id}`] ?? 0;
  return rows.sort((a, b) => winPct(b.record) - winPct(a.record) || b.record.w - a.record.w || beat(b.team, a.team) - beat(a.team, b.team) || tqb(b.record) - tqb(a.record));
}

/** 交流戦のリーグごとの勝ち数（勝ち越したリーグは、翌年のドラフトの2位以下の順番があとになる）。 */
export const interleagueWins = (p: Pennant, teams: TeamData[]) => leagues(teams).map((l) => ({ name: l.name, wins: l.teams.reduce((n, t) => n + (p.interleague?.[t.id]?.w ?? 0), 0) }));

/** 規定打席（チームの消化イニング 9 回あたり 3.1 打席）。 */
export const qualifyingPa = (r: TeamRecord) => Math.floor((r.innings / 9) * 3.1);
/** 規定投球回のアウト数（チームの消化イニング 9 回あたり 1 回）。 */
export const qualifyingOuts = (r: TeamRecord) => Math.floor(r.innings / 9) * 3;

export interface Leader {
  id: string;
  name: string;
  team: TeamData;
  value: number;
}

export interface TitleRace {
  key: string;
  label: string;
  /** 値の表記。 */
  format: (v: number) => string;
  leaders: Leader[];
  /** 規定打席・規定投球回などの条件の説明。 */
  note?: string;
}

/** 打率の表記（.285、1.000）。 */
export const formatRate = (v: number) => v.toFixed(3).replace(/^0/, '');
/** 投球回の表記（10 アウトなら 3.1）。 */
export const formatInnings = (outs: number) => `${Math.floor(outs / 3)}${outs % 3 ? `.${outs % 3}` : ''}`;

type Entry<L> = { id: string; name: string; team: TeamData; line: L };

/** 最高勝率の資格（3勝以上）。 */
export const WIN_PCT_MIN_WINS = 3;

/** タイトル争い（打撃6部門・投手6部門）。各部門の上位 top 人。 */
export function titleRaces(p: Pennant, teams: TeamData[], top = 5): { batting: TitleRace[]; pitching: TitleRace[] } {
  const batters: Entry<BattingLine>[] = teams.flatMap((team) => allBatters(team).filter((b) => p.batting[b.id]).map((b) => ({ id: b.id, name: b.name, team, line: p.batting[b.id] })));
  const pitchers: Entry<PitchingLine>[] = teams.flatMap((team) => allPitchers(team).filter((x) => p.pitching[x.id]).map((x) => ({ id: x.id, name: x.name, team, line: p.pitching[x.id] })));
  const record = (t: TeamData) => p.teams[t.id] ?? emptyRecord();

  const rank = <L,>(list: Entry<L>[], value: (l: L) => number | null, ascending = false): Leader[] =>
    list
      .map((e) => ({ id: e.id, name: e.name, team: e.team, value: value(e.line) }))
      .filter((e): e is Leader => e.value !== null && (ascending || e.value > 0))
      .sort((a, b) => (ascending ? a.value - b.value : b.value - a.value))
      .slice(0, top);

  const sample = teams.find((t) => p.teams[t.id]);
  const paNote = sample ? `規定打席 ${qualifyingPa(record(sample))}` : undefined;
  const ipNote = sample ? `規定投球回 ${formatInnings(qualifyingOuts(record(sample)))}` : undefined;
  const count = (v: number) => String(v);

  return {
    batting: [
      { key: 'avg', label: '首位打者', format: formatRate, note: paNote, leaders: rank(batters.filter((e) => e.line.pa >= Math.max(1, qualifyingPa(record(e.team)))), battingAverage) },
      { key: 'hr', label: '本塁打王', format: count, leaders: rank(batters, (l) => l.hr) },
      { key: 'rbi', label: '打点王', format: count, leaders: rank(batters, (l) => l.rbi) },
      { key: 'h', label: '最多安打', format: count, leaders: rank(batters, (l) => l.h) },
      { key: 'sb', label: '最多盗塁', format: count, leaders: rank(batters, (l) => l.sb ?? 0) },
      { key: 'obp', label: '最高出塁率', format: formatRate, note: paNote, leaders: rank(batters.filter((e) => e.line.pa >= Math.max(1, qualifyingPa(record(e.team)))), onBasePct) }
    ],
    pitching: [
      { key: 'era', label: '最優秀防御率', format: (v) => v.toFixed(2), note: ipNote, leaders: rank(pitchers.filter((e) => e.line.outs >= Math.max(1, qualifyingOuts(record(e.team)))), earnedRunAverage, true) },
      { key: 'w', label: '最多勝', format: count, leaders: rank(pitchers, (l) => l.w) },
      { key: 'so', label: '最多奪三振', format: count, leaders: rank(pitchers, (l) => l.so) },
      { key: 'wpct', label: '最高勝率', format: formatRate, note: `${WIN_PCT_MIN_WINS}勝以上`, leaders: rank(pitchers.filter((e) => e.line.w >= WIN_PCT_MIN_WINS), (l) => l.w / (l.w + l.l)) },
      { key: 'sv', label: '最多セーブ', format: count, leaders: rank(pitchers, (l) => l.sv ?? 0) },
      { key: 'hp', label: '最優秀中継ぎ', format: count, note: 'ホールド＋救援勝利', leaders: rank(pitchers, (l) => (l.hld ?? 0) + (l.rw ?? 0)) }
    ]
  };
}
