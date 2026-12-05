import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { score } from './gameState.ts';
import { Match } from './match.ts';
import { emptyPennant } from './pennant.ts';
import { addSeriesGame, seriesHome, seriesStatus, startPostseason, type Postseason } from './postseason.ts';
import { parseTeams } from './teams.ts';

const ps: Postseason = { finals: [], first: 'hirono', second: 'sakuraba', games: [] };
const game = (p: Postseason, winner: string | null) => {
  const next = seriesStatus(p).next!;
  const [a, h] = winner === null ? [2, 2] : winner === next.away ? [3, 1] : [1, 3];
  return addSeriesGame(p, { away: next.away, home: next.home, awayRuns: a, homeRuns: h });
};

test('本拠地は第1・2・6・7戦が first、第3〜5戦と第8戦が second', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => seriesHome(ps, n)), ['hirono', 'hirono', 'sakuraba', 'sakuraba', 'sakuraba', 'hirono', 'hirono', 'sakuraba']);
  assert.deepEqual(seriesStatus(ps).next, { n: 1, home: 'hirono', away: 'sakuraba' });
});

test('先に4勝したほうが優勝し、そのあとの試合は足さない', () => {
  let p = ps;
  for (const w of ['sakuraba', 'hirono', 'sakuraba', 'sakuraba', 'hirono', 'sakuraba']) p = game(p, w);
  const s = seriesStatus(p);
  assert.deepEqual(s.wins, [2, 4]);
  assert.equal(s.winner, 'sakuraba');
  assert.equal(s.next, null);
  assert.equal(addSeriesGame(p, { away: 'hirono', home: 'sakuraba', awayRuns: 1, homeRuns: 0 }), p);
});

test('引き分けがあれば第8戦まで行う', () => {
  let p = ps;
  for (const w of [null, 'hirono', 'hirono', 'hirono', 'sakuraba', 'sakuraba', 'sakuraba']) p = game(p, w);
  const s = seriesStatus(p);
  assert.deepEqual([s.wins, s.ties, s.winner], [[3, 3], 1, null]);
  assert.deepEqual(s.next, { n: 8, home: 'sakuraba', away: 'hirono' });
});

test('新しいシリーズは第8戦が引き分けでも第9戦を行い、4勝まで優勝を決めない', () => {
  let p: Postseason = { ...ps, rulesVersion: 2 };
  for (const w of [null, 'hirono', 'hirono', 'hirono', 'sakuraba', 'sakuraba', 'sakuraba', null]) p = game(p, w);
  assert.equal(seriesStatus(p).winner, null);
  assert.deepEqual(seriesStatus(p).next, { n: 9, home: 'sakuraba', away: 'hirono' });
  assert.equal(seriesHome(p, 8), 'hirono');
  p = game(p, 'hirono');
  assert.equal(seriesStatus(p).winner, 'hirono');
});

test('ファイナルを渡さなければ両リーグの優勝チームで、勝率の高いほうが first', () => {
  const teams = parseTeams(raw);
  const rec = (w: number, l: number) => ({ w, l, t: 0, rs: 0, ra: 0, innings: 0 });
  const p = { ...emptyPennant(), teams: { tetsumine: rec(80, 60), sakuraba: rec(70, 70), hirono: rec(90, 50), jonan: rec(75, 65) } };
  const plain = startPostseason(p, teams);
  assert.deepEqual([plain.first, plain.second], ['hirono', 'tetsumine']);
  const ps = startPostseason(p, teams, [{ league: teams.find((t) => t.id === 'sakuraba')!.league, winner: 'sakuraba', loser: 'tetsumine', wins: [4, 2] }]);
  assert.deepEqual([ps.first, ps.second], ['hirono', 'sakuraba']);
});

test('143試合後は両リーグでファーストとファイナルを行い、記録はペナントに加えない', () => {
  const teams = parseTeams(raw);
  const p = emptyPennant();
  for (const [i, t] of teams.entries()) p.teams[t.id] = { w: 90 - i % 6 * 5, l: 53 + i % 6 * 5, t: 0, rs: 0, ra: 0, innings: 1287 };
  const before = structuredClone(p);
  const series = startPostseason(p, teams);
  assert.equal(series.firstStages?.length, 2);
  assert.equal(series.finals.length, 2);
  assert.equal(series.rulesVersion, 2);
  assert.deepEqual(p, before);
  for (const f of series.finals) {
    assert.ok(f.advantage === 1 || f.advantage === 2);
    assert.ok(f.wins[0] >= f.wins[1]);
  }
});

test('試合の状態を渡すと、イニングごとの得点・安打と、シーズンとは別の選手の成績（投手は役割つき）を残す', () => {
  const teams = parseTeams(raw);
  const find = (id: string) => teams.find((t) => t.id === id)!;
  const m = new Match({ away: find('sakuraba'), home: find('hirono'), innings: 9, mode: 'auto', difficulty: 'normal', seed: 3 });
  m.skipToEnd();
  const s = m.state;
  const p = addSeriesGame(ps, { away: 'sakuraba', home: 'hirono', awayRuns: score(s, 0), homeRuns: score(s, 1) }, s);
  const [g] = p.games;
  assert.equal(g.innings![0].reduce((a, b) => a + b, 0), g.awayRuns);
  assert.deepEqual(g.hits, [s.teams[0].hits, s.teams[1].hits]);
  assert.deepEqual(Object.keys(p.batting!).sort(), Object.keys(s.batting).sort());
  assert.deepEqual(g.batting, s.batting);
  const starter = s.teams[1].team.startingPitcher;
  assert.equal(p.pitching![starter].g, 1);
  assert.deepEqual([p.players![starter].team, p.players![starter].role], ['hirono', 'starter']);
});
