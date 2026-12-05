import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams-2026.json' with { type: 'json' };
import { hasNpb, isNpbTeam, npbTeams } from './npb.ts';
import { parseTeams } from './teams.ts';

// NPB のデータ（src/data/npb-2026.json）は公開しないので、ない環境ではこのテストを飛ばす。
const skip = hasNpb ? false : 'NPB のデータがない';

test('SPモードの NPB はセ・パ6球団ずつで、ニーマの国の球団と id が重ならない', { skip }, () => {
  assert.equal(npbTeams.filter((t) => t.league === 'セ・リーグ').length, 6);
  assert.equal(npbTeams.filter((t) => t.league === 'パ・リーグ').length, 6);
  const niima = parseTeams(raw);
  for (const t of npbTeams) assert.ok(isNpbTeam(t.id) && !niima.some((n) => n.id === t.id), t.nameJa);
  for (const t of niima) assert.ok(!isNpbTeam(t.id), t.nameJa);
});

test('NPB の看板選手でも、ニーマの国の平均的なレギュラーくらいの能力になる', { skip }, () => {
  const niima = parseTeams(raw);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const regulars = niima.flatMap((t) => t.batters.filter((b) => t.lineup.includes(b.id)));
  const best = Math.max(...npbTeams.flatMap((t) => t.batters.map((b) => b.meet + b.power)));
  assert.ok(best <= avg(regulars.map((b) => b.meet + b.power)) * 1.15);
  const npbRegulars = npbTeams.flatMap((t) => t.batters.filter((b) => t.lineup.includes(b.id)));
  assert.ok(avg(npbRegulars.map((b) => b.meet + b.power)) < avg(regulars.map((b) => b.meet + b.power)) - 8);
});
