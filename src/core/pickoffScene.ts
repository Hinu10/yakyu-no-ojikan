// 牽制の場面：投手が振り向いて塁へ投げ、野手がベースに入り、走者が頭から帰塁し、塁審が判定する。
// 判定そのものは Match が先に決めるので、ここは時間ごとの動きだけを持つ。アウト・セーフは走者とボールの到達順に合う。
import { BASE_DISTANCE, DEFAULT_FIELD_POSITIONS, basePos } from './field.ts';
import { v3, type Vec3 } from './math.ts';
import type { Position } from './types.ts';

/** 投手が振り向いて投げるまで（秒）と、牽制球の速さ（m/s）、山の高さ（m）。 */
const TURN_TIME = 0.32;
const THROW_SPEED = 30;
const THROW_ARC = 0.6;
/** 判定が出たあと、見せておく時間（秒）。 */
const AFTER_CALL = 0.9;
/** 帰塁の頭からの滑り込みに入る、塁に着く前の時間（秒）。 */
const DIVE_TIME = 0.3;

export interface PickoffFinal {
  text: string;
  kind: 'out' | 'info';
}

export class PickoffScene {
  readonly base: 1 | 2;
  readonly out: boolean;
  readonly final: PickoffFinal;
  readonly cover: Position;
  /** 走者の場面のはじめの位置（塁間の割合 u）。盗塁のスタートを切っていれば先の塁へ大きく出ている。 */
  readonly startU: number;
  /** ボールが塁に届く時刻、走者が塁に戻る時刻、判定の時刻、場面の長さ（秒）。 */
  readonly arrive: number;
  readonly reach: number;
  readonly call: number;
  readonly duration: number;
  private readonly from: Vec3;
  private readonly to: Vec3;

  /** pitcherX は投手のプレート上の位置（m）。 */
  constructor(o: { base: 1 | 2; out: boolean; startU: number; pitcherX: number; final: PickoffFinal }) {
    this.base = o.base;
    this.out = o.out;
    this.final = o.final;
    this.startU = o.startU;
    this.cover = o.base === 1 ? '1B' : 'SS';
    const mound = DEFAULT_FIELD_POSITIONS.P;
    this.from = v3(mound.x + o.pitcherX, 1.7, mound.z);
    const b = basePos(o.base);
    this.to = v3(b.x, 0.5, b.z);
    this.arrive = TURN_TIME + Math.hypot(this.to.x - this.from.x, this.to.z - this.from.z) / THROW_SPEED;
    // 走者は投手が動いたのを見て戻り始める。アウトなら届いた後、セーフなら少し前に手が着く。
    const back = ((o.startU - o.base) * BASE_DISTANCE) / 7;
    this.reach = o.out ? Math.max(this.arrive + 0.15, back) : Math.min(this.arrive - 0.06, Math.max(0.25, back));
    this.call = Math.max(this.arrive, this.reach) + 0.2;
    this.duration = this.call + AFTER_CALL;
  }

  get turnTime() {
    return TURN_TIME;
  }

  /** 投手の手からベースの上へ。届いたらベースの上（タッチ）。 */
  ballAt(t: number): Vec3 {
    if (t <= TURN_TIME) return { ...this.from };
    if (t >= this.arrive) return { ...this.to };
    const k = (t - TURN_TIME) / (this.arrive - TURN_TIME);
    return v3(this.from.x + (this.to.x - this.from.x) * k, this.from.y + (this.to.y - this.from.y) * k + THROW_ARC * Math.sin(Math.PI * k), this.from.z + (this.to.z - this.from.z) * k);
  }

  /** ベースに入る野手の位置。一塁手はベースのすぐ横、遊撃手は二塁ベースの後ろへ入る。 */
  coverAt(t: number): Vec3 {
    const spot = DEFAULT_FIELD_POSITIONS[this.cover];
    const b = basePos(this.base);
    const stand = this.base === 1 ? v3(b.x + 0.4, 0, b.z + 0.4) : v3(b.x - 0.5, 0, b.z + 0.5);
    const k = Math.min(1, t / Math.max(0.2, this.arrive - 0.15));
    return v3(spot.x + (stand.x - spot.x) * k, 0, spot.z + (stand.z - spot.z) * k);
  }

  /** 走者の位置（塁間の割合 u）。元の塁へ戻る。 */
  runnerU(t: number): number {
    return this.startU + (this.base - this.startU) * Math.min(1, t / this.reach);
  }

  runnerState(t: number): 'run' | 'dive' | 'there' {
    return t >= this.reach ? 'there' : t >= this.reach - DIVE_TIME ? 'dive' : 'run';
  }
}
