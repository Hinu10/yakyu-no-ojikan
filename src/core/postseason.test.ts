import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { score } from './gameState.ts';
import { Match } from './match.ts';
import { emptyPennant } from './pennant.ts';
import { addSeriesGame, seriesHome, seriesStatus, startPostseason, type Postseason } from './postseason.ts';
import { parseTeams } from './teams.ts';

const ps: Postseason = { finals: [], first: 'kyoto', second: 'suruga', games: [] };
const game = (p: Postseason, winner: string | null) => {
  const next = seriesStatus(p).next!;
  const [a, h] = winner === null ? [2, 2] : winner === next.away ? [3, 1] : [1, 3];
  return addSeriesGame(p, { away: next.away, home: next.home, awayRuns: a, homeRuns: h });
};

test('本拠地は第1・2・6・7戦が first、第3〜5戦と第8戦が second', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => seriesHome(ps, n)), ['kyoto', 'kyoto', 'suruga', 'suruga', 'suruga', 'kyoto', 'kyoto', 'suruga']);
  assert.deepEqual(seriesStatus(ps).next, { n: 1, home: 'kyoto', away: 'suruga' });
});

test('先に4勝したほうが優勝し、そのあとの試合は足さない', () => {
  let p = ps;
  for (const w of ['suruga', 'kyoto', 'suruga', 'suruga', 'kyoto', 'suruga']) p = game(p, w);
  const s = seriesStatus(p);
  assert.deepEqual(s.wins, [2, 4]);
  assert.equal(s.winner, 'suruga');
  assert.equal(s.next, null);
  assert.equal(addSeriesGame(p, { away: 'kyoto', home: 'suruga', awayRuns: 1, homeRuns: 0 }), p);
});

test('引き分けがあれば第8戦まで行う', () => {
  let p = ps;
  for (const w of [null, 'kyoto', 'kyoto', 'kyoto', 'suruga', 'suruga', 'suruga']) p = game(p, w);
  const s = seriesStatus(p);
  assert.deepEqual([s.wins, s.ties, s.winner], [[3, 3], 1, null]);
  assert.deepEqual(s.next, { n: 8, home: 'suruga', away: 'kyoto' });
});

test('新しいシリーズは第8戦が引き分けでも第9戦を行い、4勝まで優勝を決めない', () => {
  let p: Postseason = { ...ps, rulesVersion: 2 };
  for (const w of [null, 'kyoto', 'kyoto', 'kyoto', 'suruga', 'suruga', 'suruga', null]) p = game(p, w);
  assert.equal(seriesStatus(p).winner, null);
  assert.deepEqual(seriesStatus(p).next, { n: 9, home: 'suruga', away: 'kyoto' });
  assert.equal(seriesHome(p, 8), 'kyoto');
  p = game(p, 'kyoto');
  assert.equal(seriesStatus(p).winner, 'kyoto');
});

test('シーズン途中なら、順位表の1位と2位でシリーズを組む（1位が first）', () => {
  const teams = parseTeams(raw);
  const rec = (w: number, l: number) => ({ w, l, t: 0, rs: 0, ra: 0, innings: 0 });
  const p = { ...emptyPennant(), teams: { shinshu: rec(80, 40), suruga: rec(60, 60), kyoto: rec(90, 30), tosa: rec(70, 50) } };
  const ps = startPostseason(p, teams);
  assert.deepEqual([ps.first, ps.second], ['kyoto', 'shinshu']);
  assert.deepEqual(ps.firstStages, []);
});

test('125試合後は2位と3位でファーストステージを行い、勝者が1位とシリーズを戦う。記録はペナントに加えない', () => {
  const teams = parseTeams(raw);
  const p = emptyPennant();
  for (const [i, t] of teams.entries()) p.teams[t.id] = { w: 80 - i * 5, l: 45 + i * 5, t: 0, rs: 0, ra: 0, innings: 1125 };
  const before = structuredClone(p);
  const series = startPostseason(p, teams);
  assert.equal(series.rulesVersion, 2);
  assert.deepEqual(p, before);
  assert.equal(series.finals.length, 0);
  assert.equal(series.firstStages?.length, 1);
  const stage = series.firstStages![0];
  assert.deepEqual([stage.winner, stage.loser].sort(), [teams[1].id, teams[2].id].sort());
  assert.ok(stage.wins[0] >= stage.wins[1]);
  assert.equal(series.first, teams[0].id, '1位が本拠地を多く持つ');
  assert.equal(series.second, stage.winner);
});

test('試合の状態を渡すと、イニングごとの得点・安打と、シーズンとは別の選手の成績（投手は役割つき）を残す', () => {
  const teams = parseTeams(raw);
  const find = (id: string) => teams.find((t) => t.id === id)!;
  const m = new Match({ away: find('suruga'), home: find('kyoto'), innings: 9, mode: 'auto', difficulty: 'normal', seed: 3 });
  m.skipToEnd();
  const s = m.state;
  const p = addSeriesGame(ps, { away: 'suruga', home: 'kyoto', awayRuns: score(s, 0), homeRuns: score(s, 1) }, s);
  const [g] = p.games;
  assert.equal(g.innings![0].reduce((a, b) => a + b, 0), g.awayRuns);
  assert.deepEqual(g.hits, [s.teams[0].hits, s.teams[1].hits]);
  assert.deepEqual(Object.keys(p.batting!).sort(), Object.keys(s.batting).sort());
  assert.deepEqual(g.batting, s.batting);
  const starter = s.teams[1].team.startingPitcher;
  assert.equal(p.pitching![starter].g, 1);
  assert.deepEqual([p.players![starter].team, p.players![starter].role], ['kyoto', 'starter']);
});
