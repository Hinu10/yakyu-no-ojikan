// 2.5D のカメラ。6台の仮想カメラ（A：投打（投手側・打者側・打者側の高めから選ぶ）、B：打球追従、C：守備・走塁の俯瞰、D：本塁打の出迎え、E：乱闘、R：リプレイ）が毎フレーム
// 「いたい位置と見る点」を計算し、実カメラはそこへなめらかに寄っていく（Cinemachine のブレンドに相当）。
// 計算は core の座標系で行い、表示用に x を反転する（render/view.ts の root と同じ）。
import * as THREE from 'three';
import { BASES } from '../core/field.ts';
import type { Vec3 } from '../core/math.ts';
import type { CameraView } from '../ui/settings.ts';

export type CameraMode = 'A' | 'B' | 'C' | 'D' | 'E' | 'R';

export interface CameraFocus {
  ball: Vec3;
  /** 打球の高さに応じて視野を変えるため。 */
  ballAirborne: boolean;
  /** 人が操作している選手（俯瞰で画面に入れる）。 */
  player?: Vec3 | null;
  /** 打者の立つ側（右打者は三塁側）。カメラ A を少し打者側に寄せる。 */
  batterSide?: 'R' | 'L';
  /** 人が投げる・打つとき：ゾーンとカーソルが大きく見えるよう、打者の後ろに近づく。 */
  close?: boolean;
  /** カメラ D を置く向き（ball から見た水平の単位ベクトル）。なければグラウンド側（+z）。 */
  from?: Vec3;
}

const toView = (x: number, y: number, z: number) => new THREE.Vector3(-x, y, z);
const DIAMOND_CENTER = { x: 0, y: 0, z: BASES[2].z / 2 };

export class CameraRig {
  mode: CameraMode = 'A';
  /** 投球・打席（カメラ A）の視点。 */
  view: CameraView = 'batter';
  /** 画面の縦横比から決まる基本の画角。 */
  baseFov = 48;
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private initialized = false;

  readonly camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  setMode(m: CameraMode) {
    this.mode = m;
  }

  /**
   * 仮想カメラ A：投球と打席。view で3通りから選ぶ。
   * - batter：打者の後ろ斜め上。投手とストライクゾーンが入る。
   * - high：打者の後ろの高い所。グラウンドの奥、スコアボードまで入る。
   * - pitcher：テレビ中継のセンターカメラ。投手の後ろの遠くから望遠で、投手越しに打者を見る。
   */
  private shotA(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const side = f.batterSide === 'L' ? -0.35 : 0.35;
    if (this.view === 'pitcher') {
      // 中堅手より後ろから望遠で狙い、投手の肩越しに打者と捕手を見る。投手と打者が重ならないよう、打者と反対の側へずらす。
      if (f.close) return [toView(-side * 9, 7.2, 95), toView(-side * 0.2, 0.9, 0)];
      return [toView(-side * 9, 7.6, 95), toView(-side * 0.2, 1.1, 0)];
    }
    if (this.view === 'high') {
      if (f.close) return [toView(side, 3.6, -7.5), toView(side * 0.3, 2.75, 12)];
      return [toView(-side * 1.4, 15, -26), toView(0, 3.4, 40)];
    }
    if (f.close) {
      // 本塁から少し離れて画角を絞り、手前の打者と奥の投手の大きさの差を抑える。
      return [toView(-side, 2.75, -8.4), toView(-side * 0.5, 0.35, 8)];
    }
    // 観戦時は高めに置き、捕手の頭越しに本塁上が見えるようにする。打者側へ少しだけ寄せる。
    const x = f.batterSide === 'L' ? 0.5 : -0.5;
    return [toView(x, 8.6, -13), toView(0, 0.2, 12)];
  }

