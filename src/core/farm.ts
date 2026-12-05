// 2軍の公式戦とオープン戦。1試合ずつ投球を計算すると重いので、能力から成績を直接決める簡易な試合で進める。
// 2軍は1軍の節と同じ日に進み、オープン戦は開幕前にまとめて行う。結果はペナントに保存し、1軍の成績には足さない。
import { addLines, addPitchingLines, emptyLine, emptyPitchingLine, type BattingLine, type PitchingLine } from './gameState.ts';
import { emptyRecord, leagues, leagueRound, type TeamRecord } from './pennant.ts';
import { registeredTeam, type Registrations } from './registration.ts';
import { lineupOf, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';

/** 1軍の外で積み上げるリーグ（2軍・オープン戦）の成績。 */
export interface MiniLeague {
  teams: Record<string, TeamRecord>;
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
  /** 成績の表に出す、選手の名前と球団。 */
  players: Record<string, { name: string; team: string }>;
}

export const emptyMiniLeague = (): MiniLeague => ({ teams: {}, batting: {}, pitching: {}, players: {} });

/** 2軍のリーグの名前（teams.json のリーグの順）。 */
export const FARM_LEAGUES = ['イースタン', 'ウエスタン'];
/** オープン戦の日数（各球団の試合数）。 */
export const PRESEASON_GAMES = 16;
/** 2軍の育成の力（球団ごと）。2軍の試合のミート・パワーと投手の力に足す。能力値は変えないので、1軍の昇格や成績には響かない。 */
export const FARM_STRENGTH: Record<string, number> = { kanbu: 16 };
/** 2軍の打線の人数。足りなければ1軍の控えが出る。 */
const FARM_LINEUP = 9;

interface Side {
  team: TeamData;
  batters: Batter[];
  pitchers: Pitcher[];
  /** 2軍の育成の力。 */
  boost?: number;
}

const pitcherSkill = (p: Pitcher) => (p.control + p.breaking + (p.velocity - 130) * 1.5) / 2;
const shuffled = <T,>(list: T[], random: () => number) => list.map((x) => [random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

/** 片方の攻撃：打者ごとの成績と得点を決める。 */
function offense(bat: Side, skill: number, random: () => number) {
  const boost = bat.boost ?? 0;
  const lines = new Map<string, BattingLine>();
  let h = 0;
  let hr = 0;
  let bb = 0;
  let so = 0;
  for (const b of bat.batters) {
    const line = { ...emptyLine(), g: 1 };
    for (let i = 0; i < 4; i++) {
      line.pa += 1;
      const r = random();
      const walk = 0.08;
      const hit = Math.max(0.1, 0.235 + (b.meet + boost - skill) * 0.0018);
      const homer = Math.max(0.003, 0.018 + (b.power + boost - 55) * 0.0007);
      const strikeout = Math.max(0.08, 0.19 + (skill - b.meet - boost) * 0.002);
      if (r < walk) {
        line.bb = (line.bb ?? 0) + 1;
        bb += 1;
        continue;
      }
      line.ab += 1;
      if (r < walk + hit) {
        line.h += 1;
        h += 1;
        if (random() < homer / hit) {
          line.hr += 1;
          hr += 1;
        }
      } else if (r < walk + hit + strikeout) {
        line.so = (line.so ?? 0) + 1;
        so += 1;
      }
    }
    lines.set(b.id, line);
  }
  const runs = Math.max(0, Math.round(h * 0.3 + hr * 0.8 + bb * 0.15 + (random() - 0.5) * 2));
  // 打点は安打の多い打者から順に、本塁打は本人の分を先に。
  let left = runs;
  for (const line of lines.values()) {
    const add = Math.min(left, line.hr);
    line.rbi += add;
    left -= add;
  }
  const hitters = [...lines.values()].filter((l) => l.h);
  for (let i = 0; left > 0 && hitters.length; i++, left--) hitters[i % hitters.length].rbi += 1;
  return { lines, runs, h, bb, so };
}

const pitchingShare = (o: { h: number; bb: number; so: number }, runs: number, share: number, outs: number): PitchingLine => {
  const part = (v: number) => Math.round(v * share);
  return { ...emptyPitchingLine(), g: 1, outs, r: part(runs), er: part(runs), h: part(o.h), bb: part(o.bb), so: part(o.so) };
};

/** 1試合を行って、成績を足す。 */
function playQuickGame(m: MiniLeague, a: Side, b: Side, random: () => number) {
  const [sa, ra] = shuffled(a.pitchers, random).sort((x, y) => Number(roleOf(y) === 'starter') - Number(roleOf(x) === 'starter'));
  const [sb, rb] = shuffled(b.pitchers, random).sort((x, y) => Number(roleOf(y) === 'starter') - Number(roleOf(x) === 'starter'));
  const oa = offense(a, pitcherSkill(sb) + (b.boost ?? 0), random);
  const ob = offense(b, pitcherSkill(sa) + (a.boost ?? 0), random);
  const line = (t: string) => (m.teams[t] ??= emptyRecord());
  const [la, lb] = [line(a.team.id), line(b.team.id)];
  if (oa.runs > ob.runs) (la.w++, lb.l++);
  else if (ob.runs > oa.runs) (la.l++, lb.w++);
  else (la.t++, lb.t++);
  la.rs += oa.runs;
  la.ra += ob.runs;
  lb.rs += ob.runs;
  lb.ra += oa.runs;
  la.innings += 9;
  lb.innings += 9;
  const addBatting = (side: Side, lines: Map<string, BattingLine>) => {
    for (const [id, l] of lines) {
      m.batting[id] = addLines(m.batting[id] ?? emptyLine(), l);
      m.players[id] = { name: side.batters.find((x) => x.id === id)!.name, team: side.team.id };
    }
  };
  addBatting(a, oa.lines);
  addBatting(b, ob.lines);
  const addPitching = (p: Pitcher | undefined, side: Side, l: PitchingLine) => {
    if (!p) return;
    m.pitching[p.id] = addPitchingLines(m.pitching[p.id] ?? emptyPitchingLine(), l);
    m.players[p.id] = { name: p.name, team: side.team.id };
  };
  // 先発が3分の2、救援が残りを投げる。救援がいなければ先発が投げきる。
  const shareA = ra ? 2 / 3 : 1;
  const shareB = rb ? 2 / 3 : 1;
  addPitching(sa, a, { ...pitchingShare(ob, ob.runs, shareA, ra ? 18 : 27), w: oa.runs > ob.runs ? 1 : 0, l: ob.runs > oa.runs ? 1 : 0 });
  addPitching(ra, a, pitchingShare(ob, ob.runs, 1 - shareA, 9));
  addPitching(sb, b, { ...pitchingShare(oa, oa.runs, shareB, rb ? 18 : 27), w: ob.runs > oa.runs ? 1 : 0, l: oa.runs > ob.runs ? 1 : 0 });
  addPitching(rb, b, pitchingShare(oa, oa.runs, 1 - shareB, 9));
}

const copy = (m: MiniLeague): MiniLeague => ({ teams: Object.fromEntries(Object.entries(m.teams).map(([k, v]) => [k, { ...v }])), batting: { ...m.batting }, pitching: { ...m.pitching }, players: { ...m.players } });

/** 2軍と育成の選手で組む、その日のチーム。足りない分は1軍の控えで埋め、それでも9人そろわなければ null。 */
function farmSide(t: TeamData, regs: Registrations, day: number, random: () => number): Side | null {
  const team = registeredTeam(t, regs[t.id], day);
  const fit = <P extends { injured?: number }>(list: P[] = []) => list.filter((p) => p.injured === undefined);
  const batters = fit([...(team.farm?.batters ?? []), ...(team.development?.batters ?? [])]);
  const pitchers = fit([...(team.farm?.pitchers ?? []), ...(team.development?.pitchers ?? [])]);
  const bench = fit(team.batters).filter((b) => !team.lineup.includes(b.id));
  const arms = pitchers.length ? pitchers : fit(team.pitchers).filter((p) => p.id !== team.startingPitcher);
  const order = shuffled(batters, random).sort((a, b) => b.meet + b.power - (a.meet + a.power)).slice(0, FARM_LINEUP);
  const squad = [...order, ...shuffled(bench, random)].slice(0, FARM_LINEUP);
  if (squad.length < FARM_LINEUP || !arms.length) return null;
  return { team: t, batters: squad, pitchers: arms, boost: FARM_STRENGTH[t.id] ?? 0 };
}

/** 2軍の1節：リーグごとに3試合。 */
export function farmDay(m: MiniLeague | undefined, teams: TeamData[], regs: Registrations, day: number, random: () => number = Math.random): MiniLeague {
  const next = copy(m ?? emptyMiniLeague());
  for (const league of leagues(teams)) {
    if (league.teams.length !== 6) continue;
    for (const [a, b] of leagueRound(league.teams, day % 5)) {
      const sa = farmSide(a, regs, day, random);
      const sb = farmSide(b, regs, day, random);
      if (sa && sb) playQuickGame(next, sa, sb, random);
    }
  }
  return next;
}

/** オープン戦：1軍の顔ぶれで、リーグを問わず日替わりの相手と戦う。 */
export function playPreseason(teams: TeamData[], random: () => number = Math.random): MiniLeague {
  const m = emptyMiniLeague();
  const side = (t: TeamData): Side => ({ team: t, batters: lineupOf(t), pitchers: t.pitchers });
  for (let day = 0; day < PRESEASON_GAMES; day++) {
    const order = shuffled(teams, random);
    for (let i = 0; i + 1 < order.length; i += 2) playQuickGame(m, side(order[i]), side(order[i + 1]), random);
  }
  return m;
}

/** 勝率の順に並べた表。 */
export function miniStandings(m: MiniLeague, teams: TeamData[]): { team: TeamData; record: TeamRecord }[] {
  const pct = (r: TeamRecord) => (r.w + r.l ? r.w / (r.w + r.l) : 0);
  return teams.map((team) => ({ team, record: m.teams[team.id] ?? emptyRecord() })).sort((a, b) => pct(b.record) - pct(a.record) || b.record.w - a.record.w);
}
