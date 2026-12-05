// CPU の投球・打撃の判断。プレイヤーと同じ命令（PitchCommand・SwingCommand）を出すだけで、
// ルールや能力の計算は持たない。守備・走塁の AI は play.ts にある。

import { SWING_DURATION, type SwingCommand, type SwingMode } from './batting.ts';
import { RELEASE_POINT } from './field.ts';
import { clamp } from './math.ts';
import { stealMargin, type RunningStrategy } from './play.ts';
import { DEFAULT_ZONE, PITCH_TIME_SCALE, PITCHES, type Pitch, type PitchCommand } from './pitching.ts';
import type { Rng } from './rng.ts';
import type { Batter, Pitcher } from './teams.ts';
import type { PitchType } from './types.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';
export type OffenseStrategy = 'aggressive' | 'normal' | 'careful';
export type PitchingStrategy = 'strike' | 'normal' | 'corner';

/** 監督モードで指示できる方針。 */
export interface Strategy {
  offense: OffenseStrategy;
  pitching: PitchingStrategy;
  running: RunningStrategy;
}

export const DEFAULT_STRATEGY: Strategy = { offense: 'normal', pitching: 'normal', running: 'normal' };

export const STRATEGY_LABEL = {
  offense: { aggressive: '積極', normal: '通常', careful: '慎重' },
  pitching: { strike: 'ストライク優先', normal: '通常', corner: '際どいコース' },
  running: { aggressive: '積極', normal: '通常', careful: '慎重' }
} as const;

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'かんたん', normal: 'ふつう', hard: 'むずかしい' };

/** CPU の打撃の誤差にかける倍率。大きいほど打てない。 */
export const DIFFICULTY_ERROR: Record<Difficulty, number> = { easy: 1.3, normal: 0.85, hard: 0.68 };
/** CPU の投手がど真ん中寄りを狙う割合にかける倍率。小さいほど甘い球が減る。 */
export const DIFFICULTY_HEART: Record<Difficulty, number> = { easy: 1.3, normal: 0.75, hard: 0.5 };
/** 人が打つときの、当たるタイミングの幅にかける倍率。小さいほど打てない。 */
export const DIFFICULTY_WINDOW: Record<Difficulty, number> = { easy: 1.3, normal: 1, hard: 0.75 };

export interface Count {
  balls: number;
  strikes: number;
}

const Z = DEFAULT_ZONE;
const ZONE_MID = (Z.bottom + Z.top) / 2;

/** 投球の狙い：ど真ん中寄り・ゾーンの端・ボール球（誘い球）。 */
type Aim = 'heart' | 'edge' | 'chase';

export function choosePitch(p: Pitcher, count: Count, strategy: PitchingStrategy, rng: Rng, heartScale = 1): PitchCommand {
  const fastWeight = count.balls >= 3 ? 80 : count.strikes >= 2 ? 35 : 50;
  const others = p.pitches.filter((t) => t !== 'fastball');
  // スローボールは見せ球なので、ほかの変化球の半分ほど。
  const share = (t: PitchType) => (t === 'slowball' ? 0.5 : 1);
  const total = others.reduce((n, t) => n + share(t), 0);
  const type = rng.weighted<PitchType>([
    { value: 'fastball', weight: fastWeight },
    ...others.map((t) => ({ value: t, weight: ((100 - fastWeight) * share(t)) / total }))
  ]);
  const w = { strike: { heart: 60, edge: 40, chase: 0 }, normal: { heart: 18, edge: 50, chase: 32 }, corner: { heart: 5, edge: 55, chase: 40 } }[strategy];
  const weights = { ...w };
  if (count.balls >= 3) {
    weights.chase = 0;
    weights.heart += 25;
  } else if (count.strikes >= 2 && count.balls < 2) {
    weights.chase += 25;
  }
  weights.heart *= heartScale;
  const aim = rng.weighted<Aim>([
    { value: 'heart', weight: weights.heart },
    { value: 'edge', weight: weights.edge },
    { value: 'chase', weight: weights.chase }
  ]);
  const side = rng.chance(0.5) ? 1 : -1;
  let x: number;
  let y: number;
  if (aim === 'heart') {
    x = rng.range(-0.12, 0.12);
    y = rng.range(ZONE_MID - 0.17, ZONE_MID + 0.17);
  } else if (aim === 'edge') {
    x = side * rng.range(0.19, 0.29);
    y = rng.range(Z.bottom + 0.02, Z.top - 0.08);
    if (rng.chance(0.35)) {
      x = rng.range(-0.2, 0.2);
      y = Z.bottom + rng.range(-0.04, 0.05);
    }
  } else {
    x = side * rng.range(0.3, 0.42);
    y = rng.range(Z.bottom - 0.05, Z.top - 0.1);
    if (rng.chance(0.4)) {
      x = rng.range(-0.2, 0.2);
      y = Z.bottom - rng.range(0.12, 0.25);
    }
  }
  // 落ちる球（フォーク・ナックルカーブ・パーム・チェンジアップ）は低めに、カーブは少し高めから落とす。
  if (type === 'fork' || type === 'knucklecurve') y -= 0.12;
  if (type === 'palm' || type === 'changeup') y -= 0.08;
  if (type === 'curve') y += 0.05;
  return { type, target: { x, y } };
}

