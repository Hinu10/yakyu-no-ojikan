import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { emptyPitchingLine } from './gameState.ts';
import { needsRest, randomStarter, recordUsage, restedTeam, STARTER_REST_DAYS } from './rest.ts';
import { parseTeams, roleOf } from './teams.ts';

const t = parseTeams(raw)[0];
const line = (outs: number) => ({ ...emptyPitchingLine(), outs });

test('中継ぎは3連投したら次の日は休み、2連投なら投げられる', () => {
  let u = recordUsage({}, 1, { a: line(3) });
  u = recordUsage(u, 2, { a: line(3) });
  assert.equal(needsRest(u, 'a', false, 3), false);
  u = recordUsage(u, 3, { a: line(3) });
  assert.equal(needsRest(u, 'a', false, 4), true);
  // 1日休めば、また投げられる。
  assert.equal(needsRest(u, 'a', false, 5), false);
});

test('中継ぎは前の日に2イニング以上投げたら休み', () => {
  const u = recordUsage({}, 7, { a: line(6) });
  assert.equal(needsRest(u, 'a', false, 8), true);
  assert.equal(needsRest(recordUsage({}, 7, { a: line(5) }), 'a', false, 8), false);
});

test('先発は中4日たつまで投げない', () => {
  const u = recordUsage({}, 10, { s: line(18) });
  assert.equal(needsRest(u, 's', true, 10 + STARTER_REST_DAYS), true);
  assert.equal(needsRest(u, 's', true, 11 + STARTER_REST_DAYS), false);
});

test('古い記録は捨てる', () => {
  let u = recordUsage({}, 1, { a: line(3) });
  for (let d = 2; d < 12; d++) u = recordUsage(u, d, {});
  assert.equal(u.a, undefined);
});

test('疲れの残る投手はその試合のベンチから外れ、今日の先発は外れない', () => {
  const relievers = t.pitchers.filter((p) => roleOf(p) !== 'starter');
  const tired = relievers[0];
  let u = {};
  for (const d of [1, 2, 3]) u = recordUsage(u, d, { [tired.id]: line(3) });
  const r = restedTeam(t, u, 4);
  assert.ok(!r.pitchers.some((p) => p.id === tired.id) && r.farm!.pitchers.some((p) => p.id === tired.id));
  assert.ok(r.pitchers.some((p) => p.id === t.startingPitcher));
  assert.equal(restedTeam(t, undefined, 4), t);
});

test('ローテーションの先発がまだ休みの要るときは、いちばん間の空いた先発が投げる（人が選んだ先発は代えない）', () => {
  const starters = t.pitchers.filter((p) => roleOf(p) === 'starter');
  let u = recordUsage({}, 8, { [t.startingPitcher]: line(18) });
  u = recordUsage(u, 5, Object.fromEntries(starters.filter((p) => p.id !== t.startingPitcher).slice(1).map((p) => [p.id, line(18)])));
  const r = restedTeam(t, u, 10);
  assert.notEqual(r.startingPitcher, t.startingPitcher);
  assert.equal(needsRest(u, r.startingPitcher, true, 10), false);
  assert.equal(restedTeam(t, u, 10, { keepStarter: true }).startingPitcher, t.startingPitcher);
});

test('おまかせの先発は先発投手からランダムで、休みの要る投手は選ばない', () => {
  const starters = t.pitchers.filter((p) => roleOf(p) === 'starter').map((p) => p.id);
  const picked = new Set(starters.map((_, i) => randomStarter(t, undefined, 10, i / starters.length)));
  assert.deepEqual([...picked].sort(), [...starters].sort());
  const usage = recordUsage({}, 10, { [starters[0]]: line(18) });
  for (let u = 0; u < 1; u += 0.05) assert.notEqual(randomStarter(t, usage, 11, u), starters[0]);
});
