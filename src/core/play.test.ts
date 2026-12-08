import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { createGameState, currentBatter, type GameState } from './gameState.ts';
import { rad, v3 } from './math.ts';
import { diveRange, NO_INPUT, PlaySim, stealMargin, wildThrowChance, type RunningStrategy } from './play.ts';
import { Rng } from './rng.ts';
import { applyPlay } from './rules.ts';
import { parseTeams } from './teams.ts';

const [away, home] = parseTeams(raw);

interface Setup {
  speed: number;
  launch: number;
  spray: number;
  bases?: (1 | 2 | 3)[];
  outs?: number;
  running?: RunningStrategy;
  humanDefense?: boolean;
  humanOffense?: boolean;
  autoRunning?: boolean;
  seed?: number;
  /** 最初の捕球を必ず落とす。 */
  dropFirst?: boolean;
}

/** 最初の rng.chance（最初の捕球）だけ失敗させる。 */
function dropFirstCatch(rng: Rng): Rng {
  const chance = rng.chance.bind(rng);
  let first = true;
  rng.chance = (p: number) => (first ? ((first = false), false) : chance(p));
  return rng;
}

function start(o: Setup) {
  const s = createGameState(away, home, 3);
  s.outs = o.outs ?? 0;
  // 塁には先攻の下位打線を置く。
  for (const b of o.bases ?? []) s.bases[b] = s.teams[0].lineup[9 - b].id;
  const v = v3(
    o.speed * Math.cos(rad(o.launch)) * Math.sin(rad(o.spray)),
    o.speed * Math.sin(rad(o.launch)),
    o.speed * Math.cos(rad(o.launch)) * Math.cos(rad(o.spray))
  );
  const sim = new PlaySim({
    state: s,
    batter: currentBatter(s),
    fielding: s.teams[1],
    origin: v3(0, 0.8, 0.45),
    velocity: v,
    launch: o.launch,
    bunt: false,
    running: o.running ?? 'normal',
    humanDefense: o.humanDefense ?? false,
    humanOffense: o.humanOffense ?? false,
    autoRunning: o.autoRunning,
    rng: o.dropFirst ? dropFirstCatch(new Rng(o.seed ?? 7)) : new Rng(o.seed ?? 7)
  });
  return { sim, s };
}

function play(o: Setup) {
  const { sim, s } = start(o);
  const events: string[] = [];
  const texts: string[] = [];
  while (!sim.done) {
    sim.tick(1 / 60, NO_INPUT);
    for (const e of sim.events) {
      events.push(e.type);
      if (e.text) texts.push(e.text);
    }
    sim.events.length = 0;
  }
  return { sim, state: s, result: sim.result(), events, texts };
}

const applied = (s: GameState, r: ReturnType<typeof play>['result']) => {
  applyPlay(s, r);
  return s;
};

test('ショートへのゴロを捕って一塁へ送球し、打者走者がアウトになる', () => {
  const { result, events } = play({ speed: 30, launch: -6, spray: -18 });
  assert.equal(result.outs.length, 1, result.text);
  assert.equal(result.outs[0].kind, 'force');
  assert.ok(result.outs[0].batterBeforeFirst);
  assert.ok(events.includes('catch') && events.includes('throw'), events.join());
  assert.match(result.text, /ゴロ/);
  assert.equal(result.hit, 0);
});

test('一塁走者がいるゴロは二塁でフォースアウトを取る（併殺もありうる）', () => {
  const { result, state } = play({ speed: 32, launch: -5, spray: -14, bases: [1] });
  assert.ok(result.outs.length >= 1, result.text);
  const runnerOut = result.outs.find((o) => o.playerId === state.bases[1]);
  assert.ok(runnerOut, `一塁走者がアウトになっていない：${result.text}`);
  assert.equal(runnerOut!.kind, 'force');
});

