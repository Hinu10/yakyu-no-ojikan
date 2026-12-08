import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { battingTeam, emptyPitchingLine, fieldingTeam, score } from './gameState.ts';
import { Match } from './match.ts';
import { NO_INPUT, type PlayInput } from './play.ts';
import { PITCH_AIM_RANGE, PITCHER_SHIFT_RANGE, pitchLimit } from './pitching.ts';
import { parseTeams } from './teams.ts';

const [away, home] = parseTeams(raw);
const press = (k: Partial<PlayInput>): PlayInput => ({ ...NO_INPUT, ...k });

const snapshot = (m: Match) => {
  const s = m.state;
  return JSON.stringify({
    inning: s.inning,
    half: s.half,
    outs: s.outs,
    balls: s.balls,
    strikes: s.strikes,
    bases: s.bases,
    runs: s.teams.map((t) => t.runsByInning),
    order: s.teams.map((t) => t.battingIndex),
    pitches: s.teams.map((t) => t.pitchCount),
    log: s.log.length
  });
};

const until = (m: Match, cond: () => boolean, input: PlayInput = NO_INPUT, max = 200000) => {
  for (let i = 0; i < max && !cond(); i++) m.tick(1 / 60, input);
};

test('手動投球のコースと立ち位置は投球前に調整でき、範囲内に収まる', () => {
  const match = new Match({ away, home, humanTeam: 1, seed: 5 });
  match.setPitchPlacement({ x: 10, y: -2 }, -10);
  assert.deepEqual(match.aim, { x: PITCH_AIM_RANGE.x, y: PITCH_AIM_RANGE.yMin });
  assert.equal(match.pitcherShift, -PITCHER_SHIFT_RANGE);

  match.tick(1 / 60, press({ primary: true }));
  assert.equal(match.phase, 'windup');
  match.setPitchPlacement({ x: 0, y: 1 }, 0);
  assert.deepEqual(match.aim, { x: PITCH_AIM_RANGE.x, y: PITCH_AIM_RANGE.yMin });
  assert.equal(match.pitcherShift, -PITCHER_SHIFT_RANGE);
});

test('モード切替後も試合状態は変わらず、切替は次の投球前に反映される', () => {
  const m = new Match({ away, home, mode: 'auto', seed: 5 });
  // 2回まで自動で進める。
  until(m, () => m.state.inning >= 2 && m.phase === 'pitch');
  assert.equal(m.phase, 'pitch');
  m.requestMode('manager');
  assert.equal(m.mode, 'auto', '投球中はまだ切り替わらない');
  assert.equal(m.nextMode, 'manager');
  until(m, () => m.phase === 'pre-pitch');
  assert.equal(m.mode, 'manager');
  const before = snapshot(m);
  // 投球前の切替はすぐ反映され、状態は変わらない。
  m.requestMode('manual');
  assert.equal(m.mode, 'manual');
  assert.equal(snapshot(m), before);
  m.requestMode('auto');
  assert.equal(snapshot(m), before);
  m.skipToEnd();
  assert.equal(m.phase, 'over');
  assert.ok(m.state.over);
});

test('3アウトのあとは攻守交代の場面をはさみ、次の回の攻撃を知らせてから投球前に戻る', () => {
  const m = new Match({ away, home, mode: 'auto', seed: 5 });
  until(m, () => m.phase === 'change' || m.state.over);
  assert.equal(m.phase, 'change');
  assert.deepEqual([m.state.inning, m.state.half], [1, 'bottom']);
  assert.equal(m.message?.text, `1回裏　${home.nameJa}の攻撃`);
  until(m, () => m.phase !== 'change');
  // 回の頭に継投があれば投手交代の場面をはさみ、そのあと投球練習をしてから投球前に戻る。
  if ((m.phase as string) === 'relief') until(m, () => m.phase !== 'relief');
  assert.equal(m.phase, 'warmup');
  until(m, () => m.phase !== 'warmup');
  assert.equal(m.phase, 'pre-pitch');
  assert.equal(m.state.outs, 0);
});

