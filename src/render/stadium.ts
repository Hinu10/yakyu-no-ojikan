// 各球団の本拠地の見た目。寸法は core/field.ts の Park のものを使い、色・屋根・飾りは球場 id ごとにここで決める。
import * as THREE from 'three';
import { BASES, DEFAULT_PARK, DUGOUT, dugoutYaw, fenceDistance, fenceHeight, INFIELD_DIRT_CENTER, INFIELD_DIRT_RADIUS, MOUND, NEXT_CIRCLE, onDeckPos, type Park } from '../core/field.ts';
import type { GameState } from '../core/gameState.ts';
import { battingTeam, score } from '../core/gameState.ts';
import type { LineupPosition } from '../core/types.ts';
import { glowColor } from '../core/teams.ts';
import nemuchartLogo from './ads/nemuchart.png';
import yamanoteRunnerLogo from './ads/yamanote-runner.png';
import { Crowd, type Seat } from './crowd.ts';
import { basic, mat, mesh } from './materials.ts';
import { canvasTexture, LEAVES, Props, Quads, tree } from './parts.ts';
import { bannerFlag, bench, blockSign, cameraOperator, gateDetail, staffFigure, StandLife, trashBins, vendingMachine, type Aisle, type Door } from './parkLife.ts';
import { castleTown, city, combine, desert, GROUND_RADIUS, highland, islands, mountainForest, SCENERY_Z, themePark } from './surroundings.ts';

const GRASS = '#4caf50';
const GRASS_DARK = '#43a047';
const DIRT = '#c98b55';
const LINE = '#ffffff';

/** 芝の刈り目（しま模様）のテクスチャ。 */
function grassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? GRASS : GRASS_DARK;
    g.fillRect(0, i * 32, 256, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 12);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const LINE_MAT = new THREE.MeshLambertMaterial({ color: LINE, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 });

function lineStrip(from: THREE.Vector3, to: THREE.Vector3, width = 0.12): THREE.Mesh {
  const len = from.distanceTo(to);
  const m = mesh(new THREE.BoxGeometry(width, 0.02, len), LINE_MAT, (from.x + to.x) / 2, 0.035, (from.z + to.z) / 2);
  m.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
  return m;
}

interface P2 {
  x: number;
  z: number;
}

const OUTFIELD_SEGMENTS = 60;
/** 観客席の1段の奥行き（m）。 */
const ROW_DEPTH = 0.85;
/** 観客の間隔（m）。 */
const SEAT_GAP = 0.52;
const WALL_LOW = 1.4;
/** 最上段の後ろの壁が段より高い分（m）。 */
const BACK_WALL = 1.6;
/** 中堅のバックスクリーンの幅の半分（m）。打者がボールを見やすいよう、ここには客を入れない。 */
const BACKSCREEN_HALF = 12;
/** 観客席を縦に区切る階段の間隔と幅（m、最前列の長さで測る。どの段でも同じ割合の位置に来るので、上までまっすぐ通る）。 */
const AISLE_GAP = 11;
const AISLE_W = 1.1;
/** 下段と上段の間の通路：何割の高さにあるか、上段がどれだけ高く始まるか（m。その面にリボン看板を張る）。 */
const WALKWAY_AT = 0.45;
const DECK_STEP = 1.5;
const CONCRETE = '#a9a9a4';
/** オネタールの低い中堅席（度）。この外の左は高い席、右は水堀の向こうの席。 */
const ONETAR_CENTER = [-13, 16] as const;

/**
 * グラウンドの外周（core 座標）。打球の判定（core/field.ts の inFoulStands とフェンス）と同じ線で、
 * 左翼ポール → 外野フェンス → 右翼ポール → 一塁側の観客席 → バックネット → 三塁側の観客席 の順（上から見て時計回り）。
 * high は外野フェンス（高い壁）の点。
 */
function fieldBoundary(park: Park): { pts: P2[]; high: boolean[] } {
  const pts: P2[] = [];
  const high: boolean[] = [];
  const angles = Array.from({ length: OUTFIELD_SEGMENTS + 1 }, (_, i) => -Math.PI / 4 + (i / OUTFIELD_SEGMENTS) * (Math.PI / 2));
  // 折れたフェンスは、角の点がちょうど区間の境になるよう、いちばん近い点を角へ寄せる。
  for (const c of park.fence.profile ?? []) {
    const a = (c.a * Math.PI) / 180;
    const i = Math.round(((a + Math.PI / 4) / (Math.PI / 2)) * OUTFIELD_SEGMENTS);
    if (i > 0 && i < OUTFIELD_SEGMENTS) angles[i] = a;
  }
  for (const a of angles) {
    const r = fenceDistance(a, park);
    pts.push({ x: Math.sin(a) * r, z: Math.cos(a) * r });
    high.push(true);
  }
  // ファウルラインから foul.side 離れた平行線が、本塁から（ポールまで + 4）の円・バックネットと交わる点。
  const k = park.foul.side;
  const corner = (line: number): P2 => {
    const along = Math.sqrt((line + 4) ** 2 - k * k);
    return { x: (along + k) / Math.SQRT2, z: (along - k) / Math.SQRT2 };
  };
  const right = corner(park.fence.right);
  const left = corner(park.fence.left);
  const back = { x: k * Math.SQRT2 - park.foul.backstop, z: -park.foul.backstop };
  for (const p of [right, back, { x: -back.x, z: back.z }, { x: -left.x, z: left.z }]) {
    pts.push(p);
    high.push(false);
  }
  return { pts, high };
}

/** 閉じた折れ線を外側へ d だけずらす（角は留め継ぎ）。 */
function offsetLoop(pts: P2[], d: number): P2[] {
  const n = pts.length;
  const normal = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    // 時計回りなので、進行方向の左が外側。
    return { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
  };
  return pts.map((p, i) => {
    const n0 = normal(pts[(i - 1 + n) % n], p);
    const n1 = normal(p, pts[(i + 1) % n]);
    const mx = n0.x + n1.x;
    const mz = n0.z + n1.z;
    const ml = Math.hypot(mx, mz) || 1;
    const cos = Math.max(0.4, (mx / ml) * n1.x + (mz / ml) * n1.z);
    return { x: p.x + ((mx / ml) * d) / cos, z: p.z + ((mz / ml) * d) / cos };
  });
}

/** 地面に貼る面。重なっても ちらつかないよう、order が大きいほど手前に描く。 */
function decal(color: string, order: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order * 4 });
}

/** ドームの屋根。 */
interface Roof {
  /** 屋根の膜・パネルの色と、骨組みの線の色。 */
  panel: string;
  line: string;
  /** 経線（縦）と緯線（横）の本数。diagonal は鉄骨のトラス（筋かい）。 */
  meridians: number;
  parallels: number;
  diagonal?: boolean;
  /** 屋根の高さ（壁の上端から頂上まで、m）。 */
  height: number;
  /** 屋根の付け根を一周する照明の色。 */
  glow: string;
  /** 屋根の内側の壁（観客席の上）の色と、その帯の色。 */
  wall: string;
  band: string;
  /** 屋根に沿わせる鉄骨の梁の本数。 */
  beams?: number;
  /** 屋根の中ほどに浮かぶ光の輪と、頂上の天窓。 */
  ring?: string;
  /** 屋根に桜の花びらの模様を散らす。 */
  petals?: string;
  /** 屋根に小さな明かりを星のように散らす。 */
  stars?: string;
  /** 開閉式。試合ごとに、開いているか閉じているかが変わる（開いていれば中央が空く）。 */
  retractable?: boolean;
}

/** 球場ごとの見た目。 */
interface Look {
  /** 外野フェンス・ファウル地域の壁、フェンスの上端、ポール。 */
  wall: string;
  rim: string;
  pole: string;
  /** 観客席の段の色（row 段目、seg 番目の区間）。 */
  seat: (row: number, seg: number, outfield: boolean) => string;
  /** 最上段の後ろの壁・バックスクリーン・球場の外の地面・ウォーニングトラック。 */
  back: string;
  screen: string;
  ground: string;
  track: string;
  /** 内野・外野の観客席の段数、1段の高さ（m）、内野席が埋まっている割合。 */
  rows: number;
  outfieldRows: number;
  /** 中堅だけ低いスタンドにする球場の段数。 */
  centerFieldRows?: number;
  /** 外野席の段数を方向（度、センターが 0、一塁側が +）ごとに決める球場。outfieldRows・centerFieldRows より優先。 */
  outfieldRowsAt?: (deg: number) => number;
  /** フェンスと観客席のあいだに水堀がある外野（from 度より一塁側）。最前の rows 段ぶんが水面になり、その奥から席が始まる。 */
  moat?: { from: number; rows: number; water: string; bank: string };
  rise: number;
  fill: number;
  /** 外野席が埋まっている割合。 */
  outfieldFill: number;
  sky: string;
  roof?: Roof;
  /** 観客の明るさ（省略は 1 = ふつう）。下げると客席が暗くなり、シルエットだけ見える。 */
  crowdLight?: number;
  /** グラウンドを照らす明かりの強さ（省略は 1 = ふつう）と色。下げると選手やグラウンドも薄暗くなる。 */
  fieldLight?: { intensity: number; color: string };
  /** 屋外の球場で、外に駐車場を作るか（省略は作る。街なか・海辺・森の球場は作らない）。 */
  parking?: boolean;
  /** 飾りを足す。毎フレームの動きがあれば関数を返す。 */
  decorate?: (s: Shell) => ((dt: number, time: number) => void) | void;
}

/** 飾りを置くときに使う、作りかけの球場の情報。 */
interface Shell {
  group: THREE.Group;
  park: Park;
  look: Look;
  /** 区間ごとの最上段の後ろの壁の位置（区間の始点）と、その上端の高さ。 */
  rim: { p: P2; top: number; outfield: boolean }[];
  /** 観客の席。 */
  seats: Seat[];
  /** 球場全体を囲む円（上から見て）。 */
  center: P2;
  radius: number;
  scoreboardZ: number;
}

const gray = (row: number) => (row % 2 ? '#86909b' : '#9aa3ad');
const lerpColor = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

const LOOKS: Record<string, Look> = {
  skypark: {
    wall: '#1f5f8b',
    rim: '#ffd54f',
    pole: '#ffd54f',
    seat: gray,
    back: '#9aa3ad',
    screen: '#1d3b2c',
    ground: '#7fae5a',
    track: DIRT,
    rows: 46,
    outfieldRows: 30,
    rise: 0.5,
    fill: 0.82,
    outfieldFill: 0.6,
    sky: '#8fd3ff',
    // 高原の草原：遠くに雪山、まわりに丘と風車と羊。
    decorate: highland
  },
  // 花桜ドーム：白い膜屋根に桜色の骨組み。席は桜色と白のブロック、屋根には光の輪と天窓、ドームの中を花びらが舞う。
  hanazakura: {
    wall: '#6e3550',
    rim: '#f0c6cf',
    pole: '#f7d9e0',
    seat: (row, seg, outfield) => {
      const pink = Math.floor(seg / (outfield ? 6 : 1)) % 2 === 0;
      return lerpColor(pink ? '#e8a7ba' : '#f6eef1', '#6e3550', row % 2 ? 0.08 : 0);
    },
    back: '#f3e6ea',
    screen: '#4a2338',
    ground: '#d9cfd3',
    track: '#c99a7f',
    rows: 41,
    outfieldRows: 30,
    rise: 0.5,
    fill: 0.88,
    outfieldFill: 0.7,
    sky: '#2a1d2b',
    roof: { panel: '#f8f2f3', line: '#e6a3b6', meridians: 32, parallels: 7, height: 48, glow: '#ff9ec0', wall: '#f1e4e8', band: '#c48a9a', ring: '#ffc4d6', petals: '#f4c6d3' },
    decorate: sakura
  },
  // 神山国ドーム：鋼鉄のトラスを張りめぐらせた屋根。梁と柱がむき出しで、紺と黄色の差し色。
  kamiyama: {
    wall: '#1f2a44',
    rim: '#f2c300',
    pole: '#f2c300',
    seat: (row, _seg, outfield) => (outfield ? (row % 2 ? '#3b4660' : '#434f6b') : row < 6 ? (row % 2 ? '#5c6676' : '#677283') : row % 2 ? '#3b4660' : '#434f6b'),
    back: '#5d6670',
    screen: '#141b2c',
    ground: '#7c838b',
    track: DIRT,
    rows: 42,
    outfieldRows: 30,
    rise: 0.5,
    fill: 0.85,
    outfieldFill: 0.65,
    sky: '#1b2028',
    roof: { panel: '#a4acb5', line: '#39414c', meridians: 40, parallels: 11, diagonal: true, height: 44, glow: '#fff2b0', wall: '#6f7882', band: '#f2c300', beams: 12 }
  },
  // じょがわドーム：落ち着いた生成りの屋根と木の色の席。広い球場に段も多め。
  jogawa: {
    wall: '#2f2a28',
    rim: '#b08d57',
    pole: '#d9c9a3',
    seat: (row) => (row % 2 ? '#6e5243' : '#7b5e4c'),
    back: '#8a7a6a',
    screen: '#1f2420',
    ground: '#9a928a',
    track: '#b58a62',
    rows: 44,
    outfieldRows: 32,
    rise: 0.5,
    fill: 0.82,
    outfieldFill: 0.62,
    sky: '#2a2622',
    roof: { panel: '#ece6da', line: '#d2c8b6', meridians: 18, parallels: 5, height: 52, glow: '#ffe7c2', wall: '#d6cdbd', band: '#8f2f2f' }
  },
  // マイカイスタジアム：屋外。ツタの外野フェンス、植え込みのあるバックスクリーン、まわりは木立ち。
  maikai: {
    wall: '#2f5d2a',
    rim: '#a4d65e',
    pole: '#f6faf2',
    seat: (row, seg) => (seg % 9 === 4 ? '#3f8f2f' : row % 2 ? '#7d8b79' : '#8b9886'),
    back: '#a0a89a',
    screen: '#2e6b22',
    ground: '#5d8f45',
    track: DIRT,
    rows: 46,
    outfieldRows: 28,
    rise: 0.5,
    fill: 0.78,
    outfieldFill: 0.56,
    sky: '#8fd3ff',
    // 山あいの森：重なる山並みと、外に広がる針葉樹の森。
    parking: false,
    decorate: combine(greenery, mountainForest)
  },
  // ファクロムスタジアム：狭い敷地に急な段をぎっしり積んだ、客の多い球場。上段は銀色、照明塔つき。
  facrom: {
    wall: '#0a1a4a',
    rim: '#b8c2d6',
    pole: '#eef1f7',
    seat: (row) => (row < 14 ? (row % 2 ? '#2a3760' : '#33416d') : row % 2 ? '#8e99b0' : '#9ea8bd'),
    back: '#5b6478',
    screen: '#0b1330',
    ground: '#5a5e64',
    track: DIRT,
    rows: 52,
    outfieldRows: 30,
    rise: 0.62,
    fill: 0.92,
    outfieldFill: 0.7,
    sky: '#8fd3ff',
    // 都会のど真ん中：高層ビルと看板、観客席の外をまわる高架の電車。
    parking: false,
    decorate: combine(lightTowers, city)
  },
  // スマーリンズスタジアム：海辺の球場。外野席は低く、その先は砂浜と海。帆の形の屋根、灯台、ヨット。
  smarlins: {
    wall: '#2f7fae',
    rim: '#f9fdff',
    pole: '#f9fdff',
    seat: (row, _seg, outfield) => lerpColor('#d6f1fb', '#2f78a8', row / (outfield ? 5 : 15)),
    back: '#e7f4f8',
    screen: '#1e5a7a',
    ground: '#e9d6a6',
    track: '#e3c992',
    rows: 50,
    outfieldRows: 15,
    rise: 0.5,
    fill: 0.78,
    outfieldFill: 0.55,
    sky: '#a7e3ff',
    parking: false,
    decorate: combine(seaside, islands)
  },
  // 寛ブドーム：とにかく広い。白い大屋根にチームカラーのからし色の骨組みと光の帯、段も多い。
  kanbu: {
    wall: '#1a1a1a',
    rim: '#dca212',
    pole: '#dca212',
    seat: (row, seg, outfield) => (outfield ? (row % 2 ? '#b88a0c' : '#c99812') : seg % 7 === 3 ? '#2a2a2a' : row % 2 ? '#8c939b' : '#99a0a8'),
    back: '#b9bec4',
    screen: '#141414',
    ground: '#8d949c',
    track: DIRT,
    rows: 53,
    outfieldRows: 36,
    rise: 0.5,
    fill: 0.92,
    outfieldFill: 0.78,
    sky: '#24211c',
    roof: { panel: '#f4f1ea', line: '#f0b33c', meridians: 48, parallels: 9, height: 58, glow: '#ffd27a', wall: '#e2ddd3', band: '#dca212', ring: '#ffe3a6' }
  },
  // 万山ドームスタジアム：漆黒の屋根に小さな明かりがぽつぽつ。開閉式で、開いている日は夜空が見える。
  manyama: {
    wall: '#111111',
    rim: '#a8862a',
    pole: '#a8862a',
    seat: (row) => (row % 2 ? '#1e1e22' : '#26262b'),
    back: '#161618',
    screen: '#0a0a0a',
    ground: '#2c2c30',
    track: '#8a6a4a',
    rows: 56,
    outfieldRows: 34,
    rise: 0.52,
    fill: 0.82,
    outfieldFill: 0.64,
    sky: '#07080d',
    roof: { panel: '#0d0d10', line: '#1d1d24', meridians: 28, parallels: 6, height: 46, glow: '#a8862a', wall: '#121215', band: '#3a2f12', stars: '#ffe9b0', retractable: true, beams: 8 },
    // 客席は人がいるのに、ほぼ真っ暗。ところどころの小さな明かりと、最上段の縁の常夜灯だけが灯る。
    crowdLight: 0.018,
    // グラウンドも薄暗く、少し琥珀がかった明かりだけ。
    fieldLight: { intensity: 0.22, color: '#ffd9a0' },
    decorate: darkStands
  },
  // オネタールスタジアム：城郭の球場。左翼は高い石垣、左中間は屏風折れの石垣、中堅は低い席の向こうに城下町、右翼は水堀の向こうに席。
  onetar: {
    wall: '#0e4d5a',
    rim: '#26b5c0',
    pole: '#26b5c0',
    seat: (row, seg) => (Math.floor(seg / 3) % 2 ? (row % 2 ? '#2aa9b3' : '#36b4be') : row % 2 ? '#dcebec' : '#e8f3f3'),
    back: '#c6dfe1',
    screen: '#0b3a44',
    ground: '#8e9878',
    track: DIRT,
    rows: 41,
    outfieldRows: 28,
    outfieldRowsAt: (deg) => (deg < ONETAR_CENTER[0] ? 28 : deg < ONETAR_CENTER[1] ? 14 : 22),
    moat: { from: ONETAR_CENTER[1], rows: 9, water: '#2f6f7c', bank: '#9c9d95' },
    rise: 0.5,
    fill: 0.86,
    outfieldFill: 0.68,
    sky: '#8fd3ff',
    // 低い中堅席の両脇に櫓を立て、石垣の上の中央席から天守閣を望める。
    decorate: combine(onetarStoneWall, onetarRamparts, onetarMoat, (s: Shell) => flags(s, ['#26b5c0', '#ffffff']), castleTown)
  },
  // サックスターズスタジアム：照明塔と、バックスクリーンの大きな星。
  sackstars: {
    wall: '#2c2f38',
    rim: '#e0b13a',
    pole: '#f0eee6',
    seat: (row) => (row % 2 ? '#d6d4cc' : '#e2e0d8'),
    back: '#c9c7bf',
    screen: '#1f222a',
    ground: '#c98d5a',
    track: DIRT,
    rows: 43,
    outfieldRows: 27,
    rise: 0.5,
    fill: 0.78,
    outfieldFill: 0.57,
    sky: '#8fd3ff',
    // 荒野：赤い台地とサボテン。
    decorate: combine(lightTowers, desert, (s: Shell) => {
      emblem(s, (g) => {
        g.fillStyle = '#e0b13a';
        g.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 ? 95 : 230;
          const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
          g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.fill();
      });
    })
  },
  // メリースタジアム：にぎやかな色の席と、外野の向こうの観覧車。
  merry: {
    wall: '#4a2f1c',
    rim: '#ae7a2c',
    pole: '#f3e3c3',
    seat: (_row, seg) => ['#e76f9a', '#f2b544', '#6cc3d5', '#9b7fd1'][Math.floor(seg / 4) % 4],
    back: '#efe2c9',
    screen: '#24170e',
    ground: '#d9cdb5',
    track: DIRT,
    rows: 43,
    outfieldRows: 27,
    rise: 0.5,
    fill: 0.76,
    outfieldFill: 0.56,
    sky: '#9ad9ff',
    // テーマパーク：観覧車、城、ジェットコースター、メリーゴーラウンド、フリーフォール、熱気球。
    decorate: combine(ferrisWheel, themePark)
  },
  // 金ノダンクドーム：くすんだ金色の屋根の、こぢんまりしたドーム。
  kanenodunk: {
    wall: '#1c1c1c',
    rim: '#d0b35c',
    pole: '#d0b35c',
    seat: (row) => (row % 2 ? '#7a6a45' : '#857550'),
    back: '#a39272',
    screen: '#1d1b16',
    ground: '#7c7668',
    track: DIRT,
    rows: 43,
    outfieldRows: 28,
    rise: 0.5,
    fill: 0.72,
    outfieldFill: 0.54,
    sky: '#221e14',
    roof: { panel: '#d8c9a0', line: '#9c8550', meridians: 20, parallels: 5, height: 42, glow: '#ffe2a0', wall: '#bfae86', band: '#a8862a' }
  }
};

