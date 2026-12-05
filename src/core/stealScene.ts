// 盗塁の場面：捕手が送球し、野手がベースに入り、走者が滑り込み、塁審が判定する。
// 判定そのものは Match が先に決めるので、ここは時間ごとの動きだけを持つ。アウト・セーフは走者とボールの到達順に合う。
import { DEFAULT_FIELD_POSITIONS, basePos } from './field.ts';
import { v3, type Vec3 } from './math.ts';
import type { Position } from './types.ts';

/** 捕手が捕ってから投げるまで（秒）と、送球の速さ（m/s）、送球の山の高さ（m）。 */
const POP_TIME = 0.3;
const THROW_SPEED = 38;
const THROW_ARC = 1.2;
/** 判定が出たあと、見せておく時間（秒）。 */
const AFTER_CALL = 1.1;
/** 滑り込みに入る、塁に着く前の時間（秒）。 */
export const SLIDE_TIME = 0.28;

export interface StealRunner {
  from: 1 | 2;
  /** 送球の場面が始まるときの位置（塁間の割合 u）。 */
  u: number;
  safe: boolean;
}

export interface StealFinal {
  text: string;
  kind: 'hit' | 'out';
}

export class StealScene {
  readonly runners: StealRunner[];
  /** 判定のときに出す結果。 */
  readonly final: StealFinal;
  /** 先の走者の元の塁。捕手はこの走者の次の塁へ投げる。 */
  readonly lead: 1 | 2;
  readonly base: 2 | 3;
  readonly safe: boolean;
  readonly cover: Position;
  /** ボールが塁に届く時刻、先の走者が塁に着く時刻、判定の時刻、場面の長さ（秒）。 */
  readonly arrive: number;
  readonly reach: number;
  readonly call: number;
  readonly duration: number;
  private readonly from = v3(0, 1.6, -0.9);
  private readonly to: Vec3;

  constructor(runners: StealRunner[], final: StealFinal) {
    this.runners = runners;
    this.final = final;
    this.lead = Math.max(...runners.map((r) => r.from)) as 1 | 2;
    this.base = (this.lead + 1) as 2 | 3;
    this.safe = runners.find((r) => r.from === this.lead)!.safe;
    this.cover = this.lead === 2 ? '3B' : 'SS';
    const b = basePos(this.base);
    this.to = v3(b.x, 0.9, b.z);
    this.arrive = POP_TIME + Math.hypot(this.to.x - this.from.x, this.to.z - this.from.z) / THROW_SPEED;
    this.reach = this.arrive + (this.safe ? -0.18 : 0.22);
    this.call = Math.max(this.arrive, this.reach) + 0.25;
    this.duration = this.call + AFTER_CALL;
  }

  get popTime() {
    return POP_TIME;
  }

  /** 送球を始めたあとのボール。捕る前は捕手のミット、届いたらベースの上。 */
  ballAt(t: number): Vec3 {
    if (t <= POP_TIME) return { ...this.from };
    if (t >= this.arrive) return { ...this.to };
    const k = (t - POP_TIME) / (this.arrive - POP_TIME);
    return v3(this.from.x + (this.to.x - this.from.x) * k, this.from.y + (this.to.y - this.from.y) * k + THROW_ARC * Math.sin(Math.PI * k), this.from.z + (this.to.z - this.from.z) * k);
  }

  /** ベースに入る野手の位置。ボールが届く少し前に、塁の本塁側に着く。 */
  coverAt(t: number): Vec3 {
    const spot = DEFAULT_FIELD_POSITIONS[this.cover];
    const b = basePos(this.base);
    const l = Math.hypot(b.x, b.z) || 1;
    const stand = v3(b.x - (b.x / l) * 0.5, 0, b.z - (b.z / l) * 0.5);
    const k = Math.min(1, t / (this.arrive - 0.1));
    return v3(spot.x + (stand.x - spot.x) * k, 0, spot.z + (stand.z - spot.z) * k);
  }

  /** 走者の位置（塁間の割合 u）。後ろの走者は少し遅れて着く。 */
  runnerU(r: StealRunner, t: number): number {
    const reach = r.from === this.lead ? this.reach : this.reach + 0.12;
    return r.u + (r.from + 1 - r.u) * Math.min(1, t / reach);
  }

  /** 走者が塁に着いているか・滑り込み中か。 */
  runnerState(r: StealRunner, t: number): 'run' | 'slide' | 'there' {
    const reach = r.from === this.lead ? this.reach : this.reach + 0.12;
    return t >= reach ? 'there' : t >= reach - SLIDE_TIME ? 'slide' : 'run';
  }
}