export interface BatterSituation extends Count {
  outs: number;
  runnerOnFirst: boolean;
  runnerOnSecond: boolean;
  pitcherVelocity: number;
  /** 投手の変化球の能力（球の力に効く）。 */
  pitcherBreaking?: number;
  /** 打撃チームの変化球の見極め（1 が標準）。 */
  breakingBallRead?: number;
}

/**
 * CPU 打者のスイングを決める。球の見え方（変化球にだまされる）とタイミングに能力・難易度に応じた誤差が乗る。
 * null なら見送り。
 */
/**
 * 球の力。最高球速 147km/h・変化球の能力 65 の投手が、変化 0.22m の球を投げたときを 1 とした、打者のずれの大きさ（タイミング・狙い）。
 * 速球派の投手ほどタイミングが（遅い球も速い球に合わせて待つので活きる）、大きく曲がる球ほど狙いがずれ、
 * 変化球の能力が高い投手ほど両方ずれる（空振りが増え、芯を外す）。
 */
export const STUFF = { velocity: 147, perKmh: 0.018, breakRef: 0.22, perBreak: 1.4, breakingRef: 65, perBreaking: 0.008 };
export function pitchStuff(pitch: Pick<Pitch, 'breakX' | 'breakY'>, velocity: number = STUFF.velocity, breaking: number = STUFF.breakingRef): { timing: number; aim: number } {
  const brk = Math.hypot(pitch.breakX, pitch.breakY);
  const arm = 1 + STUFF.perBreaking * (breaking - STUFF.breakingRef);
  return {
    timing: Math.max(0.7, (1 + STUFF.perKmh * (velocity - STUFF.velocity)) * arm),
    aim: Math.max(0.75, (1 + STUFF.perBreak * (brk - STUFF.breakRef)) * arm)
  };
}

