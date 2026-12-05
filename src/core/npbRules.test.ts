import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { createGameState, pitcherAsBatter, usesDesignatedHitter } from './gameState.ts';
import { benchBatters, benchPitchers } from './gameState.ts';
import { Match } from './match.ts';
import { substitute } from './rules.ts';
import { gameDayTeam, isForeign, lineupOf, parseTeams } from './teams.ts';

const teams = parseTeams(raw);
const cosmo = teams.find((t) => t.league === 'コスモ・リーグ')!;
const gaia = teams.find((t) => t.league === 'ガイア・リーグ')!;

test('2026年以前のコスモ主催は投手が打席に立ち、2027年以降はDH', () => {
  assert.equal(usesDesignatedHitter(2026, cosmo), false);
  assert.equal(usesDesignatedHitter(2026, gaia), true);
  assert.equal(usesDesignatedHitter(2027, cosmo), true);
  const s = createGameState(gaia, cosmo, 9, 'manual', 3, false);
  for (const t of s.teams) {
    const slot = t.positions.indexOf('P');
    assert.ok(slot >= 0);
    assert.equal(t.lineup[slot].id, t.pitcher.id);
    assert.equal(t.positions.includes('DH'), false);
  }
});

test('DHなしの試合では投手が9番に入り、指名打者より後ろの打者が繰り上がる', () => {
  const s = createGameState(gaia, cosmo, 9, 'manual', 3, false);
  [gaia, cosmo].forEach((team, i) => {
    const t = s.teams[i];
    assert.equal(t.lineup.length, 9);
    assert.equal(t.positions[8], 'P');
    assert.equal(t.lineup[8].id, t.pitcher.id);
    assert.deepEqual(t.lineup.slice(0, 8).map((b) => b.id), lineupOf(team).filter((b) => b.position !== 'DH').map((b) => b.id));
  });
});

test('投手への代打後、新しい投手が同じ打順を引き継ぐ', () => {
  const s = createGameState(gaia, cosmo, 9, 'manual', 3, false);
  const t = s.teams[0];
  const slot = t.positions.indexOf('P');
  const hitter = benchBatters(t)[0];
  const relief = benchPitchers(t)[0];
  substitute(s, 0, { kind: 'batter', slot, playerId: hitter.id });
  assert.equal(t.lineup[slot].id, hitter.id);
  substitute(s, 0, { kind: 'pitcher', playerId: relief.id });
  assert.equal(t.lineup[slot].id, relief.id);
  assert.deepEqual(t.lineup[slot], pitcherAsBatter(relief));
});

test('DHなしの9回戦を最後まで進められる', () => {
  const m = new Match({ away: gaia, home: cosmo, innings: 9, dh: false, mode: 'auto', seed: 47 });
  m.skipToEnd();
  assert.equal(m.state.over, true);
  assert.ok(m.state.teams.every((t) => t.positions.includes('P')));
});

test('外国人は1軍に5人登録でき、試合では4人に絞る', () => {
  const foreignIds = cosmo.pitchers.slice(0, 4).map((p) => p.id);
  const five = { ...cosmo, pitchers: cosmo.pitchers.map((p) => foreignIds.includes(p.id) ? { ...p, foreign: true } : p) };
  assert.equal([...five.batters, ...five.pitchers].filter(isForeign).length, 5);
  const game = gameDayTeam(five);
  assert.equal([...game.batters, ...game.pitchers].filter(isForeign).length, 4);
  assert.ok(game.pitchers.some((p) => p.id === game.startingPitcher));
  assert.ok(game.lineup.every((id) => game.batters.some((b) => b.id === id)));
});
