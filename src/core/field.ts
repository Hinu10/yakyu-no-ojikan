// 球場の寸法と座標系。投球・打球・守備・走塁で共有する。
// ダイヤモンドは全球場で同じ。フェンスとファウルゾーンは球場（Park）ごとに違い、ホーム（後攻）の球団の球場を使う。
//
// 座標系：本塁が原点、単位はメートル。+z が投手・センター方向、+x が一塁側（本塁から見て右）、+y が上。
// フェア地域は z >= |x|（両ファウルラインの内側）。

import { v3, type Vec3 } from './math.ts';
import type { Position } from './types.ts';

export const BASE_DISTANCE = 27.43;
export const MOUND_DISTANCE = 18.44;

const D = BASE_DISTANCE / Math.SQRT2;
/** 塁の位置。0 = 本塁、1〜3 = 一塁〜三塁、4 = 本塁（生還）。 */
export const BASES: readonly Vec3[] = [v3(0, 0, 0), v3(D, 0, D), v3(0, 0, 2 * D), v3(-D, 0, D), v3(0, 0, 0)];
export const basePos = (b: number): Vec3 => BASES[Math.max(0, Math.min(4, b))];
export const MOUND = v3(0, 0, MOUND_DISTANCE);

/** 内野の土の半径（マウンドの手前を中心とする円）。 */
export const INFIELD_DIRT_RADIUS = 29;
export const INFIELD_DIRT_CENTER = v3(0, 0, 18.3);

/** 外野フェンス：左翼・右翼のポールまでと中堅までの距離、高さ（m）。 */
export interface Fence {
  left: number;
  right: number;
  center: number;
  height: number;
  /**
   * 変わった形のフェンス（省略すると、両翼と中堅を滑らかにつないだふつうの形）。
   * 左翼ポール（-45度）から右翼ポール（45度）までの角の点を並べ、点と点のあいだはまっすぐな壁。
   * h はその点から次の点までの壁の高さ。left・right・center もこの形に合わせておく。
   */
  profile?: FencePoint[];
}

/** フェンスの角の点：方向 a（度、センターが 0、一塁側が +）、本塁からの距離 r（m）、次の点までの壁の高さ h（m）。 */
export interface FencePoint {
  a: number;
  r: number;
  h: number;
}

/** 球場。寸法だけを持ち、見た目は render/stadium.ts が id ごとに作る。 */
export interface Park {
  id: string;
  name: string;
  nameJa: string;
  fence: Fence;
  /** ファウルラインから観客席までの幅と、バックネットまでの距離。 */
  foul: { side: number; backstop: number };
  /** 屋根があるか。 */
  dome: boolean;
  /**
   * エキサイトシート：ベンチの先のファウル地域に張り出した、グラウンドと同じ高さの客席（両側）。
   * ファウルラインに沿って本塁から from〜to m、観客席の壁（foul.side）から depth m 手前まで。入った打球はスタンドインと同じ。
   */
  excite?: Excite;
}

export interface Excite {
  from: number;
  to: number;
  depth: number;
}

/** 本拠地のない球団の試合や、メニューの背景に使う球場。 */
export const DEFAULT_PARK: Park = {
  id: 'skypark',
  name: 'Sky Park Stadium',
  nameJa: 'スカイパークスタジアム',
  fence: { left: 92, right: 92, center: 112, height: 3.2 },
  foul: { side: 16, backstop: 18 },
  dome: false
};

