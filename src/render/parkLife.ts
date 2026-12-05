// 球場の中で働く人と、席を立って歩く人。売り子・通路を歩く観客・警備員・ボールパーソン・カメラマン、入場ゲートの設備。
// 動く人は InstancedMesh にまとめ、服の色だけ人ごとに変える。動かない人は小物（Props）に混ぜて描画の回数を増やさない。
import * as THREE from 'three';
import { canvasTexture, Props } from './parts.ts';
import type { Crowd, Seat } from './crowd.ts';

export interface Step {
  x: number;
  y: number;
  z: number;
}
/** 階段1本：下の段から上の段へ、段ごとの中央の点。walkway は通路の段の番号（無ければ -1）。 */
export interface Aisle {
  steps: Step[];
  walkway: number;
}
/** 通路の奥の出入口。 */
export interface Door extends Step {
  yaw: number;
  /** 歩いて行ける階段（aisles の添字）。 */
  aisle: number;
}

const VENDOR_COLORS = ['#f6b800', '#e53935', '#1e88e5', '#2e9e5b', '#ff7043'];
const SHIRTS = ['#e53935', '#1e88e5', '#fdd835', '#ffffff', '#212121', '#43a047', '#ff7043', '#8e24aa', '#90a4ae', '#f48fb1'];
const SKIN = '#ecc3a0';
const SLACKS = '#2b2d33';

/** 小物をまとめて1つの形にする（色は頂点色のまま）。 */
function merged(add: (p: Props) => void): THREE.BufferGeometry {
  const p = new Props();
  add(p);
  return p.mesh().geometry;
}

/** 人の形のうち服の部分（白で作り、InstancedMesh の色で染める）。+z が前。 */
const clothShape = () =>
  merged((p) => {
    p.add(new THREE.CylinderGeometry(0.17, 0.2, 0.62, 8), '#ffffff', 0, 1.12, 0);
    p.add(new THREE.CapsuleGeometry(0.05, 0.42, 2, 6), '#ffffff', -0.23, 1.14, 0, { rz: -0.12 });
    p.add(new THREE.CapsuleGeometry(0.05, 0.42, 2, 6), '#ffffff', 0.23, 1.14, 0, { rz: 0.12 });
    // 帽子のつばと山。
    p.add(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#ffffff', 0, 1.6, 0);
    p.add(new THREE.BoxGeometry(0.18, 0.02, 0.14), '#ffffff', 0, 1.6, 0.17);
  });

/** 人の形のうち色を変えない部分（脚・顔）。ponytail なら後ろ髪をつける。 */
function bodyParts(p: Props, ponytail: boolean) {
  p.add(new THREE.CapsuleGeometry(0.075, 0.62, 2, 6), SLACKS, -0.09, 0.43, 0);
  p.add(new THREE.CapsuleGeometry(0.075, 0.62, 2, 6), SLACKS, 0.09, 0.43, 0);
  p.add(new THREE.IcosahedronGeometry(0.13, 1), SKIN, 0, 1.56, 0);
  if (ponytail) p.add(new THREE.CapsuleGeometry(0.05, 0.22, 2, 6), '#3a2a20', 0, 1.46, -0.15, { rx: 0.25 });
}

/** ビールの売り子の荷物：背中の銀のたると、胸のホース。 */
const tankShape = () =>
  merged((p) => {
    bodyParts(p, true);
    p.add(new THREE.CylinderGeometry(0.16, 0.16, 0.58, 12), '#cfd6dd', 0, 1.12, -0.28);
    p.add(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 12), '#8f98a3', 0, 1.42, -0.28);
    p.add(new THREE.TorusGeometry(0.2, 0.012, 5, 12, Math.PI), '#20242b', 0, 1.42, -0.08, { ry: Math.PI / 2 });
    p.add(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), '#fff6c8', 0.27, 1.02, 0.12);
  });