const lookOf = (park: Park) => LOOKS[park.id] ?? LOOKS.skypark;

/** 組み上がった球場。 */
export interface Stadium {
  park: Park;
  group: THREE.Group;
  crowd: Crowd;
  /** 背景（空、ドームなら屋根の暗がり）の色。 */
  sky: string;
  /** グラウンドを照らす明かり（省略はふつうの明るさ）。 */
  fieldLight?: { intensity: number; color: string };
  /** スコアボードを立てる位置（core の z）と、本塁から見てその前の観客席（バックスクリーン）に隠れる高さ。 */
  scoreboard: { z: number; standTop: number; top: number };
  update(dt: number): void;
  dispose(): void;
}

/** 球場を作る。core の座標系の group に入れて返す（表示するときは x を反転した root に入れる）。 */
export function buildStadium(park: Park = DEFAULT_PARK): Stadium {
  const look = lookOf(park);
  const group = new THREE.Group();
  const { pts, high } = fieldBoundary(park);
  const n = pts.length;
  const segOutfield = (i: number) => high[i] && high[(i + 1) % n];
  const segDeg = (i: number) => (Math.atan2(pts[i].x + pts[(i + 1) % n].x, pts[i].z + pts[(i + 1) % n].z) * 180) / Math.PI;
  const rowsOf = (i: number) =>
    segOutfield(i)
      ? look.outfieldRowsAt
        ? look.outfieldRowsAt(segDeg(i))
        : look.centerFieldRows && Math.abs(i - OUTFIELD_SEGMENTS / 2) < 10
          ? look.centerFieldRows
          : look.outfieldRows
      : look.rows;
  let maxRows = Math.max(look.rows, look.outfieldRows);
  for (let i = 0; i < OUTFIELD_SEGMENTS; i++) maxRows = Math.max(maxRows, rowsOf(i));
  // 外野の区間ごとのフェンスの高さ（折れたフェンスは区間の中で一定、角で段になる）。点の高さは両側の高いほう。
  const segWall = (i: number) => (segOutfield(i) ? fenceHeight((segDeg(i) * Math.PI) / 180, park) : WALL_LOW);
  const wallH = (i: number) => (high[i] ? Math.max(high[(i - 1 + n) % n] ? segWall((i - 1 + n) % n) : 0, segOutfield(i) ? segWall(i) : 0, WALL_LOW) : WALL_LOW);
  const moat = look.moat;
  const inMoat = (seg: number) => !!moat && segOutfield(seg) && segDeg(seg) >= moat.from;
  /** 水堀の水面の高さ（m）。 */
  const WATER_Y = 0.45;
  // 段の少ない球場（外野席の低い海辺など）以外は、途中に通路をはさんで上段を高く始める。
  const minRows = Math.min(look.rows, look.outfieldRows);
  const walkway = minRows >= 10 ? Math.round(minRows * WALKWAY_AT) : -1;
  /** 点 i の row 段目の上面の高さ。seg はその段を描く区間（水堀の区間は、最前の段が水面で、その奥の段が石垣の上から始まる）。 */
  const rowTop = (i: number, row: number, seg = i) => {
    if (moat && inMoat(seg)) {
      if (row < moat.rows) return WATER_Y;
      return wallH(i) + 1.6 + (row - moat.rows) * look.rise + (walkway >= 0 && row > walkway ? DECK_STEP : 0);
    }
    return wallH(i) + 0.4 + row * look.rise + (walkway >= 0 && row > walkway ? DECK_STEP : 0);
  };
  const loops: P2[][] = [];
  for (let r = 0; r <= maxRows; r++) loops.push(offsetLoop(pts, 0.4 + r * ROW_DEPTH));
  // ドームは屋根の付け根の床に合わせて、後ろの壁の高さをそろえる。
  let highest = 0;
  for (let i = 0; i < n; i++) highest = Math.max(highest, rowTop(i, rowsOf(i) - 1), rowTop((i + 1) % n, rowsOf(i) - 1, i));
  const domeFloor = highest + BACK_WALL;
  const backTop = (i: number, rows: number, seg = i) => (look.roof ? domeFloor : rowTop(i, rows - 1, seg) + BACK_WALL);

  // 球場の外の地面と、グラウンドの中だけ芝。
  // 海辺の球場は、地面のかわりに砂浜と海を敷く（seaside）。
  if (look.decorate !== seaside) {
    const base = mesh(new THREE.CircleGeometry(GROUND_RADIUS, 64), mat(look.ground), 0, -0.05, SCENERY_Z);
    base.rotation.x = -Math.PI / 2;
    group.add(base);
  }
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
  const grassMap = grassTexture();
  grassMap.repeat.set(1 / 28, 1 / 28);
  const ground = mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ map: grassMap }));
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  // 外野フェンス沿いの土（ウォーニングトラック）。
  const arc = pts.slice(0, OUTFIELD_SEGMENTS + 1);
  const track = new Quads();
  track.ribbon(offsetLoop(pts, -4.5).slice(0, OUTFIELD_SEGMENTS + 1), arc, () => 0, () => 0, false);
  group.add(new THREE.Mesh(track.geometry(), decal(look.track, 1)));

  // 内野の土・内野の芝・本塁まわり・マウンド。
  const dirt = mesh(new THREE.CircleGeometry(INFIELD_DIRT_RADIUS, 64), decal(DIRT, 1), INFIELD_DIRT_CENTER.x, 0.01, INFIELD_DIRT_CENTER.z);
  dirt.rotation.x = -Math.PI / 2;
  group.add(dirt);
  const infieldGrass = mesh(new THREE.PlaneGeometry(22, 22), decal(GRASS, 2), 0, 0.015, BASES[2].z / 2);
  infieldGrass.rotation.x = -Math.PI / 2;
  infieldGrass.rotation.z = Math.PI / 4;
  group.add(infieldGrass);
  const homeDirt = mesh(new THREE.CircleGeometry(4.2, 40), decal(DIRT, 3), 0, 0.02, 0);
  homeDirt.rotation.x = -Math.PI / 2;
  group.add(homeDirt);
  group.add(mesh(new THREE.CylinderGeometry(2.7, 2.9, 0.25, 32), mat(DIRT), MOUND.x, 0.12, MOUND.z));
  group.add(mesh(new THREE.BoxGeometry(0.6, 0.04, 0.15), mat(LINE), MOUND.x, 0.26, MOUND.z));

  // 塁と本塁。
  for (const b of [1, 2, 3]) {
    const bag = mesh(new THREE.BoxGeometry(0.38, 0.08, 0.38), mat(LINE), BASES[b].x, 0.06, BASES[b].z);
    bag.rotation.y = Math.PI / 4;
    group.add(bag);
  }
  const plateShape = new THREE.Shape();
  plateShape.moveTo(-0.216, 0.216);
  plateShape.lineTo(0.216, 0.216);
  plateShape.lineTo(0.216, 0);
  plateShape.lineTo(0, -0.216);
  plateShape.lineTo(-0.216, 0);
  plateShape.closePath();
  const plate = mesh(new THREE.ShapeGeometry(plateShape), decal(LINE, 4), 0, 0.04, 0);
  plate.rotation.x = -Math.PI / 2;
  group.add(plate);

  // ファウルライン・バッターボックス。
  for (const side of [-1, 1]) {
    const end = side < 0 ? park.fence.left : park.fence.right;
    group.add(lineStrip(new THREE.Vector3(0, 0, 0), new THREE.Vector3((side * end) / Math.SQRT2, 0, end / Math.SQRT2)));
  }
  for (const side of [-1, 1]) {
    const x = side * 0.9;
    const box = [
      [new THREE.Vector3(x - 0.6, 0, -0.9), new THREE.Vector3(x - 0.6, 0, 0.9)],
      [new THREE.Vector3(x + 0.6, 0, -0.9), new THREE.Vector3(x + 0.6, 0, 0.9)],
      [new THREE.Vector3(x - 0.6, 0, 0.9), new THREE.Vector3(x + 0.6, 0, 0.9)],
      [new THREE.Vector3(x - 0.6, 0, -0.9), new THREE.Vector3(x + 0.6, 0, -0.9)]
    ];
    for (const [a, b] of box) group.add(lineStrip(a, b, 0.06));
  }
  // ネクストバッターズサークル：濃い色の円に白い縁。
  for (const side of [-1, 1] as const) {
    const c = onDeckPos(side);
    const disk = mesh(new THREE.CircleGeometry(NEXT_CIRCLE.radius, 32), decal('#3b4a3c', 3), c.x, 0.03, c.z);
    const ring = mesh(new THREE.RingGeometry(NEXT_CIRCLE.radius - 0.06, NEXT_CIRCLE.radius, 32), decal(LINE, 4), c.x, 0.035, c.z);
    for (const m of [disk, ring]) {
      m.rotation.x = -Math.PI / 2;
      group.add(m);
    }
  }

  // 外周の壁：外野は高いフェンス（上端に色の帯）、ファウル地域は低い壁。
  const outerWall = loops[0];
  // 外野は区間ごとの高さで描き、高さの変わる角は横の面でふさぐ。
  const walls = new Quads();
  const rim = new Quads();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const h = segOutfield(i) ? segWall(i) : WALL_LOW;
    const hi = segOutfield(i) ? h : wallH(i);
    const hj = segOutfield(i) ? h : wallH(j);
    walls.quad({ x: pts[i].x, y: 0, z: pts[i].z }, { x: pts[j].x, y: 0, z: pts[j].z }, { x: pts[j].x, y: hj, z: pts[j].z }, { x: pts[i].x, y: hi, z: pts[i].z });
    walls.quad({ x: pts[i].x, y: hi, z: pts[i].z }, { x: pts[j].x, y: hj, z: pts[j].z }, { x: outerWall[j].x, y: hj, z: outerWall[j].z }, { x: outerWall[i].x, y: hi, z: outerWall[i].z });
    if (segOutfield(i)) {
      rim.quad({ x: pts[i].x, y: h + 0.02, z: pts[i].z }, { x: pts[j].x, y: h + 0.02, z: pts[j].z }, { x: outerWall[j].x, y: h + 0.02, z: outerWall[j].z }, { x: outerWall[i].x, y: h + 0.02, z: outerWall[i].z });
      const prevH = segOutfield((i - 1 + n) % n) ? segWall((i - 1 + n) % n) : WALL_LOW;
      if (Math.abs(prevH - h) > 0.01) {
        const [lo, top] = prevH < h ? [prevH, h] : [h, prevH];
        walls.quad({ x: pts[i].x, y: lo, z: pts[i].z }, { x: outerWall[i].x, y: lo, z: outerWall[i].z }, { x: outerWall[i].x, y: top, z: outerWall[i].z }, { x: pts[i].x, y: top, z: pts[i].z });
      }
    }
  }
  group.add(new THREE.Mesh(walls.geometry(), new THREE.MeshLambertMaterial({ color: look.wall, side: THREE.DoubleSide })));
  group.add(new THREE.Mesh(rim.geometry(), new THREE.MeshLambertMaterial({ color: look.rim, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })));
  for (const side of [-1, 1]) {
    const d = (side < 0 ? park.fence.left : park.fence.right) / Math.SQRT2;
    group.add(mesh(new THREE.CylinderGeometry(0.18, 0.18, 22, 8), mat(look.pole), side * d, 11, d));
  }

  fenceAds(group, arc, offsetLoop(pts, -0.06).slice(0, OUTFIELD_SEGMENTS + 1), segWall);
  for (const side of [-1, 1] as const) dugout(group, park, look, side);

  // 観客席：壁の外側に、外へ向かって上がる段を一周つなげる（外野と内野で段数が違ってもよい）。段ごとに観客を座らせる。
  const seats: Seat[] = [];
  const chairs: { x: number; y: number; z: number; yaw: number; color: string }[] = [];
  const steps = new Quads();
  const back = new Quads();
  const color = new THREE.Color();
  const mids: P2[][] = [];
  for (let row = 0; row < maxRows; row++) mids.push(offsetLoop(pts, 0.4 + (row + 0.6) * ROW_DEPTH));
  // 階段の位置は、最前列に沿った長さで決める（区間 i の始まりまでの長さ）。
  const along0: number[] = [0];
  for (let i = 0; i < n; i++) along0.push(along0[i] + Math.hypot(mids[0][(i + 1) % n].x - mids[0][i].x, mids[0][(i + 1) % n].z - mids[0][i].z));
  const inAisle = (d: number) => (d + AISLE_W / 2) % AISLE_GAP < AISLE_W;
  const concrete = new THREE.Color(CONCRETE);
  // リボン看板（上段の前の面）。黒い板に、区間ごとに色の変わる光る帯。
  const boards = new Quads();
  const boardColors = [look.rim, '#ffffff', look.pole, '#ffd54f'].map((c) => new THREE.Color(c));
  const black = new THREE.Color('#15171c');
  const at = (line: P2[], i: number, j: number, f: number, y: number) => ({ x: line[i].x + (line[j].x - line[i].x) * f, y, z: line[i].z + (line[j].z - line[i].z) * f });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const rows = rowsOf(i);
    const outfield = segOutfield(i);
    for (let row = 0; row < rows; row++) {
      const inner = loops[row];
      const outer = loops[row + 1];
      const top = (k: number, r = row) => rowTop(k, r, i);
      const lo = (k: number) => (row === 0 ? wallH(k) : top(k, row - 1));
      const water = moat && inMoat(i) && row < moat.rows;
      const bank = moat && inMoat(i) && row === moat.rows;
      const c = water ? color.set(moat.water) : row === walkway ? concrete : color.set(look.seat(row, i, outfield));
      if (water || bank) {
        // 水堀：水面と、その奥の石垣（最初の席の段の前の面）。
        const rise = bank ? new THREE.Color(moat.bank) : c;
        if (row === 0 || bank) steps.quad({ x: inner[i].x, y: lo(i), z: inner[i].z }, { x: inner[j].x, y: lo(j), z: inner[j].z }, { x: inner[j].x, y: top(j), z: inner[j].z }, { x: inner[i].x, y: top(i), z: inner[i].z }, rise);
        if (water) {
          steps.quad({ x: inner[i].x, y: top(i), z: inner[i].z }, { x: inner[j].x, y: top(j), z: inner[j].z }, { x: outer[j].x, y: top(j), z: outer[j].z }, { x: outer[i].x, y: top(i), z: outer[i].z }, c);
          continue;
        }
      }
      // 蹴上げ（前の段から立ち上がる面）と踏み面。
      if (!bank) steps.quad({ x: inner[i].x, y: lo(i), z: inner[i].z }, { x: inner[j].x, y: lo(j), z: inner[j].z }, { x: inner[j].x, y: top(j), z: inner[j].z }, { x: inner[i].x, y: top(i), z: inner[i].z }, c);
      steps.quad({ x: inner[i].x, y: top(i), z: inner[i].z }, { x: inner[j].x, y: top(j), z: inner[j].z }, { x: outer[j].x, y: top(j), z: outer[j].z }, { x: outer[i].x, y: top(i), z: outer[i].z }, c);
      // 上段の前の面のリボン看板。
      if (row === walkway + 1) {
        const y0 = (k: number) => top(k, walkway) + 0.25;
        const y1 = (k: number) => rowTop(k, row) - 0.15;
        const ym = (k: number) => (y0(k) + y1(k)) / 2;
        const front = offsetLoop(pts, 0.4 + row * ROW_DEPTH - 0.03);
        boards.quad({ x: front[i].x, y: y0(i), z: front[i].z }, { x: front[j].x, y: y0(j), z: front[j].z }, { x: front[j].x, y: y1(j), z: front[j].z }, { x: front[i].x, y: y1(i), z: front[i].z }, black);
        const led = boardColors[Math.floor(i / 4) % boardColors.length];
        const f = offsetLoop(pts, 0.4 + row * ROW_DEPTH - 0.06);
        boards.quad({ x: f[i].x, y: ym(i) - 0.22, z: f[i].z }, { x: f[j].x, y: ym(j) - 0.22, z: f[j].z }, { x: f[j].x, y: ym(j) + 0.22, z: f[j].z }, { x: f[i].x, y: ym(i) + 0.22, z: f[i].z }, led);
      }
      // 階段：最前列の長さで決めた位置に、上の段まで踏み面をコンクリートの色で通す。
      const seg0 = along0[i + 1] - along0[i];
      for (let d = Math.ceil((along0[i] - AISLE_W / 2) / AISLE_GAP) * AISLE_GAP; d - AISLE_W / 2 < along0[i + 1]; d += AISLE_GAP) {
        const f0 = Math.max(0, (d - AISLE_W / 2 - along0[i]) / seg0);
        const f1 = Math.min(1, (d + AISLE_W / 2 - along0[i]) / seg0);
        if (f1 <= f0 || row === walkway) continue;
        const y = (f: number) => top(i) + (top(j) - top(i)) * f + 0.012;
        steps.quad(at(inner, i, j, f0, y(f0)), at(inner, i, j, f1, y(f1)), at(outer, i, j, f1, y(f1)), at(outer, i, j, f0, y(f0)), concrete);
      }
      // 通路の段には席を置かない。
      if (row === walkway) continue;
      // 席：段の奥寄りに等間隔で。外野席は少し空きを多く。階段の上は空ける。
      const a = mids[row][i];
      const b = mids[row][j];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      // 下段はよく埋まり、上段ほど空席が目立つ。試合ごとのばらつきは座席抽選で出す。
      const fill = (outfield ? look.outfieldFill : look.fill) * (row < rows * 0.65 ? 1 : 0.82);
      // グラウンドを向く（外側の法線の逆向き）。
      const yaw = Math.atan2(b.z - a.z, -(b.x - a.x));
      const chairColor = look.seat(row, i, outfield);
      const back = outer[i].x - inner[i].x;
      const backZ = outer[i].z - inner[i].z;
      const backLen = Math.hypot(back, backZ) || 1;
      for (let t = SEAT_GAP / 2; t < len; t += SEAT_GAP) {
        const s = t / len;
        const x = a.x + (b.x - a.x) * s;
        if (outfield && Math.abs(x) < BACKSCREEN_HALF + 1) continue;
        if (inAisle(along0[i] + s * seg0)) continue;
        const z = a.z + (b.z - a.z) * s;
        const y = top(i) + (top(j) - top(i)) * s;
        chairs.push({ x: x + (back / backLen) * 0.2, y, z: z + (backZ / backLen) * 0.2, yaw, color: chairColor });
        if (Math.random() > fill) continue;
        seats.push({ x, z, y, yaw, outfield });
      }
    }
    // 最上段の後ろの壁。
    const o = loops[rows];
    back.quad({ x: o[i].x, y: 0, z: o[i].z }, { x: o[j].x, y: 0, z: o[j].z }, { x: o[j].x, y: backTop(j, rows, i), z: o[j].z }, { x: o[i].x, y: backTop(i, rows), z: o[i].z });
    // 段数が変わる境目は、横の壁でふさぐ。
    const pi = (i - 1 + n) % n;
    const prev = rowsOf(pi);
    if (prev !== rows) {
      const [few, many, fewSeg, manySeg] = prev < rows ? [prev, rows, pi, i] : [rows, prev, i, pi];
      const p = loops[few][i];
      const q = loops[many][i];
      back.quad({ x: p.x, y: 0, z: p.z }, { x: q.x, y: 0, z: q.z }, { x: q.x, y: backTop(i, many, manySeg), z: q.z }, { x: p.x, y: backTop(i, few, fewSeg), z: p.z });
    }
  }
  group.add(new THREE.Mesh(steps.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  group.add(new THREE.Mesh(back.geometry(), new THREE.MeshLambertMaterial({ color: look.back, side: THREE.DoubleSide })));
  if (boards.pos.length) group.add(new THREE.Mesh(boards.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })));
  if (park.excite) exciteSeats(group, park, look, seats, chairs);
  group.add(chairMesh(chairs));
  const crowd = new Crowd(seats);
  if (look.crowdLight !== undefined) crowd.dim(look.crowdLight);
  group.add(crowd.group);

  // 階段の手すりと、通路の前の手すり。階段を歩く人のために、階段の段ごとの中央も覚えておく。
  const aisles: Aisle[] = [];
  const rails: number[] = [];
  const railLine = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => rails.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const onRow = (d: number, row: number) => {
    const i = Math.max(0, along0.findIndex((_, k) => k < n && along0[k + 1] > d));
    const j = (i + 1) % n;
    const f = (d - along0[i]) / (along0[i + 1] - along0[i] || 1);
    return { i, ...at(mids[row], i, j, f, rowTop(i, row) + (rowTop(j, row) - rowTop(i, row)) * f + 0.03) };
  };
  for (let d = AISLE_GAP; d < along0[n] - AISLE_GAP / 2; d += AISLE_GAP) {
    const low = onRow(d, 0);
    const rows = rowsOf(low.i);
    if (segOutfield(low.i) && Math.abs(low.x) < BACKSCREEN_HALF + 2) continue;
    // 水堀の向こうの席には、グラウンド側から上がる階段を作らない。
    if (inMoat(low.i)) continue;
    const stepsUp = Array.from({ length: rows }, (_, row) => onRow(d, row));
    aisles.push({ steps: stepsUp, walkway });
    for (let row = 1; row < rows; row++) {
      if (row === walkway || row === walkway + 1) continue;
      const a = stepsUp[row - 1];
      const b = stepsUp[row];
      railLine({ x: a.x, y: a.y + 0.85, z: a.z }, { x: b.x, y: b.y + 0.85, z: b.z });
      if (row % 3 === 0) railLine(b, { x: b.x, y: b.y + 0.85, z: b.z });
    }
  }
  // 出入口：通路の奥（リボン看板の面）に、階段2本ごとの中間に開ける。上にブロック番号。
  const doors: Door[] = [];
  if (walkway >= 0) {
    const riser = offsetLoop(pts, 0.4 + (walkway + 1) * ROW_DEPTH - 0.1);
    const edge = offsetLoop(pts, 0.4 + walkway * ROW_DEPTH);
    const frames = new Props();
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      railLine({ x: edge[i].x, y: rowTop(i, walkway) + 0.95, z: edge[i].z }, { x: edge[j].x, y: rowTop(j, walkway) + 0.95, z: edge[j].z });
    }
    aisles.forEach((aisle, k) => {
      if (k % 2 || aisle.steps.length <= walkway + 1) return;
      const here = aisle.steps[walkway];
      const next = aisles[k + 1]?.steps[walkway];
      if (!next || Math.hypot(next.x - here.x, next.z - here.z) > AISLE_GAP * 1.5) return;
      let best = 0;
      let dist = Infinity;
      const mx = (here.x + next.x) / 2;
      const mz = (here.z + next.z) / 2;
      riser.forEach((p, i) => {
        const q = Math.hypot(p.x - mx, p.z - mz);
        if (q < dist) [dist, best] = [q, i];
      });
      const a = riser[best];
      const b = riser[(best + 1) % n];
      const yaw = Math.atan2(b.z - a.z, -(b.x - a.x));
      // 中央の点は通路の中ほどなので、壁のほうへ寄せる（yaw はグラウンド向き）。
      const x = mx - Math.sin(yaw) * ROW_DEPTH * 0.32;
      const z = mz - Math.cos(yaw) * ROW_DEPTH * 0.32;
      const door: Door = { x, y: here.y, z, yaw, aisle: k };
      doors.push(door);
      frames.add(new THREE.BoxGeometry(2.7, 2.05, 0.18), '#d9dde3', x, here.y + 1.02, z, { ry: door.yaw });
      frames.add(new THREE.BoxGeometry(2.3, 1.8, 0.22), '#14171c', x, here.y + 0.9, z, { ry: door.yaw });
      blockSign(group, door, doors.length, look.rim);
    });
    if (doors.length) group.add(frames.mesh());
  }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rails, 3)), new THREE.LineBasicMaterial({ color: '#c8cdd4' })));
  const life = new StandLife(group, aisles, doors, seats, crowd, look.crowdLight);

  // バックスクリーン：中堅の観客席の部分を壁でふさぐ。
  const mid = OUTFIELD_SEGMENTS / 2;
  const centerRows = rowsOf(mid);
  const screenTop = backTop(mid, centerRows);
  const screenDepth = 0.4 + centerRows * ROW_DEPTH;
  group.add(mesh(new THREE.BoxGeometry(BACKSCREEN_HALF * 2, screenTop, screenDepth), mat(look.screen), 0, screenTop / 2, park.fence.center + 0.4 + screenDepth / 2));

  // バックネット：本塁の後ろの壁沿いに張る。
  const front = offsetLoop(pts, -0.3);
  const toward = (p: P2, q: P2, len: number): P2 => {
    const l = Math.hypot(q.x - p.x, q.z - p.z);
    return { x: p.x + ((q.x - p.x) / l) * len, z: p.z + ((q.z - p.z) / l) * len };
  };
  // 外周の最後の4点が 一塁側の角・バックネットの両端・三塁側の角。
  const netLine = [toward(front[n - 2], front[n - 1], 14), front[n - 2], front[n - 3], toward(front[n - 3], front[n - 4], 14)];
  const net = new Quads();
  net.ribbon(netLine, netLine, () => WALL_LOW, () => 10, false);
  group.add(new THREE.Mesh(net.geometry(), new THREE.MeshBasicMaterial({ color: '#334', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })));
  fieldStaff(group, park, pts, high, front);

  // 飾り・屋根のための情報：後ろの壁の位置、全体を囲む円、スコアボードの位置。
  const rimPts = pts.map((_, i) => ({ p: loops[rowsOf(i)][i], top: backTop(i, rowsOf(i)), outfield: segOutfield(i) }));
  const scoreboardZ = park.fence.center + 0.4 + centerRows * ROW_DEPTH + 2.4;
  let minZ = Infinity;
  let maxZ = scoreboardZ + 2;
  for (const { p } of rimPts) {
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const center = { x: 0, z: (minZ + maxZ) / 2 };
  let radius = Math.hypot(22, scoreboardZ + 2 - center.z);
  for (const { p } of rimPts) radius = Math.max(radius, Math.hypot(p.x - center.x, p.z - center.z));
  radius += 5;
  const shell: Shell = { group, park, look, rim: rimPts, seats, center, radius, scoreboardZ };
  // 本塁の後ろ（打者を映すカメラのあたり）から、バックスクリーンの上端ごしにスコアボードの位置を見たときの高さ。
  const eye = { y: 3, z: -8 };
  const screenFront = park.fence.center + 0.4;
  const standTop = eye.y + ((screenTop - eye.y) * (scoreboardZ - eye.z)) / (screenFront - eye.z);
  if (look.roof) buildRoof(shell, look.roof, domeFloor);
  const animate = combine(look.decorate ?? (() => {}), look.roof ? () => {} : outside)(shell);
  let time = 0;
  return {
    park,
    group,
    crowd,
    sky: look.sky,
    fieldLight: look.fieldLight,
    scoreboard: { z: scoreboardZ, standTop, top: screenTop },
    update(dt: number) {
      time += dt;
      crowd.update(dt);
      life.update(dt, time);
      animate?.(dt, time);
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
          (x as THREE.MeshLambertMaterial).map?.dispose();
          x.dispose();
        }
      });
    }
  };
}

