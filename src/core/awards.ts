// シーズンの表彰：MVP・新人王・ベストナイン・ゴールデングラブ（リーグごと）と沢村賞（両リーグで1人）。
// シーズンの成績だけから選ぶ。打撃の価値は長打の記録がないので、安打・本塁打・四球・打点・盗塁で見る。
import { earnedRunAverage, type BattingLine, type PitchingLine } from './gameState.ts';
import { emptyRecord, leagues, qualifyingOuts, qualifyingPa, standings, type Pennant } from './pennant.ts';
import { allBatters, allPitchers, designatedHitter, isForeign, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';
import type { LineupPosition } from './types.ts';

export interface AwardWinner {
  /** 賞の名前（ベストナインなら守備位置も）。 */
  award: string;
  name: string;
  team: string;
  note: string;
}

export interface SeasonAwards {
  leagues: { name: string; winners: AwardWinner[] }[];
  sawamura: AwardWinner | null;
}

/** 沢村賞の選考基準。30試合のシーズンに合わせて、NPB の基準（完投 10、勝利 15、投球回 200、奪三振 150、登板 25）をおよそ5分の1にしてある。 */
const SAWAMURA = { g: 5, cg: 2, w: 3, pct: 0.6, outs: 120, so: 30, era: 2.5 };
/** 沢村賞に要る、基準を満たした項目の数。 */
const SAWAMURA_MIN = 4;
/** 新人王の最低の出番。 */
const ROOKIE_MIN = { pa: 30, outs: 30 };

const POSITION_NAME: Record<LineupPosition, string> = { P: '投手', C: '捕手', '1B': '一塁手', '2B': '二塁手', '3B': '三塁手', SS: '遊撃手', LF: '左翼手', CF: '中堅手', RF: '右翼手', DH: '指名打者' };
const OUTFIELD: LineupPosition[] = ['LF', 'CF', 'RF'];

const batValue = (l: BattingLine) => l.h + l.hr * 2.5 + (l.bb ?? 0) * 0.6 + (l.hbp ?? 0) * 0.6 + l.rbi * 0.4 + (l.sb ?? 0) * 0.4 - l.ab * 0.27;
const armValue = (l: PitchingLine) => l.outs / 9 + l.w * 3 + (l.sv ?? 0) * 1.5 + (l.hld ?? 0) * 0.8 + l.so * 0.08 - (earnedRunAverage(l) ?? 6) * 12;
const batNote = (l: BattingLine) => `打率${l.ab ? (l.h / l.ab).toFixed(3).replace(/^0/, '') : '-'}・${l.hr}本・${l.rbi}打点`;
const armNote = (l: PitchingLine) => `${l.w}勝${l.l}敗${l.sv ? `${l.sv}S` : ''}・防御率${(earnedRunAverage(l) ?? 0).toFixed(2)}`;

/** 沢村賞の基準を満たした項目の数。 */
export function sawamuraPoints(l: PitchingLine): number {
  const s = SAWAMURA;
  const pct = l.w + l.l ? l.w / (l.w + l.l) : 0;
  return [(l.g ?? 0) >= s.g, (l.cg ?? 0) >= s.cg, l.w >= s.w, pct >= s.pct, l.outs >= s.outs, l.so >= s.so, (earnedRunAverage(l) ?? 99) <= s.era].filter(Boolean).length;
}

/**
 * シーズンの表彰を選ぶ。rookies は今年入団した選手の id（前の年の名簿にいなかった選手）。
 * 同じ条件の選手がいなければ、その賞は「該当者なし」として出さない。
 */
export function seasonAwards(p: Pennant, teams: TeamData[], rookies: ReadonlySet<string>): SeasonAwards {
  const out: SeasonAwards['leagues'] = [];
  type Hit = { b: Batter; team: TeamData; l: BattingLine };
  type Arm = { x: Pitcher; team: TeamData; l: PitchingLine };
  let sawamura: { x: Arm; points: number } | null = null;
  for (const league of leagues(teams)) {
    const hits: Hit[] = league.teams.flatMap((team) => allBatters(team).filter((b) => p.batting[b.id]).map((b) => ({ b, team, l: p.batting[b.id] })));
    const arms: Arm[] = league.teams.flatMap((team) => allPitchers(team).filter((x) => p.pitching[x.id]).map((x) => ({ x, team, l: p.pitching[x.id] })));
    const qualified = (h: Hit) => h.l.pa >= qualifyingPa(p.teams[h.team.id] ?? emptyRecord());
    const regular = hits.filter((h) => h.l.pa >= qualifyingPa(p.teams[h.team.id] ?? emptyRecord()) * 0.7);
    const best = <T,>(list: T[], value: (x: T) => number) => list.reduce<T | null>((a, x) => (!a || value(x) > value(a) ? x : a), null);
    // 打順で指名打者に入っている選手は、本職ではなく指名打者として選ぶ（守備の賞にも入れない）。
    const played = (h: Hit) => (h.b.id === designatedHitter(h.team) ? 'DH' : h.b.position);
    const hitWin = (award: string, h: Hit): AwardWinner => ({ award, name: h.b.name, team: h.team.id, note: batNote(h.l) });
    const armWin = (award: string, a: Arm): AwardWinner => ({ award, name: a.x.name, team: a.team.id, note: armNote(a.l) });
    const winners: AwardWinner[] = [];

    // MVP：優勝した球団の選手を大きく評価する。
    const champion = standings(p, league.teams)[0]?.team.id;
    const bonus = (team: TeamData) => (team.id === champion ? 25 : 0);
    const topHit = best(hits.filter(qualified), (h) => batValue(h.l) + bonus(h.team));
    const topArm = best(arms.filter((a) => a.l.outs >= qualifyingOuts(p.teams[a.team.id] ?? emptyRecord())), (a) => armValue(a.l) + bonus(a.team));
    const armBeats = !!topArm && (!topHit || armValue(topArm.l) + bonus(topArm.team) > batValue(topHit.l) + bonus(topHit.team));
    if (armBeats) winners.push(armWin('MVP', topArm!));
    else if (topHit) winners.push(hitWin('MVP', topHit));

    // 新人王。
    const newHit = best(hits.filter((h) => rookies.has(h.b.id) && !isForeign(h.b) && h.l.pa >= ROOKIE_MIN.pa), (h) => batValue(h.l));
    const newArm = best(arms.filter((a) => rookies.has(a.x.id) && !isForeign(a.x) && a.l.outs >= ROOKIE_MIN.outs), (a) => armValue(a.l));
    if (newArm && (!newHit || armValue(newArm.l) > batValue(newHit.l))) winners.push(armWin('新人王', newArm));
    else if (newHit) winners.push(hitWin('新人王', newHit));

    // ベストナイン：投手と各守備位置、外野は3人。
    const nine = best(arms, (a) => armValue(a.l));
    if (nine) winners.push(armWin(`ベストナイン ${POSITION_NAME.P}`, nine));
    for (const pos of ['C', '1B', '2B', '3B', 'SS', 'DH'] as const) {
      const h = best(regular.filter((x) => played(x) === pos), (x) => batValue(x.l));
      if (h) winners.push(hitWin(`ベストナイン ${POSITION_NAME[pos]}`, h));
    }
    for (const h of regular.filter((x) => OUTFIELD.includes(played(x))).sort((a, b) => batValue(b.l) - batValue(a.l)).slice(0, 3)) winners.push(hitWin('ベストナイン 外野手', h));

    // ゴールデングラブ：守備の能力で、よく出た選手から。投手は登板の多い先発から。
    const glove = (h: Hit) => h.b.fielding + h.b.arm * 0.2;
    const glovePitch = best(arms.filter((a) => a.l.outs >= qualifyingOuts(p.teams[a.team.id] ?? emptyRecord())), (a) => a.x.fielding);
    if (glovePitch) winners.push(armWin(`ゴールデングラブ ${POSITION_NAME.P}`, glovePitch));
    for (const pos of ['C', '1B', '2B', '3B', 'SS'] as const) {
      const h = best(regular.filter((x) => played(x) === pos), glove);
      if (h) winners.push({ ...hitWin(`ゴールデングラブ ${POSITION_NAME[pos]}`, h), note: `守備 ${h.b.fielding}` });
    }
    for (const h of regular.filter((x) => OUTFIELD.includes(played(x))).sort((a, b) => glove(b) - glove(a)).slice(0, 3)) winners.push({ ...hitWin('ゴールデングラブ 外野手', h), note: `守備 ${h.b.fielding}` });

    out.push({ name: league.name, winners });
    for (const a of arms) {
      const points = sawamuraPoints(a.l);
      // 先発の記録が無い過去の年は、役割で見る。
      if (points < SAWAMURA_MIN || ((a.l.gs ?? 0) === 0 && roleOf(a.x) !== 'starter')) continue;
      if (!sawamura || points > sawamura.points || (points === sawamura.points && armValue(a.l) > armValue(sawamura.x.l))) sawamura = { x: a, points };
    }
  }
  const top = sawamura as { x: Arm; points: number } | null;
  return { leagues: out, sawamura: top ? { award: '沢村賞', name: top.x.x.name, team: top.x.team.id, note: `${armNote(top.x.l)}・${top.x.l.cg ?? 0}完投・基準${top.points}項目` } : null };
}