/** 弁当やつまみの売り子の荷物：首から下げた箱。 */
const trayShape = () =>
  merged((p) => {
    bodyParts(p, false);
    p.add(new THREE.BoxGeometry(0.56, 0.14, 0.36), '#f4f1e8', 0, 1.02, 0.32);
    p.add(new THREE.BoxGeometry(0.5, 0.05, 0.3), '#c9402f', 0, 1.1, 0.32);
    for (const x of [-0.24, 0.24]) p.add(new THREE.BoxGeometry(0.015, 0.5, 0.015), '#555555', x, 1.28, 0.16, { rx: -0.5 });
  });

/** 動く人の InstancedMesh。 */
function instanced(geo: THREE.BufferGeometry, count: number, tinted: boolean): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: !tinted }), count);
  m.frustumCulled = false;
  return m;
}

const ahead = (a: Step, b: Step) => Math.atan2(b.x - a.x, b.z - a.z);

/** 階段を上り下りして、ところどころで立ち止まって売る。 */
interface Vendor {
  aisle: Aisle;
  /** いま何段目か（小数）。 */
  at: number;
  dir: 1 | -1;
  pause: number;
  /** 売っているときに向く側（-1 か 1）。 */
  side: number;
}

/** 通路を歩いて、席と出入口を行き来する観客。 */
interface Goer {
  seat: number;
  path: Step[];
  length: number;
  acc: number[];
  /** ほかの観客と一斉に出発しないための時刻のずれ。 */
  offset: number;
  speed: number;
  seatPause: number;
  awayPause: number;
  purpose: 'food' | 'toilet';
}

function polyline(path: Step[]): Pick<Goer, 'acc' | 'length'> {
  const acc = [0];
  for (let i = 1; i < path.length; i++) acc.push(acc[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z, path[i].y - path[i - 1].y));
  return { acc, length: acc[acc.length - 1] };
}

function pointAt(g: Goer, d: number): { p: Step; yaw: number } {
  let i = 1;
  while (i < g.acc.length - 1 && g.acc[i] < d) i++;
  const a = g.path[i - 1];
  const b = g.path[i];
  const f = (d - g.acc[i - 1]) / (g.acc[i] - g.acc[i - 1] || 1);
  return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, yaw: ahead(a, b) };
}

/** 売り子と、通路を歩く観客。brightness は暗い球場で人も暗くする倍率。 */
export class StandLife {
  private readonly cloth: THREE.InstancedMesh;
  private readonly tank: THREE.InstancedMesh;
  private readonly tray: THREE.InstancedMesh;
  private readonly goerBody: THREE.InstancedMesh;
  private readonly goerHead: THREE.InstancedMesh;
  private readonly goerBag: THREE.InstancedMesh;
  private readonly vendors: Vendor[] = [];
  private readonly goers: Goer[] = [];
  private readonly crowd: Crowd;
  private readonly tanks: number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();

