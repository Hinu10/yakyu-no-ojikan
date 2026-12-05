import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inningLines, pitchCallLines, pitchLines, resultLines, roarLines, stealStartLines } from './commentary.ts';

test('本塁打は実況のあとに解説が続く', () => {
  const lines = resultLines({ text: 'ホームラン！　2点！', kind: 'run' }, '山田', 0, 0.9);
  assert.deepEqual(lines.map((l) => l.speaker), ['announcer', 'analyst']);
  assert.equal(lines[0].text, '山田、ホームラン！、2点！');
});

test('ファウルや案内は話さない', () => {
  assert.deepEqual(resultLines({ text: 'ファウル', kind: 'call' }, '山田', 0, 0), []);
  assert.deepEqual(resultLines({ text: 'タイム', kind: 'info' }, '山田', 0, 0), []);
});

test('打球の途中のひとことは、沸く段階で変わる', () => {
  assert.notEqual(roarLines(1, 0)[0].text, roarLines(3, 0)[0].text);
  assert.equal(inningLines(3, 'bottom', '東京')[0].text, '3回のうら、東京の攻撃です。');
});

test('投球と判定を実況する', () => {
  assert.equal(pitchLines({ balls: 3, strikes: 2 }, false, 0)[0].text, 'フルカウントから、投げた。');
  assert.match(pitchLines({ balls: 0, strikes: 0 }, true, 0)[0].text, /セットポジション/);
  assert.equal(pitchCallLines('ストライク', 148, 'ストレート')[0].text, 'ストライク。148キロ、ストレート。');
});

test('盗塁はスタートと結果を実況する', () => {
  assert.equal(stealStartLines([1])[0].text, 'ランナー、走った！');
  assert.equal(stealStartLines([1, 2])[0].text, 'ダブルスチール！');
  assert.equal(resultLines({ text: 'ボール　二盗成功！', kind: 'hit' }, '山田', 0, 0.9)[0].text, 'ボール、二盗成功！');
  assert.equal(resultLines({ text: 'ストライク　三盗失敗（山田 太郎）', kind: 'out' }, '山田', 0, 0.9)[0].text, 'ストライク、三盗失敗');
});
