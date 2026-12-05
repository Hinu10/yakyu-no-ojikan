import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { playAllStar } from './allStar.ts';
import { seasonAwards, sawamuraPoints } from './awards.ts';
import { farmDay, miniStandings, playPreseason, PRESEASON_GAMES } from './farm.ts';
import { createGameState, emptyPitchingLine, onBasePct, score } from './gameState.ts';
import { Match } from './match.ts';
import { estimateService, runOffseason, waiverOrder, FA_YEARS } from './offseason.ts';
import { addGame, calendarDay, emptyPennant, emptyRecord, interleagueStandings, leagues, magicNumber, SEASON_GAMES, standings, titleRaces, type Pennant } from './pennant.ts';
import { DEADLINE_GAME_DAY } from './registration.ts';
import { Rng } from './rng.ts';
import { endHalfInning, substitute } from './rules.ts';
import { allBatters, allPitchers, parseTeams } from './teams.ts';
import { applyTransfers, midseasonMoves } from './transfers.ts';

const teams = parseTeams(raw);
const [cosmo, gaia] = leagues(teams);
const rng = (seed: number) => {
  const r = new Rng(seed);
  return () => r.next();
};

/** 表の攻撃で得点を入れて、裏から始める：先攻が lead 点リード。 */
function leadingGame(lead: number) {
  const s = createGameState(teams[0], teams[1], 9, 'auto', 3);
  s.teams[0].runsByInning = [lead];
  s.inning = 9;
  s.half = 'bottom';
  s.decision = { win: s.teams[0].pitcher.id, lose: s.teams[1].pitcher.id };
  return s;
}
const relief = (s: ReturnType<typeof leadingGame>, team: 0 | 1) => s.teams[team].team.pitchers.find((p) => p.id !== s.teams[team].pitcher.id)!;

test('3点差以内で1回を投げて締めた抑えにセーブがつく', () => {
  const s = leadingGame(3);
  s.pitching[s.teams[0].pitcher.id] = { ...emptyPitchingLine(), outs: 24 };
  const closer = relief(s, 0);
  substitute(s, 0, { kind: 'pitcher', playerId: closer.id });
  s.pitching[closer.id] = { ...emptyPitchingLine(), outs: 3 };
  s.outs = 2;
  endHalfInning(s);
  assert.equal(s.over, true);
  assert.equal(s.pitching[closer.id].sv, 1);
  assert.equal(s.pitching[s.teams[0].removed[0]].w, 1);
  assert.equal(s.pitching[s.teams[0].removed[0]].gs, 1);
});

test('4点差で1回だけならセーブもホールドもつかない', () => {
  const s = leadingGame(4);
  s.pitching[s.teams[0].pitcher.id] = { ...emptyPitchingLine(), outs: 21 };
  const setup = relief(s, 0);
  substitute(s, 0, { kind: 'pitcher', playerId: setup.id });
  s.pitching[setup.id] = { ...emptyPitchingLine(), outs: 3 };
  const closer = s.teams[0].team.pitchers.find((p) => p.id !== setup.id && !s.teams[0].removed.includes(p.id))!;
  substitute(s, 0, { kind: 'pitcher', playerId: closer.id });
  s.pitching[closer.id] = { ...emptyPitchingLine(), outs: 3 };
  endHalfInning(s);
  assert.equal(s.pitching[closer.id].sv ?? 0, 0);
  assert.equal(s.pitching[setup.id].hld ?? 0, 0, '4点差の登板は条件を満たさない');
});

test('3点差で登板してリードを守った投手にホールドがつく', () => {
  const s = leadingGame(2);
  s.pitching[s.teams[0].pitcher.id] = { ...emptyPitchingLine(), outs: 21 };
  const setup = relief(s, 0);
  substitute(s, 0, { kind: 'pitcher', playerId: setup.id });
  s.pitching[setup.id] = { ...emptyPitchingLine(), outs: 3 };
  const closer = s.teams[0].team.pitchers.find((p) => p.id !== setup.id && !s.teams[0].removed.includes(p.id))!;
  substitute(s, 0, { kind: 'pitcher', playerId: closer.id });
  s.pitching[closer.id] = { ...emptyPitchingLine(), outs: 3 };
  endHalfInning(s);
  assert.equal(s.pitching[setup.id].hld, 1);
  assert.equal(s.pitching[closer.id].sv, 1);
});