  constructor(group: THREE.Group, aisles: Aisle[], doors: Door[], seats: Seat[], crowd: Crowd, brightness = 1) {
    this.crowd = crowd;
    const color = new THREE.Color();
    // 売り子：階段の2本に1人。4人に3人がビール、1人が弁当。
    const usable = aisles.filter((a) => a.steps.length >= 6);
    for (let k = 0; k < usable.length; k += 2) {
      this.vendors.push({ aisle: usable[k], at: Math.random() * (usable[k].steps.length - 1), dir: Math.random() < 0.5 ? 1 : -1, pause: Math.random() * 4, side: 1 });
    }
    const n = this.vendors.length;
    this.tanks = Math.ceil(n * 0.75);
    this.cloth = instanced(clothShape(), n, true);
    this.tank = instanced(tankShape(), this.tanks, false);
    this.tray = instanced(trayShape(), n - this.tanks, false);
    for (let k = 0; k < n; k++) this.cloth.setColorAt(k, color.set(VENDOR_COLORS[k % VENDOR_COLORS.length]).multiplyScalar(brightness));
    // 通路を歩く観客：実際に埋まっている席から出入口へ向かい、売店・トイレから戻る。
    const body = merged((p) => {
      p.add(new THREE.CylinderGeometry(0.18, 0.21, 0.72, 7), '#ffffff', 0, 1.02, 0);
      for (const side of [-1, 1]) {
        p.add(new THREE.CapsuleGeometry(0.065, 0.52, 2, 6), '#3e4249', side * 0.1, 0.4, 0, { rx: side * 0.18 });
        p.add(new THREE.CapsuleGeometry(0.045, 0.38, 2, 6), '#ffffff', side * 0.22, 1.05, 0);
      }
    });
    const head = new THREE.IcosahedronGeometry(0.125, 1).translate(0, 1.36, 0);
    const used = new Set<number>();
    for (const [doorIndex, door] of doors.entries()) {
      const aisle = aisles[door.aisle];
      for (let k = 0; k < 2; k++) {
        const row = 2 + Math.floor(Math.random() * Math.max(1, aisle.steps.length - 4));
        if (row === aisle.walkway) continue;
        const step = aisle.steps[row];
        let seat = -1;
        let nearest = 2.5;
        for (let i = 0; i < seats.length; i++) {
          if (used.has(i) || Math.abs(seats[i].y - step.y) > 0.3) continue;
          const d = Math.hypot(seats[i].x - step.x, seats[i].z - step.z);
          if (d < nearest) [seat, nearest] = [i, d];
        }
        if (seat < 0) continue;
        used.add(seat);
        const steps = row > aisle.walkway ? aisle.steps.slice(aisle.walkway, row + 1).reverse() : aisle.steps.slice(row, aisle.walkway + 1);
        const path = [seats[seat], ...steps, door];
        const speed = 0.9 + Math.random() * 0.4;
        const seatPause = 55 + Math.random() * 75;
        const purpose = doorIndex % 3 === 0 ? 'toilet' : 'food';
        const awayPause = purpose === 'food' ? 16 + Math.random() * 22 : 10 + Math.random() * 16;
        const route = polyline(path);
        this.goers.push({ seat, path, ...route, speed, seatPause, awayPause, purpose, offset: Math.random() * (seatPause + awayPause + 2 * route.length / speed) });
      }
    }
    this.goerBody = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ vertexColors: true }), this.goers.length);
    this.goerHead = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial(), this.goers.length);
    this.goerBag = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.28, 0.16).translate(0.3, 0.82, 0), new THREE.MeshLambertMaterial({ color: new THREE.Color('#f2d39b').multiplyScalar(brightness) }), this.goers.length);
    this.goers.forEach((_, k) => {
      this.goerBody.setColorAt(k, color.set(SHIRTS[k % SHIRTS.length]).multiplyScalar(brightness));
      this.goerHead.setColorAt(k, color.set(SKIN).multiplyScalar(brightness));
    });
    for (const x of [this.cloth, this.tank, this.tray, this.goerBody, this.goerHead, this.goerBag]) {
      x.frustumCulled = false;
      group.add(x);
    }
    // 売店とトイレは出入口の奥のコンコースにある（見えないので看板も出さない）。観客はそこへ行って戻ってくる。
  }

  private place(mesh: THREE.InstancedMesh, k: number, p: Step, yaw: number, scale: number) {
    this.m.compose(this.v.set(p.x, p.y, p.z), this.q.setFromAxisAngle(this.up, yaw), this.sc.setScalar(scale));
    mesh.setMatrixAt(k, this.m);
  }

  update(dt: number, time: number) {
    this.vendors.forEach((w, k) => {
      const last = w.aisle.steps.length - 1;
      if (w.pause > 0) w.pause -= dt;
      else {
        const before = Math.floor(w.at);
        w.at += w.dir * dt * 1.4;
        if (w.at <= 0 || w.at >= last) {
          w.at = Math.min(last, Math.max(0, w.at));
          w.dir = w.dir > 0 ? -1 : 1;
        } else if (Math.floor(w.at) !== before && Math.random() < 0.09) {
          // お客さんに呼ばれて止まり、席のほうを向いて売る。
          w.pause = 3 + Math.random() * 5;
          w.side = Math.random() < 0.5 ? 1 : -1;
        }
      }
      const i = Math.min(last - 1, Math.floor(w.at));
      const f = w.at - i;
      const a = w.aisle.steps[i];
      const b = w.aisle.steps[i + 1];
      const walking = w.pause <= 0;
      const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f + (walking ? Math.abs(Math.sin(time * 6 + k)) * 0.05 : 0), z: a.z + (b.z - a.z) * f };
      const yaw = ahead(a, b) + (walking ? (w.dir > 0 ? 0 : Math.PI) : (w.side * Math.PI) / 2);
      this.place(this.cloth, k, p, yaw, 1.2);
      if (k < this.tanks) this.place(this.tank, k, p, yaw, 1.2);
      else this.place(this.tray, k - this.tanks, p, yaw, 1.2);
    });
    this.goers.forEach((g, k) => {
      const travel = g.length / g.speed;
      const cycle = g.seatPause + travel * 2 + g.awayPause;
      const local = (time + g.offset) % cycle;
      const outbound = local >= g.seatPause && local < g.seatPause + travel;
      const returning = local >= g.seatPause + travel + g.awayPause;
      this.crowd.setSeatAway(g.seat, local >= g.seatPause);
      const walking = outbound || returning;
      const d = outbound ? (local - g.seatPause) * g.speed : returning ? g.length - (local - g.seatPause - travel - g.awayPause) * g.speed : 0;
      const { p, yaw } = pointAt(g, Math.max(0, Math.min(g.length, d)));
      const bob = walking ? Math.abs(Math.sin(time * 6 + k)) * 0.04 : 0;
      const at = { ...p, y: p.y + bob };
      this.place(this.goerBody, k, at, yaw + (returning ? Math.PI : 0), walking ? 1.05 : 0.0001);
      this.place(this.goerHead, k, at, yaw + (returning ? Math.PI : 0), walking ? 1.05 : 0.0001);
      this.place(this.goerBag, k, at, yaw + Math.PI, returning && g.purpose === 'food' ? 1.05 : 0.0001);
    });
    for (const x of [this.cloth, this.tank, this.tray, this.goerBody, this.goerHead, this.goerBag]) x.instanceMatrix.needsUpdate = true;
  }
}

