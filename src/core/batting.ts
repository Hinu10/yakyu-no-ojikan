// 打撃。ミートカーソルとスイングのタイミングから打球の初速ベクトルを作る。
// ヒットかアウトかはここでは決めない。打球物理（ballPhysics.ts）と守備・走塁（play.ts）の結果で決まる。

import { clamp, rad, v3, type Vec3 } from './math.ts';
import { DEFAULT_ZONE, type Pitch, type PlatePoint } from './pitching.ts';
import type { Rng } from './rng.ts';
import type { Batter } from './teams.ts';

export type SwingMode = 'meet' | 'power';

export interface SwingCommand {
  mode: SwingMode;
  cursor: PlatePoint;
  /** スイングを始めた時刻（リリースからの秒）。バントでは使わない。 */
  time: number;
  bunt?: boolean;
  /** 打席の立ち位置のずれ（m、一塁側が +）。球がバットのどこに当たるかが変わる。 */
  stance?: number;
  /** かんたん打撃：カーソルは球に自動で合い、タイミングだけで打つ。lift は +1 でフライ、-1 でゴロに少しなりやすくする（狙って打ち分けられるほどではない）。 */
  easy?: { lift: number };
  /** 人が打つときの、当たるタイミングの幅にかける倍率（難易度で決まる。省略は 1）。 */
  windowScale?: number;
}

/** 打者が打席の中で左右にずれられる幅（m）。 */
export const STANCE_RANGE = 0.25;
/** 打者の体の中心から、バットの芯までの横の距離（m）。立ち位置が標準なら本塁の真ん中が芯になる。 */
export const BAT_SWEET_REACH = 0.85;
/** 芯から根っこ・先っぽまでの長さの目安（m）。 */
export const BAT_HALF_LENGTH = 0.36;
/** 芯で捉えたとみなす幅（batSpot の値）。 */
const SWEET_SPOT = 0.35;

/** 打者の体の中心の x（本塁上）。右打者は三塁側（-x）に立つ。 */
export function batterX(bats: 'R' | 'L', stance = 0): number {
  return (bats === 'R' ? -BAT_SWEET_REACH : BAT_SWEET_REACH) + clamp(stance, -STANCE_RANGE, STANCE_RANGE);
}

/**
 * 球がバットのどこに当たるか。0 が芯、負が根っこ（詰まる）、正が先っぽ。±1 でバットの端の近く。
 * 打者の体から球までの横の距離で決まるので、立ち位置を変えると芯で捉えられるコースが変わる。
 */
export function batSpot(bats: 'R' | 'L', stance: number, ballX: number): number {
  return (Math.abs(ballX - batterX(bats, stance)) - BAT_SWEET_REACH) / BAT_HALF_LENGTH;
}

/** バットの当たった場所による打球の強さ（芯で 1、端ほど弱い）。 */
export function batSpotPower(spot: number): number {
  return clamp(1 - 0.1 * spot * spot, 0.7, 1);
}

export type BatContact = 'sweet' | 'handle' | 'tip' | 'normal';
export function batContact(spot: number): BatContact {
  return Math.abs(spot) < SWEET_SPOT ? 'sweet' : spot <= -0.9 ? 'handle' : spot >= 0.9 ? 'tip' : 'normal';
}

/** スイングを始めてからバットが本塁上に来るまで（ゲーム内の秒）。 */
export const SWING_DURATION = 0.16;
const BALL_R = 0.037;

/** ミートカーソルの大きさ（横・縦の半径 m）。ミート能力で大きく、強振で小さくなる。 */
export function cursorSize(b: Batter, mode: SwingMode): { halfW: number; halfH: number } {
  const r = (0.083 + 0.047 * (b.meet / 100)) * (mode === 'power' ? 0.62 : 1);
  return { halfW: r * 1.35, halfH: r * 0.85 };
}

/** 当たるタイミングの幅（±秒）。 */
export function timingWindow(b: Batter, mode: SwingMode): number {
  return (0.074 + 0.053 * (b.meet / 100)) * (mode === 'power' ? 0.78 : 1);
}

/**
 * かんたん打撃の当たるタイミングの幅（標準の幅に対する倍率）。カーソル合わせが要らないぶん標準より狭く、タイミングで勝負する。
 * ミートが高いほど広い。
 */