test('投手が代わったら、投手交代の場面と投球練習をはさんでから投げる', () => {
  const m = new Match({ away, home, mode: 'manager', humanTeam: 1, seed: 3 });
  // 人のチーム（ホーム）が守る1回表で、投手を代える。
  until(m, () => m.canSubstitute && fieldingTeam(m.state) === 1);
  const fresh = m.state.teams[1].team.pitchers.find((p) => p.id !== m.state.teams[1].pitcher.id)!;
  assert.equal(m.substitute({ kind: 'pitcher', playerId: fresh.id }), null);
  m.tick(1 / 60);
  assert.equal(m.phase, 'relief');
  assert.ok(m.relief && m.relief.duration > 3);
  until(m, () => m.phase !== 'relief');
  assert.equal(m.phase, 'warmup');
  until(m, () => m.phase !== 'warmup');
  assert.equal(m.phase, 'pre-pitch');
  assert.equal(m.state.teams[1].pitcher.id, fresh.id);
});

test('9回の試合では、7回の攻撃の前の攻守交代がラッキーセブンになる（表はビジター、裏はホームのファン）', () => {
  const m = new Match({ away, home, innings: 9, mode: 'auto', seed: 11 });
  const next = () => {
    until(m, () => m.phase !== 'change', NO_INPUT, 2_000_000);
    until(m, () => m.phase === 'change' || m.state.over, NO_INPUT, 2_000_000);
  };
  until(m, () => m.phase === 'change' && m.state.inning === 6 && m.state.half === 'bottom', NO_INPUT, 2_000_000);
  assert.equal(m.luckySeven, null);
  next();
  assert.deepEqual([m.state.inning, m.state.half, m.luckySeven], [7, 'top', 0]);
  assert.equal(m.message!.text, 'ラッキーセブン！');
  next();
  assert.deepEqual([m.state.inning, m.state.half, m.luckySeven], [7, 'bottom', 1]);
  next();
  assert.equal(m.luckySeven, null);
});

test('手動モード：人の投手が J で投げるまで投球は始まらず、L で球種が変わる', () => {
  const m = new Match({ away, home, mode: 'manual', humanTeam: 1, seed: 2 });
  // 1回表は後攻（人）が守備。
  assert.equal(fieldingTeam(m.state), 1);
  assert.ok(m.humanPitching);
  until(m, () => m.phase !== 'pre-pitch', NO_INPUT, 600);
  assert.equal(m.phase, 'pre-pitch', '入力がなければ投げない');
  m.tick(1 / 60, press({ switch: true }));
  assert.equal(m.pitchType, home.pitchers[0].pitches[1]);
  // 右下へコースを動かす。
  for (let i = 0; i < 30; i++) m.tick(1 / 60, press({ move: { x: 1, y: -1 } }));
  assert.ok(m.aim.x > 0.2 && m.aim.y < 0.6);
  m.tick(1 / 60, press({ primary: true }));
  assert.equal(m.phase, 'windup');
  assert.equal(m.replayStartClock, m.clock, 'リプレイの起点は投球動作の開始時刻');
  until(m, () => m.phase === 'pitch');
  assert.equal(m.pitch!.type, home.pitchers[0].pitches[1]);
  assert.ok(m.pitch!.target.x > 0.2);
});

