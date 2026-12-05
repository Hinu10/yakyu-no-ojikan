import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { parseTeams } from '../core/teams.ts';
import { reconcileLeague, type League } from './league.ts';

test('保存済み2027年名簿で有馬が2軍でも、確定した1軍名簿へ直す', () => {
  const old = structuredClone(parseTeams(raw));
  const kanbu = old.find((t) => t.id === 'kanbu')!;
  const arima = kanbu.batters.find((p) => p.id === 'hnz-04')!;
  kanbu.batters = kanbu.batters.filter((p) => p.id !== arima.id);
  kanbu.farm!.batters.push(arima);
  kanbu.lineup[2] = 'kbt-09';
  const saved: League = { year: 2027, teams: old, moves: [], seasons: [], rosters: {}, movesByYear: {} };
  const fixed = reconcileLeague(saved);
  const team = fixed.teams.find((t) => t.id === 'kanbu')!;
  assert.ok(team.batters.some((p) => p.id === 'hnz-04'));
  assert.ok(!team.farm!.batters.some((p) => p.id === 'hnz-04'));
  assert.equal(team.lineup[2], 'hnz-04');
  assert.ok(fixed.movesByYear?.[2027].some((m) => m.name === '有馬 創' && m.team === 'kanbu'));
  assert.equal(saved.teams, old, '読み込んだ保存データは変更しない');
});
