// 等身に近い選手モデル。ユニフォームの切替と既存の姿勢アニメーションを共通の骨格で扱う。
// 動作は「状態の名前」と「その状態になってからの秒」から毎フレーム姿勢を計算する（キーフレームのアセットは使わない）。
import * as THREE from 'three';
import { SWING_DURATION } from '../core/batting.ts';
import { WINDUP_TIME, type ArmSlot, type Delivery } from '../core/pitching.ts';
import { JUMP_TIME, jumpRise } from '../core/play.ts';
import { textColor } from '../core/teams.ts';
import { mat, mesh } from './materials.ts';
import type { UniformLook } from './uniforms.ts';

export type PoseName =
  | 'idle'
  | 'run'
  | 'walk'
  | 'highfive'
  | 'hurt'
  | 'shove'
  | 'punch'
  | 'kick'
  | 'recoil'
  | 'point'
  | 'grab'
  | 'tackle'
  | 'down'
  | 'hold'
  | 'catch'
  | 'throw'
  | 'dive'
  | 'jump'
  | 'pitch'
  | 'bat'
  | 'swing'
  | 'bunt'
  | 'warmup'
  | 'crouch'
  | 'sit'
  | 'lean'
  | 'call'
  | 'strikeout'
  | 'safe';

export interface Pose {
  name: PoseName;
  /** その動作を始めてからの秒。 */
  t: number;
  /** 打席の左右（左打者は動きを左右反転）。 */
  bats?: 'R' | 'L';
  /** 投げる手（左投手は投球動作を左右反転）。 */
  throws?: 'R' | 'L';
  /** 投球フォーム（投手の投球動作だけ）。stretch は走者がいてセットから投げる。 */
  form?: PitchForm;
}

export interface PitchForm {
  delivery: Delivery;
  stretch: boolean;
}

/**
 * 腕の振りの角度ごとの見た目：腕を横へ寝かせる量（arm）、体を傾ける量（lean。+ はグラブ側）、
 * 前へかがむ量（bend）、沈み込む量（sink、m）。アンダースローは深くかがんで地面すれすれから投げる。
 */
const SLOT_LOOK: Record<ArmSlot, { arm: number; lean: number; bend: number; sink: number }> = {
  over: { arm: -0.35, lean: 0.28, bend: 0.05, sink: 0 },
  'three-quarter': { arm: 0, lean: 0.06, bend: 0, sink: 0 },
  side: { arm: 0.9, lean: -0.2, bend: 0.1, sink: -0.08 },
  submarine: { arm: 0.3, lean: -0.55, bend: 0.45, sink: -0.32 }
};

/** 二段モーション気味の投手：脚を早めに上げきり、少し止めてから踏み出す（リリースの時刻は同じ）。 */
function hesitation(t: number, w: number): number {
  if (t >= w) return t;
  if (t < w * 0.33) return t * (0.45 / 0.33);
  if (t < w * 0.55) return w * 0.45;
  return w * 0.45 + (t - w * 0.55) * (0.55 / 0.45);
}

const SKIN = '#c99169';
const SKIN_TONES = ['#f2c8a5', '#e5ae85', '#c99169', '#ad7856', '#80533f'];
const HAIR_TONES = ['#17191d', '#2b211e', '#483026', '#665045', '#8a8275'];
const GLOVE = '#684026';
const WOOD = '#bd894f';
const SHOE = '#20242a';

/** 同じ選手は登場するたび同じ顔になる。乱数や背番号には依存しない。 */
function characterSeed(id: string): number {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return hash >>> 0;
}

const fabrics = new Map<string, THREE.MeshStandardMaterial>();
function jerseyMaterial(look: UniformLook): THREE.MeshStandardMaterial {
  const key = `${look.uniform}|${look.trim}|${look.pattern}`;
  let material = fabrics.get(key);
  if (material) return material;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = look.uniform;
  g.fillRect(0, 0, 256, 256);
  if (look.pattern === 'pinstripe') {
    g.globalAlpha = 0.68;
    g.fillStyle = look.trim;
    for (let x = 8; x < 256; x += 26) g.fillRect(x, 0, 2, 256);
    g.globalAlpha = 1;
  } else if (look.pattern === 'side') {
    g.fillStyle = look.trim;
    g.fillRect(66, 0, 27, 256);
    g.fillRect(163, 0, 27, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.91, metalness: 0 });
  fabrics.set(key, material);
  return material;
}