export function easyTimingScale(b: Batter): number {
  return EASY.windowBase + EASY.windowPerMeet * (b.meet / 100);
}
/** かんたん打撃の調整値。 */
export const EASY = {
  windowBase: 0.42,
  windowPerMeet: 0.3,
  /** タイミングのずれが当たりの質・ファウルに効く度合い（標準を 1 とした割合）。 */
  timingWeight: 1,
  /** 変化球にだまされる度合い（変化の量に対する、バットがずれる割合。ミートが高いほど小さい）。 */
  deceive: 0.8,
  /** 球速 147km/h を標準として、1km/h 速いごとにタイミングの幅を狭める割合。 */
  perKmh: 0.012
};
/** 人が打つときの、球の速さによるタイミングの幅の倍率（速い球ほど狭い）。 */
export function speedWindowScale(pitch: Pitch): number {
  return clamp(1 - EASY.perKmh * (pitch.speedKmh - 147), 0.75, 1.3);
}
/** かんたん打撃で、バットの上下のぶれ（カーソルの縦の半径に対する標準偏差）。ミートが高いほど小さく、芯で捉えやすい。 */
/** かんたん打撃で、タイミングが合っていても打ち損じて当たりが弱くなる確率。ミートが高いほど低いが、強打者でもなくならない。 */
function easyMishitChance(b: Batter): number {
  return clamp(0.34 - 0.24 * (b.meet / 100), 0.08, 0.34);
}
function easyLiftSpread(b: Batter): number {
  return clamp(0.8 - 0.55 * (b.meet / 100), 0.2, 0.8);
}
/** かんたん打撃でバットが届く範囲（ストライクゾーンの外側への余裕 m）。 */
const EASY_REACH = 0.2;

/** かんたん打撃のカーソル。球に合わせ、狙い（lift）の分だけ上下にずらす。届かない球なら null。 */
export function easyCursor(b: Batter, pitch: Pitch, mode: SwingMode, lift: number): PlatePoint | null {
  const { x, y } = pitch.plate;
  const z = DEFAULT_ZONE;
  if (Math.abs(x) > z.halfWidth + EASY_REACH || y < z.bottom - EASY_REACH || y > z.top + EASY_REACH) return null;
  // カーソルの中心より球が上ならフライ、下ならゴロになる（evaluateSwing の打球角度の式）。
  // ずらすのはわずかで、ゴロ・フライが少し増える程度（S でゴロが5割強→6割ほど、W でフライが2割→3割弱）。
  const shift = lift > 0 ? 0.15 : lift < 0 ? -0.12 : 0;
  return { x, y: y - shift * (cursorSize(b, mode).halfH + BALL_R) };
}

export type SwingOutcome =
  | { kind: 'miss' }
  | {
      kind: 'contact';
      origin: Vec3;
      velocity: Vec3;
      exitSpeed: number;
      /** 打球角度（度、上が +）と方向（度、一塁側が +）。 */
      launch: number;
      spray: number;
      /** 当たりの質（0〜1.06）。芯で捉えると 1 を超える。 */
      quality: number;
      sweet: boolean;
      /** バットのどこに当たったか（batSpot）。 */
      spot: number;
    };

const toVelocity = (speed: number, launch: number, spray: number): Vec3 =>
  v3(speed * Math.cos(rad(launch)) * Math.sin(rad(spray)), speed * Math.sin(rad(launch)), speed * Math.cos(rad(launch)) * Math.cos(rad(spray)));

function contact(pitch: Pitch, exitSpeed: number, launch: number, spray: number, quality: number, sweet: boolean, spot = 0): SwingOutcome {
  return {
    kind: 'contact',
    origin: v3(pitch.plate.x, Math.max(0.2, pitch.plate.y), 0.45),
    velocity: toVelocity(exitSpeed, launch, spray),
    exitSpeed,
    launch,
    spray,
    quality,
    sweet,
    spot
  };
}

function bunt(b: Batter, pitch: Pitch, swing: SwingCommand, rng: Rng): SwingOutcome {
  const dx = pitch.plate.x - swing.cursor.x;
  const dy = pitch.plate.y - swing.cursor.y;
  if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.18) return { kind: 'miss' };
  // バットより上に来た球はフライになりやすい。
  const launch = dy > 0.08 ? rng.range(25, 55) : rng.range(-18, -4);
  const speed = rng.range(6, 10) + 4 * (Math.abs(dx) / 0.3);
  const spray = rng.gauss(0, 22) + (b.bats === 'R' ? -4 : 4);
  return contact(pitch, speed, launch, spray, 0.3, false);
}