test('外野へのフライを捕るとアウト（飛球）', () => {
  const { result } = play({ speed: 36, launch: 38, spray: 0 });
  assert.equal(result.outs.length, 1, result.text);
  assert.equal(result.outs[0].kind, 'fly');
  assert.match(result.text, /センターフライ/);
});

test('外野の間を抜ける打球で走者が進塁し、二塁走者は生還する', () => {
  const { result, state } = play({ speed: 44, launch: 24, spray: 14, bases: [2] });
  const runner = state.bases[2]!;
  assert.equal(result.outs.length, 0, result.text);
  assert.ok(result.runs.some((r) => r.playerId === runner), `二塁走者が生還していない：${result.text}`);
  assert.ok(result.hit >= 1);
  const s = applied(state, result);
  assert.equal(s.teams[0].runsByInning[0], 1);
});

test('外野前ヒットで一塁走者は少なくとも二塁へ、打者は一塁へ', () => {
  const { result, state } = play({ speed: 41, launch: 11, spray: 29, bases: [1] });
  const runner = state.bases[1]!;
  assert.equal(result.outs.length, 0, result.text);
  assert.ok(result.bases.includes(currentBatter(state).id), result.text);
  assert.ok(result.bases[2] === runner || result.bases[3] === runner || result.runs.some((r) => r.playerId === runner));
});

test('フェンス越えは本塁打で、走者と打者が全員生還', () => {
  const { result } = play({ speed: 48, launch: 28, spray: 5, bases: [1, 3] });
  assert.equal(result.hit, 4);
  assert.equal(result.runs.length, 3);
});

test('ファウル地域に落ちた打球はファウル', () => {
  const { result, sim } = play({ speed: 30, launch: 25, spray: 60 });
  assert.ok(sim.foul, result.text);
  assert.equal(result.foul, true);
});

test('三塁走者がいて2アウトなら、打った瞬間にスタートする', () => {
  const { result, state } = play({ speed: 38, launch: 16, spray: 25, bases: [3], outs: 2 });
  const runner = state.bases[3]!;
  if (result.outs.length === 0) assert.ok(result.runs.some((r) => r.playerId === runner));
});

test('外野フライで三塁走者がタッチアップして生還できる（犠牲フライ）', () => {
  const { result, state } = play({ speed: 40, launch: 34, spray: 0, bases: [3], running: 'aggressive' });
  const runner = state.bases[3]!;
  assert.equal(result.outs[0]?.kind, 'fly', result.text);
  assert.ok(result.runs.some((r) => r.playerId === runner), `タッチアップしていない：${result.text}`);
  // 捕球の後に生還したので得点が入る。
  assert.ok(result.runs[0].time > result.outs[0].time);
});

test('人が守備を操作して何もしなくても、プレーは止まらずに終わる', () => {
  const { sim, result } = play({ speed: 28, launch: -4, spray: 10, humanDefense: true });
  assert.ok(sim.done);
  assert.ok(sim.time < 45, `time=${sim.time} ${result.text}`);
});

test('さまざまな打球でプレーが必ず終わり、塁が重ならない', () => {
  const rng = new Rng(2024);
  for (let i = 0; i < 300; i++) {
    const bases = ([1, 2, 3] as const).filter(() => rng.chance(0.4));
    const { sim, result, state } = play({
      speed: rng.range(8, 50),
      launch: rng.range(-25, 70),
      spray: rng.range(-60, 60),
      bases,
      outs: Math.floor(rng.range(0, 3)),
      seed: i
    });
    assert.ok(sim.time < 45, `時間切れ：${result.text}`);
    const ids = result.bases.filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `同じ走者が2つの塁に：${result.text}`);
    // 生還・アウト・塁上の合計は、打者＋プレー前の走者の人数と一致する。
    if (!result.foul) {
      const accounted = ids.length + result.runs.length + result.outs.length;
      const total = 1 + bases.length;
      assert.equal(accounted, total, result.text);
    }
    // エンタイトルツーベースでは、打者は二塁、一塁走者は三塁まで（ホームには還れない）。
    if (result.text === 'エンタイトルツーベース') {
      assert.equal(result.bases[2], currentBatter(state).id);
      if (bases.includes(1)) assert.ok(!result.runs.some((r) => r.playerId === state.bases[1]), '一塁走者が生還した');
    }
  }
});