/** 座席：空席も含めて1席ずつ、座面と背もたれを描く。 */
function chairMesh(chairs: { x: number; y: number; z: number; yaw: number; color: string }[]): THREE.InstancedMesh {
  const shape = new Props();
  shape.add(new THREE.BoxGeometry(0.42, 0.07, 0.36), '#ffffff', 0, 0.28, 0.14);
  shape.add(new THREE.BoxGeometry(0.42, 0.42, 0.06), '#ffffff', 0, 0.48, -0.04);
  const out = new THREE.InstancedMesh(shape.mesh().geometry, new THREE.MeshLambertMaterial(), chairs.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const c = new THREE.Color();
  chairs.forEach((x, i) => {
    out.setMatrixAt(i, m.compose(v.set(x.x, x.y, x.z), q.setFromAxisAngle(up, x.yaw), one));
    out.setColorAt(i, c.set(x.color).multiplyScalar(1.18));
  });
  return out;
}

/** グラウンドの人：内野の防球ネット、ボールパーソン、警備員、カメラマン。 */
function fieldStaff(group: THREE.Group, park: Park, pts: P2[], high: boolean[], front: P2[]) {
  const n = pts.length;
  const props = new Props();
  const net = new Quads();
  // ファウル地域の低い壁の上に防球ネットを張り、支柱を立てる。
  const foul: { a: P2; b: P2 }[] = [];
  for (let i = OUTFIELD_SEGMENTS; i < n; i++) {
    if (high[i] && high[(i + 1) % n]) continue;
    foul.push({ a: front[i], b: front[(i + 1) % n] });
  }
  for (const { a, b } of foul) {
    net.quad({ x: a.x, y: WALL_LOW, z: a.z }, { x: b.x, y: WALL_LOW, z: b.z }, { x: b.x, y: 5, z: b.z }, { x: a.x, y: 5, z: a.z });
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < len; t += 9) {
      const f = t / len;
      props.add(new THREE.CylinderGeometry(0.05, 0.05, 3.7, 6), '#6c727b', a.x + (b.x - a.x) * f, 3.15, a.z + (b.z - a.z) * f);
    }
  }
  group.add(new THREE.Mesh(net.geometry(), new THREE.MeshBasicMaterial({ color: '#334', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })));
  // 壁のきわ（グラウンド側）で、線の延長 d m あたりの場所を探す。
  const wallPoint = (side: 1 | -1, d: number) => {
    const target = { x: (side * d) / Math.SQRT2, z: d / Math.SQRT2 };
    let best = { x: 0, z: 0, yaw: 0 };
    let dist = Infinity;
    for (const { a, b } of foul) {
      for (let f = 0; f <= 1; f += 0.02) {
        const p = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
        const q = Math.hypot(p.x - target.x, p.z - target.z);
        if (q < dist) {
          dist = q;
          const l = Math.hypot(target.x - p.x, target.z - p.z) || 1;
          const inward = { x: (target.x - p.x) / l, z: (target.z - p.z) / l };
          best = { x: p.x + inward.x * 1.1, z: p.z + inward.z * 1.1, yaw: Math.atan2(inward.x, inward.z) };
        }
      }
    }
    return best;
  };
  for (const side of [-1, 1] as const) {
    // ボールパーソン：丸椅子に座って線のほうを見る。
    const ex = park.excite;
    const ball = wallPoint(side, ex ? ex.to + 5 : 42);
    staffFigure(props, ball.x, ball.z, ball.yaw, '#f5f5f5', { seated: true, cap: '#1c2b4a' });
    // 警備員：壁を背にせず、客席のほうを向いて立つ。
    for (const d of [24, 34, 54, 64]) {
      if (d > Math.max(park.fence.left, park.fence.right) - 26) continue;
      // エキサイトシートの前には立たない（席の係員は exciteSeats が置く）。
      if (ex && d >= ex.from - 2 && d <= ex.to + 2) continue;
      const g = wallPoint(side, d);
      staffFigure(props, g.x, g.z, g.yaw + Math.PI, '#242c3d', { vest: '#ffd23f', cap: '#242c3d' });
    }
    // カメラマン：ベンチの先で本塁のほうへ向ける。
    if (!ex) {
      const cam = wallPoint(side, 29);
      cameraOperator(props, cam.x, cam.z, Math.atan2(-cam.x, -cam.z));
    }
  }
  group.add(props.mesh());
}

