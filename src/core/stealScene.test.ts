import assert from 'node:assert/strict';
import { test } from 'node:test';
import { basePos } from './field.ts';
import { StealScene } from './stealScene.ts';

const scene = (safe: boolean, from: 1 | 2 = 1) => new StealScene([{ from, u: from + 0.6, safe }], { text: '', kind: safe ? 'hit' : 'out' });

test('セーフは走者が先、アウトはボールが先に塁へ着き、判定はそのあと', () => {
  const ok = scene(true);
  assert.ok(ok.reach < ok.arrive && ok.call > ok.arrive);
  const out = scene(false);
  assert.ok(out.arrive < out.reach && out.call > out.reach);
  assert.ok(out.duration > out.call);
});

test('二盗はショート、三盗はサードがベースに入り、ボールと走者がその塁に届く', () => {
  assert.equal(scene(true, 1).cover, 'SS');
  const third = scene(false, 2);
  assert.equal(third.cover, '3B');
  const b = basePos(3);
  const ball = third.ballAt(third.arrive);
  assert.ok(Math.hypot(ball.x - b.x, ball.z - b.z) < 0.01);
  assert.equal(third.runnerU(third.runners[0], third.reach), 3);
  assert.ok(Math.hypot(third.coverAt(third.arrive).x - b.x, third.coverAt(third.arrive).z - b.z) < 1);
});

test('ボールは送球の途中で山なりに飛ぶ', () => {
  const s = scene(true);
  const mid = s.ballAt((s.popTime + s.arrive) / 2);
  assert.ok(mid.y > 1.6);
  assert.equal(s.runnerState(s.runners[0], 0), 'run');
  assert.equal(s.runnerState(s.runners[0], s.reach - 0.1), 'slide');
  assert.equal(s.runnerState(s.runners[0], s.reach), 'there');
});