/** 動かない人を小物に足す。seated なら丸椅子に座る。 */
export function staffFigure(p: Props, x: number, z: number, yaw: number, shirt: string, o: { seated?: boolean; cap?: string; vest?: string } = {}) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const local = (ax: number, az: number) => ({ x: x + ax * cos + az * sin, z: z - ax * sin + az * cos });
  const lift = o.seated ? -0.32 : 0;
  if (o.seated) p.add(new THREE.CylinderGeometry(0.18, 0.2, 0.46, 8), '#3b3f46', x, 0.23, z);
  for (const e of [-1, 1]) {
    const leg = local(e * 0.09, o.seated ? 0.16 : 0);
    p.add(new THREE.CapsuleGeometry(0.075, 0.5, 2, 6), SLACKS, leg.x, o.seated ? 0.3 : 0.43, leg.z, { ry: yaw, rx: o.seated ? 1 : 0 });
    const arm = local(e * 0.23, 0);
    p.add(new THREE.CapsuleGeometry(0.05, 0.42, 2, 6), shirt, arm.x, 1.14 + lift, arm.z, { ry: yaw });
  }
  p.add(new THREE.CylinderGeometry(0.17, 0.2, 0.62, 8), o.vest ?? shirt, x, 1.12 + lift, z);
  p.add(new THREE.IcosahedronGeometry(0.13, 1), SKIN, x, 1.56 + lift, z);
  p.add(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), o.cap ?? '#1c2b4a', x, 1.6 + lift, z);
  const brim = local(0, 0.17);
  p.add(new THREE.BoxGeometry(0.18, 0.02, 0.14), o.cap ?? '#1c2b4a', brim.x, 1.6 + lift, brim.z, { ry: yaw });
}

/** テレビカメラと三脚、カメラマン。 */
export function cameraOperator(p: Props, x: number, z: number, yaw: number) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  staffFigure(p, x - sin * 0.6, z - cos * 0.6, yaw, '#30343b', { cap: '#101216' });
  for (let k = 0; k < 3; k++) {
    const a = yaw + (k * Math.PI * 2) / 3;
    p.add(new THREE.CylinderGeometry(0.015, 0.02, 1.45, 5), '#22252a', x + Math.sin(a) * 0.17, 0.68, z + Math.cos(a) * 0.17, { rx: Math.cos(a) * 0.24, rz: -Math.sin(a) * 0.24 });
  }
  p.add(new THREE.BoxGeometry(0.2, 0.26, 0.56), '#17191d', x, 1.5, z, { ry: yaw });
  p.add(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 10), '#0e0f12', x + sin * 0.42, 1.5, z + cos * 0.42, { ry: yaw, rx: Math.PI / 2 });
}

