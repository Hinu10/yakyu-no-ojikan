import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import historyData from '../data/history.json' with { type: 'json' };
import type { Season } from './history.ts';
import { DRAFT, RELEASE_SIGNINGS, ROSTER_BASELINE, runOffseason } from './offseason.ts';
import { emptyPennant, type Pennant } from './pennant.ts';
import { Rng } from './rng.ts';
import { teamsOf } from './seasons.ts';
import { allBatters, allPitchers, isForeign, parseTeams, withinForeignLimit } from './teams.ts';

const teams = teamsOf(2026, parseTeams(raw));
const s2026 = (historyData.seasons as unknown as Season[]).find((s) => s.year === 2026)!;
/** 2026年のシーズンを終えたペナント（順位と選手の成績）。 */
const pennant: Pennant = {
  ...emptyPennant(),
  teams: Object.fromEntries(s2026.leagues.flatMap((l) => l.rows).map((r) => [r.team, { w: r.w, l: r.l, t: r.t, rs: r.rs, ra: r.ra, innings: 143 * 9 }])),
  batting: s2026.stats!.batting,
  pitching: s2026.stats!.pitching
};
const run = (seed: number) => {
  const rng = new Rng(seed);
  return runOffseason(teams, pennant, 2027, () => rng.next());
};

test('オフシーズン：翌年の名簿も球団データの決まり（背番号・打順・守備位置・外国人枠）を満たす', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { teams: next } = run(seed);
    assert.doesNotThrow(() => parseTeams({ teams: next }), `種 ${seed}`);
    for (const t of next) {
      const before = teams.find((x) => x.id === t.id)!;
      assert.equal(t.batters.length, before.batters.length, `${t.shortName} の1軍の野手の人数`);
      assert.equal(t.pitchers.length, before.pitchers.length, `${t.shortName} の1軍の投手の人数`);
      assert.ok(withinForeignLimit(t.batters, t.pitchers));
    }
    const ids = next.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((p) => p.id));
    assert.equal(new Set(ids).size, ids.length, '選手 id は12球団で重ならない');
    const names = next.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((p) => p.name));
    assert.equal(new Set(names).size, names.length, '名前は12球団で重ならない');
  }
});

test('オフシーズン：各球団がドラフトで指名し、外国人選手を抱え、FA で移った選手は元の球団からいなくなる', () => {
  const { teams: next, moves } = run(7);
  for (const t of next) {
    assert.equal(moves.filter((m) => m.team === t.id && m.kind === 'draft').length, DRAFT.picks);
    assert.equal(moves.filter((m) => m.team === t.id && m.kind === 'draft-dev').length, DRAFT.development);
    assert.equal(moves.filter((m) => m.team === t.id && m.kind === 'active-draft').length, 1);
    const foreign = [...allBatters(t), ...allPitchers(t)].filter(isForeign).length;
    assert.ok(foreign >= 3 && foreign <= 5, `${t.shortName} の外国人 ${foreign}人`);
    const newcomers = moves.filter((m) => m.team === t.id && m.kind === 'foreign-in').length;
    assert.ok(newcomers >= 1 && newcomers <= 2, `${t.shortName} の新外国人 ${newcomers}人`);
  }
  for (const m of moves.filter((x) => x.kind === 'fa')) {
    const has = (id: string) => next.find((t) => t.id === id)!;
    const all = (id: string) => [...allBatters(has(id)), ...allPitchers(has(id))].map((p) => p.name);
    assert.ok(all(m.team).includes(m.name) && !all(m.from!).includes(m.name), m.name);
  }
  for (const m of moves.filter((x) => x.kind === 'trade' || x.kind === 'active-draft')) {
    const destination = next.find((t) => t.id === m.team)!;
    const origin = next.find((t) => t.id === m.from)!;
    assert.ok([...allBatters(destination), ...allPitchers(destination)].some((p) => p.name === m.name));
    assert.ok(![...allBatters(origin), ...allPitchers(origin)].some((p) => p.name === m.name));
  }
  // 戦力外から他球団が契約した選手は、移籍先にだけいる。
  const signings = moves.filter((x) => x.kind === 'release-signing');
  assert.equal(signings.filter((m) => m.note.startsWith('支配下契約')).length, RELEASE_SIGNINGS.registered);
  assert.equal(signings.filter((m) => m.note.startsWith('育成契約')).length, RELEASE_SIGNINGS.development);
  assert.ok(signings.every((m) => m.team !== 'kanbu'), '寛ブは他球団の戦力外選手を通常獲得しない');
  for (const m of signings) {
    assert.ok(m.from && m.from !== m.team);
    const destination = next.find((t) => t.id === m.team)!;
    const candidates = m.note.startsWith('育成契約')
      ? [...destination.development!.batters, ...destination.development!.pitchers]
      : [...destination.batters, ...destination.pitchers, ...destination.farm!.batters, ...destination.farm!.pitchers];
    assert.ok(candidates.some((p) => p.name === m.name && (m.note.startsWith('育成契約') ? p.number >= 100 : p.number < 100)));
    assert.ok(![...allBatters(next.find((t) => t.id === m.from)!), ...allPitchers(next.find((t) => t.id === m.from)!)].some((p) => p.name === m.name));
  }
  // 引退・外国人の退団と、再契約されなかった戦力外選手はどこにもいない。
  const everyone = new Set(next.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((p) => p.name)));
  for (const m of moves.filter((x) => x.kind === 'retire' || x.kind === 'foreign-out' || (x.kind === 'release' && !signings.some((s) => s.name === x.name)))) assert.ok(!everyone.has(m.name), m.name);
});

test('戦力外からの獲得を続けても、12球団の名簿が膨らみ続けない', () => {
  const rng = new Rng(7);
  let current = teams;
  const sizes: number[] = [];
  for (let year = 2027; year <= 2029; year++) {
    current = runOffseason(current, pennant, year, () => rng.next()).teams;
    sizes.push(current.reduce((n, t) => n + allBatters(t).length + allPitchers(t).length, 0));
  }
  // 目安の人数（支配下＋育成）までは増えても、それを超えて膨らまない。
  assert.ok(sizes[2] <= 12 * (ROSTER_BASELINE + 8), `${sizes}`);
  assert.doesNotThrow(() => parseTeams({ teams: current }));
});

test('オフシーズン：同じ乱数なら同じ結果になる', () => {
  assert.deepEqual(run(11), run(11));
});
