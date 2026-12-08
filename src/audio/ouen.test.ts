import assert from 'node:assert/strict';
import { test } from 'node:test';
import { themeOf } from './ouen.ts';

test('応援歌は球団ごとに違うメロディで、4小節に収まり、毎回同じものができる', () => {
  const a = themeOf('kyoto', false);
  const b = themeOf('satsuma', false);
  assert.deepEqual(themeOf('kyoto', false), a);
  assert.notDeepEqual(a.notes.map((n) => n.freq), b.notes.map((n) => n.freq));
  for (const n of a.notes) assert.ok(n.at >= 0 && n.at + n.len <= 16 + 1e-9 && n.freq! > 100);
  // 太鼓は毎拍打つ。
  for (let beat = 0; beat < 16; beat++) assert.ok(a.drums.includes(beat));
});

test('チャンステーマは、ふだんの応援歌より速く、太鼓も多い', () => {
  const normal = themeOf('kyoto', false);
  const chance = themeOf('kyoto', true);
  assert.ok(chance.tempo > normal.tempo);
  assert.ok(chance.drums.length > normal.drums.length);
});