test('リプレイは投球開始からスローと等速で2回流れ、Jで各回を別々にスキップできる', () => {
  const m = new Match({ away, home, mode: 'manager', seed: 2 });
  m['replayPending'] = { from: 12, to: 20 };
  m['resultTime'] = 0;
  m.phase = 'result';
  m.tick(1 / 60);
  assert.equal(m.phase, 'replay');
  assert.deepEqual(m.replay && { from: m.replay.from, to: m.replay.to, pass: m.replay.pass }, { from: 12, to: 20, pass: 'slow' });
  assert.ok(m.replay!.speed < 1);
  m.tick(1 / 60, press({ primary: true }));
  assert.equal(m.phase, 'replay');
  assert.equal(m.replay!.pass, 'normal');
  assert.equal(m.replay!.speed, 1);
  assert.equal(m.phaseTime, 0);
  m.tick(1 / 60);
  assert.equal(m.phase, 'replay', '次の映像は別の入力まで続く');
  m.tick(1 / 60, press({ primary: true }));
  assert.equal(m.phase, 'pre-pitch');

  const timed = new Match({ away, home, mode: 'manager', seed: 2 });
  timed['replayPending'] = { from: 12, to: 20 };
  timed['resultTime'] = 0;
  timed.phase = 'result';
  timed.tick(1 / 60);
  until(timed, () => timed.replay?.pass === 'normal');
  assert.equal(timed.phase, 'replay');
  until(timed, () => timed.phase !== 'replay');
  assert.equal(timed.phase, 'pre-pitch');
});

test('手動モード：人の打者がタイミングよく J を押すとスイングし、押さなければ見送る', () => {
  const m = new Match({ away, home, mode: 'manual', humanTeam: 0, seed: 4 });
  assert.ok(m.humanBatting);
  let swings = 0;
  let contacts = 0;
  let pitches = 0;
  while (pitches < 40 && m.phase !== 'over') {
    until(m, () => m.phase === 'pitch' || m.phase === 'over' || !m.humanBatting);
    if (!m.humanBatting) {
      // 攻守交代したら自動で守備を進める。
      m.requestMode('auto');
      until(m, () => m.phase === 'pre-pitch' && battingTeam(m.state) === 0);
      m.requestMode('manual');
      continue;
    }
    if (m.phase !== 'pitch') break;
    pitches++;
    const p = m.pitch!;
    // 球の通過点にカーソルを合わせ、ちょうどよい時刻に振る。
    m.batCursor = { ...p.plate };
    const swing = pitches % 2 === 0;
    until(m, () => m.phase !== 'pitch' || (swing && m.pitchTime >= p.flightTime - 0.16));
    if (m.phase === 'pitch' && swing) {
      m.tick(1 / 60, press({ primary: true }));
      swings++;
    }
    until(m, () => m.phase !== 'pitch');
    if ((m.phase as string) === 'play' || (swing && !m.lastSwingMissed)) contacts++;
    until(m, () => m.phase === 'pre-pitch' || m.phase === 'over', NO_INPUT);
  }
  assert.ok(swings >= 10);
  assert.ok(contacts >= swings * 0.6, `contacts=${contacts} swings=${swings}`);
});

test('監督モードの方針：積極的な攻撃は慎重な攻撃より多く振る', () => {
  const swingRate = (offense: 'aggressive' | 'careful') => {
    let swings = 0;
    let pitches = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = new Match({ away, home, mode: 'manager', humanTeam: 0, seed });
      m.setStrategy({ offense });
      while (m.phase !== 'over' && m.state.inning <= 3) {
        until(m, () => m.phase === 'pitch' || m.phase === 'over');
        if ((m.phase as string) === 'over') break;
        if (battingTeam(m.state) === 0) {
          pitches++;
          if (m.swing) swings++;
        }
        until(m, () => m.phase !== 'pitch');
      }
    }
    return swings / pitches;
  };
  const aggressive = swingRate('aggressive');
  const careful = swingRate('careful');
  assert.ok(aggressive > careful + 0.1, `aggressive=${aggressive} careful=${careful}`);
});

test('自動モードは試合終了まで一気に進められ、結果が残る', () => {
  const m = new Match({ away, home, mode: 'auto', seed: 77 });
  m.skipToEnd();
  assert.equal(m.phase, 'over');
  const total = score(m.state, 0) + score(m.state, 1);
  assert.equal(
    total,
    m.state.log.reduce((s, e) => s + e.runs, 0)
  );
});