/** 看板の文字が鏡に映らないように左右を反転する（球場は x を反転した root に入る）。 */
function signMesh(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Mesh {
  const tex = canvasTexture(Math.round(w * 64), Math.round(h * 64), draw);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  plane.scale.x = -1;
  return plane;
}

/** 通路の出入口の上のブロック番号。 */
export function blockSign(group: THREE.Group, door: Step & { yaw: number }, block: number, color: string) {
  const sign = signMesh(1.1, 0.42, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 70, 27);
    g.fillStyle = '#ffffff';
    g.font = 'bold 20px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`${block}`, 35, 14);
  });
  sign.position.set(door.x + Math.sin(door.yaw) * 0.14, door.y + 1.72, door.z + Math.cos(door.yaw) * 0.14);
  sign.rotation.y = door.yaw;
  group.add(sign);
}

/** 入場ゲートの中身：奥の入口、看板、改札、チケット売り場、手荷物検査、列の仕切り、係員。 */
export function gateDetail(s: { group: THREE.Group; props: Props; glow: Props; rim: string; wall: string }, at: (along: number, across: number) => { x: number; z: number }, yaw: number, gate: number, area: string) {
  const { props, glow } = s;
  // 建物の中へ入る暗い入口と、ひさし。
  const door = at(0.1, 0);
  props.add(new THREE.BoxGeometry(9, 4.2, 1.2), '#191c22', door.x, 2.1, door.z, { ry: yaw });
  const eave = at(3, 0);
  props.add(new THREE.BoxGeometry(11.4, 0.22, 6.4), s.wall, eave.x, 4.7, eave.z, { ry: yaw });
  for (const e of [-1, 1]) {
    const post = at(5.8, e * 5.4);
    props.add(new THREE.CylinderGeometry(0.1, 0.1, 4.6, 8), '#5b6068', post.x, 2.35, post.z);
  }
  for (const across of [-3.5, 0, 3.5]) {
    const lamp = at(3, across);
    glow.add(new THREE.BoxGeometry(1.6, 0.05, 0.22), '#fff4cf', lamp.x, 4.57, lamp.z, { ry: yaw });
  }
  // 看板：「GATE 1」と場所。
  const sign = signMesh(7.6, 1.15, (g) => {
    g.fillStyle = '#10151f';
    g.fillRect(0, 0, 486, 74);
    g.fillStyle = s.rim;
    g.fillRect(0, 66, 486, 8);
    g.fillStyle = '#ffffff';
    g.textBaseline = 'middle';
    g.font = 'bold 42px sans-serif';
    g.textAlign = 'left';
    g.fillText(`GATE ${gate}`, 22, 34);
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'right';
    g.fillText(area, 464, 34);
  });
  const signAt = at(2.16, 0);
  sign.position.set(signAt.x, 7.3, signAt.z);
  sign.rotation.y = yaw;
  s.group.add(sign);
  // 改札：6レーンを7本の機械で仕切る。上に緑と赤のランプ。
  for (let k = 0; k <= 6; k++) {
    const q = at(2.4, -4.5 + k * 1.5);
    props.add(new THREE.BoxGeometry(0.3, 0.95, 1.1), '#aeb6bf', q.x, 0.48, q.z, { ry: yaw });
    props.add(new THREE.BoxGeometry(0.32, 0.03, 1.12), '#2e333b', q.x, 0.97, q.z, { ry: yaw });
    if (k === 6) continue;
    const lamp = at(2.95, -3.75 + k * 1.5);
    glow.add(new THREE.BoxGeometry(0.14, 0.14, 0.03), k === 5 ? '#e53935' : '#37d67a', lamp.x, 1.5, lamp.z, { ry: yaw });
  }
  // 列の仕切り：改札の前に、ポールとベルト。
  for (let k = 0; k <= 6; k += 2) {
    const across = -4.5 + k * 1.5;
    for (let a = 3.6; a <= 8.6; a += 2.5) {
      const q = at(a, across);
      props.add(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 6), '#c3c9d1', q.x, 0.48, q.z);
      props.add(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 10), '#3a3f47', q.x, 0.02, q.z);
    }
    const belt = at(6.1, across);
    props.add(new THREE.BoxGeometry(0.02, 0.05, 5), s.rim, belt.x, 0.88, belt.z, { ry: yaw });
  }
  // 手荷物検査の机と、チケット売り場。
  for (const e of [-1, 1]) {
    const desk = at(3.9, e * 5.4);
    props.add(new THREE.BoxGeometry(0.7, 0.8, 2), '#e9e4d8', desk.x, 0.4, desk.z, { ry: yaw });
    const worker = at(3.9, e * 6);
    staffFigure(props, worker.x, worker.z, yaw - (e * Math.PI) / 2, '#1d3a6e', { vest: '#ffd23f', cap: '#1d3a6e' });
    const booth = at(1.9, e * 8.2);
    props.add(new THREE.BoxGeometry(3.6, 2.8, 2.2), '#f2efe9', booth.x, 1.4, booth.z, { ry: yaw });
    props.add(new THREE.BoxGeometry(3.9, 0.16, 2.7), s.rim, booth.x, 2.88, booth.z, { ry: yaw });
    for (const w of [-0.9, 0.9]) {
      const win = at(3.02, e * 8.2 + w);
      glow.add(new THREE.BoxGeometry(1.2, 0.9, 0.04), '#bfe3ff', win.x, 1.55, win.z, { ry: yaw });
    }
    const board = at(3.03, e * 8.2);
    glow.add(new THREE.BoxGeometry(3, 0.34, 0.05), '#ffe9a8', board.x, 2.45, board.z, { ry: yaw });
  }
  // もぎりの係員。
  for (const across of [-3, 0, 3]) {
    const q = at(3.2, across + 0.75);
    staffFigure(props, q.x, q.z, yaw, '#b3261e', { cap: '#b3261e' });
  }
}

