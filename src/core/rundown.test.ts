import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { createGameState, currentBatter } from './gameState.ts';
import { distXZ, rad, v3 } from './math.ts';
import { NO_INPUT, PlaySim } from './play.ts';
import { Rng } from './rng.ts';
import { parseTeams } from './teams.ts';

const [away, home] = parseTeams(raw);

/** 二塁走者がいてショートゴロ。捕った瞬間に、走者を二・三塁間の真ん中に置き、打者は一塁に着いたことにする。 */
function trapped(seed: number, u = 2.5, target = 3) {
  const s = createGameState(away, home, 3);
  s.bases[2] = s.teams[0].lineup[7].id;
  const speed = 22;
  const sim = new PlaySim({
    state: s,
    batter: currentBatter(s),
    fielding: s.teams[1],
    origin: v3(0, 0.8, 0.45),
    velocity: v3(speed * Math.cos(rad(-8)) * Math.sin(rad(-18)), speed * Math.sin(rad(-8)), speed * Math.cos(rad(-8)) * Math.cos(rad(-18))),
    launch: -8,
    bunt: false,
    running: 'normal',
    humanDefense: false,
    humanOffense: false,
    rng: new Rng(seed)
  });
  while (sim.ballMode !== 'held' && !sim.done) sim.tick(1 / 60, NO_INPUT);
  const runner = sim.runners.find((r) => r.origin === 2)!;
  runner.u = u;
  runner.target = target;
  const batter = sim.runners.find((r) => r.isBatter)!;
  batter.u = 1;
  batter.target = 1;
  return { sim, runner };
}

test('塁間で挟まれた走者は挟殺プレーになり、野手が走者へ詰めてタッチアウトにする', () => {
  let outs = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { sim, runner } = trapped(seed);
    let sawRundown = false;
    let stepped = false;
    while (!sim.done) {
      sim.tick(1 / 60, NO_INPUT);
      const rd = sim.rundown;
      if (!rd) continue;
      sawRundown = true;
      // 受け手はベースの上で待たず、前に出て構える（ボールを持っていない野手も動く）。
      for (const base of [rd.lo, rd.hi]) {
        const f = sim.fielders[rd.cover[base]];
        if (sim.holder !== rd.cover[base] && f.target && distXZ(f.target, v3(0, 0, 0)) > 0) stepped ||= f.role === 'cover';
      }
    }
    assert.ok(sawRundown, `seed ${seed}：挟殺にならなかった`);
    assert.ok(stepped, `seed ${seed}：受け手が動かなかった`);
    if (runner.state === 'out') outs++;
    assert.ok(sim.time < 45);
  }
  // ほとんどの挟殺はアウトになる。
  assert.ok(outs >= 16, `アウト ${outs}/20`);
});