test('ふつうの試合でも投手の記録がそろい、シーズンの通算に足される', () => {
  let p = emptyPennant();
  for (let seed = 1; seed <= 6; seed++) {
    const m = new Match({ away: teams[0], home: teams[1], innings: 9, mode: 'auto', seed });
    m.skipToEnd();
    p = addGame(p, m.state);
    const gs = Object.values(m.state.pitching).reduce((n, l) => n + (l.gs ?? 0), 0);
    assert.equal(gs, 2);
    assert.ok(score(m.state, 0) >= 0);
  }
  assert.equal(Object.values(p.pitching).reduce((n, l) => n + (l.gs ?? 0), 0), 12);
});

test('出塁率は犠飛を分母に入れる', () => {
  assert.equal(onBasePct({ pa: 10, ab: 8, h: 3, hr: 0, rbi: 0, bb: 1, hbp: 0, sf: 1 }), 0.4);
});

test('順位：勝率と勝利数が並べば対戦成績、それも並べば前年の順位', () => {
  const six = cosmo.teams;
  const rec = { ...emptyRecord(), w: 70, l: 70, t: 3 };
  const p: Pennant = { ...emptyPennant(), teams: Object.fromEntries(six.map((t) => [t.id, rec])), headToHead: { [`${six[3].id}|${six[0].id}`]: 14, [`${six[0].id}|${six[3].id}`]: 11 }, prevRank: { [six[5].id]: 1 } };
  const order = standings(p, six).map((r) => r.team.id);
  assert.equal(order[0], six[3].id);
  assert.ok(order.indexOf(six[5].id) < order.indexOf(six[1].id));
  assert.ok(order.indexOf(six[0].id) === 5);
});

test('マジック：首位が残りで何勝すれば決まるか', () => {
  const six = cosmo.teams;
  const base = Object.fromEntries(six.map((t) => [t.id, { ...emptyRecord(), w: 60, l: 80 }]));
  const near: Pennant = { ...emptyPennant(), teams: { ...base, [six[0].id]: { ...emptyRecord(), w: 100, l: 40 } } };
  const m = magicNumber(near, six)!;
  assert.equal(m.team.id, six[0].id);
  assert.equal(m.magic, 0, '2位が全勝しても63勝なので、もう決まっている');
  const close: Pennant = { ...emptyPennant(), teams: { ...base, [six[0].id]: { ...emptyRecord(), w: 61, l: 79 } } };
  const n = magicNumber(close, six)!;
  assert.ok(n.magic > 0 && n.magic <= SEASON_GAMES - 140);
});

test('交流戦の成績が別に残り、順位がつく', () => {
  const m = new Match({ away: cosmo.teams[0], home: gaia.teams[0], innings: 9, mode: 'auto', seed: 3 });
  m.skipToEnd();
  const p = addGame(emptyPennant(), m.state);
  assert.equal(Object.keys(p.interleague!).length, 2);
  const rows = interleagueStandings(p, teams);
  assert.equal(rows.length, 12);
  assert.ok(rows[0].record.outsFor > 0 || rows[0].record.t > 0);
});

test('オールスターの中断の分だけ暦が進む', () => {
  assert.equal(calendarDay(100) - calendarDay(99), 5);
  assert.ok(calendarDay(DEADLINE_GAME_DAY) <= 125, '7月31日まで');
});

test('タイトルに盗塁・出塁率・勝率・セーブ・中継ぎが入る', () => {
  const races = titleRaces(emptyPennant(), teams);
  assert.deepEqual(races.batting.map((r) => r.label).slice(-2), ['最多盗塁', '最高出塁率']);
  assert.deepEqual(races.pitching.map((r) => r.label).slice(-3), ['最高勝率', '最多セーブ', '最優秀中継ぎ']);
});