/**
 * エキサイトシート：ベンチの先のファウル地域に張り出した、グラウンドと同じ高さの4段の客席。
 * 前はパッドを巻いた低い壁と高い防球ネット、両端は袖の壁。席に観客を座らせ（seats）、椅子を置く（chairs）。
 */
const EXCITE_ROWS = 4;
const EXCITE_ROW_DEPTH = 0.95;
function exciteSeats(group: THREE.Group, park: Park, look: Look, seats: Seat[], chairs: { x: number; y: number; z: number; yaw: number; color: string }[]) {
  const ex = park.excite!;
  const steps = new Quads();
  const props = new Props();
  const net = new Quads();
  const concrete = new THREE.Color(CONCRETE);
  const pad = new THREE.Color(look.wall);
  const front = park.foul.side - ex.depth;
  for (const side of [-1, 1] as const) {
    // along（本塁からの線に沿った距離）と out（線から外への距離）の点。
    const at = (along: number, out: number, y: number) => ({ x: side * (along + out) * Math.SQRT1_2, y, z: (along - out) * Math.SQRT1_2 });
    const tread = (r: number) => 0.35 + r * 0.32;
    // 段：前から奥へ少しずつ高く。最前の段の前に低い壁。
    for (let r = 0; r < EXCITE_ROWS; r++) {
      const o0 = front + 0.5 + r * EXCITE_ROW_DEPTH;
      const o1 = r === EXCITE_ROWS - 1 ? park.foul.side : o0 + EXCITE_ROW_DEPTH;
      const y0 = r === 0 ? 0 : tread(r - 1);
      const y = tread(r);
      const c = new THREE.Color(look.seat(r, 0, false));
      steps.quad(at(ex.from, o0, y0), at(ex.to, o0, y0), at(ex.to, o0, y), at(ex.from, o0, y), c);
      steps.quad(at(ex.from, o0, y), at(ex.to, o0, y), at(ex.to, o1, y), at(ex.from, o1, y), c);
      for (const end of [ex.from, ex.to]) steps.quad(at(end, o0, 0), at(end, o1, 0), at(end, o1, y), at(end, o0, y), concrete);
      // 椅子と観客：グラウンドのほう（線の内側）を向く。中央に通路をあける。
      const yaw = Math.atan2(-side, 1) ;
      for (let a = ex.from + 0.5; a < ex.to - 0.3; a += SEAT_GAP + 0.04) {
        if (Math.abs(a - (ex.from + ex.to) / 2) < 0.6) continue;
        const p = at(a, o0 + EXCITE_ROW_DEPTH * 0.6, y);
        chairs.push({ x: p.x + side * 0.14, y, z: p.z - 0.14, yaw, color: look.seat(r, 0, false) });
        if (Math.random() < 0.9) seats.push({ x: p.x, y, z: p.z, yaw, outfield: false });
      }
    }
    // 最前の通路の床と、前の壁（パッド）・その上の手すり・防球ネットと支柱。
    steps.quad(at(ex.from, front, 0.02), at(ex.to, front, 0.02), at(ex.to, front + 0.5, 0.02), at(ex.from, front + 0.5, 0.02), concrete);
    steps.quad(at(ex.from, front, 0), at(ex.to, front, 0), at(ex.to, front, 1.1), at(ex.from, front, 1.1), pad);
    steps.quad(at(ex.from, front, 1.1), at(ex.to, front, 1.1), at(ex.to, front + 0.25, 1.1), at(ex.from, front + 0.25, 1.1), new THREE.Color(look.rim));
    for (const end of [ex.from, ex.to]) steps.quad(at(end, front, 0), at(end, front + 0.5, 0), at(end, front + 0.5, 1.1), at(end, front, 1.1), pad);
    net.quad(at(ex.from, front, 1.1), at(ex.to, front, 1.1), at(ex.to, front, 5.5), at(ex.from, front, 5.5));
    for (const end of [ex.from, ex.to]) net.quad(at(end, front, 1.1), at(end, park.foul.side, 1.1), at(end, park.foul.side, 5.5), at(end, front, 5.5));
    for (let a = ex.from; a <= ex.to + 0.01; a += (ex.to - ex.from) / 3) {
      const p = at(a, front, 0);
      props.add(new THREE.CylinderGeometry(0.06, 0.06, 5.5, 6), '#6c727b', p.x, 2.75, p.z);
    }
    // 看板：「EXCITE SEAT」の帯を前の壁に。
    const sign = canvasTexture(512, 64, (g) => {
      g.fillStyle = look.wall;
      g.fillRect(0, 0, 512, 64);
      g.fillStyle = '#ffffff';
      g.font = 'bold 40px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('EXCITE SEAT', 256, 34);
    });
    const mid = at((ex.from + ex.to) / 2, front - 0.02, 0.6);
    const board = mesh(new THREE.PlaneGeometry(5.5, 0.7), new THREE.MeshBasicMaterial({ map: sign, side: THREE.DoubleSide }), mid.x, mid.y, mid.z);
    board.rotation.y = Math.atan2(-side, 1);
    // 球場は左右反転して描くので、文字が読めるよう裏返す。
    board.scale.x = -1;
    group.add(board);
    // 席の係員：前の通路の端に座って打球を見張る。
    const guard = at(ex.from + 0.8, front + 0.25, 0);
    staffFigure(props, guard.x, guard.z, Math.atan2(-side, 1), '#242c3d', { seated: true, vest: '#ffd23f', cap: '#242c3d' });
  }
  group.add(new THREE.Mesh(steps.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  group.add(new THREE.Mesh(net.geometry(), new THREE.MeshBasicMaterial({ color: '#334', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })));
  group.add(props.mesh());
}

/** ドームの屋根：観客席の上の床と壁、半球の屋根、付け根の照明。屋根は内側からだけ見える。 */
function buildRoof(s: Shell, roof: Roof, floorY: number) {
  const { center, radius: R } = s;
  const rimY = floorY + 20;
  // 観客席の後ろから屋根の壁までの床（後ろの壁の上端の高さ）。
  const ring = new THREE.Shape();
  ring.absarc(center.x, -center.z, R, 0, Math.PI * 2, false);
  ring.holes.push(new THREE.Path(s.rim.map(({ p }) => new THREE.Vector2(p.x, -p.z))));
  const floor = mesh(new THREE.ShapeGeometry(ring, 48), new THREE.MeshLambertMaterial({ color: roof.wall, side: THREE.DoubleSide }), 0, floorY, 0);
  floor.rotation.x = -Math.PI / 2;
  s.group.add(floor);

  const wallTex = canvasTexture(1024, 128, (g) => {
    g.fillStyle = roof.wall;
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = roof.band;
    g.fillRect(0, 52, 1024, 18);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let x = 0; x < 1024; x += 32) g.fillRect(x, 0, 2, 128);
  });
  wallTex.wrapS = THREE.RepeatWrapping;
  wallTex.repeat.set(6, 1);
  const wall = mesh(new THREE.CylinderGeometry(R, R, rimY, 96, 1, true), new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide }), center.x, rimY / 2, center.z);
  s.group.add(wall);

  const roofTex = canvasTexture(2048, 512, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, roof.panel);
    grad.addColorStop(1, lerpColor(roof.panel, '#000000', 0.18));
    g.fillStyle = grad;
    g.fillRect(0, 0, 2048, 512);
    if (roof.petals) {
      g.fillStyle = roof.petals;
      for (let i = 0; i < 180; i++) {
        g.save();
        g.translate(Math.random() * 2048, 40 + Math.random() * 460);
        g.rotate(Math.random() * Math.PI);
        g.beginPath();
        g.ellipse(0, 0, 6, 3, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
    if (roof.stars) {
      g.fillStyle = roof.stars;
      for (let i = 0; i < 420; i++) {
        g.globalAlpha = 0.25 + Math.random() * 0.75;
        g.fillRect(Math.random() * 2048, 20 + Math.random() * 480, 2 + Math.random() * 2, 2 + Math.random() * 2);
      }
      g.globalAlpha = 1;
    }
    g.strokeStyle = roof.line;
    g.lineWidth = roof.diagonal ? 5 : 3;
    const dx = 2048 / roof.meridians;
    const dy = 512 / roof.parallels;
    g.beginPath();
    for (let i = 0; i <= roof.meridians; i++) {
      g.moveTo(i * dx, 0);
      g.lineTo(i * dx, 512);
    }
    for (let j = 1; j <= roof.parallels; j++) {
      g.moveTo(0, j * dy);
      g.lineTo(2048, j * dy);
    }
    if (roof.diagonal) {
      for (let i = 0; i < roof.meridians; i++) {
        for (let j = 0; j < roof.parallels; j++) {
          g.moveTo(i * dx, j * dy);
          g.lineTo((i + 1) * dx, (j + 1) * dy);
          g.moveTo((i + 1) * dx, j * dy);
          g.lineTo(i * dx, (j + 1) * dy);
        }
      }
    }
    g.stroke();
  });
  roofTex.wrapS = THREE.RepeatWrapping;
  // 屋根と壁は内向きで、半球ライトの地面の色（緑）に染まってしまうので、照明を受けない素材で描く（陰影はテクスチャに付ける）。
  // 開閉式の屋根が開いているときは、頂上のまわりが空いて夜空が見える。
  const opening = roof.retractable && Math.random() < 0.5 ? 0.62 : 0;
  const cap = mesh(new THREE.SphereGeometry(1, 96, 32, 0, Math.PI * 2, opening, Math.PI / 2 - opening), new THREE.MeshBasicMaterial({ map: roofTex, side: THREE.BackSide }), center.x, rimY, center.z);
  cap.scale.set(R, roof.height, R);
  s.group.add(cap);

  // 屋根の付け根を一周する照明。
  const glow = mesh(new THREE.TorusGeometry(R - 0.8, 0.45, 8, 160), basic(roof.glow), center.x, rimY - 0.4, center.z);
  glow.rotation.x = Math.PI / 2;
  s.group.add(glow);
  /** 屋根の内側の、頂上からの角度 th（ラジアン）・方位 ph の点。 */
  const onRoof = (th: number, ph: number, k = 0.985) => new THREE.Vector3(center.x + Math.sin(th) * Math.cos(ph) * R * k, rimY + Math.cos(th) * roof.height * k, center.z + Math.sin(th) * Math.sin(ph) * R * k);
  if (opening) {
    // 開いた屋根の縁に沿う明かり。
    const edge = mesh(new THREE.TorusGeometry(Math.sin(opening) * R * 0.99, 0.5, 8, 160), basic(roof.glow), center.x, rimY + Math.cos(opening) * roof.height * 0.99, center.z);
    edge.rotation.x = Math.PI / 2;
    s.group.add(edge);
  }
  if (roof.ring && !opening) {
    const th = 0.95;
    const halo = mesh(new THREE.TorusGeometry(Math.sin(th) * R * 0.97, 0.6, 8, 160), basic(roof.ring), center.x, rimY + Math.cos(th) * roof.height * 0.97, center.z);
    halo.rotation.x = Math.PI / 2;
    s.group.add(halo);
    const sky = mesh(new THREE.CircleGeometry(R * 0.14, 48), new THREE.MeshBasicMaterial({ color: roof.ring, side: THREE.DoubleSide }), center.x, rimY + roof.height * 0.975, center.z);
    sky.rotation.x = Math.PI / 2;
    s.group.add(sky);
  }
  if (roof.beams) {
    // 屋根に沿う鋼鉄の梁と、壁を下りる柱、梁をつなぐ輪。
    const steel = new Props();
    const beamMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (let b = 0; b < roof.beams; b++) {
      const ph = (b / roof.beams) * Math.PI * 2;
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, k) => onRoof((k / 12) * (Math.PI / 2), ph)));
      steel.add(new THREE.TubeGeometry(curve, 24, 0.9, 6), roof.line, 0, 0, 0);
      const p = onRoof(Math.PI / 2, ph);
      steel.add(new THREE.BoxGeometry(1.6, rimY, 1.6), roof.line, p.x, rimY / 2, p.z, { ry: -ph });
    }
    for (const th of [0.5, 1.0]) {
      const ringBeam = new THREE.TorusGeometry(Math.sin(th) * R * 0.98, 0.7, 6, 120);
      steel.add(ringBeam, roof.line, center.x, rimY + Math.cos(th) * roof.height * 0.98, center.z, { rx: Math.PI / 2 });
    }
    s.group.add(steel.mesh(beamMat));
    // 照明の列。
    const lamps = new Props();
    for (let b = 0; b < roof.beams * 2; b++) {
      const p = onRoof(0.7, ((b + 0.5) / (roof.beams * 2)) * Math.PI * 2, 0.96);
      lamps.add(new THREE.BoxGeometry(2.4, 0.5, 2.4), roof.glow, p.x, p.y, p.z);
    }
    s.group.add(lamps.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
  }
}