test('悪送球は守備と肩が低いほど、遠いほど起こりやすい', () => {
  assert.ok(wildThrowChance({ fielding: 40, arm: 40 }, 30) > wildThrowChance({ fielding: 90, arm: 90 }, 30));
  assert.ok(wildThrowChance({ fielding: 70, arm: 70 }, 50) > wildThrowChance({ fielding: 70, arm: 70 }, 15));
  assert.ok(wildThrowChance({ fielding: 90, arm: 90 }, 30) < 0.01);
});

test('外野から本塁への90mの遠投は適切な時間をかけ、手前で一度弾む', () => {
  const { sim } = start({ speed: 20, launch: -8, spray: 0, bases: [2] });
  const center = sim.fielders.findIndex((f) => f.position === 'CF');
  const f = sim.fielders[center];
  f.pos = v3(0, 0, 90);
  f.hasBall = true;
  f.holdTimer = 0;
  sim.ballMode = 'held';
  sim.holder = center;
  const lead = sim.runners.find((r) => r.origin === 2)!;
  lead.u = 2.2;
  lead.target = 4;
  lead.startDelay = 0;
  sim.tick(1 / 60);
  assert.equal(sim.throw?.base, 4);
  const th = sim.throw!;
  assert.ok(th.duration > 4.5 && th.duration < 6, `90m の送球が ${th.duration.toFixed(2)} 秒`);
  assert.equal(th.hop, true);

  let bounced = 0;
  const inFlight = () => sim.ballMode === 'thrown';
  while (inFlight()) {
    sim.tick(1 / 60);
    bounced += sim.events.filter((e) => e.type === 'bounce').length;
    sim.events.length = 0;
  }
  assert.equal(bounced, 1);
});

test('手動守備で塁を直接選ぶと入力中の方向キーより優先する', () => {
  const { sim } = start({ speed: 20, launch: -8, spray: 0, bases: [1], humanDefense: true });
  const center = sim.fielders.findIndex((f) => f.position === 'CF');
  const fielder = sim.fielders[center];
  fielder.pos = v3(0, 0, 75);
  fielder.hasBall = true;
  fielder.holdTimer = 0;
  sim.ballMode = 'held';
  sim.holder = center;
  sim.controlled = center;
  sim.tick(1 / 60, { ...NO_INPUT, move: { x: 1, y: 0 }, throwBase: 2 });
  assert.equal(sim.throw?.base, 2);
});

test('平凡なゴロでも失策はごく稀に起こり、失策で生きても安打にならない', () => {
  let errors = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { result, events } = play({ speed: 30, launch: -6, spray: -18, seed });
    if (!result.error) continue;
    errors++;
    assert.ok(events.includes('error'), events.join());
    assert.equal(result.hit, 0);
    assert.match(result.text, /エラー/);
  }
  assert.ok(errors >= 1 && errors <= 15, `300回中 ${errors} 回`);
});

test('二遊間への強めのゴロは、二塁手・遊撃手が追いついてアウトにする', () => {
  for (const spray of [-8, 8]) {
    const { result } = play({ speed: 36, launch: -4, spray });
    assert.equal(result.hit, 0, `${spray}°：${result.text}`);
    assert.equal(result.outs.length, 1, `${spray}°：${result.text}`);
  }
});

test('CPU の守備選手も届きそうな打球にはダイビングし、守備がうまいほど遠くまで跳ぶ', () => {
  assert.ok(diveRange(90) > diveRange(50));
  let caught = 0;
  // 内野の間を抜けそうな強いゴロとライナーを打ち分ける。
  for (let spray = -40; spray <= 40; spray += 2) {
    for (const [speed, launch] of [[40, -4], [38, -4], [36, 8]] as const) {
      if (play({ speed, launch, spray }).texts.includes('ダイビングキャッチ！')) caught++;
    }
  }
  assert.ok(caught >= 1 && caught <= 40, `123球中ダイビングキャッチが ${caught} 回`);
});

