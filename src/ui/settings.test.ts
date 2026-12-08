import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { editOf, replaceSlot } from '../core/lineupEdit.ts';
import { parseTeams } from '../core/teams.ts';
import { DEFAULT_SETTINGS, loadSettings, savedLineup, saveSettings, withSavedLineup } from './settings.ts';

test('2027年と2028年の控え選手への変更を年度ごとに保存する', () => {
  const teams = parseTeams(raw);
  const team = 'kyoto';
  let settings = { ...DEFAULT_SETTINGS, team, year: 2027 };
  const past = teams.find((t) => t.id === team)!;
  const older = replaceSlot(editOf(past), 0, past.batters.find((b) => !past.lineup.includes(b.id))!.id);
  settings = withSavedLineup(settings, older);
  settings = { ...settings, year: 2028 };
  const recent = teams.find((t) => t.id === team)!;
  const newer = replaceSlot(editOf(recent), 0, recent.batters.filter((b) => !recent.lineup.includes(b.id))[1].id);
  settings = withSavedLineup(settings, newer);
  assert.deepEqual(savedLineup(settings, 2027, team), older);
  assert.deepEqual(savedLineup(settings, 2028, team), newer);
  assert.notEqual(older.slots[0].id, newer.slots[0].id);
  settings = withSavedLineup(settings, undefined);
  assert.equal(savedLineup(settings, 2028, team), undefined);
  assert.deepEqual(savedLineup(settings, 2027, team), older);
});

test('既存の音声設定を一度オフにし、その後の設定変更を保存する', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored = JSON.stringify({ sound: true, ouen: true, commentary: true, parkAnnounce: true, fielding: 'manual' });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => stored, setItem: (_key: string, value: string) => { stored = value; } }
  });
  try {
    const migrated = loadSettings();
    assert.deepEqual([migrated.ouen, migrated.commentary, migrated.parkAnnounce, migrated.crowd], [false, false, false, true]);
    assert.ok(!Object.hasOwn(migrated, 'sound'));
    assert.equal(migrated.fielding, 'manual');
    assert.deepEqual(loadSettings(), migrated);
    saveSettings({ ...migrated, crowd: false, commentary: true });
    assert.equal(loadSettings().crowd, false);
    assert.equal(loadSettings().commentary, true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