test('2軍の試合は2軍と控えの選手で行い、1軍の成績に足さない', () => {
  const regs = {};
  let farm = farmDay(undefined, teams, regs, 0, rng(1));
  for (let d = 1; d < 30; d++) farm = farmDay(farm, teams, regs, d, rng(d + 1));
  const first = new Set(teams.flatMap((t) => [...t.batters, ...t.pitchers].map((x) => x.id)));
  assert.ok(Object.keys(farm.batting).length > 50);
  const lineups = new Set(teams.flatMap((t) => [...t.lineup, ...t.pitchers.filter((p) => p.id === t.startingPitcher).map((p) => p.id)]));
  assert.ok(Object.keys(farm.batting).every((id) => !lineups.has(id)), 'スタメンは2軍に出ない');
  assert.ok(first.size > 0);
  const rec = farm.teams[teams[0].id];
  assert.equal(rec.w + rec.l + rec.t, 30);
  const hits = Object.values(farm.batting).reduce((n, l) => n + l.h, 0);
  const ab = Object.values(farm.batting).reduce((n, l) => n + l.ab, 0);
  assert.ok(hits / ab > 0.15 && hits / ab < 0.35, `打率 ${hits / ab}`);
});

test('寛ブの2軍はリーグの上位に入る', () => {
  const gaiaTeams = gaia.teams;
  const r = rng(6);
  let farm = farmDay(undefined, teams, {}, 0, r);
  for (let d = 1; d < 143; d++) farm = farmDay(farm, teams, {}, d, r);
  const order = miniStandings(farm, gaiaTeams).map((x) => x.team.id);
  assert.ok(order.indexOf('kanbu') <= 1, order.join());
});

test('オープン戦は全球団が同じ数だけ戦う', () => {
  const m = playPreseason(teams, rng(5));
  for (const t of teams) {
    const r = m.teams[t.id];
    assert.equal(r.w + r.l + r.t, PRESEASON_GAMES);
  }
});

test('オールスター：両リーグの選抜で2試合。シーズンの成績は変わらない', () => {
  const p = emptyPennant();
  const r = playAllStar(p, teams, 9);
  assert.equal(r.games.length, 2);
  assert.equal(r.games[0].home, r.games[1].away);
  assert.equal(Object.keys(p.batting).length, 0);
});

test('シーズン中の移籍は期限まで。2軍の選手が相手の2軍に移り、当て直しても同じ', () => {
  const list = teams.map((t) => ({ ...t }));
  let p = emptyPennant();
  const moves = [];
  const random = rng(4);
  for (let d = 1; d <= DEADLINE_GAME_DAY; d++) {
    const r = midseasonMoves({ ...p, day: d }, list, random);
    p = r.pennant;
    applyTransfers(list, r.moves);
    moves.push(...r.moves);
  }
  assert.ok(moves.length > 0);
  assert.deepEqual(midseasonMoves({ ...p, day: DEADLINE_GAME_DAY + 1 }, list, () => 0).moves, []);
  const again = teams.map((t) => ({ ...t }));
  applyTransfers(again, p.transfers ?? []);
  applyTransfers(again, p.transfers ?? []);
  const ids = again.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(again.map((t) => t.batters.length), teams.map((t) => t.batters.length));
  assert.doesNotThrow(() => parseTeams({ teams: again }));
});

test('ウェーバーは下位から、交流戦で負け越したリーグが先', () => {
  const inter = { outsFor: 0, outsAgainst: 0 };
  const p: Pennant = { ...emptyPennant(), interleague: { [cosmo.teams[0].id]: { ...emptyRecord(), ...inter, w: 12 }, [gaia.teams[0].id]: { ...emptyRecord(), ...inter, w: 5 } } };
  const order = waiverOrder(p, teams);
  assert.equal(order.length, 12);
  assert.ok(gaia.teams.some((t) => t.id === order[0]));
  assert.ok(cosmo.teams.some((t) => t.id === order[1]));
});

