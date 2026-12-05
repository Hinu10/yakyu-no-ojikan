import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { scriptedOffseason2027 } from './scripted2027.ts';
import { allBatters, allPitchers, parseTeams } from './teams.ts';

test('2027年の確定移籍は1軍・打順・ニュース用の移動記録で一致する', () => {
  const { teams, moves } = scriptedOffseason2027();
  assert.doesNotThrow(() => parseTeams({ teams }));
  const find = (id: string) => teams.find((t) => t.id === id)!;
  const player = (name: string) => teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].filter((p) => p.name === name).map((p) => ({ team: t, player: p })));
  for (const [name, destination] of [['有馬 創', 'kanbu'], ['鴻上 英寿', 'merry'], ['哉田 堅志', 'hanazakura'], ['渕野 剛臣', 'kanbu']] as const) {
    const locations = player(name);
    assert.equal(locations.length, 1, name);
    assert.equal(locations[0].team.id, destination, name);
    assert.ok(locations[0].team.batters.some((p) => p.id === locations[0].player.id) || locations[0].team.pitchers.some((p) => p.id === locations[0].player.id), `${name}は1軍`);
  }
  assert.equal(find('kanbu').lineup[2], 'hnz-04');
  assert.ok(find('merry').lineup.includes('ont-01'));
  assert.ok(find('hanazakura').pitchers.some((p) => p.id === 'hnz-yada'));
  assert.ok(moves.some((m) => m.kind === 'fa' && m.from === 'hanazakura' && m.team === 'kanbu' && m.name === '有馬 創'));
  assert.ok(moves.some((m) => m.kind === 'fa' && m.from === 'onetar' && m.team === 'merry' && m.name === '鴻上 英寿'));
  assert.deepEqual(teams, parseTeams(raw));
});
