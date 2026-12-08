import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import raw from '../data/teams.json' with { type: 'json' };
import { parseTeams } from '../core/teams.ts';
import { Crowd, fanShare, outfit } from './crowd.ts';

test('観客はほとんどがユニフォーム姿で、席の場所でホーム・ビジターの割合が変わる', () => {
  const areas = {
    rightField: { x: 60, z: 80, outfield: true },
    leftPole: { x: -60, z: 75, outfield: true },
    leftCenter: { x: -20, z: 110, outfield: true },
    firstBase: { x: 30, z: 10, outfield: false },
    thirdBase: { x: -30, z: 10, outfield: false },
    behindHome: { x: 0, z: -20, outfield: false }
  };
  for (const [name, seat] of Object.entries(areas)) {
    const [home, visitor] = fanShare(seat);
    assert.ok(home + visitor >= 0.9, `${name} は私服が多すぎる`);
  }
  assert.ok(fanShare(areas.rightField)[0] > 0.9);
  assert.ok(fanShare(areas.leftPole)[1] > 0.9);
  // 外野の応援席には、相手チームのファンが混ざらない。
  for (const seat of [areas.rightField, areas.leftPole, areas.leftCenter]) assert.ok(Math.min(...fanShare(seat)) === 0);
  assert.equal(fanShare(areas.rightField)[1], 0);
  assert.equal(fanShare(areas.leftCenter)[0], 0);
  assert.ok(fanShare(areas.firstBase)[0] > fanShare(areas.thirdBase)[0]);
  assert.ok(fanShare(areas.thirdBase)[1] > fanShare(areas.firstBase)[1]);
  // 全体ではホームのファンが多い。
  const all = Object.values(areas).map(fanShare);
  assert.ok(all.reduce((n, [h]) => n + h, 0) > all.reduce((n, [, v]) => n + v, 0));
});

test('観客のユニフォームは、どの型でもメインカラーとサブカラーの両方が入る', () => {
  for (const t of parseTeams(raw)) {
    for (const kind of ['home', 'color', 'alt'] as const) {
      const wear = outfit(t.colors, kind);
      assert.ok(wear.includes(t.colors.primary) && wear.includes(t.colors.secondary), `${t.nameJa} の ${kind}`);
    }
  }
});

test('観客が席を離れると座席から消え、戻ると同じ席に現れる', () => {
  const crowd = new Crowd([{ x: 20, y: 3, z: 40, yaw: 0, outfield: false }]);
  const body = crowd.group.children.find((x): x is THREE.InstancedMesh => x instanceof THREE.InstancedMesh)!;
  const matrix = new THREE.Matrix4();
  const size = () => {
    body.getMatrixAt(0, matrix);
    return new THREE.Vector3().setFromMatrixScale(matrix).length();
  };
  const seated = size();
  assert.ok(seated > 1);
  crowd.setSeatAway(0, true);
  assert.equal(size(), 0);
  crowd.setSeatAway(0, false);
  assert.ok(Math.abs(size() - seated) < 1e-6);
});

test('客席と旗は歓声が上がるまで静止し、歓声が収まるとまた止まる', () => {
  const crowd = new Crowd([
    { x: -50, y: 3, z: 80, yaw: 0, outfield: true },
    { x: 50, y: 3, z: 80, yaw: 0, outfield: true }
  ]);
  const [visitor, home] = parseTeams(raw);
  crowd.setTeams([visitor.colors, home.colors]);
  const flags = crowd['flags'];
  const uniforms = crowd['uniforms'];
  crowd.update(1);
  assert.equal(uniforms.uTime.value, 0);
  assert.ok(flags.every((f) => f.cloth.rotation.y === 0 && f.pole.rotation.z === 0));

  crowd.cheer(1, 1);
  crowd.update(0.25);
  assert.ok(uniforms.uEx.value.y > 0);
  assert.ok(flags.filter((f) => f.team === 1).some((f) => f.pole.rotation.z !== 0));
  assert.ok(flags.filter((f) => f.team === 0).every((f) => f.pole.rotation.z === 0));

  crowd.update(3);
  assert.equal(crowd.cheering, false);
  assert.equal(uniforms.uEx.value.lengthSq(), 0);
  assert.ok(flags.every((f) => f.cloth.rotation.y === 0 && f.pole.rotation.z === 0));
  const stoppedAt = uniforms.uTime.value;
  crowd.update(1);
  assert.equal(uniforms.uTime.value, stoppedAt);
});
