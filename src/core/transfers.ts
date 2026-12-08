// シーズン中の移籍：トレードと新外国人の獲得。どちらも7月末の期限まで。
// 1軍の登録に触らないよう、2軍の選手だけを動かし、移った先でも2軍に入れる（上がるかは公示で決まる）。
// 名簿の teams.json は書き換えず、Pennant の transfers に残して起動時に当て直す。
import { freeNumber, newBatter, newPitcher, rating, toFarm, without } from './offseason.ts';
import { SEASON_YEAR, type Pennant } from './pennant.ts';
import { DEADLINE_GAME_DAY, groupOf, registeredCount, registeredTeam, REGISTERED_LIMIT, type Notice } from './registration.ts';
import { allBatters, allPitchers, FOREIGN_LIMIT, isForeign, type Batter, type Pitcher, type TeamData } from './teams.ts';
import type { LineupPosition } from './types.ts';

export interface Transfer {
  kind: 'trade' | 'foreign';
  player: Batter | Pitcher;
  /** 移籍元（新外国人には無い）。 */
  from?: string;
  to: string;
  day: number;
}

/** 1節に、リーグのどこかでトレードが成立する確率（期限までの22節で2件ほど）。 */
export const TRADE_CHANCE = 0.1;
/** 1節に、どこかの球団が新外国人を獲得する確率（期限までの22節で1〜2人）。 */
export const MIDSEASON_FOREIGN_CHANCE = 0.07;
/** 新外国人を探す球団の外国人選手の人数の上限。 */
const FOREIGN_SHORT = 4;

/** 名簿に移籍を当て直す（teams の中身を書き換える）。同じ移籍を2回当てても同じ結果になる。 */
export function applyTransfers(teams: TeamData[], list: Transfer[]) {
  for (const m of list) {
    const ids = new Set([m.player.id]);
    teams.forEach((t, i) => {
      teams[i] = without(t, ids);
    });
    const i = teams.findIndex((t) => t.id === m.to);
    if (i >= 0) teams[i] = toFarm(teams[i], m.player);
  }
}

/** 1節が終わったあとのシーズン中の移籍。新しいペナントと、その日の移籍を返す（名簿は applyTransfers で書き換える）。 */
export function midseasonMoves(p: Pennant, teams: TeamData[], random: () => number = Math.random): { pennant: Pennant; moves: Transfer[] } {
  if (p.day > DEADLINE_GAME_DAY) return { pennant: p, moves: [] };
  const moves: Transfer[] = [];
  const notices: Notice[] = [];
  const pickTeam = () => teams[Math.floor(random() * teams.length)];
  const notice = (m: Transfer, reason?: string) => notices.push({ day: p.day, team: m.to, kind: m.kind, id: m.player.id, name: m.player.name, number: m.player.number, group: groupOf(m.player), ...(reason && { reason }) });
  if (random() < TRADE_CHANCE) {
    const from = pickTeam();
    const to = pickTeam();
    const farm = registeredTeam(from, p.registrations[from.id]).farm;
    const list = [...(farm?.batters ?? []), ...(farm?.pitchers ?? [])].filter((x) => !isForeign(x) && !x.injured).sort((a, b) => rating(b) - rating(a));
    const player = list[Math.floor(random() * Math.min(5, list.length))];
    if (player && from.id !== to.id && registeredCount(to) < REGISTERED_LIMIT) {
      const m: Transfer = { kind: 'trade', player: { ...player, number: freeNumber(to, false) }, from: from.id, to: to.id, day: p.day };
      moves.push(m);
      notice(m, `${from.shortName}から`);
    }
  }
  if (random() < MIDSEASON_FOREIGN_CHANCE) {
    const short = teams.filter((t) => [...allBatters(t), ...allPitchers(t)].filter(isForeign).length < FOREIGN_SHORT && registeredCount(t) < REGISTERED_LIMIT);
    const to = short[Math.floor(random() * short.length)];
    if (to) {
      const used = new Set(teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.name)));
      const c = { random, used, serial: 5000 + p.day, year: SEASON_YEAR };
      const fp = [...allPitchers(to)].filter(isForeign).length;
      const pitcher = fp < FOREIGN_LIMIT.side && random() < 0.6;
      const player = pitcher ? newPitcher(c, to, { level: 64, role: 'reliever', foreign: true }) : newBatter(c, to, { level: 66, position: (['1B', 'LF', 'RF', '3B'] as LineupPosition[])[Math.floor(random() * 4)], foreign: true });
      const m: Transfer = { kind: 'foreign', player, to: to.id, day: p.day };
      moves.push(m);
      notice(m);
    }
  }
  if (!moves.length) return { pennant: p, moves };
  return { pennant: { ...p, transfers: [...(p.transfers ?? []), ...moves], notices: [...p.notices, ...notices] }, moves };
}