export function planSwing(b: Batter, pitch: Pitch, sit: BatterSituation, strategy: OffenseStrategy, errorScale: number, rng: Rng): SwingCommand | null {
  // ミートの低い打者でも、球の見極めやタイミングは極端には悪くならない（打率が .200 前後まで落ちない）。
  const skill = Math.max(b.meet, 45 + 0.25 * b.meet) / 100;
  const read = pitch.type === 'fastball' ? 1 : (sit.breakingBallRead ?? 1);
  // 変化球は曲がる前の軌道で判断しがち。
  const deceive = 0.22 * (1 - skill * 0.5) / read;
  const seeErr = (0.055 - 0.03 * skill) * errorScale;
  const seen = {
    x: pitch.plate.x - pitch.breakX * deceive + rng.gauss(0, seeErr),
    y: pitch.plate.y - pitch.breakY * deceive + rng.gauss(0, seeErr)
  };
  const margin = (strategy === 'aggressive' ? 0.05 : strategy === 'careful' ? -0.03 : 0) + (sit.strikes >= 2 ? 0.05 : 0);
  const inZone = Math.abs(seen.x) <= Z.halfWidth + 0.037 + margin && seen.y >= Z.bottom - 0.037 - margin && seen.y <= Z.top + 0.037 + margin;

  // 送りバント：慎重な方針、ノーアウトで一塁か二塁に走者、長打の少ない打者。
  if (strategy === 'careful' && sit.outs === 0 && (sit.runnerOnFirst || sit.runnerOnSecond) && b.power < 55 && sit.strikes < 2 && rng.chance(0.6)) {
    if (!inZone) return null;
    return { mode: 'meet', cursor: { x: seen.x, y: seen.y }, time: 0, bunt: true };
  }

  // 体に向かってくる球や、とんでもないボール球には手を出さない（よけて、死球になることもある）。
  if (Math.abs(seen.x) > 0.6 || seen.y > Z.top + 0.5) return null;

  let swingP: number;
  if (inZone) swingP = strategy === 'aggressive' ? 0.8 : strategy === 'careful' ? 0.55 : 0.68;
  else swingP = strategy === 'aggressive' ? 0.25 : strategy === 'careful' ? 0.08 : 0.15;
  if (sit.balls === 3 && sit.strikes < 2) swingP *= inZone ? 0.75 : 0.4;
  if (sit.strikes >= 2) swingP = inZone ? Math.max(swingP, 0.9) : swingP + 0.08;
  if (!rng.chance(swingP)) return null;

  let mode: SwingMode = 'meet';
  if (sit.strikes < 2) {
    const threshold = strategy === 'aggressive' ? 55 : strategy === 'careful' ? 101 : 70;
    // ミートの低い打者は、強振するのはカウントが有利なときだけ（当てにいくぶん本塁打は減る）。
    const ahead = b.meet >= 60 ? sit.balls >= sit.strikes : sit.balls > sit.strikes;
    if (b.power >= threshold && ahead) mode = 'power';
  }
  // ストレートのつもりで待つので、遅い球にはタイミングが早くなる。
  const fastFlight = RELEASE_POINT.z / (sit.pitcherVelocity / 3.6) / PITCH_TIME_SCALE;
  const bias = -(pitch.flightTime - fastFlight) * 0.16 * (1 - skill * 0.4) / read;
  // 球の力：速い球ほどタイミングが、大きく曲がる球ほど狙いがずれる（空振りが増える）。
  const stuff = pitchStuff(pitch, sit.pitcherVelocity, sit.pitcherBreaking);
  const timeErr = (0.075 - 0.02 * skill) * errorScale * stuff.timing;
  const cursorErr = (0.075 - 0.02 * skill) * errorScale * stuff.aim;
  // 長打を狙う打者は球の少し下にカーソルを置いて打ち上げる。
  const lift = mode === 'power' ? 0.025 : 0.005;
  return {
    mode,
    cursor: { x: clamp(seen.x + rng.gauss(0, cursorErr), -0.6, 0.6), y: clamp(seen.y - lift + rng.gauss(0, cursorErr), 0.1, 1.5) },
    time: pitch.flightTime - SWING_DURATION + bias + rng.gauss(0, timeErr)
  };
}

export const pitchLabel = (t: PitchType) => PITCHES[t].label;

/** 標準正規分布の累積分布（盗塁の成功率の見積もりに使う）。 */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** 盗塁の成否のばらつき（match.ts の resolveSteal と同じ）。 */
export const STEAL_SPREAD = 0.18;
/**
 * CPU の盗塁。投球ごとに、成功しそうなら（走塁方針で決まる見込み以上）走る。見込みが高いほど走りやすい。
 * 足の速い走者・肩の弱い捕手ほど成功しそうになる。2ストライクで追い込まれた・3ボールのとき、2アウトの三盗はしない。
 * 牽制を受けた（held）走者はリードが小さくなるので、走るのを控える。
 * NPB の1チーム1試合あたりの企図（0.6〜0.8回、成功率7割前後）に近くなるようにしている。
 */