test('盗塁は足が速いほど、捕手の肩が弱いほど、スタートが良いほど決まりやすい', () => {
  const base = { speed: 70, catcherArm: 60, from: 1 as const, breaking: false, jump: 0 };
  assert.ok(stealMargin({ ...base, speed: 95 }) > 0, '俊足はセーフ');
  assert.ok(stealMargin({ ...base, speed: 30 }) < 0, '鈍足はアウト');
  assert.ok(stealMargin({ ...base, catcherArm: 30 }) > stealMargin({ ...base, catcherArm: 90 }));
  assert.ok(stealMargin(base) > stealMargin({ ...base, jump: 0.3 }));
  assert.ok(stealMargin({ ...base, breaking: true }) > stealMargin(base), '変化球は走りやすい');
});

test('走塁が手動なら、指示しない走者はフォースのない次の塁を狙わない', () => {
  const auto = play({ speed: 44, launch: 24, spray: 14, bases: [2], humanOffense: true });
  assert.equal(auto.result.runs.length, 1);
  const manual = play({ speed: 44, launch: 24, spray: 14, bases: [2], humanOffense: true, autoRunning: false });
  assert.equal(manual.result.runs.length, 0);
  assert.equal(manual.sim.runners.find((r) => r.origin === 2)!.u, 2);
  assert.equal(manual.sim.batterRunner.u, 1);
});

test('オートの走者は、送球とぎりぎりになる先の塁を狙って刺されることが少ない', () => {
  const rng = new Rng(11);
  const configs: (1 | 2 | 3)[][] = [[1], [2], [1, 2], [1, 3], [1, 2, 3]];
  let plays = 0;
  let caught = 0;
  for (let i = 0; i < 400; i++) {
    const speed = 30 + rng.next() * 14;
    const launch = 2 + rng.next() * 22;
    const spray = -40 + rng.next() * 80;
    const { sim, result } = play({ speed, launch, spray, bases: configs[i % configs.length], outs: i % 3, seed: i });
    if (result.foul || sim.homeRun) continue;
    plays++;
    // フォースで進む先（元の塁＋1）より先の塁でタッチアウトになった走者を数える。
    caught += sim.runners.filter((r) => r.state === 'out' && !r.mustReturn && Math.ceil(r.u) > r.origin + 1 && result.outs.find((o) => o.playerId === r.playerId)?.kind === 'tag').length;
  }
  // 見直す前の判断では 400 球で 4 人刺されていた。
  assert.ok(caught <= 1, `${caught} / ${plays}`);
});

test('フライを捕った瞬間に「〜フライ」が決まり、プレーが終わるより前に出せる', () => {
  const { sim } = start({ speed: 36, launch: 38, spray: 0, bases: [1] });
  let at = -1;
  while (!sim.done) {
    sim.tick(1 / 60, NO_INPUT);
    if (at < 0 && sim.call) at = sim.time;
  }
  assert.equal(sim.call, 'センターフライ');
  assert.ok(at > 0 && sim.time - at > 0.5, `決まった ${at.toFixed(2)} 秒、終わった ${sim.time.toFixed(2)} 秒`);
  assert.equal(sim.result().text, 'センターフライ');
});

test('ゴロで一塁アウトになった瞬間に「〜ゴロ」が決まる', () => {
  const { sim } = start({ speed: 30, launch: -6, spray: -18 });
  let call: string | null = null;
  while (!sim.done && !call) {
    sim.tick(1 / 60, NO_INPUT);
    call = sim.call;
  }
  assert.equal(call, 'ショートゴロ');
});