/** 外野フェンスの広告（架空の会社と、作者のアプリ）。3区間ずつ1枚、バックスクリーンの前は空ける。logo はアプリのアイコン（左端に置く）。 */
const ADS: { text: string; bg: string; fg: string; logo?: string }[] = [
  { text: 'そらいろ銀行', bg: '#1565c0', fg: '#ffffff' },
  { text: 'ハヤブサ急便', bg: '#ffffff', fg: '#2e7d32' },
  { text: 'まんぷく食堂', bg: '#c62828', fg: '#fff3c4' },
  { text: 'スターライト電機', bg: '#212121', fg: '#ffd54f' },
  { text: 'NemuChart', bg: '#283593', fg: '#e8eaf6', logo: nemuchartLogo },
  { text: '山手線ランナー', bg: '#9acd32', fg: '#1b3a1b', logo: yamanoteRunnerLogo },
  { text: 'ひだまり保険', bg: '#ffb300', fg: '#3e2723' },
  { text: 'みなと鉄道', bg: '#00897b', fg: '#ffffff' },
  { text: 'くもり堂', bg: '#f5f5f5', fg: '#6a1b9a' }
];
/** 広告を縦に並べた1枚の絵（1枚の高さ H）。 */
function adTexture(H: number): THREE.CanvasTexture {
  const atlas = canvasTexture(512, H * ADS.length, (g) => {
    ADS.forEach((ad, k) => {
      g.fillStyle = ad.bg;
      g.fillRect(0, k * H, 512, H);
      g.fillStyle = ad.fg;
      g.font = '900 78px "Hiragino Sans", "Noto Sans JP", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      // アイコンのある広告は、文字を右に寄せる。
      if (ad.logo) g.fillText(ad.text, (LOGO.x + LOGO.size + 512) / 2, k * H + H / 2 + 4, 512 - LOGO.size - LOGO.x * 3);
      else g.fillText(ad.text, 256, k * H + H / 2 + 4, 470);
    });
  });
  // アイコンは読み込めたら、角を丸めて左端に描き足す。
  ADS.forEach((ad, k) => {
    if (!ad.logo) return;
    const img = new Image();
    img.onload = () => {
      const g = (atlas.image as HTMLCanvasElement).getContext('2d')!;
      const y = k * H + (H - LOGO.size) / 2;
      g.save();
      g.beginPath();
      g.roundRect(LOGO.x, y, LOGO.size, LOGO.size, LOGO.size * 0.22);
      g.clip();
      g.drawImage(img, LOGO.x, y, LOGO.size, LOGO.size);
      g.restore();
      atlas.needsUpdate = true;
    };
    img.src = ad.logo;
  });
  return atlas;
}

let adAtlas: THREE.CanvasTexture | null = null;
const LOGO = { x: 16, size: 128 };
function fenceAds(group: THREE.Group, arc: P2[], front: P2[], segHeight: (i: number) => number) {
  const H = 160;
  adAtlas ??= adTexture(H);
  const pos: number[] = [];
  const uv: number[] = [];
  const y0 = 0.35;
  let k = 0;
  for (let i = 0; i + 3 <= OUTFIELD_SEGMENTS; i += 3) {
    if (Math.abs(arc[i].x) < BACKSCREEN_HALF + 2 || Math.abs(arc[i + 3].x) < BACKSCREEN_HALF + 2) continue;
    // 高さの違う壁にまたがる所と、石垣のような高い壁（広告を貼らない）は空ける。
    const height = segHeight(i);
    if (height > 5 || segHeight(i + 1) !== height || segHeight(i + 2) !== height) continue;
    const y1 = height - 0.35;
    const ad = k++ % ADS.length;
    const v0 = 1 - (ad + 1) / ADS.length;
    const v1 = 1 - ad / ADS.length;
    for (let t = 0; t < 3; t++) {
      const a = front[i + t];
      const b = front[i + t + 1];
      // 外野の弧は左翼から右翼へ並ぶ。球場は左右反転して描くので、この向きに貼るとグラウンドから読める。
      const u0 = t / 3;
      const u1 = (t + 1) / 3;
      pos.push(a.x, y0, a.z, b.x, y0, b.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, a.x, y1, a.z);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: adAtlas, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
}

/**
 * ベンチ（ダッグアウト）：ファウル地域の壁に背をつけた、屋根つきの小屋。side は 1 = 一塁側、-1 = 三塁側。
 * 屋根の下に、長椅子、グラウンド側の手すり、バット立てとヘルメット棚、給水器、控えの選手と首脳陣を置く。
 */
function dugout(group: THREE.Group, park: Park, look: Look, side: 1 | -1) {
  const s = Math.SQRT1_2;
  const out = park.foul.side - DUGOUT.depth / 2;
  const cx = side * (DUGOUT.along + out) * s;
  const cz = (DUGOUT.along - out) * s;
  // 小屋の向き：x がファウルラインに沿う向き、z がグラウンド側（両側とも口がグラウンドを向く）。
  const ry = dugoutYaw(side);
  const props = new Props();
  const glow = new Props();
  const L = DUGOUT.length;
  const D = DUGOUT.depth;
  const H = 2.35;
  const back = -D / 2;
  const front = D / 2;
  const PAD = '#2f5a96';
  const STEEL = '#c9ced4';
  const place = (target: Props, geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) =>
    target.add(geo, color, cx + x * Math.cos(ry) + z * Math.sin(ry), y, cz - x * Math.sin(ry) + z * Math.cos(ry), { ry });
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) => place(props, new THREE.BoxGeometry(w, h, d), color, x, y, z);
  const pole = (r: number, h: number, color: string, x: number, y: number, z: number) => place(props, new THREE.CylinderGeometry(r, r, h, 8), color, x, y, z);
  const helmet = (x: number, y: number, z: number) => place(props, new THREE.SphereGeometry(0.13, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#1d2433', x, y, z);

  // 床：コンクリートと、スパイクで歩くところのゴムマット。出入り口には踏み段。
  box(L, 0.04, D, '#7a7f84', 0, 0.02, 0);
  box(L - 0.3, 0.03, 1.15, '#2f5d46', 0, 0.05, 0.45);
  for (const e of [-1, 1]) box(1.5, 0.12, 0.5, '#6f7276', e * (L / 2 - 0.95), 0.06, front + 0.25);

  // 屋根：厚みのある屋根板、球場の色の鼻隠しと白い線、ぶつかっても痛くない縁のパッド、裏の照明。
  box(L + 0.5, 0.16, D + 0.65, look.wall, 0, H + 0.08, 0.17);
  box(L + 0.5, 0.36, 0.1, look.rim, 0, H + 0.02, front + 0.48);
  box(L + 0.5, 0.05, 0.11, '#f5f5f0', 0, H + 0.04, front + 0.48);
  box(L + 0.3, 0.16, 0.2, PAD, 0, H - 0.16, front + 0.32);
  box(L, 0.03, D, '#d9dce0', 0, H - 0.015, 0);
  for (let x = -L / 2 + 1.5; x < L / 2; x += 3) place(glow, new THREE.BoxGeometry(1.5, 0.03, 0.16), '#fff4cf', x, H - 0.04, 0.2);
  // 屋根の柱にはパッドを巻く。
  for (const x of [-L / 2 + 0.2, -L / 6, L / 6, L / 2 - 0.2]) {
    box(0.14, H, 0.14, STEEL, x, H / 2, front - 0.05);
    box(0.24, 1.5, 0.24, PAD, x, 0.85, front - 0.05);
  }

  // 奥の壁と袖の壁。壁の下半分はパッド。
  box(L, H, 0.12, '#6f7c8c', 0, H / 2, back + 0.06);
  for (const e of [-1, 1]) box(0.22, H, D, look.wall, (e * L) / 2, H / 2, 0);
  for (let x = -L / 2 + 0.75; x < L / 2 - 0.4; x += 1.25) box(1.17, 0.95, 0.08, PAD, x, 0.75, back + 0.16);

  // 奥の壁の掛けもの：打順表のホワイトボード、時計、ブルペンへの電話。
  box(2.2, 0.8, 0.05, '#8a9099', 0.2, 1.72, back + 0.15);
  box(2.08, 0.68, 0.05, '#f2f2ee', 0.2, 1.72, back + 0.18);
  for (let i = 0; i < 6; i++) box(1.1 + (i % 3) * 0.28, 0.035, 0.02, '#2a3a55', 0.05, 1.96 - i * 0.095, back + 0.215);
  place(props, new THREE.CylinderGeometry(0.2, 0.2, 0.04, 16).rotateX(Math.PI / 2), '#f5f5f0', 2.2, 1.85, back + 0.15);
  box(0.03, 0.16, 0.02, '#20242b', 2.2, 1.9, back + 0.18);
  box(0.13, 0.03, 0.02, '#20242b', 2.25, 1.85, back + 0.18);
  box(0.22, 0.3, 0.09, '#b3261e', -1.75, 1.6, back + 0.16);

  // 長椅子：クッションと背もたれ。その前に身を乗り出す選手がつかまる手すり。
  const benchL = L - 5.2;
  const benchX = -0.1;
  box(benchL, 0.1, 0.5, '#33373e', benchX, 0.42, back + 0.55);
  box(benchL, 0.07, 0.46, look.rim, benchX, 0.5, back + 0.55);
  box(benchL, 0.42, 0.07, look.rim, benchX, 0.78, back + 0.27);
  for (let x = benchX - benchL / 2 + 0.2; x <= benchX + benchL / 2; x += 1.5) box(0.07, 0.42, 0.38, STEEL, x, 0.21, back + 0.55);

  // グラウンド側の手すり：下は金網の腰板、上はパッド。両端は出入り口であける。
  const railL = L - 3.8;
  box(railL, 0.12, 0.16, PAD, 0, 1.18, front);
  box(railL, 0.05, 0.05, STEEL, 0, 0.62, front);
  for (let x = -railL / 2; x <= railL / 2 + 0.01; x += railL / 6) pole(0.035, 1.12, STEEL, x, 0.56, front);
  for (let x = -railL / 2 + 0.2; x < railL / 2; x += 0.2) pole(0.008, 0.6, '#8d949c', x, 0.32, front);

  // バット立て：板の穴にバットを差して、右打ち用と左打ち用を分ける。
  const rackX = L / 2 - 1.5;
  box(2.2, 0.06, 0.3, '#7a5a3a', rackX, 0.82, back + 0.34);
  box(2.2, 0.06, 0.3, '#7a5a3a', rackX, 0.1, back + 0.34);
  for (const e of [-1, 1]) box(0.06, 0.82, 0.3, '#5f4630', rackX + e * 1.1, 0.46, back + 0.34);
  for (let i = 0; i < 16; i++) {
    const color = i % 5 === 3 ? '#2a2019' : i % 5 === 1 ? '#8a5a30' : '#d9a35f';
    place(props, new THREE.CylinderGeometry(0.03, 0.018, 0.84, 6), color, rackX - 1 + i * 0.133, 0.55, back + 0.3 + (i % 2) * 0.09);
  }

  // ヘルメット棚：2段の棚に並べる。
  const shelfX = -L / 2 + 1.5;
  for (const y of [0.82, 1.3]) {
    box(2.2, 0.05, 0.34, '#59606b', shelfX, y, back + 0.3);
    for (let x = shelfX - 0.95; x <= shelfX + 0.95; x += 0.32) helmet(x, y + 0.025, back + 0.3);
  }
  for (const e of [-1, 1]) box(0.05, 1.3, 0.34, '#59606b', shelfX + e * 1.1, 0.65, back + 0.3);

  // 給水器、紙コップ、ボールのかご、バッグ、タオル、ごみ箱。
  box(0.7, 0.72, 0.42, '#d7dade', L / 2 - 3.15, 0.36, back + 0.42);
  pole(0.15, 0.4, '#e86a17', L / 2 - 3.32, 0.92, back + 0.42);
  box(0.1, 0.04, 0.02, '#e8e8e8', L / 2 - 3.32, 0.8, back + 0.58);
  pole(0.04, 0.3, '#f5f5f0', L / 2 - 2.98, 0.87, back + 0.42);
  pole(0.24, 0.5, '#3f4650', L / 2 - 0.5, 0.3, front - 0.5);
  place(props, new THREE.SphereGeometry(0.21, 8, 5), '#f4f1e8', L / 2 - 0.5, 0.56, front - 0.5);
  box(0.95, 0.3, 0.32, '#22344f', -L / 2 + 1.4, 0.2, front - 0.55);
  box(0.42, 0.56, 0.42, '#3a3f46', -L / 2 + 0.5, 0.3, front - 0.45);
  for (const x of [-2.5, -0.9, 1.3, 2.6]) box(0.34, 0.34, 0.03, '#f2f0ea', x, 1.08, front + 0.1);

  // 控えの選手と監督は、試合の表示（render/view.ts）がチームのユニフォームでベンチに座らせる。

  // 屋根の裏の照明が中を照らす（影を描かないので、日の当たらない側のベンチが真っ暗にならないように）。
  const lamp = new THREE.PointLight('#fff1d6', 7, 7.5, 1.2);
  lamp.position.set(cx - 0.4 * Math.sin(ry), H - 0.35, cz - 0.4 * Math.cos(ry));
  group.add(lamp);
  group.add(props.mesh());
  group.add(glow.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
}

/**
 * 屋外の球場の外まわり：外壁の柱と窓、まわりの広場（舗装・街灯・行き交う人・屋台）、入場ゲート、駐車場。
 * 広場は観客席の後ろの壁に沿って、PLAZA m の幅でぐるりと囲む。
 */
const PLAZA = 13;
function outside(s: Shell) {
  const outline = s.rim.map((r) => r.p);
  const n = outline.length;
  const props = new Props();
  const glow = new Props();
  const backColor = '#' + new THREE.Color(s.look.back).multiplyScalar(0.82).getHexString();

  // 外壁：各階の窓の帯（約5 m ごと）と、一定の間隔の柱。
  const face = offsetLoop(outline, 0.12);
  const glass = new Quads();
  const dark = new THREE.Color('#2b3846');
  const FLOOR = 5;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const top = Math.min(s.rim[i].top, s.rim[j].top);
    for (let y0 = 3; y0 + 1.3 < top - 1.5; y0 += FLOOR) {
      const y1 = y0 + 1.3;
      glass.quad({ x: face[i].x, y: y0, z: face[i].z }, { x: face[j].x, y: y0, z: face[j].z }, { x: face[j].x, y: y1, z: face[j].z }, { x: face[i].x, y: y1, z: face[i].z }, dark);
    }
  }
  s.group.add(new THREE.Mesh(glass.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })));
  const pillarLine = offsetLoop(outline, 0.45);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = pillarLine[i];
    const b = pillarLine[j];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (let t = 0; t < len; t += 7.5) {
      const f = t / len;
      const top = s.rim[i].top + (s.rim[j].top - s.rim[i].top) * f;
      props.add(new THREE.BoxGeometry(0.9, top, 0.9), backColor, a.x + (b.x - a.x) * f, top / 2, a.z + (b.z - a.z) * f, { ry: yaw });
    }
  }

  // 広場の舗装。
  const paving = new Quads();
  const plazaIn = offsetLoop(outline, 0.2);
  const plazaOut = offsetLoop(outline, PLAZA);
  paving.ribbon(plazaIn, plazaOut, () => 0.03, () => 0.03);
  s.group.add(new THREE.Mesh(paving.geometry(), decal('#cdc5b4', 1)));

  // 広場の道（人が歩く筋）を、長さで測れる折れ線にしておく。
  const lane = (d: number) => {
    const line = offsetLoop(outline, d);
    line.push(line[0]);
    const acc = [0];
    for (let i = 1; i < line.length; i++) acc.push(acc[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
    return { line, acc, length: acc[acc.length - 1] };
  };
  const pointOn = (l: ReturnType<typeof lane>, d: number) => {
    const t = ((d % l.length) + l.length) % l.length;
    let lo = 0;
    let hi = l.acc.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (l.acc[mid] <= t) lo = mid;
      else hi = mid;
    }
    const f = (t - l.acc[lo]) / (l.acc[hi] - l.acc[lo] || 1);
    const a = l.line[lo];
    const b = l.line[hi];
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  };

  // 街灯：広場の外寄りに等間隔で。
  const lamps = lane(PLAZA - 1.5);
  for (let d = 0; d < lamps.length; d += 16) {
    const p = pointOn(lamps, d);
    props.add(new THREE.CylinderGeometry(0.1, 0.14, 6, 6), '#4a4f57', p.x, 3, p.z);
    props.add(new THREE.BoxGeometry(0.9, 0.18, 0.4), '#4a4f57', p.x, 6.05, p.z, { ry: p.yaw });
    glow.add(new THREE.BoxGeometry(0.7, 0.08, 0.3), '#fff4cf', p.x, 5.93, p.z, { ry: p.yaw });
  }

  // 入場ゲート：本塁の後ろ、一塁側・三塁側の角、左翼・右翼の後ろ。ゲートの両脇に屋台を並べる。
  const gates = [n - 3, n - 4, n - 1, Math.round(n * 0.27), Math.round(n * 0.73)].map((i) => {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    const f = i === n - 3 ? 0.5 : 0;
    const p = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
    const l = Math.hypot(p.x - s.center.x, p.z - s.center.z) || 1;
    return { p, out: { x: (p.x - s.center.x) / l, z: (p.z - s.center.z) / l } };
  });
  const awnings = ['#e53935', '#fdd835', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa'];
  gates.forEach(({ p, out }, g) => {
    const yaw = Math.atan2(out.x, out.z);
    const side = { x: out.z, z: -out.x };
    const at = (along: number, across: number) => ({ x: p.x + out.x * along + side.x * across, z: p.z + out.z * along + side.z * across });
    for (const e of [-1, 1]) {
      const q = at(1.5, e * 4.5);
      props.add(new THREE.BoxGeometry(1.1, 7, 1.1), s.look.rim, q.x, 3.5, q.z, { ry: yaw });
    }
    const top = at(1.5, 0);
    props.add(new THREE.BoxGeometry(10.2, 1.4, 1.2), s.look.wall, top.x, 7.3, top.z, { ry: yaw });
    const area = p.z > s.center.z ? (p.x < 0 ? 'レフト側' : 'ライト側') : Math.abs(p.x) < 12 ? 'ネット裏' : p.x < 0 ? '三塁側' : '一塁側';
    gateDetail({ group: s.group, props, glow, rim: s.look.rim, wall: s.look.wall }, at, yaw, g + 1, area);
    // 屋台：ゲートの両脇に3軒ずつ、色とりどりのひさし。
    for (const e of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const q = at(6.5, e * (11.5 + k * 3.6));
        const c = awnings[(g * 6 + k * 2 + (e > 0 ? 1 : 0)) % awnings.length];
        props.add(new THREE.BoxGeometry(2.8, 2.1, 1.8), '#f2efe9', q.x, 1.05, q.z, { ry: yaw });
        props.add(new THREE.BoxGeometry(3.1, 0.12, 1.2), c, q.x - out.x * 1.2, 2.25, q.z - out.z * 1.2, { ry: yaw, rx: -0.35 });
        props.add(new THREE.BoxGeometry(2.4, 0.5, 0.06), c, q.x - out.x * 0.93, 2.6, q.z - out.z * 0.93, { ry: yaw });
      }
    }
  });

  // 広場の小物：のぼり旗、自動販売機、ごみ箱、ベンチ。ゲートの前はあける。
  const nearGate = (x: number, z: number, r: number) => gates.some(({ p }) => Math.hypot(p.x - x, p.z - z) < r);
  const flagsLine = lane(PLAZA - 3);
  const flagColors = [s.look.rim, s.look.pole, '#ffffff'];
  for (let d = 4, k = 0; d < flagsLine.length; d += 11, k++) {
    const p = pointOn(flagsLine, d);
    if (!nearGate(p.x, p.z, 24)) bannerFlag(props, p.x, p.z, p.yaw + Math.PI / 2, flagColors[k % flagColors.length]);
  }
  const wallSide = lane(1.3);
  const drinks = ['#d7263d', '#1b6fd1', '#f2f2f2', '#2e9e5b'];
  for (let d = 8, k = 0; d < wallSide.length; d += 19, k++) {
    const p = pointOn(wallSide, d);
    if (nearGate(p.x, p.z, 24)) continue;
    const q = pointOn(wallSide, d + 1.2);
    vendingMachine(props, glow, p.x, p.z, p.yaw + Math.PI / 2, drinks[k % drinks.length]);
    vendingMachine(props, glow, q.x, q.z, q.yaw + Math.PI / 2, drinks[(k + 1) % drinks.length]);
    const bins = pointOn(wallSide, d + 3.2);
    trashBins(props, bins.x, bins.z, bins.yaw + Math.PI / 2);
    const seat = pointOn(lane(PLAZA - 4.5), d + 6);
    bench(props, seat.x, seat.z, seat.yaw + Math.PI / 2);
  }

  // 駐車場：一塁側・三塁側の角の外。白線と、とめてある車。
  if (s.look.parking !== false) {
    const lot = new Quads();
    const lines = new Quads();
    const asphalt = new THREE.Color('#4b4e54');
    const white = new THREE.Color('#e8e8e8');
    const carColors = ['#f5f5f5', '#212121', '#9e9e9e', '#c62828', '#1565c0', '#eeeeee', '#455a64', '#8d6e63', '#2e7d32', '#fbc02d'];
    for (const i of [n - 4, n - 1]) {
      const p = outline[i];
      const l = Math.hypot(p.x - s.center.x, p.z - s.center.z) || 1;
      const out = { x: (p.x - s.center.x) / l, z: (p.z - s.center.z) / l };
      const side = { x: out.z, z: -out.x };
      const yaw = Math.atan2(out.x, out.z);
      const at = (along: number, across: number, y = 0.02) => ({ x: p.x + out.x * along + side.x * across, y, z: p.z + out.z * along + side.z * across });
      const [a0, a1, w] = [PLAZA + 4, PLAZA + 30, 20];
      lot.quad(at(a0, -w), at(a0, w), at(a1, w), at(a1, -w), asphalt);
      // 2列の駐車枠（列ごとに向かい合わせ）。
      for (const row of [a0 + 6, a0 + 19]) {
        for (let k = -w + 1.5; k <= w - 1.5; k += 2.8) {
          lines.quad(at(row - 2.6, k - 0.06, 0.04), at(row - 2.6, k + 0.06, 0.04), at(row + 2.6, k + 0.06, 0.04), at(row + 2.6, k - 0.06, 0.04), white);
          if (k + 2.8 > w - 1.5 || Math.random() < 0.25) continue;
          const c = at(row, k + 1.4);
          const color = carColors[Math.floor(Math.random() * carColors.length)];
          props.add(new THREE.BoxGeometry(1.75, 0.75, 4.2), color, c.x, 0.55, c.z, { ry: yaw });
          props.add(new THREE.BoxGeometry(1.55, 0.6, 2.2), '#37474f', c.x, 1.2, c.z, { ry: yaw });
        }
      }
    }
    s.group.add(new THREE.Mesh(lot.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1 })));
    s.group.add(new THREE.Mesh(lines.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 })));
  }
  s.group.add(props.mesh());
  s.group.add(glow.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));

  // 行き交う人：広場の3本の筋を、思い思いの速さで右回り・左回りに歩く。ゲートの前には立ち止まっている人も。
  const lanes = [3.5, 6.5, 9.5].map(lane);
  const WALKERS = 240;
  const STANDING = 90;
  // 改札を通る人：ゲートごとに6レーン×5人。いちばん端のレーンは出ていく人。
  const FLOW_LANES = 6;
  const FLOW_LANE = 5;
  const FLOW = gates.length * FLOW_LANES * FLOW_LANE;
  const total = WALKERS + STANDING + FLOW;
  const bodyMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.24, 1.15, 6).translate(0, 0.62, 0), new THREE.MeshLambertMaterial(), total);
  const headMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.14, 1).translate(0, 1.36, 0), new THREE.MeshLambertMaterial(), total);
  const shirts = ['#e53935', '#1e88e5', '#fdd835', '#ffffff', '#212121', '#43a047', '#ff7043', '#8e24aa', '#90a4ae', '#f48fb1', s.look.rim];
  const skins = ['#f1c9a5', '#e8b996', '#d9a47c', '#f6d7bd'];
  const color = new THREE.Color();
  const walkers = Array.from({ length: WALKERS }, (_, k) => ({ lane: lanes[k % 3], d: Math.random() * lanes[k % 3].length, v: (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 0.6), k: 0.9 + Math.random() * 0.2 }));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  for (let k = 0; k < total; k++) {
    bodyMesh.setColorAt(k, color.set(shirts[Math.floor(Math.random() * shirts.length)]));
    headMesh.setColorAt(k, color.set(skins[Math.floor(Math.random() * skins.length)]));
    if (k < WALKERS || k >= WALKERS + STANDING) continue;
    // 立ち止まっている人：ゲートの脇と屋台の前に集まる（改札の前はあける）。
    const { p, out } = gates[k % gates.length];
    const across = (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 12);
    const along = 8.5 + Math.random() * 3.5;
    const x = p.x + out.x * along + out.z * across;
    const z = p.z + out.z * along - out.x * across;
    const size = 1.15 + Math.random() * 0.2;
    m.compose(v.set(x, 0, z), q.setFromAxisAngle(up, Math.random() * Math.PI * 2), sc.set(size, size, size));
    bodyMesh.setMatrixAt(k, m);
    headMesh.setMatrixAt(k, m);
  }
  for (const mesh of [bodyMesh, headMesh]) {
    mesh.frustumCulled = false;
    s.group.add(mesh);
  }
  return (_dt: number, time: number) => {
    walkers.forEach((w, k) => {
      const p = pointOn(w.lane, w.d + w.v * time);
      const bob = Math.abs(Math.sin(time * 7 * Math.abs(w.v) + k)) * 0.05;
      m.compose(v.set(p.x, bob, p.z), q.setFromAxisAngle(up, p.yaw + (w.v < 0 ? Math.PI : 0)), sc.set(1.25 * w.k, 1.25 * w.k, 1.25 * w.k));
      bodyMesh.setMatrixAt(k, m);
      headMesh.setMatrixAt(k, m);
    });
    // 改札：列に並んで少しずつ進み、奥の入口へ消える。端のレーンは出てきて広場へ散る。
    const span = 11;
    gates.forEach(({ p, out }, g) => {
      const yaw = Math.atan2(out.x, out.z);
      for (let l = 0; l < FLOW_LANES; l++) {
        const leaving = l === FLOW_LANES - 1;
        for (let k = 0; k < FLOW_LANE; k++) {
          const i = WALKERS + STANDING + (g * FLOW_LANES + l) * FLOW_LANE + k;
          const step = 0.42 * time + Math.sin(time * 0.8 + l) * 0.5 + (k * span) / FLOW_LANE + l * 1.7 + g * 3;
          const t = (((step % span) + span) % span) / span;
          // t は 0（広場の端）→1（入口）。入口と広場の端では小さくして消す。
          const along = leaving ? 0.6 + t * (span - 0.6) : span - t * (span - 0.6);
          const across = -3.75 + l * 1.5 + Math.sin(k * 3.1) * 0.12;
          const fade = Math.min(1, Math.min(t, 1 - t) * 9) * 1.2;
          m.compose(v.set(p.x + out.x * along + out.z * across, 0, p.z + out.z * along - out.x * across), q.setFromAxisAngle(up, yaw + (leaving ? 0 : Math.PI)), sc.setScalar(Math.max(0.001, fade)));
          bodyMesh.setMatrixAt(i, m);
          headMesh.setMatrixAt(i, m);
        }
      }
    });
    bodyMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
  };
}

