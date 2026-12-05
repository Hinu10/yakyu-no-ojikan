import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { editOf, replaceSlot } from '../core/lineupEdit.ts';
import { parseTeams } from '../core/teams.ts';
import { DEFAULT_SETTINGS, savedLineup, withSavedLineup } from './settings.ts';

test('控え選手への変更を年度ごとに保存する', () => {
  const [t] = parseTeams(raw);
  const team = t.id;
  const bench = t.batters.filter((b) => !t.lineup.includes(b.id));
  let settings = { ...DEFAULT_SETTINGS, team, year: 2027 };
  const older = replaceSlot(editOf(t), 0, bench[0].id);
  settings = withSavedLineup(settings, older);
  settings = { ...settings, year: 2028 };
  const newer = replaceSlot(editOf(t), 0, bench[1].id);
  settings = withSavedLineup(settings, newer);
  assert.deepEqual(savedLineup(settings, 2027, team), older);
  assert.deepEqual(savedLineup(settings, 2028, team), newer);
  assert.notEqual(older.slots[0].id, newer.slots[0].id);
  settings = withSavedLineup(settings, undefined);
  assert.equal(savedLineup(settings, 2028, team), undefined);
  assert.deepEqual(savedLineup(settings, 2027, team), older);
});