test('何人も捕れる内野フライは、落下点にいちばん近い野手が捕る（打順の早い選手や投手ではなく）', () => {
  assert.equal(play({ speed: 22, launch: 75, spray: 40 }).result.text, 'ファーストフライ');
  assert.equal(play({ speed: 26, launch: 74, spray: -44 }).result.text, 'サードフライ');
  assert.equal(play({ speed: 25, launch: 70, spray: 10 }).result.text, 'セカンドフライ');
});

test('インフィールドフライ：0アウト一・二塁の内野フライは、落としても打者だけがアウトで併殺にならない', () => {
  const { result, sim } = play({ speed: 25, launch: 70, spray: 10, bases: [1, 2], dropFirst: true });
  assert.equal(result.outs.length, 1, result.text);
  assert.equal(result.outs[0].playerId, sim.batterRunner.playerId);
  assert.match(result.text, /^インフィールドフライ/);
  // 一塁走者だけなら宣告されない（落とせばフォースが残る）。
  const single = play({ speed: 25, launch: 70, spray: 10, bases: [1], dropFirst: true });
  assert.doesNotMatch(single.result.text, /インフィールドフライ/);
});

test('ファウル地域の上で飛球に触れて落としたらファウル', () => {
  for (const spray of [52, -52]) {
    const { result } = play({ speed: 24, launch: 72, spray, dropFirst: true });
    assert.equal(result.foul, true, result.text);
  }
});

test('エンタイトルツーベースでは、先に本塁を踏んでいた一塁走者も三塁に戻る', () => {
  const { sim } = start({ speed: 30, launch: 20, spray: 0, bases: [1, 2] });
  const first = sim.runners.find((r) => r.origin === 1)!;
  const second = sim.runners.find((r) => r.origin === 2)!;
  first.state = 'scored';
  sim.runs.push({ playerId: first.playerId, time: 5 });
  sim.groundRule = true;
  const result = sim.result();
  assert.equal(result.bases[3], first.playerId);
  assert.equal(result.bases[2], sim.batterRunner.playerId);
  assert.deepEqual(result.runs.map((r) => r.playerId), [second.playerId]);
});

/** 打球が終わるまで進めて、歓声が上がった時刻と強さを集める。 */
function roars(o: Setup) {
  const { sim } = start(o);
  const heard: { time: number; strength: number; hold: number }[] = [];
  while (!sim.done && sim.time < 20) {
    sim.tick(1 / 60, NO_INPUT);
    for (const r of sim.roars.splice(0)) heard.push({ time: sim.time, ...r });
  }
  return { sim, heard };
}

test('確信の本塁打は打った直後に沸き、スタンドに入るまで声を保つ', () => {
  const { sim, heard } = roars({ speed: 50, launch: 30, spray: 0 });
  assert.ok(sim.homeRun);
  assert.ok(heard[0].time < 0.6, `time=${heard[0].time}`);
  assert.ok(heard[0].time + heard[0].hold > sim.time - 0.1);
});

test('ぎりぎりの本塁打は打球が伸びてから沸く', () => {
  const sure = roars({ speed: 50, launch: 30, spray: 0 }).heard[0];
  for (const speed of [40, 41, 42, 43, 44, 45, 46]) {
    const { sim, heard } = roars({ speed, launch: 27, spray: 0 });
    if (!sim.homeRun) continue;
    if (heard[0].time > 1.5) {
      assert.ok(heard[0].strength < sure.strength);
      return;
    }
  }
  assert.fail('ぎりぎりの本塁打が見つからない');
});

test('野手の間を抜けたゴロは、外野手が捕る前に沸く', () => {
  const { heard } = roars({ speed: 40, launch: -5, spray: 28 });
  assert.ok(heard.length > 0 && heard[0].time < 2, JSON.stringify(heard));
});

test('平凡な外野フライとファウルでは沸かない', () => {
  assert.equal(roars({ speed: 30, launch: 35, spray: 0 }).heard.length, 0);
  assert.equal(roars({ speed: 42, launch: 30, spray: 60 }).heard.length, 0);
});