/** マイカイ：外の木立ち、バックスクリーンの上の植え込み、ところどころの観客席の花壇。 */
function greenery(s: Shell) {
  const props = new Props();
  // 観客席の後ろを木立ちで囲む。
  for (let i = 0; i < s.rim.length; i += 1) {
    const { p } = s.rim[i];
    const l = Math.hypot(p.x - s.center.x, p.z - s.center.z) || 1;
    const ux = (p.x - s.center.x) / l;
    const uz = (p.z - s.center.z) / l;
    for (let k = 0; k < 2; k++) {
      // 外まわりの広場（outside）の先に植える。
      const d = 15 + k * 7 + Math.random() * 4;
      const h = 12 + Math.random() * 9;
      tree(props, p.x + ux * d + (Math.random() - 0.5) * 3, p.z + uz * d, h, Math.random() < 0.3 ? 'cone' : 'round', LEAVES[(i + k) % LEAVES.length]);
    }
  }
  // バックスクリーンの上と、観客席の上の段の花壇・植え込み。
  const top = s.rim[OUTFIELD_SEGMENTS / 2].top;
  const z0 = s.park.fence.center + 1.5;
  for (let x = -10; x <= 10; x += 2.5) props.add(new THREE.IcosahedronGeometry(1.3, 0), LEAVES[Math.round(Math.abs(x)) % LEAVES.length], x, top + 0.8, z0 + Math.random() * 6, { s: [1.2, 0.8, 1.2] });
  for (const x of [-9, -3, 3, 9]) tree(props, x, z0 + 9, 9, 'round', LEAVES[(x + 9) % 5]);
  for (let i = 2; i < s.rim.length - 1; i += 6) {
    const a = s.rim[i];
    const b = s.rim[i + 1];
    const yaw = Math.atan2(b.p.x - a.p.x, b.p.z - a.p.z);
    const x = (a.p.x + b.p.x) / 2;
    const z = (a.p.z + b.p.z) / 2;
    if (a.outfield && Math.abs(x) < 14) continue;
    props.add(new THREE.BoxGeometry(0.9, 0.7, 3.2), '#7b5a44', x, a.top + 0.35, z, { ry: yaw });
    for (const t of [-1, 0, 1]) props.add(new THREE.IcosahedronGeometry(0.75, 0), LEAVES[(i + t + 5) % 5], x + Math.sin(yaw) * t, a.top + 1.1, z + Math.cos(yaw) * t);
  }
  s.group.add(props.mesh());
}

/** 照明塔を、観客席の後ろの何か所かに立てる。 */
function lightTowers(s: Shell) {
  const props = new Props();
  const lamps = new Props();
  const at = [8, 22, 38, 52, OUTFIELD_SEGMENTS + 1, s.rim.length - 1];
  for (const i of at) {
    const { p, top } = s.rim[i];
    const h = top + 22;
    const face = Math.atan2(s.center.x - p.x, 40 - p.z);
    props.add(new THREE.CylinderGeometry(0.5, 0.8, h, 8), '#9aa3b2', p.x, h / 2, p.z);
    props.add(new THREE.BoxGeometry(7, 4.2, 0.6), '#3a4252', p.x, h + 1.6, p.z, { ry: face });
    lamps.add(new THREE.BoxGeometry(6.4, 3.6, 0.2), '#fff8dc', p.x + Math.sin(face) * 0.35, h + 1.6, p.z + Math.cos(face) * 0.35, { ry: face });
  }
  s.group.add(props.mesh());
  s.group.add(lamps.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
}

/** バックスクリーンに紋を描く。draw は 512×512 の中心を原点にして描く。 */
function emblem(s: Shell, draw: (g: CanvasRenderingContext2D) => void, size = 9) {
  const tex = canvasTexture(512, 512, (g) => {
    g.translate(256, 256);
    draw(g);
  });
  const sign = mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }), 0, 7.5, s.park.fence.center + 0.35);
  sign.rotation.y = Math.PI;
  s.group.add(sign);
}

const rimDeg = (s: Shell, i: number) => {
  const a = s.rim[i].p;
  const b = s.rim[(i + 1) % s.rim.length].p;
  return (Math.atan2(a.x + b.x, a.z + b.z) * 180) / Math.PI;
};

/** 石垣の模様（積んだ石の目地）。 */
let stoneTex: THREE.CanvasTexture | undefined;
function stoneTexture() {
  stoneTex ??= canvasTexture(256, 256, (g) => {
    const rng = (k: number) => ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1;
    g.fillStyle = '#7f7e76';
    g.fillRect(0, 0, 256, 256);
    let k = 0;
    for (let y = 0; y < 256; y += 32) {
      const shift = (y / 32) % 2 ? 24 : 0;
      for (let x = -48; x < 256; x += 48) {
        const t = rng(k++);
        g.fillStyle = `hsl(48, ${6 + t * 8}%, ${52 + t * 16}%)`;
        g.fillRect(x + shift + 2, y + 2, 44, 28);
      }
    }
  });
  stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
  return stoneTex;
}