/** ファウルのうち、高く上がって野手が追えるファウルフライになる割合。 */
export const POP_FOUL_CHANCE = 0.06;

/** 当たったときにかすってファウルになる確率。芯から外れるほど、タイミングがずれるほど高い。 */
export function foulChance(off: number, nt: number): number {
  return clamp(1.6 * Math.max(0, off - 0.3) + 0.8 * Math.max(0, Math.abs(nt) - 0.3), 0, 0.95);
}

/** タイミング・カーソルが当たる範囲をこの割合だけ外れても、かすってファウルになる。 */
export const FOUL_MARGIN = 0.35;

/**
 * かすった当たりは後ろや横へ飛ぶファウルになる。後ろへのファウルはたいてい強くて低く、バックネットに当たる。
 * 高く上がって捕手が追えるファウルフライになるのは一部だけ。
 * 横へのファウルも、たいていは強い当たりでスタンドに入り、高く上がるのは一部だけ。
 */
function foulBall(pitch: Pitch, quality: number, spot: number, rng: Rng): SwingOutcome {
  const back = rng.chance(0.6);
  const highPop = rng.chance(POP_FOUL_CHANCE);
  const launch = highPop ? rng.range(58, 75) : back ? rng.range(8, 40) : rng.range(10, 38);
  const spray = back ? 180 + rng.gauss(0, 35) : (rng.chance(0.5) ? 1 : -1) * rng.range(55, 100);
  const speed = highPop ? rng.range(12, 24) : rng.range(22, 34);
  return contact(pitch, speed, launch, spray, quality * 0.5, false, spot);
}

/** 球威 50 を標準として、球威 1 につき打球の速さを 0.12% 落とす（球威 100 で 6%、限界突破の 150 で 12%）。 */
export const BALL_POWER_PER_POINT = 0.0012;
export const ballPowerFactor = (ballPower = 50): number => 1 - BALL_POWER_PER_POINT * (ballPower - 50);