test('ノーバウンドで捕られる打球には沸かない', () => {
  let caught = 0;
  for (const speed of [30, 34, 38, 42]) {
    for (const launch of [6, 10, 16, 24, 32, 40]) {
      for (let spray = -40; spray <= 40; spray += 5) {
        const { sim, heard } = roars({ speed, launch, spray });
        if (!sim.outs.some((o) => o.playerId === sim.batterRunner.playerId) || sim.ball.bounces > 0 || sim.foul) continue;
        caught++;
        assert.deepEqual(heard, [], `speed=${speed} launch=${launch} spray=${spray}`);
      }
    }
  }
  assert.ok(caught > 20, `caught=${caught}`);
});

test('高く弾んで頭の上を越えそうなゴロには、内野手がジャンプして手を伸ばす', () => {
  const rng = new Rng(11);
  let bounced = 0;
  for (let i = 0; i < 1500 && bounced < 3; i++) {
    const o = { speed: rng.range(20, 45), launch: rng.range(-20, 25), spray: rng.range(-45, 45), seed: i };
    const { sim } = start(o);
    while (!sim.done && sim.time < 20) {
      sim.tick(1 / 60, NO_INPUT);
      for (const e of sim.events.splice(0)) {
        if (e.text !== 'ジャンピングキャッチ！' || sim.ball.bounces === 0) continue;
        bounced++;
        const f = sim.fielders[sim.holder];
        assert.ok(f.jump > 0 && f.anim === 'jump', '跳んでいる選手が捕った');
        assert.ok(e.pos.y > 1.2, `立ったままでは届かない高さ（${e.pos.y.toFixed(2)}m）`);
        assert.notEqual(f.position, 'C');
      }
    }
  }
  assert.ok(bounced >= 1, 'バウンドした打球のジャンピングキャッチがない');
});

/** ショートがゴロを捕った瞬間に、走者を好きな位置に置いて送球先を聞く。 */
function throwChoice(outs: number, bases: (1 | 2 | 3)[], place: Record<number, [number, number]>, batterU: number) {
  const { sim } = start({ speed: 22, launch: -8, spray: -18, bases, outs, seed: 1 });
  while (sim.ballMode !== 'held') sim.tick(1 / 120, NO_INPUT);
  for (const r of sim.runners) {
    r.startDelay = 0;
    [r.u, r.target] = r.isBatter ? [batterU, 1] : place[r.origin];
  }
  const f = sim.fielders[sim.holder];
  f.holdTimer = 0;
  return sim.chooseThrow(f);
}

test('送球先はアウトカウントで変わる：0・1アウトは本塁で失点を防ぎ、2アウトは確実な一塁で終わらせる', () => {
  // 三塁走者が本塁へ（本塁はぎりぎり）、打者走者は一塁まで遠い。
  const home = { 3: [3.55, 4] as [number, number] };
  assert.deepEqual(throwChoice(0, [3], home, 0.55), { kind: 'throw', base: 4 });
  assert.deepEqual(throwChoice(1, [3], home, 0.55), { kind: 'throw', base: 4 });
  assert.deepEqual(throwChoice(2, [3], home, 0.55), { kind: 'throw', base: 1 });
  // 2アウトで本塁も一塁も確実なら、タッチのいらない一塁。
  assert.deepEqual(throwChoice(2, [3], { 3: [3.3, 4] }, 0.55), { kind: 'throw', base: 1 });
  // 打者走者がもう一塁に着きそうなら、2アウトでも本塁で刺す。
  assert.deepEqual(throwChoice(2, [3], { 3: [3.3, 4] }, 0.95), { kind: 'throw', base: 4 });
});

test('0アウトで二塁走者が三塁へ向かうゴロは、先の走者を三塁で刺して得点圏の走者を消す', () => {
  assert.deepEqual(throwChoice(0, [2], { 2: [2.5, 3] }, 0.55), { kind: 'throw', base: 3 });
});