/** 左翼の高い石垣：フェンスの面に石を積んだ模様を貼る（高さ 5m を超える壁）。 */
function onetarStoneWall(s: Shell) {
  const profile = s.park.fence.profile ?? [];
  const pos: number[] = [];
  const uv: number[] = [];
  let u = 0;
  for (let k = 0; k + 1 < profile.length; k++) {
    const { h } = profile[k];
    if (h <= 5) continue;
    const steps = 12;
    for (let t = 0; t < steps; t++) {
      const at = (f: number) => {
        const a = ((profile[k].a + (profile[k + 1].a - profile[k].a) * f) * Math.PI) / 180;
        const r = fenceDistance(a, s.park) - 0.07;
        return { x: Math.sin(a) * r, z: Math.cos(a) * r };
      };
      const p = at(t / steps);
      const q = at((t + 1) / steps);
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const u1 = u + len / 3;
      pos.push(p.x, 0, p.z, q.x, 0, q.z, q.x, h, q.z, p.x, 0, p.z, q.x, h, q.z, p.x, h, p.z);
      uv.push(u, 0, u1, 0, u1, h / 3, u, 0, u1, h / 3, u, h / 3);
      u = u1;
    }
  }
  if (!pos.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  s.group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: stoneTexture(), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
}

/** オネタールの低い中堅席を囲む石垣と、左右のスタンドの境に立つ櫓。 */
function onetarRamparts(s: Shell) {
  const stone = new THREE.Color('#a9aaa2');
  const wall = new Quads();
  const props = new Props();
  const centerSeg = (i: number) => s.rim[i].outfield && rimDeg(s, i) >= ONETAR_CENTER[0] && rimDeg(s, i) < ONETAR_CENTER[1];
  const towers: number[] = [];
  for (let i = 0; i < OUTFIELD_SEGMENTS; i++) {
    if (!centerSeg(i)) continue;
    if (!centerSeg(i - 1)) towers.push(i);
    if (!centerSeg(i + 1)) towers.push(i + 1);
    const a = s.rim[i];
    const b = s.rim[i + 1];
    if (Math.abs((a.p.x + b.p.x) / 2) < BACKSCREEN_HALF + 2) continue;
    wall.quad(
      { x: a.p.x, y: a.top, z: a.p.z },
      { x: b.p.x, y: b.top, z: b.p.z },
      { x: b.p.x, y: b.top + 2.2, z: b.p.z },
      { x: a.p.x, y: a.top + 2.2, z: a.p.z },
      stone
    );
    if (i % 3 === 0) props.add(new THREE.BoxGeometry(2.1, 0.9, 1.3), '#c2c2b9', a.p.x, a.top + 2.65, a.p.z);
  }
  s.group.add(new THREE.Mesh(wall.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  for (const i of towers) {
    const { p, top } = s.rim[i];
    const dx = p.x - s.center.x;
    const dz = p.z - s.center.z;
    const d = Math.hypot(dx, dz);
    const x = p.x + (dx / d) * 3;
    const z = p.z + (dz / d) * 3;
    const h = top + 4;
    props.add(new THREE.BoxGeometry(6.5, h, 6.5), '#a9aaa2', x, h / 2, z);
    props.add(new THREE.BoxGeometry(7.4, 3.2, 7.4), '#f0eee2', x, h + 1.6, z);
    props.add(new THREE.CylinderGeometry(5.5, 6.4, 2.8, 4), '#3c6363', x, h + 4.4, z, { ry: Math.PI / 4 });
    props.add(new THREE.BoxGeometry(4.3, 0.7, 0.15), '#4b6260', x, h + 1.5, z - 3.77);
  }
  s.group.add(props.mesh());
}

/** 右翼の水堀：水面のきらめき（ゆっくり動く光の帯）と、水に浮かぶ蓮の葉、堀を渡る木の橋。 */
function onetarMoat(s: Shell) {
  const from = ONETAR_CENTER[1];
  const props = new Props();
  const segs: number[] = [];
  for (let i = 0; i < OUTFIELD_SEGMENTS; i++) if (s.rim[i].outfield && rimDeg(s, i) >= from) segs.push(i);
  if (!segs.length) return;
  // 水堀はフェンスのすぐ外（ROW_DEPTH × 9 段ぶん）。フェンスの位置から外向きに測って置く。
  const width = 0.4 + 9 * ROW_DEPTH;
  const spot = (deg: number, out: number) => {
    const a = (deg * Math.PI) / 180;
    const r = fenceDistance(a, s.park) + out;
    return { x: Math.sin(a) * r, z: Math.cos(a) * r };
  };
  // 蓮の葉。
  for (let k = 0; k < 40; k++) {
    const deg = from + 2 + ((k * 37) % 100) / 100 * (43 - from - 2);
    const p = spot(deg, 1.2 + ((k * 53) % 100) / 100 * (width - 2.4));
    props.add(new THREE.CylinderGeometry(0.35 + (k % 3) * 0.12, 0.35 + (k % 3) * 0.12, 0.03, 10), k % 5 ? '#4f8a4a' : '#e9a9c0', p.x, 0.47, p.z);
  }
  // 右中間で堀を渡る朱色の橋（係員が外野へ出入りする）。
  const deg = 26;
  const a = (deg * Math.PI) / 180;
  const mid = spot(deg, width / 2);
  for (let t = 0; t <= 8; t++) {
    const f = t / 8;
    const p = spot(deg, 0.3 + f * (width - 0.6));
    const y = 2.4 + Math.sin(f * Math.PI) * 0.9;
    props.add(new THREE.BoxGeometry(2.2, 0.18, width / 8 + 0.1), '#8a5a3a', p.x, y, p.z, { ry: a });
    for (const side of [-1, 1]) props.add(new THREE.BoxGeometry(0.12, 0.9, 0.12), '#c0392b', p.x + Math.cos(a) * side * 1.05, y + 0.45, p.z - Math.sin(a) * side * 1.05);
  }
  props.add(new THREE.BoxGeometry(0.2, 2.6, 0.2), '#5b4033', mid.x, 1.3, mid.z);
  s.group.add(props.mesh());
  // 水面のきらめき：細い光の帯が水面をゆっくり流れる。
  const glints = new THREE.Group();
  const glintMat = new THREE.MeshBasicMaterial({ color: '#d9f3ff', transparent: true, opacity: 0.5, depthWrite: false });
  const items: { m: THREE.Mesh; deg: number; out: number; speed: number }[] = [];
  for (let k = 0; k < 24; k++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.06), glintMat);
    m.rotation.x = -Math.PI / 2;
    glints.add(m);
    items.push({ m, deg: from + (k / 24) * (45 - from), out: 0.8 + ((k * 31) % 100) / 100 * (width - 1.6), speed: 0.4 + (k % 4) * 0.15 });
  }
  s.group.add(glints);
  return (_dt: number, time: number) => {
    for (const g of items) {
      const d = from + ((g.deg - from + time * g.speed) % (45 - from));
      const p = spot(d, g.out);
      g.m.position.set(p.x, 0.47, p.z);
      g.m.rotation.z = -(d * Math.PI) / 180;
    }
  };
}

/** 観客席の後ろの壁の上に、旗を並べる（colors の色を交互に）。 */
function flags(s: Shell, colors: string[]) {
  const props = new Props();
  const cloth = new Quads();
  const flutter: { from: number }[] = [];
  let k = 0;
  for (let i = 0; i < s.rim.length; i += 3) {
    const { p, top, outfield } = s.rim[i];
    if (outfield && Math.abs(p.x) < 14) continue;
    props.add(new THREE.CylinderGeometry(0.08, 0.08, 6, 5), '#e0e0e0', p.x, top + 3, p.z);
    const c = new THREE.Color(colors[k++ % colors.length]);
    const yaw = Math.atan2(s.center.x - p.x, s.center.z - p.z) + Math.PI / 2;
    const dx = Math.sin(yaw) * 2.4;
    const dz = Math.cos(yaw) * 2.4;
    flutter.push({ from: cloth.pos.length });
    cloth.quad({ x: p.x, y: top + 5.9, z: p.z }, { x: p.x + dx, y: top + 5.9, z: p.z + dz }, { x: p.x + dx, y: top + 4.3, z: p.z + dz }, { x: p.x, y: top + 4.3, z: p.z }, c);
  }
  s.group.add(props.mesh());
  const geo = cloth.geometry();
  s.group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const base = Float32Array.from(pos.array as Float32Array);
  // 旗の先（ポールから離れた2点）だけを、上下に揺らす。
  return (_dt: number, time: number) => {
    flutter.forEach(({ from }, n) => {
      const wave = Math.sin(time * 3 + n) * 0.25;
      for (const v of [1, 2, 4]) (pos.array as Float32Array)[from + v * 3 + 1] = base[from + v * 3 + 1] + wave;
    });
    pos.needsUpdate = true;
  };
}

/** メリー：外野の向こうの観覧車。ゆっくり回る。 */
function ferrisWheel(s: Shell) {
  const R = 26;
  const hub = new THREE.Vector3(-70, R + 6, s.park.fence.center + 45);
  const stand = new Props();
  for (const side of [-1, 1]) {
    const foot = new THREE.Vector3(hub.x + side * 12, 0, hub.z);
    const len = foot.distanceTo(hub);
    stand.add(new THREE.CylinderGeometry(0.5, 0.7, len, 6), '#e0e0e8', (foot.x + hub.x) / 2, hub.y / 2, hub.z, { rz: Math.atan2(hub.x - foot.x, hub.y) * -1 });
  }
  s.group.add(stand.mesh());
  const wheel = new THREE.Group();
  wheel.position.copy(hub);
  // 本塁のほうを向ける。
  wheel.rotation.y = Math.atan2(-hub.x, -hub.z);
  const frame = new Props();
  frame.add(new THREE.TorusGeometry(R, 0.35, 6, 96), '#ffffff', 0, 0, 0);
  frame.add(new THREE.TorusGeometry(R * 0.55, 0.25, 6, 64), '#ffffff', 0, 0, 0);
  const n = 16;
  for (let i = 0; i < n; i++) frame.add(new THREE.BoxGeometry(0.25, R, 0.25), '#f2f2f2', Math.sin((i / n) * Math.PI * 2) * (R / 2), Math.cos((i / n) * Math.PI * 2) * (R / 2), 0, { rz: -(i / n) * Math.PI * 2 });
  wheel.add(frame.mesh());
  const colors = ['#e76f9a', '#f2b544', '#6cc3d5', '#9b7fd1'];
  const cars: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const car = mesh(new THREE.BoxGeometry(2.2, 2.4, 2.2), mat(colors[i % 4]), Math.sin((i / n) * Math.PI * 2) * R, Math.cos((i / n) * Math.PI * 2) * R - 1.5, 0);
    cars.push(car);
    wheel.add(car);
  }
  s.group.add(wheel);
  return (_dt: number, time: number) => {
    const a = time * 0.08;
    wheel.rotation.z = a;
    // ゴンドラは回っても下を向いたまま。
    cars.forEach((c, i) => {
      const t = (i / n) * Math.PI * 2;
      c.position.set(Math.sin(t) * R, Math.cos(t) * R - 1.5, 0);
      c.rotation.z = -a;
    });
  };
}

/** 万山：暗い客席に、ペンライトやスマホのような小さな明かり（ゆっくりまたたく）と、最上段の縁の常夜灯。 */
function darkStands(s: Shell) {
  const glow = canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,0.8)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const lightColors = ['#ffd27a', '#ffe9b0', '#b8962e', '#ffffff', '#9fd0ff'];
  // 小さな明かり：客の何人かに1つ、頭の上あたりに。
  const picked = s.seats.filter((_, i) => (i * 2654435761) % 1000 < 35);
  const n = picked.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const base = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const c = new THREE.Color();
  picked.forEach((seat, i) => {
    pos.set([seat.x, seat.y + 1.25, seat.z], i * 3);
    c.set(lightColors[i % lightColors.length]);
    base.set([c.r, c.g, c.b], i * 3);
    phase[i] = Math.random() * Math.PI * 2;
  });
  col.set(base);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: glow, size: 2.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  s.group.add(points);

  // 最上段の縁の常夜灯（バックスクリーンの上は空ける）。
  const lamps = new Props();
  s.rim.forEach(({ p, top, outfield }, i) => {
    if (i % 2 || (outfield && Math.abs(p.x) < 14)) return;
    lamps.add(new THREE.SphereGeometry(0.28, 8, 6), '#ffcf6b', p.x, top + 0.35, p.z);
  });
  s.group.add(lamps.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
  const halos = new Float32Array(s.rim.length * 3);
  let h = 0;
  s.rim.forEach(({ p, top, outfield }, i) => {
    if (i % 2 || (outfield && Math.abs(p.x) < 14)) return;
    halos.set([p.x, top + 0.35, p.z], h * 3);
    h++;
  });
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(halos.slice(0, h * 3), 3));
  const halo = new THREE.Points(haloGeo, new THREE.PointsMaterial({ map: glow, size: 3.2, color: '#ffb84a', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.frustumCulled = false;
  s.group.add(halo);

  const attr = geo.getAttribute('color') as THREE.BufferAttribute;
  return (_dt: number, time: number) => {
    for (let i = 0; i < n; i++) {
      const k = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.6 + phase[i]));
      col[i * 3] = base[i * 3] * k;
      col[i * 3 + 1] = base[i * 3 + 1] * k;
      col[i * 3 + 2] = base[i * 3 + 2] * k;
    }
    attr.needsUpdate = true;
  };
}

/** 花桜ドーム：ドームの中をゆっくり舞う花びら。 */
function sakura(s: Shell) {
  const N = 500;
  const pos = new Float32Array(N * 3);
  const drift = new Float32Array(N);
  const spread = s.radius * 0.8;
  for (let i = 0; i < N; i++) {
    pos[i * 3] = s.center.x + (Math.random() - 0.5) * 2 * spread;
    pos[i * 3 + 1] = 2 + Math.random() * 40;
    pos[i * 3 + 2] = s.center.z + (Math.random() - 0.5) * 2 * spread;
    drift[i] = Math.random() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const petal = canvasTexture(32, 32, (g) => {
    g.fillStyle = '#ffd0dd';
    g.beginPath();
    g.ellipse(16, 16, 13, 7, 0.6, 0, Math.PI * 2);
    g.fill();
  });
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: petal, size: 0.55, transparent: true, depthWrite: false, alphaTest: 0.3 }));
  points.frustumCulled = false;
  s.group.add(points);
  // バックスクリーンに大きな桜の紋。
  emblem(s, (g) => {
    for (let k = 0; k < 5; k++) {
      g.save();
      g.rotate((k / 5) * Math.PI * 2);
      g.fillStyle = '#f2b8c8';
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-120, -90, -80, -230, -18, -215);
      g.lineTo(0, -185);
      g.lineTo(18, -215);
      g.bezierCurveTo(80, -230, 120, -90, 0, 0);
      g.fill();
      g.restore();
    }
    g.fillStyle = '#c4687f';
    g.beginPath();
    g.arc(0, 0, 34, 0, Math.PI * 2);
    g.fill();
  });
  return (dt: number, time: number) => {
    for (let i = 0; i < N; i++) {
      pos[i * 3] += Math.sin(time * 0.7 + drift[i]) * 0.6 * dt;
      pos[i * 3 + 2] += Math.cos(time * 0.5 + drift[i]) * 0.4 * dt;
      pos[i * 3 + 1] -= (0.5 + 0.3 * Math.sin(drift[i])) * dt;
      if (pos[i * 3 + 1] < 0.2) pos[i * 3 + 1] = 40;
    }
    geo.getAttribute('position').needsUpdate = true;
  };
}

