import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batterAnnounce, pinchHitterAnnounce, relieverAnnounce } from './parkAnnounce.ts';

const texts = (lines: { text: string }[]) => lines.map((l) => l.text).join('');

test('打者は打順・守備位置・名字の順に読み、背番号は最初の打席だけ', () => {
  const p = { name: '大森 煌大', number: 5 };
  assert.equal(texts(batterAnnounce(4, '3B', p, true)), '4番、サード、大森。背番号、5。');
  assert.equal(texts(batterAnnounce(4, '3B', p, false)), '4番、サード、大森。');
  assert.ok(batterAnnounce(4, '3B', p, true).every((l) => l.speaker === 'pa'));
});

test('交代は「代わりまして」で読む', () => {
  const out = { name: '神崎 亮', number: 18 };
  const sub = { name: 'ミラー', number: 44 };
  assert.equal(texts(relieverAnnounce(out, sub)), 'ピッチャー、神崎に代わりまして、ミラー。ピッチャーは、ミラー。背番号、44。');
  assert.equal(texts(pinchHitterAnnounce(out, sub)), 'バッター、神崎に代わりまして、ミラー。バッターは、ミラー。背番号、44。');
});