/** 各球団の本拠地（球団 id → 球場）。 */
export const HOME_PARKS: Readonly<Record<string, Park>> = {
  hanazakura: {
    id: 'hanazakura',
    name: 'Hanazakura Dome',
    nameJa: '花桜ドーム',
    fence: { left: 93, right: 93, center: 114, height: 3.4 },
    foul: { side: 15, backstop: 17 },
    dome: true,
    excite: { from: 25, to: 40, depth: 4.5 }
  },
  kamiyama: {
    id: 'kamiyama',
    name: 'Kamiyamakoku Dome',
    nameJa: '神山国ドーム',
    fence: { left: 92, right: 92, center: 113, height: 3.6 },
    foul: { side: 16, backstop: 18 },
    dome: true
  },
  jogawa: {
    id: 'jogawa',
    name: 'Jogawa Dome',
    nameJa: 'じょがわドーム',
    fence: { left: 98, right: 98, center: 121, height: 3.4 },
    foul: { side: 19, backstop: 21 },
    dome: true
  },
  maikai: {
    id: 'maikai',
    name: 'Maikai Stadium',
    nameJa: 'マイカイスタジアム',
    fence: { left: 94, right: 94, center: 116, height: 3.0 },
    foul: { side: 17, backstop: 19 },
    dome: false,
    excite: { from: 25, to: 40, depth: 4.5 }
  },
  facrom: {
    id: 'facrom',
    name: 'Facrom Stadium',
    nameJa: 'ファクロムスタジアム',
    fence: { left: 88, right: 88, center: 106, height: 3.8 },
    foul: { side: 12, backstop: 15 },
    dome: false
  },
  smarlins: {
    id: 'smarlins',
    name: 'Smarlins Stadium',
    nameJa: 'スマーリンズスタジアム',
    // 海に面した右翼が深く、左翼が浅い（左右非対称）。
    fence: { left: 89, right: 99, center: 115, height: 3.2 },
    foul: { side: 15, backstop: 17 },
    dome: false,
    excite: { from: 25, to: 40, depth: 4.5 }
  },
  kanbu: {
    id: 'kanbu',
    name: 'Kanbu Dome',
    nameJa: '寛ブドーム',
    // 12球場で一番広い（そのぶん、寛ブの打者は長打力がある）。
    fence: { left: 100, right: 100, center: 123, height: 3.2 },
    foul: { side: 22, backstop: 24 },
    dome: true
  },
  manyama: {
    id: 'manyama',
    name: 'Manyama Dome Stadium',
    nameJa: '万山ドームスタジアム',
    // 開閉式の屋根（開くかどうかは試合ごと）。
    fence: { left: 95, right: 95, center: 118, height: 4.0 },
    foul: { side: 16, backstop: 18 },
    dome: true
  },
  onetar: {
    id: 'onetar',
    name: 'Onetar Stadium',
    nameJa: 'オネタールスタジアム',
    // 城郭の球場。左翼は浅いが高さ 7.5m の石垣、左中間は石垣が屏風のように折れ（打球が思わぬ方へ跳ねる）、
    // 中堅はまっすぐな面にバックスクリーン、右翼は深く低いフェンスの向こうが水堀。
    fence: {
      left: 90,
      right: 100,
      center: 117,
      height: 3.2,
      profile: [
        { a: -45, r: 90, h: 7.5 },
        { a: -28, r: 98, h: 4.2 },
        { a: -20, r: 110, h: 4.2 },
        { a: -13, r: 105, h: 4.2 },
        { a: -6, r: 117, h: 3.2 },
        { a: 6, r: 117, h: 2.4 },
        { a: 16, r: 113, h: 2.4 },
        { a: 30, r: 108, h: 2.4 },
        { a: 45, r: 100, h: 2.4 }
      ]
    },
    foul: { side: 16, backstop: 18 },
    dome: false
  },
  sackstars: {
    id: 'sackstars',
    name: 'Sack Stars Stadium',
    nameJa: 'サックスターズスタジアム',
    fence: { left: 92, right: 92, center: 113, height: 3.0 },
    foul: { side: 15, backstop: 17 },
    dome: false
  },
  merry: {
    id: 'merry',
    name: 'Merry Stadium',
    nameJa: 'メリースタジアム',
    fence: { left: 91, right: 91, center: 112, height: 3.0 },
    foul: { side: 15, backstop: 17 },
    dome: false,
    excite: { from: 25, to: 40, depth: 4.5 }
  },
  kanenodunk: {
    id: 'kanenodunk',
    name: 'Kanenodunk Dome',
    nameJa: '金ノダンクドーム',
    fence: { left: 92, right: 92, center: 113, height: 3.4 },
    foul: { side: 16, backstop: 18 },
    dome: true
  }
};

export const parkOf = (homeTeamId: string): Park => HOME_PARKS[homeTeamId] ?? DEFAULT_PARK;

/** ベンチ（ダッグアウト）の中心が、本塁からファウルラインに沿ってどれだけ先か・奥行き・長さ（m）。 */
export const DUGOUT = { along: 16, depth: 2.8, length: 12 };