test('手動モードで操作しないまま守備になっても、プレーは止まらない', () => {
  const m = new Match({ away, home, mode: 'manual', humanTeam: 1, seed: 11 });
  // 人の投手が投げ続け、打球が飛んだら何も操作しない（3秒で AI が代わる）。攻撃中は見送り続ける。
  let plays = 0;
  for (let i = 0; i < 200000 && plays < 5 && m.phase !== 'over'; i++) {
    const input = m.phase === 'pre-pitch' && m.humanPitching ? press({ primary: true }) : NO_INPUT;
    const before = m.phase;
    m.tick(1 / 60, input);
    if (before === 'play' && m.phase === 'result') plays++;
  }
  assert.ok(plays >= 5, `plays=${plays}`);
});

test('守備オート：投球は人が操作し、打球が飛んだら野手は CPU が動かす', () => {
  const run = (fielding: 'manual' | 'auto') => {
    const m = new Match({ away, home, mode: 'manual', humanTeam: 1, fielding, seed: 11 });
    let controlled = -1;
    for (let i = 0; i < 200000 && m.phase !== 'play'; i++) {
      // 投球は人が J を押すまで始まらない（守備オートでも同じ）。
      m.tick(1 / 60, m.phase === 'pre-pitch' && m.humanPitching ? press({ primary: true }) : NO_INPUT);
    }
    assert.equal(m.phase, 'play');
    assert.equal(fieldingTeam(m.state), 1);
    controlled = m.play!.controlled;
    until(m, () => m.phase !== 'play', press({ move: { x: 1, y: 0 } }));
    return { controlled, phase: m.phase };
  };
  assert.ok(run('manual').controlled >= 0, '守備手動では操作する選手が決まる');
  const auto = run('auto');
  assert.equal(auto.controlled, -1, '守備オートでは操作する選手がいない');
  assert.equal(auto.phase, 'result', '入力を送り続けてもプレーは CPU で終わる');
});

test('守備の切り替えは次の打球から反映される', () => {
  const m = new Match({ away, home, mode: 'manual', humanTeam: 1, seed: 11 });
  until(m, () => m.phase === 'play', press({ primary: true }));
  assert.ok(m.play!.controlled >= 0);
  m.fielding = 'auto';
  assert.ok(m.play!.controlled >= 0, 'プレー中は変わらない');
  until(m, () => m.phase === 'pre-pitch');
  assert.ok(m.humanPitching, '投球はそのまま人が操作する');
  until(m, () => m.phase === 'play' || (m.phase === 'pre-pitch' && fieldingTeam(m.state) !== 1), press({ primary: true }));
  assert.equal(m.phase, 'play');
  assert.equal(m.play!.controlled, -1);
});

test('選手交代は投球前だけ。タイムをかけると次の投球前に止まれる', () => {
  const m = new Match({ away, home, mode: 'auto', humanTeam: 1, seed: 8 });
  until(m, () => m.phase === 'pitch');
  const relief = home.pitchers[1];
  assert.ok(!m.canSubstitute);
  assert.ok(m.substitute({ kind: 'pitcher', playerId: relief.id }), '投球中は交代できない');
  m.requestTimeout();
  until(m, () => m.canSubstitute);
  assert.ok(m.timeoutRequested);
  assert.equal(m.substitute({ kind: 'pitcher', playerId: relief.id }), null);
  assert.equal(m.state.teams[1].pitcher.id, relief.id);
  assert.match(m.notice!.text, /投手交代/);
});

test('CPU チームは疲れた投手を打席の合間に代える', () => {
  const m = new Match({ away, home, mode: 'auto', humanTeam: 1, seed: 2 });
  const starter = away.pitchers.find((p) => p.id === away.startingPitcher)!;
  // 先攻（CPU）の先発に、たくさん投げさせたことにする。
  until(m, () => m.state.half === 'bottom' && m.phase === 'pitch');
  m.state.teams[0].pitchCount = 500;
  until(m, () => m.state.teams[0].pitcher !== starter || m.phase === 'over');
  assert.notEqual(m.state.teams[0].pitcher, starter);
  assert.equal(m.state.teams[0].removed.includes(starter.id), true);
});