/** スマーリンズ：砂浜と海、帆の屋根、灯台、ヨット、ヤシの木。 */
function seaside(s: Shell) {
  const { center } = s;
  const beach = mesh(new THREE.CircleGeometry(s.radius + 14, 96), mat('#e9d6a6'), center.x, -0.05, center.z);
  beach.rotation.x = -Math.PI / 2;
  s.group.add(beach);
  const wave = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#2a8fc4';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 3;
    for (let y = 16; y < 256; y += 32) {
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + Math.sin((x / 256) * Math.PI * 4 + y) * 5);
      g.stroke();
    }
  });
  wave.wrapS = wave.wrapT = THREE.RepeatWrapping;
  wave.repeat.set(60, 60);
  const sea = mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ map: wave }), 0, -0.3, 300);
  sea.rotation.x = -Math.PI / 2;
  s.group.add(sea);
  // 波打ちぎわ。
  const foam = mesh(new THREE.RingGeometry(s.radius + 13, s.radius + 15.5, 96), basic('#ffffff', 0.7), center.x, -0.2, center.z);
  foam.rotation.x = -Math.PI / 2;
  s.group.add(foam);

  const props = new Props();
  // 内野席の上に、帆の形の屋根を並べる。
  const sails = new Quads();
  const white = new THREE.Color('#fbfdff');
  for (let i = OUTFIELD_SEGMENTS + 1; i < s.rim.length; i++) {
    const a = s.rim[i];
    const b = s.rim[(i + 1) % s.rim.length];
    const dx = b.p.x - a.p.x;
    const dz = b.p.z - a.p.z;
    const len = Math.hypot(dx, dz);
    for (let t = 4; t + 8 < len; t += 12) {
      const p = { x: a.p.x + (dx / len) * t, z: a.p.z + (dz / len) * t };
      const q = { x: a.p.x + (dx / len) * (t + 8), z: a.p.z + (dz / len) * (t + 8) };
      // グラウンド側（外向きの法線の逆）へ張り出す。
      const nx = -dz / len;
      const nz = dx / len;
      const tip = { x: p.x - nx * 9, y: a.top + 9, z: p.z - nz * 9 };
      props.add(new THREE.CylinderGeometry(0.18, 0.22, 12, 6), '#dfe8ee', p.x, a.top + 6, p.z);
      sails.quad({ x: p.x, y: a.top + 12, z: p.z }, { x: q.x, y: a.top + 1, z: q.z }, tip, tip, white);
    }
  }
  s.group.add(new THREE.Mesh(sails.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // 右翼の先の岬に灯台。
  const lh = { x: 62, z: s.park.fence.center + 60 };
  props.add(new THREE.DodecahedronGeometry(9, 0), '#8a8178', lh.x, 0, lh.z, { s: [1.3, 0.6, 1.1] });
  for (let k = 0; k < 6; k++) props.add(new THREE.CylinderGeometry(2.3 - k * 0.2, 2.5 - k * 0.2, 3.6, 16), k % 2 ? '#d84b3c' : '#fafafa', lh.x, 5 + k * 3.6, lh.z);
  props.add(new THREE.ConeGeometry(1.9, 2.6, 12), '#2e3b45', lh.x, 5 + 6 * 3.6 + 3.3, lh.z);
  // ヤシの木を浜に。
  for (let i = 0; i < 24; i++) {
    const a = -Math.PI * 0.42 + (i / 23) * Math.PI * 0.84 + (Math.random() - 0.5) * 0.04;
    const r = s.radius + 4 + Math.random() * 6;
    const x = center.x + Math.sin(a) * r;
    const z = center.z + Math.cos(a) * r;
    if (Math.hypot(x - lh.x, z - lh.z) < 16) continue;
    const h = 8 + Math.random() * 4;
    const lean = (Math.random() - 0.5) * 0.4;
    props.add(new THREE.CylinderGeometry(0.22, 0.35, h, 6), '#8b6b47', x, h / 2, z, { rz: lean });
    const tx = x - Math.sin(lean) * h * 0.5;
    for (let f = 0; f < 7; f++) props.add(new THREE.BoxGeometry(0.5, 0.08, 3.6), '#3e8b3a', tx + Math.sin((f / 7) * Math.PI * 2) * 1.5, h - 0.2, z + Math.cos((f / 7) * Math.PI * 2) * 1.5, { ry: (f / 7) * Math.PI * 2, rx: 0.35 });
  }
  s.group.add(props.mesh());
  const lamp = mesh(new THREE.CylinderGeometry(1.5, 1.5, 2, 12), basic('#fff3a8'), lh.x, 5 + 6 * 3.6 + 1, lh.z);
  s.group.add(lamp);
  const beam = mesh(new THREE.ConeGeometry(4, 40, 16, 1, true), basic('#fff6c4', 0.18), lh.x, 5 + 6 * 3.6 + 1, lh.z);
  beam.geometry.translate(0, -20, 0);
  beam.rotation.z = Math.PI / 2;
  const beamPivot = new THREE.Group();
  beamPivot.position.set(lh.x, 0, lh.z);
  beam.position.set(0, 5 + 6 * 3.6 + 1, 0);
  beamPivot.add(beam);
  s.group.add(beamPivot);
  // 沖のヨット。
  const boats: THREE.Group[] = [];
  for (let b = 0; b < 4; b++) {
    const boat = new THREE.Group();
    const p = new Props();
    p.add(new THREE.BoxGeometry(1.6, 0.8, 5), '#fafafa', 0, 0.3, 0);
    p.add(new THREE.CylinderGeometry(0.08, 0.08, 6, 5), '#cfd8dc', 0, 3.4, 0.3);
    const sail = new Quads();
    sail.quad({ x: 0, y: 6.3, z: 0.4 }, { x: 0, y: 0.9, z: 0.4 }, { x: 0, y: 0.9, z: -2.2 }, { x: 0, y: 0.9, z: -2.2 }, new THREE.Color(b % 2 ? '#a9dcf2' : '#ffffff'));
    boat.add(p.mesh(), new THREE.Mesh(sail.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    boat.position.set(-90 + b * 55 + Math.random() * 20, -0.2, s.park.fence.center + 90 + Math.random() * 80);
    boat.rotation.y = Math.random() * Math.PI * 2;
    boats.push(boat);
    s.group.add(boat);
  }
  return (_dt: number, time: number) => {
    wave.offset.set(time * 0.01, time * 0.006);
    beamPivot.rotation.y = time * 0.8;
    boats.forEach((boat, i) => {
      boat.position.y = -0.2 + Math.sin(time * 1.3 + i) * 0.15;
      boat.rotation.z = Math.sin(time * 0.9 + i * 2) * 0.05;
    });
  };
}

/** スコアボードの守備位置は、日本の球場の表示にならって数字（指名打者は D）で出す。 */
const BOARD_POSITION: Record<LineupPosition, string> = { P: '1', C: '2', '1B': '3', '2B': '4', '3B': '5', SS: '6', LF: '7', CF: '8', RF: '9', DH: 'D' };
const BOARD_FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Meiryo', sans-serif";
const LED = { white: '#f4f6f8', yellow: '#ffd23f', dim: '#2a323c', ball: '#3ee07a', strike: '#ffcc22', out: '#ff4b3e' };
/** 盤面のテクスチャの大きさ（px）と、球場に立てたときの幅（m）。 */
const BOARD_W = 2048;
const BOARD_H = 576;
const BOARD_SIZE = 50;
/** オネタールのスコアボードと同じ、グラウンドから盤面下端までの高さ（m）。 */
const BOARD_BOTTOM = 14.1;

/**
 * スコアボード。日本の球場のように、中堅のスタンドの上に横長の電光掲示板を載せる。
 * 中央にイニングスコアとBSO・打者と投手、左右に両チームの打順を出す。
 * 文字が左右反転しないよう、鏡像にした root の外に置く。
 */
export class Scoreboard {
  readonly object: THREE.Group;
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: THREE.CanvasTexture;
  private readonly dots: CanvasPattern | null;
  /** 盤面の裏から地面まで下ろす躯体（高さは球場ごとに変える）。 */
  private readonly base: THREE.Mesh;
  private last = '';
  private name = DEFAULT_PARK.nameJa;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = BOARD_W;
    this.canvas.height = BOARD_H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    // LED の粒に見えるよう、細かい格子を重ねる。
    const cell = document.createElement('canvas');
    cell.width = cell.height = 4;
    const c = cell.getContext('2d')!;
    c.fillStyle = 'rgba(0,0,0,0.2)';
    c.fillRect(3, 0, 1, 4);
    c.fillRect(0, 3, 4, 1);
    this.dots = this.canvas.getContext('2d')!.createPattern(cell, 'repeat');

    const w = BOARD_SIZE;
    const h = (w * BOARD_H) / BOARD_W;
    this.object = new THREE.Group();
    const board = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.texture }));
    board.rotation.y = Math.PI;
    board.position.set(0, h / 2, 0);
    this.object.add(board);
    const frame = new Props();
    // 盤面の枠と、上の笠木（かさぎ）。
    frame.add(new THREE.BoxGeometry(w + 1.4, h + 1.4, 1.4), '#1d232a', 0, h / 2, 0.75);
    frame.add(new THREE.BoxGeometry(w + 2.2, 0.5, 2.4), '#c9ced4', 0, h + 0.95, 0.9);
    // 盤面の下の帯（スタンドの最上段とのすき間を埋める）と、それを支える裏の躯体。
    frame.add(new THREE.BoxGeometry(w + 1.4, 1.6, 1.6), '#39424b', 0, -1.5, 0.8);
    frame.add(new THREE.BoxGeometry(w * 0.86, 1, 6), '#59636c', 0, -1, 3.6);
    // 両脇の柱。
    for (const x of [-(w / 2 + 1.1), w / 2 + 1.1]) frame.add(new THREE.BoxGeometry(0.8, h + 4, 1.8), '#2b333b', x, h / 2 - 1.1, 0.9);
    this.object.add(frame.mesh());
    // 裏から地面まで下ろす躯体（スタンドの外から見たときに浮いて見えないように）。
    this.base = mesh(new THREE.BoxGeometry(w * 0.86, 1, 5), mat('#59636c'), 0, 0, 3.8);
    this.object.add(this.base);
    this.object.position.set(0, 20, 130);
    this.draw(null);
  }

  /**
   * 球場に合わせて、名前と立てる位置を変える。
   * 高い中堅席やドームでは、低い盤面が隠れないようバックスクリーンの手前に取り付ける。
   */
  setStadium(s: Stadium) {
    this.name = s.park.nameJa;
    const { top, standTop, z } = s.scoreboard;
    const naturalBottom = Math.max(top + 2.4, standTop + 1);
    const boardZ = naturalBottom > BOARD_BOTTOM ? s.park.fence.center + 0.15 : z;
    this.object.position.set(0, BOARD_BOTTOM, boardZ);
    this.base.scale.y = BOARD_BOTTOM;
    this.base.position.y = -BOARD_BOTTOM / 2 - 1;
    this.last = '\u0000';
    this.update(null);
  }

  update(s: GameState | null) {
    const key = s
      ? JSON.stringify([
          s.teams.map((t) => [t.team.id, t.runsByInning, t.hits, t.errors ?? 0, t.battingIndex, t.lineup.map((b) => b.id), t.positions, t.pitcher.id, t.pitchCount]),
          s.inning,
          s.half,
          s.balls,
          s.strikes,
          s.outs,
          s.over
        ])
      : '';
    if (key === this.last) return;
    this.last = key;
    this.draw(s);
  }

  private draw(s: GameState | null) {
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#05080b';
    g.fillRect(0, 0, BOARD_W, BOARD_H);
    const panel = (x: number, y: number, w: number, h: number) => {
      g.fillStyle = '#0c1117';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#2b3542';
      g.lineWidth = 3;
      g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    };
    const text = (t: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', maxWidth?: number) => {
      g.font = `bold ${size}px ${BOARD_FONT}`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.shadowColor = color;
      g.shadowBlur = size * 0.07;
      g.fillText(t, x, y, maxWidth);
      g.shadowBlur = 0;
    };
    const lamp = (x: number, y: number, r: number, on: boolean, color: string) => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = on ? color : LED.dim;
      g.shadowColor = color;
      g.shadowBlur = on ? r * 0.9 : 0;
      g.fill();
      g.shadowBlur = 0;
    };

    const side = 380;
    const pad = 14;
    const cx = pad + side + pad;
    const cw = BOARD_W - 2 * cx;
    panel(pad, pad, side, BOARD_H - 2 * pad);
    panel(BOARD_W - pad - side, pad, side, BOARD_H - 2 * pad);
    panel(cx, pad, cw, BOARD_H - 2 * pad);

    if (!s) {
      text(this.name, BOARD_W / 2, BOARD_H / 2 - 30, 92, LED.yellow);
      text('WELCOME', BOARD_W / 2, BOARD_H / 2 + 70, 54, LED.white);
      this.finish(g);
      return;
    }

    // ---- 左右：両チームの打順 ----
    const bat = battingTeam(s);
    s.teams.forEach((t, i) => {
      const x = i === 0 ? pad : BOARD_W - pad - side;
      g.fillStyle = glowColor(t.team.colors);
      g.fillRect(x + 12, 26, side - 24, 6);
      text(t.team.shortName, x + side / 2, 66, 46, LED.white, 'center', side - 30);
      const rowH = 44;
      t.lineup.forEach((b, k) => {
        const y = 118 + k * rowH;
        const up = i === bat && k === t.battingIndex && !s.over;
        if (up) {
          g.fillStyle = 'rgba(255,210,63,0.16)';
          g.fillRect(x + 8, y - rowH / 2 + 2, side - 16, rowH - 4);
          g.fillStyle = LED.yellow;
          g.beginPath();
          g.moveTo(x + 16, y - 12);
          g.lineTo(x + 34, y);
          g.lineTo(x + 16, y + 12);
          g.fill();
        }
        text(BOARD_POSITION[t.positions[k]], x + 62, y, 36, LED.yellow);
        text(b.name, x + 100, y, 36, up ? LED.yellow : LED.white, 'left', side - 116);
      });
      const py = 118 + 9 * rowH + 8;
      g.fillStyle = '#2b3542';
      g.fillRect(x + 12, py - rowH / 2 - 2, side - 24, 2);
      text('P', x + 62, py + 4, 36, LED.yellow);
      text(t.pitcher.name, x + 100, py + 4, 36, LED.white, 'left', side - 116);
    });

    // ---- 中央：イニングスコア ----
    const cols = Math.max(9, s.innings, s.inning);
    const nameW = 250;
    const totalsW = 3 * 92;
    const innW = Math.min(78, (cw - 40 - nameW - totalsW) / cols);
    const gx = cx + 20 + nameW;
    const tx = cx + cw - 20 - totalsW;
    const headY = 50;
    const rowY = [128, 214];
    const cellH = 76;
    for (let c = 0; c < cols; c++) {
      const played = c < Math.max(s.innings, s.inning);
      text(String(c + 1), gx + (c + 0.5) * innW, headY, 34, played ? LED.white : '#59636c');
    }
    ['計', 'H', 'E'].forEach((h, k) => text(h, tx + (k + 0.5) * 92, headY, 34, k === 0 ? LED.yellow : LED.white));
    s.teams.forEach((t, row) => {
      const y = rowY[row];
      g.fillStyle = glowColor(t.team.colors);
      g.fillRect(cx + 22, y - 26, 10, 52);
      text(t.team.shortName, cx + 46, y, 50, LED.white, 'left', nameW - 40);
      for (let c = 0; c < cols; c++) {
        const x = gx + c * innW;
        g.fillStyle = '#121a23';
        g.fillRect(x + 3, y - cellH / 2 + 3, innW - 6, cellH - 6);
        const live = c + 1 === s.inning && row === bat && !s.over;
        const v = t.runsByInning[c];
        // 9回裏を守り切ったホームチームは、日本の球場と同じく「X」。
        const skipped = v === undefined && s.over && row === 1 && c + 1 === s.inning && s.half === 'top';
        const label = v !== undefined ? String(v) : live ? '0' : skipped ? 'X' : '';
        if (label) text(label, x + innW / 2, y + 2, Math.round(Math.min(58, innW * 0.8)), live ? LED.yellow : LED.white);
      }
      const totals = [score(s, row as 0 | 1), t.hits, t.errors ?? 0];
      totals.forEach((v, k) => {
        const x = tx + k * 92;
        g.fillStyle = k === 0 ? '#1f1a0a' : '#121a23';
        g.fillRect(x + 4, y - cellH / 2 + 3, 84, cellH - 6);
        text(String(v), x + 46, y + 2, 58, k === 0 ? LED.yellow : LED.white);
      });
    });

    // ---- 中央の下：BSO と、打者・投手 ----
    const lowY = 270;
    g.fillStyle = '#2b3542';
    g.fillRect(cx + 16, lowY, cw - 32, 3);
    const bso: [string, number, number, string][] = [
      ['B', s.balls, 3, LED.ball],
      ['S', s.strikes, 2, LED.strike],
      ['O', s.outs, 2, LED.out]
    ];
    bso.forEach(([l, n, max, color], k) => {
      const y = lowY + 62 + k * 80;
      text(l, cx + 64, y, 54, LED.white);
      for (let j = 0; j < max; j++) lamp(cx + 136 + j * 72, y, 26, j < n, color);
    });
    const ix = cx + 420;
    g.fillStyle = '#2b3542';
    g.fillRect(ix - 30, lowY + 22, 3, BOARD_H - pad - lowY - 40);
    const bt = s.teams[bat];
    const ft = s.teams[1 - bat];
    const batter = bt.lineup[bt.battingIndex];
    const pitcher = ft.pitcher;
    const line = s.batting[batter.id];
    const today = line && line.ab ? `${line.ab}打数${line.h}安打` : '';
    if (s.over) {
      const w = s.winner;
      text('試合終了', ix + (cw - 420) / 2 - 20, lowY + 90, 72, LED.yellow);
      if (w !== null) text(`${s.teams[w].team.shortName} の勝ち`, ix + (cw - 420) / 2 - 20, lowY + 190, 56, LED.white);
    } else {
      text('打者', ix, lowY + 66, 36, LED.yellow, 'left');
      text(`${bt.battingIndex + 1}番`, ix + 96, lowY + 66, 36, LED.white, 'left');
      text(batter.name, ix + 200, lowY + 66, 60, LED.white, 'left', 480);
      text(`${s.inning}回${s.half === 'top' ? '表' : '裏'}`, cx + cw - 40, lowY + 66, 44, LED.yellow, 'right');
      if (today) text(today, cx + cw - 40, lowY + 128, 34, '#aeb8c4', 'right');
      text('投手', ix, lowY + 200, 36, LED.yellow, 'left');
      text(pitcher.name, ix + 200, lowY + 200, 60, LED.white, 'left', 480);
      text(`${ft.pitchCount}球`, cx + cw - 40, lowY + 200, 44, LED.white, 'right');
    }
    this.finish(g);
  }

  private finish(g: CanvasRenderingContext2D) {
    if (this.dots) {
      g.fillStyle = this.dots;
      g.fillRect(0, 0, BOARD_W, BOARD_H);
    }
    this.texture.needsUpdate = true;
  }
}
