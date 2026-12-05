import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { decideIntentionalWalk, decidePickoff, decideSteal, pickoffOutChance } from './ai.ts';
import { benchBatters, createGameState, currentBatter } from './gameState.ts';
import { Match } from './match.ts';
import { PickoffScene } from './pickoffScene.ts';
import { ARM_SLOT_LABEL, createPitch, deliveryOf } from './pitching.ts';
import { Rng } from './rng.ts';
import { applyPickoff, intentionalWalk } from './rules.ts';
import { parseTeams, roleOf, type Batter } from './teams.ts';

const teams = parseTeams(raw);
const [away, home] = teams;
const cosmo = teams.filter((t) => t.league === 'サンライズ・リーグ');

test('CPU の盗塁：そこそこ足の速い走者（走力75）も、肩がふつうの捕手なら走ることがある', () => {
  const rng = new Rng(3);
  let go = 0;
  for (let i = 0; i < 400; i++) if (decideSteal({ speed: 78, catcherArm: 70, from: 1, outs: 0, balls: 1, strikes: 0, running: 'normal' }, rng)) go++;
  assert.ok(go > 40, `走力78で ${go}/400`);
  let held = 0;
  for (let i = 0; i < 400; i++) if (decideSteal({ speed: 78, catcherArm: 70, from: 1, outs: 0, balls: 1, strikes: 0, running: 'normal', held: 2 }, rng)) held++;
  assert.ok(held < go, '牽制を受けた走者は走るのを控える');
});

test('牽制：足の速い走者ほど牽制され、同じ打席で牽制するほど控える。スタートを切っていた走者は刺されやすい', () => {
  const count = (speed: number, pickoffs: number) => {
    const rng = new Rng(5);
    let n = 0;
    for (let i = 0; i < 2000; i++) if (decidePickoff({ speed, from: 1, pickoffs }, rng)) n++;
    return n;
  };
  assert.ok(count(95, 0) > count(50, 0));
  assert.ok(count(95, 2) < count(95, 0));
  assert.ok(pickoffOutChance({ speed: 80, pitcherFielding: 60, leaning: true }) > 10 * pickoffOutChance({ speed: 80, pitcherFielding: 60, leaning: false }));
});

test('牽制アウトは走者を消してアウトを増やし、打席は続く', () => {
  const s = createGameState(away, home, 3);
  s.bases[1] = s.teams[0].lineup[8].id;
  const batter = currentBatter(s).id;
  applyPickoff(s, 1);
  assert.equal(s.bases[1], null);
  assert.equal(s.outs, 1);
  assert.equal(currentBatter(s).id, batter);
});

test('牽制の場面：アウトなら走者がボールより後に、セーフなら先に塁へ戻る', () => {
  const safe = new PickoffScene({ base: 1, out: false, startU: 1.1, pitcherX: 0, final: { text: '', kind: 'info' } });
  const out = new PickoffScene({ base: 1, out: true, startU: 1.24, pitcherX: 0, final: { text: '', kind: 'out' } });
  assert.ok(safe.reach < safe.arrive);
  assert.ok(out.reach > out.arrive);
  assert.equal(safe.runnerU(safe.duration), 1);
});

test('申告敬遠：投球数を増やさずに打者を一塁へ。満塁なら押し出し', () => {
  const s = createGameState(away, home, 3);
  const batter = currentBatter(s).id;
  intentionalWalk(s);
  assert.equal(s.bases[1], batter);
  assert.equal(s.teams[1].pitchCount, 0);
  assert.equal(s.log.at(-1)?.text, '申告敬遠');
  s.bases = [null, 'a', 'b', 'c'];
  intentionalWalk(s);
  assert.equal(s.log.at(-1)?.runs, 1);
});

test('CPU の申告敬遠：終盤の接戦で一塁が空いて得点圏に走者、強打者の次が弱い打者なら歩かせることがある', () => {
  const slugger = { ...away.batters[0], meet: 85, power: 85 } as Batter;
  const weak = { ...away.batters[1], meet: 45, power: 35 } as Batter;
  const o = { inning: 8, innings: 9, outs: 2, bases: [null, null, 'x', null], lead: 0, batter: slugger, next: weak };
  const rng = new Rng(9);
  let walks = 0;
  for (let i = 0; i < 200; i++) if (decideIntentionalWalk(o, rng)) walks++;
  assert.ok(walks > 60, `${walks}/200`);
  for (let i = 0; i < 50; i++) assert.ok(!decideIntentionalWalk({ ...o, bases: [null, 'x', 'y', null] }, rng), '一塁が埋まっていれば歩かせない');
  for (let i = 0; i < 50; i++) assert.ok(!decideIntentionalWalk({ ...o, inning: 2 }, rng), '序盤は歩かせない');
  for (let i = 0; i < 50; i++) assert.ok(!decideIntentionalWalk({ ...o, lead: 5 }, rng), '大差なら歩かせない');
});

test('DHなしの試合：CPU は投手の打席に代打を出し、守りにつくとき中継ぎか抑えに代える（役割も知らせる）', () => {
  let pinch = 0;
  let after = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const m = new Match({ away: cosmo[0], home: cosmo[1], innings: 9, dh: false, mode: 'auto', seed });
    const tick = m.tick.bind(m);
    let last = '';
    m.tick = (dt, input) => {
      tick(dt, input);
      const text = m.notice?.text ?? '';
      if (text === last) return;
      last = text;
      if (text.startsWith('代打　')) pinch++;
      if (text.startsWith('代打の後の投手交代')) {
        after++;
        assert.match(text, /（(中継ぎ|抑え|先発)）$/);
      }
    };
    m.skipToEnd();
    assert.equal(m.state.over, true);
  }
  assert.ok(pinch >= 6, `代打 ${pinch} 回`);
  assert.ok(after >= 3, `代打の後の投手交代 ${after} 回`);
});

test('代打の後の投手交代では、先発ではなく中継ぎ（いなければ抑え）を出す', () => {
  const m = new Match({ away: cosmo[0], home: cosmo[1], innings: 9, dh: false, mode: 'auto', seed: 2 });
  const s = m.state;
  // 先攻の投手の打順に代打を出し、裏の守りにつく場面を作る。
  const t = s.teams[0];
  const slot = t.positions.indexOf('P');
  t.lineup[slot] = benchBatters(t)[0];
  s.half = 'bottom';
  (m as unknown as { enterPrePitch: () => void }).enterPrePitch();
  assert.notEqual(roleOf(t.pitcher), 'starter');
  assert.equal(t.lineup[slot].id, t.pitcher.id);
});

test('投球フォーム：投手ごとに決まっていて、いろいろなフォームがある。アンダースローは球の出どころが低い', () => {
  const all = teams.flatMap((t) => t.pitchers);
  const slots = new Set(all.map((p) => deliveryOf(p).slot));
  assert.equal(slots.size, Object.keys(ARM_SLOT_LABEL).length);
  assert.deepEqual(deliveryOf(all[0]), deliveryOf(all[0]));
  const p = all[0];
  const cmd = { type: 'fastball' as const, target: { x: 0, y: 0.8 } };
  const sub = createPitch({ ...p, form: { slot: 'submarine' } } as typeof p, cmd, 0, new Rng(1));
  const over = createPitch({ ...p, form: { slot: 'over' } } as typeof p, cmd, 0, new Rng(1));
  assert.ok(sub.release.y < over.release.y - 1);
});