test('CPU チームは打ち込まれた先発を、疲れていなくても打席の合間に代える', () => {
  const m = new Match({ away, home, mode: 'auto', humanTeam: 1, seed: 2 });
  const starter = away.pitchers.find((p) => p.id === away.startingPitcher)!;
  until(m, () => m.state.half === 'bottom' && m.phase === 'pitch');
  // 先攻（CPU）の先発が、試合で7点取られたことにする。
  m.state.pitching[starter.id] = { ...(m.state.pitching[starter.id] ?? emptyPitchingLine()), r: 7 };
  until(m, () => m.state.teams[0].pitcher !== starter || m.phase === 'over');
  assert.notEqual(m.state.teams[0].pitcher, starter);
});

test('CPU チームは好投中の先発を、疲れても投げられる球数を少し超えるまで引っぱる', () => {
  const m = new Match({ away, home, mode: 'auto', humanTeam: 1, seed: 2 });
  const starter = away.pitchers.find((p) => p.id === away.startingPitcher)!;
  until(m, () => m.state.half === 'bottom' && m.phase === 'pitch');
  // 先攻（CPU）の先発が無失点のまま、投げられる球数の目安まで投げたことにする。
  m.state.teams[0].pitchCount = pitchLimit(starter);
  m.state.pitching[starter.id] = { ...(m.state.pitching[starter.id] ?? emptyPitchingLine()), r: 0, h: 3 };
  const order = m.state.teams[1].battingIndex;
  until(m, () => m.state.teams[1].battingIndex !== order && m.phase === 'pitch');
  assert.equal(m.state.teams[0].pitcher, starter, '無失点なら疲れでは代えない');
  m.state.teams[0].pitchCount = pitchLimit(starter) + 40;
  until(m, () => m.state.teams[0].pitcher !== starter || m.phase === 'over');
  assert.notEqual(m.state.teams[0].pitcher, starter, '球数が目安を大きく超えれば代える');
});

test('CPU チームは疲れた先発を、回の途中ではなく次の回の頭で代える', () => {
  const m = new Match({ away, home, mode: 'auto', humanTeam: 1, seed: 1 });
  const starter = away.pitchers.find((p) => p.id === away.startingPitcher)!;
  until(m, () => m.state.half === 'bottom' && m.state.outs === 1 && m.phase === 'pitch');
  // 1死で、先攻（CPU）の先発が3失点・6安打で投げられる球数の目安まで投げたことにする（どの監督でも好投ではなく、まだ打ち込まれてもいない）。
  // 大きくリードして、得点圏の走者による勝負どころの継投が起きない状況にする。
  m.state.teams[0].runsByInning[0] += 10;
  m.state.teams[0].pitchCount = pitchLimit(starter);
  m.state.pitching[starter.id] = { ...(m.state.pitching[starter.id] ?? emptyPitchingLine()), r: 3, h: 6 };
  // 3失点は前の回までの分にする（この回に崩れたのではない）。
  (m as unknown as { inningStart: { runs: number } }).inningStart.runs = 3;
  const inning = m.state.inning;
  until(m, () => m.state.teams[0].pitcher !== starter || m.phase === 'over');
  assert.notEqual(m.state.teams[0].pitcher, starter);
  assert.deepEqual([m.state.inning, m.state.half, m.state.outs], [inning + 1, 'bottom', 0]);
});

test('かんたん打撃：人が打つとき、カーソルを動かさずタイミングよく J を押すだけで当たる', () => {
  let hits = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const m = new Match({ away, home, mode: 'manual', humanTeam: 0, batting: 'easy', difficulty: 'easy', seed });
    for (let pa = 0; pa < 3 && !m.state.over; pa++) {
      until(m, () => m.phase === 'pitch' && m.humanBatting);
      if (!m.easyBatting) break;
      const p = m.pitch!;
      // ゾーンの近くに来る球だけ振る。
      if (Math.abs(p.plate.x) > 0.3 || p.plate.y < 0.35 || p.plate.y > 1.2) {
        until(m, () => m.phase === 'pre-pitch');
        continue;
      }
      until(m, () => m.pitchTime >= p.flightTime - 0.16);
      m.tick(1 / 60, press({ primary: true }));
      until(m, () => m.phase !== 'pitch');
      if (m.phase === 'play') hits++;
      until(m, () => m.phase === 'pre-pitch');
    }
  }
  assert.ok(hits >= 4, `当たり ${hits} 回`);
});