export function evaluateSwing(b: Batter, pitch: Pitch, swing: SwingCommand, rng: Rng): SwingOutcome {
  if (swing.easy) {
    const cursor = easyCursor(b, pitch, swing.mode, swing.bunt ? 0 : swing.easy.lift);
    if (!cursor) return { kind: 'miss' };
    // カーソルは球に合うが、バットの上下は少しぶれる（ぴったりライナーばかりにならず、ゴロやフライにもなる）。
    // タイミングが合えば空振りにはしない（球がカーソルの縦の端を越えない）。
    if (!swing.bunt) {
      // 変化球は曲がる前の軌道につられて、バットが球からずれる（大きく曲がる球ほど芯を外し、空振りもする）。
      const dec = EASY.deceive * (1 - 0.5 * (b.meet / 100));
      cursor.x -= pitch.breakX * dec;
      cursor.y -= pitch.breakY * dec;
      const reach = cursorSize(b, swing.mode).halfH + BALL_R;
      const ny = clamp((pitch.plate.y - cursor.y) / reach + rng.gauss(0, easyLiftSpread(b)), -0.85, 0.85);
      cursor.y = pitch.plate.y - ny * reach;
    }
    swing = { ...swing, cursor };
  }
  if (swing.bunt) return bunt(b, pitch, swing, rng);
  const window = timingWindow(b, swing.mode) * (swing.easy ? easyTimingScale(b) : 1) * (swing.windowScale ?? 1) * (swing.windowScale ? speedWindowScale(pitch) : 1);
  const timing = swing.time + SWING_DURATION - pitch.flightTime;
  const size = cursorSize(b, swing.mode);
  const nx = (pitch.plate.x - swing.cursor.x) / (size.halfW + BALL_R);
  const ny = (pitch.plate.y - swing.cursor.y) / (size.halfH + BALL_R);
  const off = Math.hypot(nx, ny);
  if (Math.abs(timing) > window || off > 1) {
    // わずかに外れただけなら、バットにかすってファウルになる（空振りしない）。
    const graze = 1 + FOUL_MARGIN;
    if (Math.abs(timing) <= window * graze && off <= graze) return foulBall(pitch, 0.3, batSpot(b.bats, swing.stance ?? 0, pitch.plate.x), rng);
    return { kind: 'miss' };
  }
  const nt = timing / window;
  // 当たりの質やファウルに効くタイミングのずれ。かんたん打撃では弱め、ミート・パワーの差が出るようにする。
  const ntq = nt * (swing.easy ? EASY.timingWeight : 1);

  // 球がバットの芯に当たったか（打者の立ち位置と球の横の位置で決まる）。芯を外すほど打球が弱くなり、飛ばない。
  const spot = batSpot(b.bats, swing.stance ?? 0, pitch.plate.x);
  // かんたん打撃では、ミートが低いほど打ち損じ（当たりが弱くなる）が多い。
  const mishit = !!swing.easy && rng.chance(easyMishitChance(b));
  const sweet = !mishit && off < 0.3 && Math.abs(ntq) < 0.3 && batContact(spot) === 'sweet';
  const quality =
    clamp(1 - 0.5 * off * off - 0.35 * ntq * ntq, 0.15, 1) * batSpotPower(spot) * (sweet ? 1.06 : 1) * (mishit ? rng.range(0.7, 0.88) : 1);
  // かんたん打撃ではパワーの差を大きくする（パワー 50 で標準と同じ）。
  // 本塁打がチーム1試合 0.6 本ほど、打率 .250 前後（NPB 並み）になるように合わせてある。
  // ミートの低い打者は芯で捉えきれず、打球が少し弱い（ミート 80 で 1、40 で 1% 落ちる）。
  const meetFactor = 0.98 + 0.025 * (Math.min(b.meet, 100) / 100);
  // 限界突破してパワーが 100 を超えた分は、芯で捉えた当たりがさらに速くなる（パワー 150 で +10 m/s）。
  // もともと本塁打になる当たりが伸びるだけなので、本塁打の数より飛距離が増える（特大の本塁打）。
  const beyond = sweet ? LIMIT_BREAK_EXIT_SPEED * Math.max(0, b.power - 100) : 0;
  const base = ((swing.easy ? 37.9 + 12 * (b.power / 100) : 41.4 + 5 * (b.power / 100)) + beyond) * (swing.mode === 'power' ? 1.03 : 0.97) * meetFactor;
  const exitSpeed = Math.max(4, base * quality * ballPowerFactor(pitch.ballPower) + (pitch.speedKmh / 3.6) * 0.08 + rng.gauss(0, 1));

  // カーソルの中心より球が上なら、バットが球の下をたたいて打球が上がる。打球のおよそ半分がゴロになる。
  // ミートの低い打者は打球が上がりきらず、本塁打になる大きなフライが減り、そのぶんライナー・ゴロのヒットが増える。
  let launch = 7 + 50 * ny + (swing.mode === 'power' ? 4 : 0) + (b.power - 50) * 0.04 - 0.06 * Math.max(0, 70 - b.meet) + rng.gauss(0, 4);
  // 根っこで詰まると、ボテボテのゴロか、差し込まれた小フライになりやすい。
  if (batContact(spot) === 'handle') launch += rng.chance(0.5) ? -12 : 14;
  // 早く振れば引っ張り、遅れれば流し方向。外角の球は流し方向に飛びやすい（右打者・左打者とも x の符号で同じ式になる）。
  const pull = b.bats === 'R' ? 1 : -1;
  const spray = pull * nt * 60 + 14 * (pitch.plate.x / 0.25) + rng.gauss(0, 6);
  // カーソルの端やタイミングのずれで当たると打球が散る（ファウルチップ・ファウルになりやすい）。
  if (rng.chance(foulChance(off, ntq) + 0.25 * Math.max(0, Math.abs(spot) - 1))) return foulBall(pitch, quality, spot, rng);
  launch = clamp(launch, -40, 80);
  return contact(pitch, exitSpeed, launch, spray, quality, sweet, spot);
}

/** 限界突破の打者で、パワーが 100 を超えた 1 あたりに上乗せする打球の速さ（m/s）。 */
export const LIMIT_BREAK_EXIT_SPEED = 0.2;

export type BattedBallType = 'ground' | 'liner' | 'fly' | 'popup';

/** 表示用の打球の分類（結果を決めるのは物理）。 */
export function battedBallType(launch: number): BattedBallType {
  if (launch < 8) return 'ground';
  if (launch < 22) return 'liner';
  if (launch < 52) return 'fly';
  return 'popup';
}

export const BATTED_BALL_LABEL: Record<BattedBallType, string> = { ground: 'ゴロ', liner: 'ライナー', fly: 'フライ', popup: 'ポップフライ' };