test('FA：年数の足りない選手は宣言せず、1位指名は全球団で別の選手になる', () => {
  const none = runOffseason(teams, emptyPennant(), 2028, rng(8), {});
  assert.equal(none.moves.filter((m) => m.kind === 'fa-declare').length, 0);
  const firsts = none.moves.filter((m) => m.kind === 'draft' && m.note.startsWith('1位'));
  assert.equal(firsts.length, 12);
  assert.equal(new Set(firsts.map((m) => m.name)).size, 12);
  assert.ok(FA_YEARS.domestic === 8);
});

test('1軍の年数の見積もり：記録の飛んだ年も続けて数え、古くからいる選手には前の年数を足す', () => {
  const s = estimateService({ 2020: ['old'], 2024: ['old', 'new'], 2026: ['old', 'new'] });
  assert.ok(s.old >= 7 && s.old <= 13);
  assert.equal(s.new, 3);
});

test('FA：権利を持つ選手が宣言し、移籍にはランクがつき、権利の年数が戻る', () => {
  const all = Object.fromEntries(teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => [x.id, 10])));
  const r = runOffseason(teams, emptyPennant(), 2028, rng(2), all);
  const declared = r.moves.filter((m) => m.kind === 'fa-declare');
  assert.ok(declared.length > 0);
  for (const m of r.moves.filter((x) => x.kind === 'fa')) assert.match(m.note, /ランク[ABC]/);
  for (const t of teams) for (const x of [...allBatters(t), ...allPitchers(t)]) if (declared.some((m) => m.name === x.name)) assert.equal(r.service[x.id], 4);
  const stay = r.moves.filter((m) => m.kind === 'fa-stay').map((m) => m.name);
  const after = r.teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.name));
  for (const n of stay) assert.ok(after.includes(n));
  const gone = r.moves.filter((m) => m.kind === 'fa-overseas').map((m) => m.name);
  for (const n of gone) assert.ok(!after.includes(n));
  assert.doesNotThrow(() => parseTeams({ teams: r.teams }));
});

test('表彰：リーグごとにMVPとベストナインが選ばれ、沢村賞は基準で決まる', () => {
  const p = emptyPennant();
  for (const t of teams) {
    p.teams[t.id] = { ...emptyRecord(), w: 70, l: 70, innings: 1287 };
    for (const [i, b] of t.batters.entries()) p.batting[b.id] = { pa: 500 + i, ab: 450, h: 130 + i, hr: 10 + i, rbi: 50 + i, bb: 40, so: 80, sb: 5, g: 140 };
    for (const [i, x] of t.pitchers.entries()) p.pitching[x.id] = { ...emptyPitchingLine(), g: 25, gs: 25, cg: i, outs: 450, r: 50, er: 50, h: 120, so: 120, bb: 40, w: 10, l: 8 };
  }
  const ace = teams[0].pitchers[0];
  p.pitching[ace.id] = { ...emptyPitchingLine(), g: 27, gs: 27, cg: 10, outs: 630, r: 50, er: 50, h: 150, so: 200, bb: 40, w: 18, l: 5 };
  assert.equal(sawamuraPoints(p.pitching[ace.id]), 7);
  const rookie = teams[0].batters[3];
  const a = seasonAwards(p, teams, new Set([rookie.id]));
  assert.equal(a.leagues.length, 2);
  assert.equal(a.sawamura?.name, ace.name);
  for (const l of a.leagues) {
    assert.equal(l.winners.filter((w) => w.award === 'MVP').length, 1);
    assert.equal(l.winners.filter((w) => w.award === 'ベストナイン 外野手').length, 3);
  }
  assert.ok(a.leagues.flatMap((l) => l.winners).some((w) => w.award === '新人王' && w.name === rookie.name));
});