test('盗塁のサインを出すと投球動作で走り出し、見送れば盗塁の判定がつく', () => {
  let tried = 0;
  for (let seed = 1; seed <= 30 && tried < 5; seed++) {
    const m = new Match({ away, home, mode: 'manual', humanTeam: 0, fielding: 'auto', seed });
    // 一塁に走者が出るまで、見送りを続ける。
    until(m, () => m.phase === 'pre-pitch' && !!m.state.bases[1] && !m.state.bases[2] && m.humanBatting, NO_INPUT, 60 * 600);
    if (!(m.phase === 'pre-pitch' && m.state.bases[1] && m.humanBatting)) continue;
    const runner = m.state.bases[1];
    const outs = m.state.outs;
    m.tick(1 / 60, press({ steal: true }));
    assert.deepEqual(m.stealers, [1]);
    until(m, () => m.phase === 'pitch' && m.pitchTime > 0.1);
    assert.ok((m.stealPosition(1) ?? 0) > 1.12, '走り出している');
    until(m, () => m.phase !== 'pitch');
    if ((m.phase as string) !== 'result' || m.play) continue;
    const scene = m.stealScene;
    if (!scene) continue; // 四球で押し出された
    tried++;
    // 送球の場面のあいだは元の塁にいて、判定の時刻に結果の文字が出る。
    assert.equal(m.state.bases[1], runner);
    assert.ok(!(m.message?.text ?? '').includes('盗'));
    until(m, () => m.phaseTime >= scene.call);
    const text = m.message?.text ?? '';
    until(m, () => !m.stealScene);
    assert.ok(/盗(成功|失敗)/.test(text.replace('二盗', '盗')), text);
    if (text.includes('成功')) assert.equal(m.state.bases[2], runner);
    else assert.ok(m.state.outs === outs + 1 || m.state.outs === 0);
  }
  assert.ok(tried > 0, '盗塁を試せた');
});

test('途中経過から作り直した試合は、そのまま続けた試合と同じ結果になる', () => {
  const m = new Match({ away, home, innings: 9, mode: 'auto', seed: 42 });
  const dt = 1 / 30;
  // 4回まで進めて、投球前の場面で途中経過を取る。
  while (m.state.inning < 4 || !m.snapshot()) m.tick(dt);
  const saved = JSON.parse(JSON.stringify(m.snapshot()));
  const resumed = Match.restore(saved);
  assert.equal(snapshot(resumed), snapshot(m));
  // 打順の選手は球団の選手と同じもの（控えの判定が参照で比べるため）。
  const t = resumed.state.teams[0];
  assert.ok(t.lineup.every((b) => t.team.batters.includes(b)));
  m.skipToEnd();
  resumed.skipToEnd();
  assert.equal(snapshot(resumed), snapshot(m));
  assert.deepEqual(resumed.state.batting, m.state.batting);
});

