// 2026年の確定したオフシーズンの動き。2027年の同梱名簿を唯一の確定名簿として使う。
import current from '../data/teams.json' with { type: 'json' };
import previous from '../data/teams-2026.json' with { type: 'json' };
import type { OffseasonMove } from './offseason.ts';
import { PAST_ROSTERS } from './seasons.ts';
import { allBatters, allPitchers, isForeign, parseTeams, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';

const teams2027 = parseTeams(current);
const teams2026 = parseTeams(previous);
type Player = Batter | Pitcher;
const all = (team: TeamData) => [...allBatters(team), ...allPitchers(team)];
const role = (player: Player) => 'position' in player ? player.position : { starter: '先発', reliever: '中継ぎ', closer: '抑え' }[roleOf(player)];

/** 確定した2026-2027オフの名簿と、それに一致する移籍・入退団の一覧。 */
export function scriptedOffseason2027(): { teams: TeamData[]; moves: OffseasonMove[] } {
  const before = new Map(teams2026.flatMap((team) => all(team).map((player) => [player.id, { team: team.id, player }] as const)));
  const after = new Map(teams2027.flatMap((team) => all(team).map((player) => [player.id, { team: team.id, player }] as const)));
  const moves: OffseasonMove[] = [];
  const notes = PAST_ROSTERS[2026];
  for (const [id, old] of before) {
    const dest = after.get(id);
    if (dest?.team === old.team) continue;
    if (dest) {
      const how = notes.find((n) => n.team === old.team)?.transferred?.find((x) => x.id === id)?.how ?? 'fa';
      moves.push({ kind: how, team: dest.team, from: old.team, name: old.player.name, note: role(old.player) });
      continue;
    }
    const declared = notes.find((n) => n.team === old.team)?.departed?.[id];
    moves.push({ kind: isForeign(old.player) ? 'foreign-out' : declared === 'retire' ? 'retire' : 'release', team: old.team, name: old.player.name, note: role(old.player) });
  }
  for (const [id, arrival] of after) {
    if (before.has(id)) continue;
    const draft = /-d26-(\d+)$/.exec(id);
    if (draft) {
      const pick = Number(draft[1]);
      moves.push({ kind: pick <= 6 ? 'draft' : 'draft-dev', team: arrival.team, name: arrival.player.name, note: `${pick <= 6 ? pick : pick - 6}位・${role(arrival.player)}` });
    } else if (isForeign(arrival.player)) {
      moves.push({ kind: 'foreign-in', team: arrival.team, name: arrival.player.name, note: role(arrival.player) });
    }
    // 海外からの復帰（渕野・哉田）は手書きの記事に載せる。
  }
  return { teams: teams2027, moves };
}