/** 胸マーク（球団の頭文字）のテクスチャ。球団・色ごとに使い回す。 */
const marks = new Map<string, THREE.MeshBasicMaterial>();
function markMaterial(letter: string, color: string): THREE.MeshBasicMaterial {
  const key = `${letter}|${color}`;
  let m = marks.get(key);
  if (!m) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.font = `italic 900 ${letter.length > 1 ? 43 : 54}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.fillStyle = color;
    g.strokeText(letter, 64, 35);
    g.fillText(letter, 64, 35);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    marks.set(key, m);
  }
  return m;
}

const numbers = new Map<string, THREE.MeshBasicMaterial>();
function numberMaterial(number: number, color: string): THREE.MeshBasicMaterial {
  const key = `${number}|${color}`;
  let material = numbers.get(key);
  if (material) return material;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.font = '900 50px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(0,0,0,0.4)';
  g.fillStyle = color;
  g.strokeText(String(number), 32, 35);
  g.fillText(String(number), 32, 35);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  numbers.set(key, material);
  return material;
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 時刻 t でのキーの間を補間する（[時刻, 値] の列）。 */
function keys(t: number, k: [number, number][]): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) return lerp(k[i - 1][1], k[i][1], smooth((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])));
  }
  return k[k.length - 1][1];
}

/** 素振りの進み（スイングの 0〜1.8 と同じ尺度）：WARMUP_CYCLE 秒ごとに、構えてからゆっくり振り、構えへ戻る。 */
const WARMUP_CYCLE = 3;
function practiceSwing(t: number): number {
  const c = t % WARMUP_CYCLE;
  return keys(c, [
    [0, 0],
    [1.6, 0],
    [2.3, 1.8],
    [2.6, 1.8],
    [3, 0]
  ]);
}

export class PlayerFigure {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly head = new THREE.Group();
  /** 顔の細かい部品（耳・目・眉・鼻・口・ひげ・メガネ）。遠くでは見えないので、まとめて描かない（setFineDetail）。 */
  private readonly face = new THREE.Group();
  /** ズボン・ジャージーのライン、前立て、バックル。顔の部品と同じく遠くでは描かない。 */
  private readonly fine: THREE.Object3D[] = [];
  private fineShown = true;
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  /** 膝から下（座るときに曲げる）。 */
  private readonly shinL = new THREE.Group();
  private readonly shinR = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly batYaw = new THREE.Group();
  private readonly batTilt = new THREE.Group();
  private readonly glove: THREE.Mesh;
  private readonly backNumber: THREE.Mesh;
  private readonly skinParts: THREE.Mesh[] = [];
  private readonly hairParts: THREE.Mesh[] = [];
  private readonly sideburns: THREE.Mesh[] = [];
  private readonly eyebrows: THREE.Mesh[] = [];
  private readonly mustache: THREE.Mesh;
  private readonly goatee: THREE.Mesh;
  private readonly glasses: THREE.Group;
  private readonly helmetGuardL: THREE.Mesh;
  private readonly helmetGuardR: THREE.Mesh;
  /** 帽子（つば・マーク）、打者・走者のヘルメット、捕手・球審のマスク。 */
  private readonly capParts: THREE.Object3D[] = [];
  private readonly capBrim: THREE.Mesh;
  private readonly helmet: THREE.Group;
  private readonly helmetBrim: THREE.Mesh;
  private readonly mask: THREE.Group;
  /** かぶり物。cap は帽子、helmet は打者・走者、catcher は捕手（つばのないヘルメットとマスク）、umpire は球審（帽子とマスク）。 */
  gear: 'cap' | 'helmet' | 'catcher' | 'umpire' = 'cap';
  private readonly numberColor: string;
  private shownNumber = -1;
  private shownCharacter = '';
  /** 監督：チームカラーのジャンパーを着て、グラブを持たない。 */
  private readonly manager: boolean;

  private fineMesh(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const part = mesh(geo, material, x, y, z);
    this.fine.push(part);
    return part;
  }

  /** 顔の部品やユニフォームのラインを描くか。カメラから遠い選手は描かず、描画の回数を減らす。 */
  setFineDetail(on: boolean) {
    if (this.fineShown === on) return;
    this.fineShown = on;
    this.face.visible = on;
    for (const part of this.fine) part.visible = on;
  }

  /** mark は胸の文字（球団の頭文字）。manager なら監督の姿にする。 */
  constructor(look: UniformLook, mark = '', o: { manager?: boolean } = {}) {
    this.manager = !!o.manager;
    const uniform = jerseyMaterial(look);
    const pants = mat(look.pants);
    const team = mat(look.primary);
    const accent = mat(look.trim);
    const skin = mat(SKIN);
    const skinPart = (geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
      const part = mesh(geo, skin, x, y, z);
      this.skinParts.push(part);
      return part;
    };
    const hair = mat(HAIR_TONES[0]);
    const hairPart = (geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
      const part = mesh(geo, hair, x, y, z);
      this.hairParts.push(part);
      return part;
    };
    const shoe = mat(SHOE);
    this.numberColor = look.lettering;
    this.root.add(this.body);

    // 脚は胴より長く、膝から裾に向かって少し絞る。裾・スパイクにも色を分ける。
    // 膝（股関節から KNEE 下）から先は shin に入れ、座るときに曲げる。
    const KNEE = 0.45;
    for (const [leg, shin, x, direction] of [
      [this.legL, this.shinL, -0.13, -1],
      [this.legR, this.shinR, 0.13, 1]
    ] as const) {
      leg.position.set(x, 0.94, 0);
      leg.add(mesh(new THREE.CapsuleGeometry(0.105, 0.32, 5, 12), pants, 0, -0.25, 0));
      leg.add(this.fineMesh(new THREE.BoxGeometry(0.012, 0.25, 0.012), accent, direction * 0.097, -0.33, 0.015));
      shin.position.set(0, -KNEE, 0);
      shin.add(mesh(new THREE.CapsuleGeometry(0.086, 0.28, 5, 12), pants, 0, -0.64 + KNEE, 0));
      shin.add(this.fineMesh(new THREE.BoxGeometry(0.012, 0.32, 0.012), accent, direction * 0.097, -0.62 + KNEE, 0.015));
      shin.add(mesh(new THREE.CylinderGeometry(0.092, 0.085, 0.07, 12), accent, 0, -0.83 + KNEE, 0));
      shin.add(mesh(new THREE.BoxGeometry(0.17, 0.1, 0.29), shoe, 0, -0.9 + KNEE, 0.075));
      leg.add(shin);
      this.body.add(leg);
    }

    // ジャージーは肩から腰へ絞り、襟・前立て・ベルトを重ねる。
    this.upper.position.y = 0.94;
    this.body.add(this.upper);
    const torso = mesh(new THREE.CylinderGeometry(this.manager ? 0.285 : 0.255, this.manager ? 0.25 : 0.18, 0.57, 20), this.manager ? team : uniform, 0, 0.33, 0);
    torso.scale.z = 0.78;
    this.upper.add(torso);
    this.upper.add(mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.055, 16), mat('#272727'), 0, 0.035, 0));
    this.upper.add(this.fineMesh(new THREE.BoxGeometry(0.075, 0.045, 0.012), accent, 0, 0.035, 0.18));
    this.upper.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.08, 14), accent, 0, 0.625, 0));
    this.upper.add(this.fineMesh(new THREE.BoxGeometry(0.014, 0.48, 0.015), accent, 0, 0.32, 0.201));
    if (look.pattern === 'piping') {
      for (const x of [-0.105, 0.105]) this.upper.add(this.fineMesh(new THREE.BoxGeometry(0.011, 0.46, 0.013), accent, x, 0.33, 0.165));
    }
    if (look.pattern === 'shoulder') {
      for (const x of [-0.2, 0.2]) {
        const panel = mesh(new THREE.SphereGeometry(0.17, 12, 8), accent, x, 0.53, 0);
        panel.scale.set(0.8, 0.37, 0.86);
        this.upper.add(panel);
      }
    }
    if (mark) {
      const chest = mesh(new THREE.PlaneGeometry(0.33, 0.17), markMaterial(mark, look.lettering || textColor(look)), 0, 0.4, 0.185);
      // 球場は x を反転して表示するので、文字が裏返らないよう戻す。
      chest.scale.x = -1;
      this.upper.add(chest);
    }
    this.backNumber = mesh(new THREE.PlaneGeometry(0.25, 0.25), numberMaterial(0, this.numberColor), 0, 0.37, -0.19);
    this.backNumber.rotation.y = Math.PI;
    // 表示用の root は左右反転しているので、背番号も胸の文字と同じく反転し直す。
    this.backNumber.scale.x = -1;
    this.backNumber.visible = false;
    this.upper.add(this.backNumber);

    this.head.position.y = 0.78;
    this.upper.add(this.head);
    const face = skinPart(new THREE.SphereGeometry(0.145, 20, 16));
    face.scale.set(0.91, 1.04, 0.87);
    this.head.add(face);
    const hairBack = hairPart(new THREE.SphereGeometry(0.15, 16, 12), 0, -0.005, -0.052);
    hairBack.scale.set(0.93, 0.91, 0.7);
    this.head.add(hairBack);
    this.head.add(this.face);
    for (const x of [-0.135, 0.135]) {
      const ear = skinPart(new THREE.SphereGeometry(0.028, 8, 6), x, -0.01, 0);
      ear.scale.set(0.6, 1, 0.6);
      this.face.add(ear);
      const sideburn = hairPart(new THREE.CapsuleGeometry(0.012, 0.035, 3, 6), x * 0.91, -0.035, 0.045);
      this.sideburns.push(sideburn);
      this.face.add(sideburn);
    }
    const nose = skinPart(new THREE.SphereGeometry(0.025, 10, 8), 0, -0.018, 0.128);
    nose.scale.set(0.72, 0.8, 1.25);
    this.face.add(nose);
    for (const x of [-0.048, 0.048]) {
      const eye = mesh(new THREE.SphereGeometry(0.01, 8, 6), mat('#252126'), x, 0.015, 0.118);
      eye.scale.y = 0.56;
      this.face.add(eye);
      const eyebrow = hairPart(new THREE.BoxGeometry(0.036, 0.007, 0.008), x, 0.047, 0.122);
      this.eyebrows.push(eyebrow);
      this.face.add(eyebrow);
    }
    const mouth = mesh(new THREE.TorusGeometry(0.031, 0.004, 4, 12, Math.PI), mat('#673a34'), 0, -0.072, 0.127);
    mouth.rotation.z = Math.PI;
    this.face.add(mouth);
    this.mustache = hairPart(new THREE.CapsuleGeometry(0.01, 0.05, 3, 8), 0, -0.051, 0.127);
    this.mustache.rotation.z = Math.PI / 2;
    this.face.add(this.mustache);
    this.goatee = hairPart(new THREE.SphereGeometry(0.023, 8, 6), 0, -0.112, 0.091);
    this.goatee.scale.set(0.9, 0.44, 0.45);
    this.face.add(this.goatee);
    this.glasses = new THREE.Group();
    const frame = mat('#333b46');
    for (const x of [-0.05, 0.05]) this.glasses.add(mesh(new THREE.TorusGeometry(0.038, 0.005, 4, 12), frame, x, 0.015, 0.128));
    this.glasses.add(mesh(new THREE.BoxGeometry(0.027, 0.006, 0.007), frame, 0, 0.016, 0.131));
    this.face.add(this.glasses);
    const cap = mesh(new THREE.SphereGeometry(0.155, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(look.cap), 0, 0.025, 0);
    this.head.add(cap);
    this.capBrim = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.018, 18, 1, false, -Math.PI / 2, Math.PI), mat(look.cap), 0, 0.045, 0.12);
    this.capBrim.scale.z = 0.65;
    this.head.add(this.capBrim);
    const capPatch = mesh(new THREE.BoxGeometry(0.07, 0.069, 0.009), accent, 0, 0.105, 0.127);
    this.head.add(capPatch);
    this.capParts.push(cap, capPatch);
    if (mark) {
      const capMark = mesh(new THREE.PlaneGeometry(0.064, 0.042), markMaterial(mark.slice(0, 1), look.lettering), 0, 0.105, 0.133);
      this.head.add(capMark);
      this.capParts.push(capMark);
    }
    // ヘルメット：帽子より大きく、耳の上まで覆う。つばは短い。
    this.helmet = new THREE.Group();
    const shell = new THREE.MeshPhongMaterial({ color: look.cap, shininess: 80, specular: 0x555555 });
    this.helmet.add(mesh(new THREE.SphereGeometry(0.168, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), shell, 0, 0.012, -0.004));
    this.helmetBrim = mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.016, 18, 1, false, -Math.PI / 2, Math.PI), shell, 0, 0.03, 0.125);
    this.helmetBrim.scale.z = 0.42;
    this.helmet.add(this.helmetBrim);
    if (mark) this.helmet.add(mesh(new THREE.PlaneGeometry(0.06, 0.04), markMaterial(mark.slice(0, 1), look.lettering), 0, 0.095, 0.15));
    this.head.add(this.helmet);
    // マスク：顔の前の黒い枠と格子、あごの下まで。
    this.mask = new THREE.Group();
    const cage = mat('#7a808a');
    const pad = mat('#8a735c');
    this.mask.add(mesh(new THREE.BoxGeometry(0.2, 0.2, 0.02), pad, 0, -0.03, 0.128));
    for (const y of [0.055, 0.0, -0.05, -0.1]) this.mask.add(mesh(new THREE.BoxGeometry(0.21, 0.012, 0.012), cage, 0, y, 0.165));
    for (const x of [-0.035, 0.035]) this.mask.add(mesh(new THREE.BoxGeometry(0.012, 0.19, 0.012), cage, x, -0.025, 0.168));
    for (const x of [-0.105, 0.105]) this.mask.add(mesh(new THREE.BoxGeometry(0.014, 0.2, 0.05), cage, x, -0.025, 0.145));
    const throat = mesh(new THREE.BoxGeometry(0.07, 0.06, 0.012), cage, 0, -0.15, 0.14);
    throat.rotation.x = 0.5;
    this.mask.add(throat);
    this.head.add(this.mask);
    this.helmetGuardL = mesh(new THREE.SphereGeometry(0.073, 10, 8), mat(look.cap), -0.125, -0.038, 0.028);
    this.helmetGuardR = mesh(new THREE.SphereGeometry(0.073, 10, 8), mat(look.cap), 0.125, -0.038, 0.028);
    this.helmetGuardL.scale.set(0.45, 0.8, 0.72);
    this.helmetGuardR.scale.set(0.45, 0.8, 0.72);
    this.head.add(this.helmetGuardL, this.helmetGuardR);

    for (const [arm, x] of [
      [this.armL, -0.275],
      [this.armR, 0.275]
    ] as const) {
      arm.position.set(x, 0.54, 0);
      arm.add(mesh(new THREE.CapsuleGeometry(0.082, 0.15, 5, 10), this.manager ? team : uniform, 0, -0.12, 0));
      arm.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.028, 12), accent, 0, -0.25, 0));
      arm.add(this.manager ? mesh(new THREE.CapsuleGeometry(0.055, 0.18, 5, 10), team, 0, -0.38, 0) : skinPart(new THREE.CapsuleGeometry(0.055, 0.18, 5, 10), 0, -0.38, 0));
      arm.add(skinPart(new THREE.SphereGeometry(0.055, 10, 8), 0, -0.53, 0));
      this.upper.add(arm);
    }
    this.glove = mesh(new THREE.SphereGeometry(0.115, 12, 10), mat(GLOVE), 0, -0.53, 0.035);
    this.glove.scale.set(1.2, 0.95, 0.7);
    this.armL.add(this.glove);

    // バット：胸の前を軸に回す（batYaw が水平の振り、batTilt が立て具合）。
    this.batYaw.position.set(0, 0.45, 0.09);
    this.upper.add(this.batYaw);
    this.batYaw.add(this.batTilt);
    const bat = mesh(new THREE.CylinderGeometry(0.027, 0.045, 0.92, 12), mat(WOOD), 0, 0, 0.5);
    bat.rotation.x = Math.PI / 2;
    this.batTilt.add(bat);
    this.batYaw.visible = false;
    this.setCharacter({ id: this.manager ? 'manager' : 'player', number: undefined });
  }

  /** 選手の顔色、髪、ひげ、体格を id から固定する。交代しても表示用の人形を再利用できる。 */
  setCharacter(player: { id: string; number?: number } | undefined) {
    this.setNumber(player?.number);
    if (!player || player.id === this.shownCharacter) return;
    this.shownCharacter = player.id;
    const seed = characterSeed(player.id);
    const skin = mat(SKIN_TONES[seed % SKIN_TONES.length]);
    const hair = mat(HAIR_TONES[(seed >>> 4) % HAIR_TONES.length]);
    for (const part of this.skinParts) part.material = skin;
    for (const part of this.hairParts) part.material = hair;
    this.mustache.visible = !this.manager && seed % 7 === 0;
    this.goatee.visible = !this.manager && seed % 11 === 0;
    for (const sideburn of this.sideburns) sideburn.visible = seed % 3 !== 0;
    this.glasses.visible = this.manager || seed % 17 === 0;
    this.eyebrows[0].rotation.z = ((seed >>> 22) % 4 - 1.5) * 0.09;
    this.eyebrows[1].rotation.z = -this.eyebrows[0].rotation.z;
    this.body.scale.y = 0.95 + ((seed >>> 18) % 6) * 0.022;
    this.upper.scale.set(0.9 + ((seed >>> 9) % 6) * 0.035, 1, 0.9 + ((seed >>> 9) % 6) * 0.025);
    this.head.scale.setScalar(0.94 + ((seed >>> 15) % 6) * 0.025);
  }

  setNumber(number: number | undefined) {
    this.backNumber.visible = number !== undefined && !this.manager;
    if (number === undefined || number === this.shownNumber) return;
    this.backNumber.material = numberMaterial(number, this.numberColor);
    this.shownNumber = number;
  }

  private reset() {
    this.body.position.set(0, 0, 0);
    this.upper.position.y = 0.94;
    this.batYaw.position.y = 0.45;
    this.body.rotation.set(0, 0, 0);
    this.upper.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const g of [this.legL, this.legR, this.shinL, this.shinR, this.armL, this.armR]) g.rotation.set(0, 0, 0);
    this.armL.rotation.z = -0.12;
    this.armR.rotation.z = 0.12;
    this.batYaw.visible = false;
    this.helmetGuardL.visible = false;
    this.helmetGuardR.visible = false;
    this.glove.visible = !this.manager;
    this.armL.add(this.glove);
    this.batYaw.rotation.set(0, 0, 0);
    this.batTilt.rotation.set(0, 0, 0);
  }

  pose(p: Pose) {
    this.reset();
    const t = p.t;
    // 打席・素振りではヘルメットをかぶる。捕手は後ろ向きのヘルメット（つばなし）とマスク、球審は帽子とマスク。
    const batting = p.name === 'bat' || p.name === 'swing' || p.name === 'bunt' || p.name === 'warmup';
    const helmet = this.gear === 'helmet' || this.gear === 'catcher' || batting;
    const masked = this.gear === 'catcher' || this.gear === 'umpire';
    for (const part of this.capParts) part.visible = !helmet;
    this.capBrim.visible = !helmet && !masked;
    this.helmet.visible = helmet;
    this.helmetBrim.visible = this.gear !== 'catcher';
    this.mask.visible = masked;
    const side = p.bats === 'L' ? -1 : 1;
    switch (p.name) {
      case 'idle': {
        const b = Math.sin(t * 2.2) * 0.015;
        this.upper.position.y = 0.94 + b;
        this.armL.rotation.x = -0.15;
        this.armR.rotation.x = -0.05;
        break;
      }
      case 'run': {
        const w = Math.sin(t * 11);
        this.legL.rotation.x = w * 0.9;
        this.legR.rotation.x = -w * 0.9;
        this.armL.rotation.x = -w * 0.8;
        this.armR.rotation.x = w * 0.8;
        this.body.rotation.x = 0.22;
        this.body.position.y = Math.abs(Math.cos(t * 11)) * 0.06;
        break;
      }
      case 'walk': {
        const w = Math.sin(t * 6.5);
        this.legL.rotation.x = w * 0.45;
        this.legR.rotation.x = -w * 0.45;
        this.armL.rotation.x = -w * 0.35;
        this.armR.rotation.x = w * 0.35;
        this.body.position.y = Math.abs(Math.cos(t * 6.5)) * 0.025;
        break;
      }
      case 'highfive': {
        // 右手を高く上げ、相手の手に合わせて振り下ろす（打者と出迎えの仲間）。
        this.armR.rotation.x = keys(t, [
          [0, -0.3],
          [0.25, -2.9],
          [0.38, -2.5],
          [0.7, -0.4]
        ]);
        this.armR.rotation.z = keys(t, [
          [0, 0],
          [0.25, 0.25],
          [0.7, 0]
        ]);
        this.armL.rotation.x = -0.2;
        this.body.rotation.x = keys(t, [
          [0, 0],
          [0.35, -0.08],
          [0.7, 0]
        ]);
        this.body.position.y = keys(t, [
          [0, 0],
          [0.3, 0.08],
          [0.45, 0],
          [0.7, 0]
        ]);
        break;
      }
      case 'hurt': {
        // 死球：当たった腕を押さえて前かがみになり、少しよろける。
        const k = smooth(t / 0.25);
        this.body.rotation.x = 0.55 * k;
        this.body.rotation.z = Math.sin(t * 6) * 0.06 * k;
        this.body.position.y = -0.08 * k;
        this.legL.rotation.x = -0.35 * k;
        this.legR.rotation.x = 0.2 * k;
        this.armL.rotation.x = -0.4 * k;
        this.armR.rotation.x = -1.3 * k;
        this.armR.rotation.z = -0.7 * k;
        this.glove.visible = false;
        break;
      }
      case 'shove': {
        // 乱闘：両腕を前に突き出して押し合う。足を踏ん張り、前後に揺れる。
        const w = Math.sin(t * 5);
        this.body.rotation.x = 0.3 + w * 0.08;
        this.legL.rotation.x = -0.45;
        this.legR.rotation.x = 0.35;
        this.armL.rotation.x = -1.45 + w * 0.25;
        this.armR.rotation.x = -1.45 - w * 0.25;
        this.armL.rotation.z = 0.15;
        this.armR.rotation.z = -0.15;
        this.head.rotation.y = Math.sin(t * 2.3) * 0.25;
        this.glove.visible = false;
        break;
      }
      case 'punch': {
        // 肩を引いてから右拳をまっすぐ突き出し（0.28 秒で相手に届く）、すぐ構えに戻す。
        this.glove.visible = false;
        this.legL.rotation.x = keys(t, [[0, -0.3], [0.28, -0.5], [0.9, -0.3]]);
        this.legR.rotation.x = 0.3;
        this.armL.rotation.x = -1.6;
        this.armL.rotation.z = 0.35;
        this.armR.rotation.x = keys(t, [[0, -1.3], [0.14, -0.8], [0.28, -1.62], [0.42, -1.58], [0.9, -1.3]]);
        this.armR.rotation.z = keys(t, [[0, -0.35], [0.14, -0.1], [0.28, 0.12], [0.9, -0.35]]);
        this.upper.rotation.y = keys(t, [[0, -0.25], [0.14, -0.55], [0.28, 0.5], [0.5, 0.3], [0.9, -0.25]]);
        this.body.rotation.x = keys(t, [[0, 0.12], [0.28, 0.35], [0.9, 0.12]]);
        this.head.rotation.x = 0.15;
        break;
      }
      case 'kick': {
        // 左足で踏ん張り、右足を前に蹴り出して着地する。
        this.glove.visible = false;
        this.armL.rotation.x = -1.05;
        this.armR.rotation.x = -1.15;
        this.armL.rotation.z = -0.38;
        this.armR.rotation.z = 0.4;
        this.legL.rotation.x = 0.12;
        this.legR.rotation.x = keys(t, [[0, 0], [0.25, 0.4], [0.52, -1.45], [0.7, -1.3], [1.05, 0.1], [1.3, 0]]);
        this.body.rotation.x = keys(t, [[0, -0.06], [0.52, -0.35], [0.85, -0.18], [1.3, 0]]);
        this.body.position.y = keys(t, [[0, 0], [0.52, 0.12], [0.9, 0.04], [1.3, 0]]);
        break;
      }
      case 'recoil': {
        // 殴られた瞬間に頭がはね、のけぞってよろけ、腕で顔を守りながら構え直す。t が 0 の間は顔の前で構えている。
        this.glove.visible = false;
        this.armL.rotation.x = keys(t, [[0, -1.75], [0.1, -0.7], [0.55, -1.5], [0.9, -1.75]]);
        this.armR.rotation.x = keys(t, [[0, -1.6], [0.1, -0.4], [0.55, -1.4], [0.9, -1.6]]);
        this.armL.rotation.z = keys(t, [[0, 0.3], [0.1, -0.7], [0.6, 0.3]]);
        this.armR.rotation.z = keys(t, [[0, -0.3], [0.1, 0.8], [0.6, -0.3]]);
        this.body.rotation.x = keys(t, [[0, 0.1], [0.1, -0.5], [0.45, -0.3], [0.75, 0.15], [1.0, 0.1]]);
        this.body.rotation.z = keys(t, [[0, 0], [0.12, 0.18], [0.6, -0.05], [1.0, 0]]);
        this.head.rotation.x = keys(t, [[0, 0.1], [0.08, -0.6], [0.5, -0.15], [1.0, 0.1]]);
        this.head.rotation.y = keys(t, [[0, 0], [0.08, 0.5], [0.6, 0]]);
        this.legL.rotation.x = keys(t, [[0, -0.25], [0.15, 0.1], [0.5, -0.3]]);
        this.legR.rotation.x = keys(t, [[0, 0.3], [0.15, 0.6], [0.5, 0.3]]);
        break;
      }
      case 'grab': {
        // つかみ合い：相手の肩とユニフォームをつかんで頭を寄せ、足をばたつかせて振り回し合う。
        this.glove.visible = false;
        const w = Math.sin(t * 7);
        this.body.rotation.x = 0.45 + w * 0.06;
        this.body.rotation.z = Math.sin(t * 3.2) * 0.12;
        this.armL.rotation.x = -1.35 + w * 0.2;
        this.armR.rotation.x = -1.2 - w * 0.2;
        this.armL.rotation.z = 0.6;
        this.armR.rotation.z = -0.6;
        this.upper.rotation.y = Math.sin(t * 3.2) * 0.3;
        this.head.rotation.x = 0.35;
        this.legL.rotation.x = -0.35 + w * 0.35;
        this.legR.rotation.x = 0.35 - w * 0.35;
        break;
      }
      case 'tackle': {
        // 低く構えて飛びかかり、押し倒した相手に馬乗りになって上から殴る。やがて引きはがされて立ち上がる。
        this.glove.visible = false;
        const kneel = keys(t, [[0, 0], [0.6, 0], [0.85, 1], [2.2, 1], [2.75, 0]]);
        const lunge = keys(t, [[0, 0], [0.3, 0.35], [0.55, 1], [0.85, 0.3], [1.0, 0]]);
        const pound = kneel * Math.sin((t - 0.85) * 10);
        this.body.rotation.x = lunge * 1.15 + kneel * 0.55;
        this.body.position.y = -kneel * 0.5 - lunge * 0.15;
        this.legL.rotation.x = -kneel * 1.45 + lunge * 0.5;
        this.legR.rotation.x = -kneel * 1.45 - lunge * 0.3;
        this.legL.rotation.z = -kneel * 0.4;
        this.legR.rotation.z = kneel * 0.4;
        this.armL.rotation.x = -lunge * 1.9 - kneel * (1.6 + Math.max(0, -pound) * 0.9);
        this.armR.rotation.x = -lunge * 1.9 - kneel * (1.6 + Math.max(0, pound) * 0.9);
        this.armL.rotation.z = lunge * 0.4;
        this.armR.rotation.z = -lunge * 0.4;
        this.head.rotation.x = kneel * 0.3;
        break;
      }
      case 'down': {
        // 押し倒される：あおむけに倒れ、腕で顔を守って足をばたつかせ、しばらくして起き上がる。
        this.glove.visible = false;
        const lie = keys(t, [[0, 0], [0.4, 0], [0.85, 1], [2.2, 1], [3.0, 0]]);
        const flail = lie * Math.sin(t * 9);
        this.body.rotation.x = -1.5 * lie + keys(t, [[0, 0], [0.4, -0.25], [0.6, 0]]);
        this.body.position.y = 0.13 * lie;
        this.body.rotation.z = flail * 0.06;
        this.armL.rotation.x = keys(t, [[0, -1.7], [0.45, -2.6], [0.85, -1.5]]) * (1 - lie) + lie * (-1.5 + flail * 0.4);
        this.armR.rotation.x = keys(t, [[0, -1.6], [0.45, -2.4], [0.85, -1.4]]) * (1 - lie) + lie * (-1.4 - flail * 0.4);
        this.armL.rotation.z = 0.4 * lie;
        this.armR.rotation.z = -0.4 * lie;
        this.legL.rotation.x = -0.7 * lie + flail * 0.4;
        this.legR.rotation.x = -0.25 * lie - flail * 0.4;
        this.head.rotation.x = 0.45 * lie;
        break;
      }
      case 'hold': {
        // 羽交い締め：味方の胸に後ろから腕を回し、体を反らして引きはがす。
        this.glove.visible = false;
        const tug = Math.sin(t * 4.5);
        this.body.rotation.x = -0.3 + tug * 0.08;
        this.armL.rotation.x = -1.35;
        this.armR.rotation.x = -1.35;
        this.armL.rotation.z = 0.55;
        this.armR.rotation.z = -0.55;
        this.legL.rotation.x = -0.55 + tug * 0.1;
        this.legR.rotation.x = 0.35;
        this.head.rotation.y = Math.sin(t * 1.7) * 0.4;
        break;
      }
      case 'point': {
        // 抗議：片手で相手を指さし、もう片手を振り回す。
        this.armR.rotation.x = -1.55 + Math.sin(t * 7) * 0.15;
        this.armL.rotation.x = keys(t % 1.6, [
          [0, -0.3],
          [0.4, -2.2],
          [0.8, -0.6],
          [1.2, -1.9],
          [1.6, -0.3]
        ]);
        this.body.rotation.x = 0.12 + Math.sin(t * 3) * 0.05;
        this.head.rotation.x = Math.sin(t * 9) * 0.06;
        break;
      }
      case 'catch': {
        const k = keys(t, [
          [0, 0],
          [0.12, 1],
          [0.45, 0.6]
        ]);
        this.armL.rotation.x = -1.7 * k;
        this.armL.rotation.z = -0.1;
        this.armR.rotation.x = -0.9 * k;
        this.body.rotation.x = 0.25 * k;
        break;
      }
      case 'throw': {
        this.armR.rotation.x = keys(t, [
          [0, 2.3],
          [0.12, 2.6],
          [0.28, -1.4],
          [0.45, -0.8]
        ]);
        this.armL.rotation.x = keys(t, [
          [0, -1.2],
          [0.28, 0.3]
        ]);
        this.upper.rotation.y = keys(t, [
          [0, 0.5],
          [0.28, -0.5]
        ]);
        this.legL.rotation.x = -0.5;
        this.body.rotation.x = keys(t, [
          [0, -0.1],
          [0.3, 0.3]
        ]);
        break;
      }
      case 'dive': {
        const k = smooth(t / 0.2);
        this.body.rotation.x = 1.35 * k;
        this.body.position.y = -0.25 * k;
        this.armL.rotation.x = -2.9 * k;
        this.armR.rotation.x = -2.6 * k;
        this.legL.rotation.x = 0.3 * k;
        this.legR.rotation.x = 0.5 * k;
        break;
      }
      case 'jump': {
        // 頭の上を越える打球へ跳ぶ：沈んでから両脚で跳び上がり、グラブの手をまっすぐ上へ伸ばして着地する。
        const u = Math.min(1, Math.max(0, t / JUMP_TIME));
        const crouch = keys(t, [[0, 0], [0.06, 1], [0.12, 0]]) * 0.18;
        this.body.position.y = jumpRise(70) * Math.sin(Math.PI * u) - crouch;
        const reach = keys(t, [[0, 0], [0.12, 1], [JUMP_TIME - 0.1, 1], [JUMP_TIME + 0.15, 0]]);
        this.armL.rotation.x = -3.0 * reach;
        this.armL.rotation.z = -0.15 * reach;
        this.armR.rotation.x = -1.2 * reach;
        this.legL.rotation.x = -0.45 * Math.sin(Math.PI * u);
        this.legR.rotation.x = 0.25 * Math.sin(Math.PI * u);
        this.head.rotation.x = -0.4 * reach;
        break;
      }
      case 'pitch': {
        // セット（胸の前で両手を合わせる）→ 脚を高く上げて体を閉じる → 踏み出して沈み込み、腕を後ろへ引いてトップを作る
        // → 体を開きながら前へ倒れ込んでリリース → 腕を振り抜き、軸足が後ろから跳ね上がる → 守備の構えへ戻る。
        // 左投手は左右を反転する（投げる腕・上げる脚・グラブの手が入れ替わる）。
        const w = WINDUP_TIME;
        const hand = p.throws === 'L' ? -1 : 1;
        const [arm, gloveArm] = hand === 1 ? [this.armR, this.armL] : [this.armL, this.armR];
        const [lead, back] = hand === 1 ? [this.legL, this.legR] : [this.legR, this.legL];
        gloveArm.add(this.glove);
        // フォーム：走者がいればセット（脚を小さく上げ、振りかぶらない）。二段モーション気味の投手は脚を上げたところで一瞬止まる。
        const form = p.form;
        const d = form?.delivery;
        const set = !!form?.stretch;
        const kick = !d ? 1 : set ? 0.55 : d.kick;
        const tt = d?.hesitate && !set ? hesitation(t, w) : t;
        lead.rotation.x = keys(tt, [
          [0, 0],
          [w * 0.12, -0.15],
          [w * 0.45, -1.7],
          [w * 0.62, -1.3],
          [w * 0.85, -0.75],
          [w + 0.1, -0.55],
          [w + 0.6, -0.15],
          [w + 1.0, 0]
        ]);
        lead.rotation.z = -hand * keys(tt, [
          [0, 0],
          [w * 0.45, 0.25],
          [w * 0.85, 0],
          [w + 0.6, 0.12]
        ]);
        back.rotation.x = keys(tt, [
          [0, 0],
          [w * 0.45, 0.05],
          [w * 0.85, 0.45],
          [w, 0.7],
          [w + 0.25, 1.25],
          [w + 0.5, 0.1],
          [w + 1.0, 0]
        ]);
        // 投げる腕：手を合わせた位置 → 下から後ろへ回す → 頭の後ろ（トップ）→ 前へ振り下ろす → 体の前で止める。
        arm.rotation.x = keys(tt, [
          [0, -0.85],
          [w * 0.45, -1.05],
          [w * 0.6, 0.6],
          [w * 0.85, 2.75],
          [w, -1.45],
          [w + 0.15, -0.6],
          [w + 0.5, -0.3],
          [w + 1.0, 0]
        ]);
        arm.rotation.z =
          hand *
          keys(tt, [
            [0, -0.35],
            [w * 0.45, -0.3],
            [w * 0.6, 0.5],
            [w * 0.85, 0.65],
            [w, 0.35],
            [w + 0.2, -0.35],
            [w + 0.8, 0.12]
          ]);
        // グラブの腕：本塁へ向けて伸ばし、リリースで胸に引きつける。
        gloveArm.rotation.x = keys(tt, [
          [0, -0.85],
          [w * 0.45, -1.05],
          [w * 0.62, -1.2],
          [w * 0.85, -1.55],
          [w + 0.05, -0.4],
          [w + 0.25, -0.9],
          [w + 1.0, -0.15]
        ]);
        gloveArm.rotation.z = -hand * keys(tt, [
          [0, -0.35],
          [w * 0.45, -0.3],
          [w * 0.85, 0.1],
          [w + 0.05, 0.4],
          [w + 1.0, 0.12]
        ]);
        // 体：脚を上げるあいだは横向き（グラブ側を本塁へ）、リリースで正面を越えるまで開く。
        this.body.rotation.y =
          hand *
          keys(tt, [
            [0, 0.15],
            [w * 0.45, 1.15],
            [w * 0.85, 0.8],
            [w, -0.2],
            [w + 0.3, -0.35],
            [w + 1.0, 0]
          ]);
        this.upper.rotation.y =
          hand *
          keys(tt, [
            [0, 0],
            [w * 0.6, 0.35],
            [w * 0.85, 0.3],
            [w + 0.05, -0.45],
            [w + 1.0, 0]
          ]);
        this.body.rotation.x = keys(tt, [
          [0, 0],
          [w * 0.45, -0.12],
          [w * 0.85, 0.05],
          [w + 0.05, 0.5],
          [w + 0.3, 0.6],
          [w + 1.0, 0.1]
        ]);
        // 踏み出しで前へ出て、沈み込む。
        this.body.position.z = keys(tt, [
          [0, 0],
          [w * 0.45, -0.05],
          [w * 0.85, 0.45],
          [w + 0.3, 0.6],
          [w + 1.0, 0.35]
        ]);
        this.body.position.y = keys(tt, [
          [0, 0],
          [w * 0.45, 0.04],
          [w * 0.85, -0.12],
          [w + 0.2, -0.16],
          [w + 1.0, -0.04]
        ]);
        if (d) {
          // 脚の上げ方（踏み出してからは標準に戻す）。
          lead.rotation.x *= tt < w * 0.85 ? kick : 1 + (kick - 1) * Math.max(0, 1 - (tt - w * 0.85) / 0.15);
          // 振りかぶる投手は、はじめに両手を頭の上へ上げる。
          if (d.overhead && !set) {
            const up = keys(tt, [
              [0, 0],
              [w * 0.14, -1.9],
              [w * 0.3, -1.7],
              [w * 0.45, 0]
            ]);
            arm.rotation.x += up;
            gloveArm.rotation.x += up;
          }
          // 腕の振りの角度：トップからリリースのあいだ、腕を横へ寝かせ、体を傾ける。
          const look = SLOT_LOOK[d.slot];
          const k = keys(tt, [
            [w * 0.5, 0],
            [w * 0.8, 1],
            [w + 0.12, 1],
            [w + 0.45, 0]
          ]);
          arm.rotation.z += hand * look.arm * k;
          this.body.rotation.z += hand * look.lean * k;
          this.body.rotation.x += look.bend * k;
          this.body.position.y += look.sink * k;
        }
        // 頭は本塁を見続ける。
        this.head.rotation.y = -this.body.rotation.y - this.upper.rotation.y;
        break;
      }
      case 'call': {
        // 審判のストライク・アウト：右の拳を握って上へ突き上げ、少し止める。
        this.armR.rotation.x = keys(t, [
          [0, -0.2],
          [0.16, -2.7],
          [0.3, -2.3],
          [0.9, -2.3],
          [1.2, -0.2]
        ]);
        this.armR.rotation.z = keys(t, [
          [0, 0],
          [0.16, 0.5],
          [1.2, 0]
        ]);
        this.body.rotation.x = keys(t, [
          [0, 0.1],
          [0.2, -0.05],
          [1.2, 0]
        ]);
        this.glove.visible = false;
        break;
      }
      case 'strikeout': {
        // 見逃し三振などの大きなコール：一塁側へ踏み出し、体をひねって右腕を横へ突き出す。
        this.legR.rotation.x = keys(t, [
          [0, 0],
          [0.2, -0.5],
          [1.2, 0]
        ]);
        this.upper.rotation.y = keys(t, [
          [0, 0],
          [0.25, -0.9],
          [1.0, -0.7],
          [1.4, 0]
        ]);
        this.armR.rotation.x = keys(t, [
          [0, -0.2],
          [0.15, -1.2],
          [0.3, -1.6],
          [1.1, -1.5],
          [1.4, -0.2]
        ]);
        this.armR.rotation.z = keys(t, [
          [0, 0],
          [0.3, 1.2],
          [1.1, 1.1],
          [1.4, 0]
        ]);
        this.armL.rotation.x = -0.6;
        this.body.position.y = keys(t, [
          [0, 0],
          [0.25, -0.12],
          [1.2, 0]
        ]);
        this.glove.visible = false;
        break;
      }
      case 'safe': {
        // セーフ：胸の前で交差させた両腕を、真横へ大きく広げる。
        const k = keys(t, [
          [0, 0],
          [0.12, 0],
          [0.3, 1],
          [0.9, 1],
          [1.2, 0.2]
        ]);
        this.armL.rotation.x = -1.5 * (1 - k * 0.1);
        this.armR.rotation.x = -1.5 * (1 - k * 0.1);
        this.armL.rotation.y = 0;
        this.armL.rotation.z = 0.9 - k * 2.4;
        this.armR.rotation.z = -0.9 + k * 2.4;
        this.body.rotation.x = 0.25;
        this.body.position.y = -0.08;
        this.glove.visible = false;
        break;
      }
      case 'bat':
      case 'swing':
      case 'warmup':
      case 'bunt': {
        this.batYaw.visible = true;
        this.helmetGuardL.visible = p.bats !== 'L';
        this.helmetGuardR.visible = p.bats === 'L';
        this.glove.visible = false;
        this.legL.rotation.z = -0.15;
        this.legR.rotation.z = 0.15;
        this.armL.rotation.x = -1.1;
        this.armR.rotation.x = -1.1;
        this.armL.rotation.z = 0.4;
        this.armR.rotation.z = -0.4;
        if (p.name === 'bunt') {
          this.batYaw.rotation.y = side * 0.15;
          this.batYaw.position.y = 0.3;
          this.armL.rotation.x = -1.4;
          this.armR.rotation.x = -1.4;
          this.body.rotation.x = 0.2;
          break;
        }
        this.batYaw.position.y = 0.4;
        // 構え：バットを肩の後ろで立てる。スイング：後ろから前へ水平に振り抜く。素振り：構えてはゆっくり振る、をくり返す。
        const s = p.name === 'swing' ? t / SWING_DURATION : p.name === 'warmup' ? practiceSwing(t) : 0;
        const yaw = keys(s, [
          [0, 1.75],
          [1, 0],
          [1.8, -2.3]
        ]);
        const tilt = keys(s, [
          [0, -1.25],
          [0.7, -0.1],
          [1, 0],
          [1.8, -0.6]
        ]);
        this.batYaw.rotation.y = side * yaw;
        this.batTilt.rotation.x = tilt;
        this.upper.rotation.y = side * yaw * 0.45;
        // 体のひねりを打ち消し、顔はベースより少し捕手側へ向ける（捕手の後ろの視点から斜めに顔が見える）。振り終わると前を向く。
        this.head.rotation.y = -side * yaw * 0.45 + side * 0.6 * (1 - smooth(s));
        this.armL.rotation.y = side * yaw * 0.3;
        this.armR.rotation.y = side * yaw * 0.3;
        break;
      }
      case 'sit': {
        // ベンチに腰かける：腰を落とし、太ももを前へ、膝から下をまっすぐ下へ。ときどき身を乗り出して試合を見る。
        const lean = Math.max(0, Math.sin(t * 0.37)) * 0.25;
        this.glove.visible = false;
        this.body.position.y = -0.38;
        this.legL.rotation.x = -1.5;
        this.legR.rotation.x = -1.5;
        this.shinL.rotation.x = 1.45;
        this.shinR.rotation.x = 1.45;
        this.legL.rotation.z = -0.08;
        this.legR.rotation.z = 0.08;
        this.upper.rotation.x = 0.05 + lean;
        this.upper.position.y = 0.94 + Math.sin(t * 1.6) * 0.008;
        // 手は膝の上（身を乗り出すと前へ）。
        this.armL.rotation.x = -0.75 - lean;
        this.armR.rotation.x = -0.75 - lean;
        this.armL.rotation.z = 0.05;
        this.armR.rotation.z = -0.05;
        break;
      }
      case 'lean': {
        // 手すりに両腕を乗せて試合を見る。
        this.glove.visible = false;
        this.upper.rotation.x = 0.28;
        this.upper.position.y = 0.94 + Math.sin(t * 1.8) * 0.01;
        this.armL.rotation.x = -1.25;
        this.armR.rotation.x = -1.25;
        this.armL.rotation.z = 0.35;
        this.armR.rotation.z = -0.35;
        this.legR.rotation.x = -0.12;
        break;
      }
      case 'crouch': {
        this.body.position.y = -0.3;
        this.legL.rotation.x = -1.3;
        this.legR.rotation.x = -1.3;
        this.legL.rotation.z = -0.35;
        this.legR.rotation.z = 0.35;
        this.body.rotation.x = 0.15;
        this.armL.rotation.x = -1.2;
        this.armR.rotation.x = -0.3;
        break;
      }
    }
  }
}