/** ベンチの前（選手が出入りするところ）。side は 1 = 一塁側（ホーム）、-1 = 三塁側（ビジター）。ベンチはファウル地域の壁に背をつけて建つ。 */
export function dugoutPos(park: Park, side: 1 | -1): Vec3 {
  const out = park.foul.side - DUGOUT.depth - 0.4;
  const s = Math.SQRT1_2;
  return v3(side * (DUGOUT.along + out) * s, 0, (DUGOUT.along - out) * s);
}

/**
 * ベンチ（小屋）の向き：小屋の z（奥行き）がグラウンドを向くように回す角度。
 * 三塁側を一塁側と同じ回し方の逆（-3π/4）にすると z が観客席を向いてしまい、口が壁側になる（中が見えず真っ暗になる）。
 */
export const dugoutYaw = (side: 1 | -1) => -side * (Math.PI / 4);

/**
 * ベンチの中の点と向き。x はファウルラインに沿った位置（中央が 0。一塁側は外野寄りが +、三塁側は本塁寄りが +）、z は奥行き（中央が 0、グラウンド側が +）。
 * facing はグラウンドを向く向き（render の facing と同じ）。
 */
export function dugoutSpot(park: Park, side: 1 | -1, x: number, z: number): { pos: Vec3; facing: number } {
  const out = park.foul.side - DUGOUT.depth / 2;
  const cx = side * (DUGOUT.along + out) * Math.SQRT1_2;
  const cz = (DUGOUT.along - out) * Math.SQRT1_2;
  const ry = dugoutYaw(side);
  return { pos: v3(cx + x * Math.cos(ry) + z * Math.sin(ry), 0, cz - x * Math.sin(ry) + z * Math.cos(ry)), facing: ry };
}

/** ファウルラインに沿って本塁から along m、ファウル地域へ out m の点。side は 1 = 一塁側、-1 = 三塁側。 */
const besideLine = (side: 1 | -1, along: number, out: number): Vec3 => v3(side * (along + out) * Math.SQRT1_2, 0, (along - out) * Math.SQRT1_2);

/** ベンチの出入り口を入ったところ。i の偶奇で本塁寄りと外野寄りの2か所に分かれる。 */
export function dugoutDoor(park: Park, side: 1 | -1, i: number): Vec3 {
  return besideLine(side, DUGOUT.along + (i % 2 ? 1 : -1) * (DUGOUT.length / 2 - 0.95), park.foul.side - DUGOUT.depth / 2);
}

/** ランナーコーチの立つコーチスボックス。side は 1 = 一塁側、-1 = 三塁側。 */
export const coachBox = (side: 1 | -1): Vec3 => besideLine(side, BASE_DISTANCE - 2, 5);

/** ネクストバッターズサークルの中心（本塁とベンチのあいだ）。 */
export const NEXT_CIRCLE = { along: 5, out: 5, radius: 0.75 };
export const onDeckPos = (side: 1 | -1): Vec3 => besideLine(side, NEXT_CIRCLE.along, NEXT_CIRCLE.out);

/** リリーフが走って出てくるブルペンの出口（外野のファウル地域、ファウルラインのそば）。 */
export const bullpenGate = (side: 1 | -1): Vec3 => besideLine(side, 55, 3);

export type UmpireRole = 'home' | '1B' | '2B' | '3B';
/** 審判の立ち位置。球審は捕手の後ろ、一塁・三塁の塁審はファウルラインの外、二塁の塁審は二塁の後ろの一塁寄り。 */
export const UMPIRE_POSITIONS: Record<UmpireRole, Vec3> = {
  home: v3(0, 0, -2.3),
  '1B': besideLine(1, BASE_DISTANCE + 3, 2.5),
  '2B': v3(4, 0, 2 * D + 5),
  '3B': besideLine(-1, BASE_DISTANCE + 3, 2.5)
};

/** センター方向からの角度（ラジアン、一塁側が +）。 */
export const sprayAngle = (p: { x: number; z: number }) => Math.atan2(p.x, p.z);

/** その側（a < 0 が左翼）のポールまでの距離。 */
export const lineDistance = (a: number, park: Park = DEFAULT_PARK) => (a < 0 ? park.fence.left : park.fence.right);

/** 形を決めたフェンス（profile）の、方向 a（ラジアン）の壁の区間。 */
function fenceSegment(a: number, profile: FencePoint[]) {
  const deg = Math.max(-45, Math.min(45, (a * 180) / Math.PI));
  let i = 0;
  while (i < profile.length - 2 && deg > profile[i + 1].a) i++;
  const pt = (q: FencePoint) => ({ x: Math.sin((q.a * Math.PI) / 180) * q.r, z: Math.cos((q.a * Math.PI) / 180) * q.r });
  return { from: pt(profile[i]), to: pt(profile[i + 1]), h: profile[i].h, deg };
}