  /** カメラ A の画角。投手側は望遠、打者の後ろに寄るときは少し絞る。 */
  private fovA(f: CameraFocus): number {
    const fromPitcher = this.view === 'pitcher';
    let vertical = this.baseFov;
    if (fromPitcher) vertical = f.close ? 3.6 : 4.6;
    const behindBatter = this.view === 'batter' && f.close;
    if (behindBatter) vertical = 27;
    if (this.camera.aspect >= 1) return vertical;
    // Three.js の fov は縦方向。縦持ちで横の画角が狭まりすぎないよう補う。
    const minHorizontal = fromPitcher ? 3.6 : behindBatter ? 24 : 40;
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(minHorizontal / 2));
    const minVertical = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / this.camera.aspect));
    return Math.max(vertical, minVertical);
  }

  /** 仮想カメラ B：打球の方向へ寄り、ボールを追う。フライは高く引き、ゴロは低く。 */
  private shotB(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const b = f.ball;
    const dist = Math.hypot(b.x, b.z);
    const dir = dist > 1 ? { x: b.x / dist, z: b.z / dist } : { x: 0, z: 1 };
    const back = f.ballAirborne ? 16 + dist * 0.25 : 12 + dist * 0.2;
    const height = f.ballAirborne ? 7 + b.y * 0.6 + dist * 0.08 : 6 + dist * 0.12;
    const px = b.x - dir.x * back;
    const pz = Math.max(-12, b.z - dir.z * back);
    return [toView(px, height, pz), toView(b.x, Math.max(0.5, b.y * 0.8), b.z)];
  }

  /** 仮想カメラ C：本塁側の斜め上から俯瞰。ボールと操作選手とダイヤモンドが入るよう高さを変える。 */
  private shotC(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const pts = [f.ball, DIAMOND_CENTER, ...(f.player ? [f.player] : [])];
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
    const spread = Math.max(...pts.map((p) => Math.hypot(p.x - cx, p.z - cz)));
    const h = THREE.MathUtils.clamp(14 + spread * 0.55, 18, 46);
    return [toView(cx, h, cz - h * 0.95), toView(cx, 0, cz + 3)];
  }

  /** 仮想カメラ D：低い位置から、本塁打の出迎えの列（f.ball が列の真ん中）を正面に見る。from の向きに置く。 */
  private shotD(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const b = f.ball;
    const d = f.from ?? { x: 0, y: 0, z: 1 };
    return [toView(b.x + d.x * 9.5, 3.2, b.z + d.z * 9.5), toView(b.x - d.x * 0.5, 1.1, b.z - d.z * 0.5)];
  }

  /** 仮想カメラ E：一塁側の斜め上から、乱闘の輪（f.ball が真ん中）を見下ろす。 */
  private shotE(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const b = f.ball;
    return [toView(b.x + 9, 7.5, b.z - 9), toView(b.x, 0.8, b.z)];
  }

  /** 仮想カメラ R：リプレイ。打球の飛ぶ向きの横、高めの位置からグラウンドを見下ろして、テレビ中継の別アングルのように追う。 */
  private shotR(f: CameraFocus): [THREE.Vector3, THREE.Vector3] {
    const b = f.ball;
    const dist = Math.hypot(b.x, b.z);
    const dir = dist > 1 ? { x: b.x / dist, z: b.z / dist } : { x: 0, z: 1 };
    const side = 16 + dist * 0.12;
    return [toView(b.x + dir.z * side - dir.x * 8, 13 + dist * 0.08 + b.y * 0.4, b.z - dir.x * side - dir.z * 8), toView(b.x, Math.max(0.5, b.y * 0.7), b.z)];
  }

  update(dt: number, f: CameraFocus) {
    const shots = { A: this.shotA, B: this.shotB, C: this.shotC, D: this.shotD, E: this.shotE, R: this.shotR };
    const [p, l] = shots[this.mode].call(this, f);
    if (!this.initialized) {
      this.pos.copy(p);
      this.look.copy(l);
      this.initialized = true;
    }
    // 切替直後も急に飛ばず、数百ミリ秒かけて寄る。A に戻るときは少し速く。
    const rate = this.mode === 'A' ? 5 : 3.2;
    const k = 1 - Math.exp(-rate * dt);
    this.pos.lerp(p, k);
    this.look.lerp(l, Math.min(1, k * 1.6));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    const fov = this.mode === 'A' ? this.fovA(f) : this.baseFov;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (dt > 0 ? k : 1);
      this.camera.updateProjectionMatrix();
    }
  }

  /** すぐにその視点へ（試合開始時など）。 */
  snap(f: CameraFocus) {
    this.initialized = false;
    this.update(0, f);
  }
}
