import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { SEASON_YEAR } from './pennant.ts';
import { addArchivedRosters, hasRoster, seasonYears, teamsOf } from './seasons.ts';
import { lineupOf, parseTeams } from './teams.ts';

const teams = parseTeams(raw);

test('最初のシーズンは、いまの年度だけを選べて、名簿は球団データのまま', () => {
  assert.deepEqual(seasonYears(), [SEASON_YEAR]);
  assert.equal(teamsOf(SEASON_YEAR, teams), teams);
  assert.ok(hasRoster(SEASON_YEAR));
  assert.ok(!hasRoster(SEASON_YEAR - 1));
});

test('オフシーズンで進めた年の名簿は、その年の練習試合に使える', () => {
  const old = teams.map((t) => ({ ...t, nameJa: `${t.nameJa}（前年）` }));
  addArchivedRosters(SEASON_YEAR - 1, old);
  assert.deepEqual(seasonYears(), [SEASON_YEAR, SEASON_YEAR - 1]);
  assert.equal(teamsOf(SEASON_YEAR - 1, teams), old);
  assert.ok(hasRoster(SEASON_YEAR - 1));
});

test('名簿に本職が指名打者の選手はおらず、打順は8つの守備位置と指名打者1人', () => {
  for (const t of teams) {
    const all = [...t.batters, ...(t.farm?.batters ?? []), ...(t.development?.batters ?? [])];
    assert.ok(!all.some((b) => b.position === 'DH'), t.shortName);
    const pos = lineupOf(t).map((b) => b.position);
    assert.equal(pos.filter((p) => p === 'DH').length, 1, t.shortName);
    assert.equal(new Set(pos).size, 9, t.shortName);
  }
});