/** 角度 a（ラジアン）の方向のフェンスまでの距離。ふつうは両翼と中堅を cos でつなぎ、形を決めた球場はまっすぐな壁の折れ線。 */
export function fenceDistance(a: number, park: Park = DEFAULT_PARK): number {
  const profile = park.fence.profile;
  if (profile) {
    const { from, to, deg } = fenceSegment(a, profile);
    const dx = Math.sin((deg * Math.PI) / 180);
    const dz = Math.cos((deg * Math.PI) / 180);
    // 本塁からの半直線と壁の線分の交点。
    const ex = to.x - from.x;
    const ez = to.z - from.z;
    const t = -(dx * from.z - dz * from.x) / (dx * ez - dz * ex);
    return (from.x + ex * t) * dx + (from.z + ez * t) * dz;
  }
  const t = Math.min(Math.abs(a), Math.PI / 4);
  const line = lineDistance(a, park);
  return line + (park.fence.center - line) * Math.cos(2 * t);
}

/** 角度 a（ラジアン）の方向のフェンスの高さ（m）。 */
export const fenceHeight = (a: number, park: Park = DEFAULT_PARK): number => (park.fence.profile ? fenceSegment(a, park.fence.profile).h : park.fence.height);

/** 角度 a（ラジアン）の方向で、フェンスの面に垂直な外向きの向き（上から見て）。打球の跳ね返りに使う。 */
export function fenceNormal(a: number, park: Park = DEFAULT_PARK): { x: number; z: number } {
  if (park.fence.profile) {
    const { from, to } = fenceSegment(a, park.fence.profile);
    const l = Math.hypot(to.x - from.x, to.z - from.z);
    // 左翼から右翼へ並ぶので、進行方向の左が外側。
    return { x: -(to.z - from.z) / l, z: (to.x - from.x) / l };
  }
  return { x: Math.sin(a), z: Math.cos(a) };
}

export const isFair = (p: { x: number; z: number }) => p.z >= Math.abs(p.x) - 1e-9;

/** ファウルラインからの距離（フェア側が負）。 */
export const distanceOutsideLine = (p: { x: number; z: number }) => (Math.abs(p.x) - p.z) / Math.SQRT2;

/** 打球がファウル地域の観客席・バックネットに入ったか。 */
export function inFoulStands(p: { x: number; z: number }, park: Park = DEFAULT_PARK): boolean {
  if (isFair(p)) return false;
  const out = distanceOutsideLine(p);
  if (park.excite) {
    const along = (Math.abs(p.x) + p.z) / Math.SQRT2;
    if (along >= park.excite.from && along <= park.excite.to && out > park.foul.side - park.excite.depth) return true;
  }
  return out > park.foul.side || p.z < -park.foul.backstop || Math.hypot(p.x, p.z) > lineDistance(p.x, park) + 4;
}

/** 内野の土の上か（バウンド・転がりの摩擦が変わる）。 */
export const onDirt = (p: { x: number; z: number }) => Math.hypot(p.x - INFIELD_DIRT_CENTER.x, p.z - INFIELD_DIRT_CENTER.z) < INFIELD_DIRT_RADIUS;

/** 投手のリリース位置と、本塁上の通過面（z = 0）。 */
export const RELEASE_POINT = v3(-0.35, 1.85, 17.2);
export const PLATE_Z = 0;

/** 打者の立ち位置（右打者は三塁側 = -x）。 */
export const batterBox = (bats: 'R' | 'L') => v3(bats === 'R' ? -0.85 : 0.85, 0, 0.1);

/** 守備位置の基本の立ち位置。 */
export const DEFAULT_FIELD_POSITIONS: Record<Position, Vec3> = {
  P: v3(0, 0, 18.0),
  C: v3(0, 0, -1.3),
  '1B': v3(20.5, 0, 25.5),
  '2B': v3(9, 0, 34),
  SS: v3(-9, 0, 34),
  '3B': v3(-20.5, 0, 25.5),
  LF: v3(-32.7, 0, 78.5),
  CF: v3(0, 0, 91),
  RF: v3(32.7, 0, 78.5)
};