test('継投：CPU の先発は長めに投げ、失点だけでは序盤に降ろされず、代わるのは回の切れ目が中心', () => {
  const teams = parseTeams(raw);
  let starts = 0;
  let outs = 0;
  let exits = 0;
  let atBreak = 0;
  let short = 0;
  for (let i = 0; i < 30; i++) {
    const m = new Match({ away: teams[i % teams.length], home: teams[(i + 1 + (i % 5)) % teams.length], innings: 9, mode: 'auto', seed: 500 + i });
    const swap = (m as any).applySubstitution.bind(m);
    (m as any).applySubstitution = (team: 0 | 1, sub: { kind: string }, reason?: string) => {
      const t = m.state.teams[team];
      if (sub.kind === 'pitcher' && t.pitcher.id === t.team.startingPitcher) {
        exits++;
        if (m.state.outs === 0 && !m.state.bases.some((b) => b)) atBreak++;
      }
      return swap(team, sub, reason);
    };
    m.skipToEnd();
    for (const t of m.state.teams) {
      const n = m.state.pitching[t.team.startingPitcher]?.outs ?? 0;
      starts++;
      outs += n;
      if (n < 9) short++;
    }
  }
  assert.ok(outs / starts / 3 >= 5.5, `先発の平均 ${outs / starts / 3} 回`);
  assert.ok(short / starts <= 0.1, `3回もたなかった先発 ${short}/${starts}`);
  assert.ok(atBreak / exits >= 0.5, `回の切れ目の交代 ${atBreak}/${exits}`);
});

test('一・二塁では、W＋R で二塁走者だけが走り、R だけならダブルスチール', () => {
  const m = new Match({ away, home, mode: 'manual', humanTeam: 0, fielding: 'auto', seed: 3 });
  until(m, () => m.phase === 'pre-pitch' && m.humanBatting);
  const team = m.state.teams[0];
  m.state.bases[1] = team.lineup[8].id;
  m.state.bases[2] = team.lineup[7].id;
  m.state.bases[3] = null;
  m.tick(1 / 60, press({ steal: true, move: { x: 0, y: 1 } }));
  assert.deepEqual(m.stealers, [2]);
  // 倒さずに押し直すと、ダブルスチールに出し直す。
  m.tick(1 / 60, press({ steal: true }));
  assert.deepEqual([...m.stealers].sort(), [1, 2]);
  // 同じサインをもう一度で取り消し。
  m.tick(1 / 60, press({ steal: true }));
  assert.deepEqual(m.stealers, []);
  // 一塁走者だけは、二塁が埋まっているので走れない。
  m.tick(1 / 60, press({ steal: true, move: { x: 1, y: 0 } }));
  assert.deepEqual(m.stealers, []);
});

test('強振は1試合でイニング数の回数まで。使い切るとミートに戻り、切り替えられない', () => {
  const m = new Match({ away, home, innings: 3, mode: 'manual', humanTeam: 0, batting: 'easy', fielding: 'auto', seed: 3 });
  assert.equal(m.powerLeft, 3);
  until(m, () => m.phase === 'pre-pitch' && m.humanBatting);
  m.tick(1 / 60, press({ switch: true }));
  assert.equal(m.swingMode, 'power');
  m.powerLeft = 1;
  until(m, () => m.phase === 'pitch');
  const p = m.pitch!;
  until(m, () => m.pitchTime >= p.flightTime - 0.16);
  m.tick(1 / 60, press({ primary: true }));
  assert.equal(m.powerLeft, 0, '振ると1つ減る');
  until(m, () => m.phase === 'pre-pitch' && m.humanBatting);
  assert.equal(m.swingMode, 'meet', '使い切るとミートに戻る');
  m.tick(1 / 60, press({ switch: true }));
  assert.equal(m.swingMode, 'meet', '強振に切り替えられない');
  assert.match(m.notice?.text ?? '', /強振/);
});

test('人のチームが点を取ると、取った点の数だけ強振を使える回数が増える', () => {
  const m = new Match({ away, home, innings: 3, mode: 'manual', humanTeam: 0, batting: 'easy', fielding: 'auto', seed: 3 });
  m.tick(1 / 60);
  assert.equal(m.powerLeft, 3);
  m.state.teams[0].runsByInning[0] = (m.state.teams[0].runsByInning[0] ?? 0) + 2;
  m.tick(1 / 60);
  assert.equal(m.powerLeft, 5);
  m.state.teams[1].runsByInning[0] = (m.state.teams[1].runsByInning[0] ?? 0) + 1;
  m.tick(1 / 60);
  assert.equal(m.powerLeft, 5, '相手の得点では増えない');
});