/** 広場の小物：自動販売機。 */
export function vendingMachine(props: Props, glow: Props, x: number, z: number, yaw: number, color: string) {
  props.add(new THREE.BoxGeometry(1.05, 1.9, 0.75), color, x, 0.95, z, { ry: yaw });
  glow.add(new THREE.BoxGeometry(0.82, 0.95, 0.78), '#eaf7ff', x, 1.25, z, { ry: yaw });
}

/** 広場の小物：分別のごみ箱（3色）。 */
export function trashBins(props: Props, x: number, z: number, yaw: number) {
  ['#2e7d32', '#1565c0', '#616161'].forEach((c, k) => {
    const d = (k - 1) * 0.62;
    props.add(new THREE.BoxGeometry(0.55, 0.95, 0.5), c, x + Math.cos(yaw) * d, 0.48, z - Math.sin(yaw) * d, { ry: yaw });
  });
}

/** 広場の小物：ベンチ。 */
export function bench(props: Props, x: number, z: number, yaw: number) {
  props.add(new THREE.BoxGeometry(1.9, 0.07, 0.5), '#8a6a4b', x, 0.46, z, { ry: yaw });
  for (const e of [-0.75, 0.75]) props.add(new THREE.BoxGeometry(0.07, 0.44, 0.45), '#4c5057', x + Math.cos(yaw) * e, 0.22, z - Math.sin(yaw) * e, { ry: yaw });
}

/** 広場の小物：のぼり旗。 */
export function bannerFlag(props: Props, x: number, z: number, yaw: number, color: string) {
  props.add(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6), '#d8dbe0', x, 1.8, z);
  props.add(new THREE.BoxGeometry(0.7, 2.7, 0.02), color, x + Math.cos(yaw) * 0.36, 2.15, z - Math.sin(yaw) * 0.36, { ry: yaw });
}
