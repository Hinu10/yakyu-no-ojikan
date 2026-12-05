import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { parkOf } from './field.ts';
import { emptyPennant, emptyRecord, gamesPlayed, SEASON_GAMES, seasonOver, type Pennant } from './pennant.ts';
import { clearPostponed, dayGames, makeupOpponent, makeupPeriod, postpone, rainedOut } from './rain.ts';
import { Rng } from './rng.ts';
import { parseTeams } from './teams.ts';

const teams = parseTeams(raw);
const outdoor = teams.find((t) => !parkOf(t.id).dome)!;
const dome = teams.find((t) => parkOf(t.id).dome)!;

/** 試合をしたことにする（先攻の勝ち）。対戦数も数える。 */
function play(p: Pennant, away: string, home: string): Pennant {
  const rec = (id: string, win: boolean) => {
    const r = { ...(p.teams[id] ?? emptyRecord()) };
    if (win) r.w++;
    else r.l++;
    return r;
  };
  const key = [away, home].sort().join('|');
  return { ...p, teams: { ...p.teams, [away]: rec(away, true), [home]: rec(home, false) }, meetings: { ...p.meetings, [key]: (p.meetings[key] ?? 0) + 1 } };
}

test('雨で中止になるのは屋外の球場だけ', () => {
  const p = emptyPennant();
  assert.equal(rainedOut(p, teams, dome.id, () => 0), false);
  assert.equal(rainedOut(p, teams, outdoor.id, () => 0), true);
  assert.equal(rainedOut(p, teams, outdoor.id, () => 0.99), false);
});

test('振替に残した試合は、行ったら消える（先攻・後攻は問わない）', () => {
  let p = postpone(emptyPennant(), 'a', 'b');
  p = postpone(p, 'c', 'd');
  assert.deepEqual(makeupOpponent(p, 'b'), { opponent: 'a', home: true });
  p = clearPostponed(p, 'b', 'a');
  assert.deepEqual(p.postponed, [['c', 'd']]);
  assert.equal(makeupOpponent(p, 'a'), null);
});

test('雨天中止があっても、振替試合のあと全球団がちょうど規定の試合数でシーズンを終える', () => {
  const rng = new Rng(3);
  const random = () => rng.next();
  let p = emptyPennant();
  let rained = 0;
  let makeupDays = 0;
  for (let day = 0; day < SEASON_GAMES + 60 && !seasonOver(p, teams); day++) {
    if (makeupPeriod(p, teams)) makeupDays++;
    const before = (p.postponed ?? []).length;
    const d = dayGames(p, teams, [], random);
    p = d.pennant;
    if (!makeupPeriod(p, teams)) rained += (p.postponed ?? []).length - before;
    for (const [a, h] of d.games) {
      p = play(p, a.id, h.id);
      if (makeupPeriod(d.pennant, teams)) p = clearPostponed(p, a.id, h.id);
    }
    p = { ...p, day: p.day + 1 };
  }
  assert.ok(seasonOver(p, teams));
  for (const t of teams) assert.equal(gamesPlayed(p.teams[t.id] ?? emptyRecord()), SEASON_GAMES, t.shortName);
  assert.deepEqual(p.postponed ?? [], []);
  assert.ok(rained > 0 && makeupDays > 0, `中止 ${rained}、振替の日 ${makeupDays}`);
});