export const STEAL = {
  minChance: { aggressive: 0.5, normal: 0.58, careful: 0.72 },
  tryRate: { aggressive: 0.55, normal: 0.38, careful: 0.18 }
};
/** 牽制を1球受けるごとに、走る割合にかける係数。 */
const HELD_RUNNER_RATE = 0.6;
export function stealChance(o: { speed: number; catcherArm: number; from: 1 | 2 }): number {
  return normalCdf(stealMargin({ ...o, breaking: false, jump: 0 }) / STEAL_SPREAD);
}
export function decideSteal(
  o: { speed: number; catcherArm: number; from: 1 | 2; outs: number; balls: number; strikes: number; running: RunningStrategy; held?: number },
  rng: Rng
): boolean {
  if (o.balls === 3 || o.strikes === 2 || (o.from === 2 && o.outs === 2)) return false;
  const chance = stealChance(o);
  const min = STEAL.minChance[o.running];
  if (chance < min) return false;
  // 見込みがぎりぎりなら半分ほど、十分なら tryRate どおりに走る。
  const sure = clamp(0.5 + (chance - min) / 0.3, 0.5, 1);
  return rng.chance(STEAL.tryRate[o.running] * sure * HELD_RUNNER_RATE ** (o.held ?? 0));
}

/**
 * CPU の牽制。足の速い走者が盗塁できる塁にいれば、投球前にときどき牽制する。同じ打席で牽制するほど控える。
 * 一塁は多め、二塁は少なめ。
 */
export function decidePickoff(o: { speed: number; from: 1 | 2; pickoffs: number }, rng: Rng): boolean {
  const fast = clamp((o.speed - 55) / 40, 0, 1);
  const base = (o.from === 1 ? 0.03 + 0.14 * fast : 0.01 + 0.04 * fast) * 0.5 ** o.pickoffs;
  return rng.chance(base);
}

/**
 * 牽制で走者がアウトになる確率。ふだんはごくまれ（足が遅いほど少し多い）。
 * 盗塁のスタートを切っていた走者（leaning）は、逆を突かれて刺されやすい。
 */
export function pickoffOutChance(o: { speed: number; pitcherFielding: number; leaning: boolean }): number {
  if (o.leaning) return clamp(0.45 + 0.25 * (o.pitcherFielding / 100) - 0.25 * (o.speed / 100), 0.25, 0.7);
  return 0.006 + 0.012 * (1 - o.speed / 100) + 0.008 * (o.pitcherFielding / 100);
}

/** 打者の打つ力の目安（申告敬遠・代打で比べる）。 */
export const hittingPower = (b: Batter) => b.meet + b.power;

/**
 * CPU の申告敬遠（打席のはじめに決める）。NPB の使いどころに寄せて、
 * 終盤の接戦で一塁が空いていて得点圏に走者がいるとき、強打者を歩かせて次の打者（ずっと弱い打者や投手）と勝負する。
 * 2アウトなら次の打者と勝負しやすいので、さらに歩かせやすい。
 */
export function decideIntentionalWalk(
  o: { inning: number; innings: number; outs: number; bases: (string | null)[]; lead: number; batter: Batter; next: Batter },
  rng: Rng
): boolean {
  const [, first, second, third] = o.bases;
  if (first || (!second && !third)) return false;
  const late = o.inning >= Math.max(1, o.innings - 3);
  if (!late || o.lead < -1 || o.lead > 2) return false;
  const gap = hittingPower(o.batter) - hittingPower(o.next);
  const pitcherNext = o.next.position === 'P';
  if (!pitcherNext && (hittingPower(o.batter) < 125 || gap < 15)) return false;
  // 同点・1点差の最終回で三塁に走者がいれば、満塁策（併殺・フォースで守りやすくする）。
  const chance = (pitcherNext ? 0.55 : 0.3 + Math.min(0.35, (gap - 15) / 60)) + (o.outs === 2 ? 0.15 : 0) + (third && o.inning >= o.innings ? 0.1 : 0);
  return rng.chance(clamp(chance, 0, 0.85));
}
