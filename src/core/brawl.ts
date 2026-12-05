// 死球の後の乱闘の場面：当てられた打者がマウンドへ詰め寄り、捕手が追いかけ、両軍のベンチから選手と監督が飛び出して
// 本塁とマウンドの間でもみ合う。しばらくして引き上げ、打者は一塁へ、走者は押し出された塁へ戻る。
// 攻撃側と守備側の選手を1対1で組ませ、組ごとに「殴る→相手がのけぞって下がる」「蹴る」「つかみ合って回る」
// 「タックルで倒して馬乗り→起き上がる」を順に演じる。組めなかった守備側の選手は、後ろから味方を羽交い締めにして止める。
// 時刻から全員の位置・向き・動作を決めるだけで、試合の記録には関わらない（死球は rules.ts で記録済み）。
import { basePos, DEFAULT_FIELD_POSITIONS } from './field.ts';
import { distXZ, lerp, v3, type Vec3 } from './math.ts';
import { Rng } from './rng.ts';
import { FIELD_POSITIONS, type Position } from './types.ts';

export type BrawlAnim =
  | 'hurt'
  | 'run'
  | 'walk'
  | 'idle'
  | 'shove'
  | 'punch'
  | 'kick'
  | 'recoil'
  | 'point'
  | 'grab'
  | 'tackle'
  | 'down'
  | 'hold';

export interface BrawlFigure {
  pos: Vec3;
  facing: number;
  anim: BrawlAnim;
  t: number;
}

/** ベンチから飛び出す選手の数（チームごと、監督は別）。 */
export const BENCH_PLAYERS = 8;
/** もみ合いの中心（本塁とマウンドの間）。 */
const CENTER = v3(0, 0, 8);
/** 当てられた打者がうずくまっている時間、詰め寄り始める時刻、もみ合いが解ける時刻、場面の長さ。 */
const HURT = 1.3;
const BENCHES_CLEAR = 2.0;
const BREAK_UP = 12.5;
const END = 18;
const RUN = 7.5;
const WALK = 4.8;
/** 引き上げは、監督は歩き、選手は駆け足でベンチ・守備位置・次の塁へ戻る。 */
const JOG = 6.5;
/** 組んだ2人の間合い（体の中心どうし）。 */
const GAP = 0.9;

const facingTo = (from: Vec3, to: Vec3) => Math.atan2(to.x - from.x, to.z - from.z);
const smooth = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** [時刻, 値] の折れ線をなめらかにつなぐ。 */
function keys(t: number, k: [number, number][]): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * smooth((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
  }
  return k[k.length - 1][1];
}

/** from から to へ speed で、start 秒に出発したときの t 秒の位置。 */
function travel(from: Vec3, to: Vec3, speed: number, start: number, t: number): { pos: Vec3; facing: number; moving: boolean } {
  const d = distXZ(from, to);
  const k = d < 1e-6 ? 1 : Math.min(1, Math.max(0, ((t - start) * speed) / d));
  return { pos: lerp(from, to, k), facing: facingTo(from, to), moving: t > start && k < 1 };
}

type BeatKind = 'shove' | 'punch' | 'kick' | 'clinch' | 'tackle';
interface Beat {
  kind: BeatKind;
  start: number;
  len: number;
  /** 仕掛ける側（組の 0 か 1）。 */
  by: 0 | 1;
}
const BEAT_LEN: Record<BeatKind, number> = { shove: 1.3, punch: 0.9, kick: 1.3, clinch: 1.8, tackle: 3.0 };

interface Pair {
  keys: [string, string];
  center: Vec3;
  /** 0 番から 1 番へ向かう向き（組んだときの基準）。 */
  angle: number;
  /** 2人がそろって組み合い始める時刻。 */
  engage: number;
  beats: Beat[];
  /** 間合いをはかってゆっくり回る位相。 */
  phase: number;
}

interface Member {
  from: Vec3;
  /** もみ合いで駆けつける先と、引き上げ先。 */
  slot: Vec3;
  home: Vec3;
  start: number;
  speed: number;
  /** 監督は押し合わず、相手の監督に詰め寄って指をさす。 */
  manager?: boolean;
  foe?: Vec3;
  /** 1対1で組んでいる組と、その中の番号。 */
  pair?: Pair;
  side?: 0 | 1;
  /** 後ろから羽交い締めにする味方。 */
  holds?: string;
}

export interface BrawlSetup {
  /** 当てられた打者の立ち位置。 */
  batter: Vec3;
  /** 投手の立ち位置（プレートのずらしを含む）。 */
  pitcher: Vec3;
  /** 死球の前に走者がいた塁（1〜3）。 */
  bases: (1 | 2 | 3)[];
  /** 攻撃側・守備側のベンチの前（field.ts の dugoutPos）。 */
  offenseDugout: Vec3;
  defenseDugout: Vec3;
  seed?: number;
}

interface Fight {
  pos: Vec3;
  facing: number;
  anim: BrawlAnim;
  t: number;
}

export class Brawl {
  readonly duration = END;
  private readonly setup: BrawlSetup;
  private readonly members = new Map<string, Member>();

  constructor(setup: BrawlSetup) {
    this.setup = setup;
    const rng = new Rng(setup.seed ?? 1);
    const add = (key: string, m: Omit<Member, 'slot'>) => this.members.set(key, { ...m, slot: m.from });

    // 打者と投手、捕手は先に動き出す。
    add('batter', { from: setup.batter, home: basePos(1), start: HURT + 0.3, speed: 5 });
    add('P', { from: setup.pitcher, home: setup.pitcher, start: HURT + 0.4, speed: 5.5 });
    // 守備の選手：内野はすぐ、外野は遅れて駆けつける。
    FIELD_POSITIONS.forEach((pos) => {
      if (pos === 'P') return;
      const at = DEFAULT_FIELD_POSITIONS[pos as Position];
      const outfield = pos === 'LF' || pos === 'CF' || pos === 'RF';
      add(pos, { from: at, home: at, start: (pos === 'C' ? HURT : BENCHES_CLEAR - 0.4) + rng.range(0, 0.4), speed: outfield ? 8.5 : RUN });
    });
    // 走者：いた塁から駆けつけ、終わったら押し出された塁へ。
    const runners: string[] = [];
    for (const b of [1, 2, 3] as const) {
      const forced = b === 1 || (b === 2 && setup.bases.includes(1)) || (b === 3 && setup.bases.includes(1) && setup.bases.includes(2));
      if (!setup.bases.includes(b)) continue;
      const to = forced ? b + 1 : b;
      add(`r${b}`, { from: basePos(b), home: to >= 4 ? setup.offenseDugout : basePos(to), start: BENCHES_CLEAR + rng.range(0, 0.5), speed: RUN });
      runners.push(`r${b}`);
    }
    // ベンチの選手と監督。
    for (const [team, dugout, side] of [
      ['o', setup.offenseDugout, -1],
      ['d', setup.defenseDugout, 1]
    ] as const) {
      for (let k = 0; k < BENCH_PLAYERS; k++) {
        const from = v3(dugout.x + rng.range(-3, 3), 0, dugout.z + rng.range(-1, 1));
        add(`${team}${k}`, { from, home: from, start: BENCHES_CLEAR + k * 0.12 + rng.range(0, 0.3), speed: RUN + rng.range(-0.5, 0.8) });
      }
      // 監督は少し遅れて出てきて、輪の奥（マウンド側）で相手の監督に詰め寄る。
      const slot = v3(side * 0.55, 0, CENTER.z + 3.8);
      this.members.set(`${team}m`, {
        from: dugout,
        slot,
        home: dugout,
        start: BENCHES_CLEAR + 0.6,
        speed: 5.5,
        manager: true,
        foe: v3(-slot.x, 0, slot.z)
      });
    }

    // 攻撃側と守備側を1対1で組ませる。打者と投手が真ん中。
    const offense = ['batter', ...runners, ...Array.from({ length: BENCH_PLAYERS }, (_, k) => `o${k}`)];
    const defense = ['P', 'C', '1B', '3B', 'SS', '2B', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'LF', 'CF', 'RF'];
    const pairs: Pair[] = [];
    offense.forEach((o, i) => {
      const d = defense[i];
      // 組の中心は真ん中から渦巻き状に広げる（横長に、カメラから見て重なりにくく）。
      const a = i * 2.4 + rng.range(-0.3, 0.3);
      const r = i === 0 ? 0 : 1.3 * Math.sqrt(i);
      const center = v3(CENTER.x + Math.sin(a) * r * 1.35, 0, CENTER.z + Math.cos(a) * r * 0.8);
      // 打ち合いがカメラから横向きに見えるよう、組の向きはおおむね左右。
      const angle = i === 0 ? 1.1 : (rng.chance(0.5) ? 1 : -1) * (Math.PI / 2 - rng.range(0, 0.6));
      const pair: Pair = { keys: [o, d], center, angle, engage: 0, beats: [], phase: rng.range(0, Math.PI * 2) };
      pairs.push(pair);
      ([o, d] as const).forEach((key, side) => {
        const m = this.members.get(key)!;
        m.pair = pair;
        m.side = side as 0 | 1;
        m.slot = this.slotOf(pair, side as 0 | 1, pair.angle, 0);
      });
      const arrive = (key: string) => {
        const m = this.members.get(key)!;
        return m.start + distXZ(m.from, m.slot) / m.speed;
      };
      pair.engage = Math.max(arrive(o), arrive(d)) + 0.15;
      // 演じる順番：打者は投手にまず飛びかかる。
      let t = pair.engage;
      const first: BeatKind | null = i === 0 ? 'tackle' : null;
      for (let n = 0; ; n++) {
        const kind: BeatKind =
          n === 0 && first
            ? first
            : rng.pick(['punch', 'punch', 'punch', 'kick', 'clinch', 'clinch', 'tackle', 'shove', 'shove'] as BeatKind[]);
        const len = BEAT_LEN[kind];
        if (t + len > BREAK_UP - 0.15) break;
        pair.beats.push({ kind, start: t, len, by: n === 0 && first ? 0 : rng.chance(0.5) ? 0 : 1 });
        t += len + rng.range(0, 0.15);
      }
    });
    // 組めなかった守備側の選手は、組んでいる味方を後ろから止めに入る。
    const held = new Set<string>();
    for (const extra of defense.slice(offense.length)) {
      const candidates = pairs.map((p) => p.keys[1]).filter((k) => !held.has(k) && k !== 'P');
      const mate = candidates.length ? rng.pick(candidates) : 'P';
      held.add(mate);
      const m = this.members.get(extra)!;
      const mm = this.members.get(mate)!;
      m.holds = mate;
      m.slot = this.behind(mm.slot, facingTo(mm.slot, mm.pair!.center), 0.55);
    }
  }

  /** 組の side 番の立ち位置。angle は組の向き、gap は間合いの増減、shift は組の向きに沿った自分のずれ（前が正）。 */
  private slotOf(pair: Pair, side: 0 | 1, angle: number, shift: number, gap = GAP): Vec3 {
    const sgn = side === 0 ? -1 : 1;
    const d = (gap / 2) * sgn - shift * sgn;
    return v3(pair.center.x + Math.sin(angle) * d, 0, pair.center.z + Math.cos(angle) * d);
  }

  private behind(p: Vec3, facing: number, dist: number): Vec3 {
    return v3(p.x - Math.sin(facing) * dist, 0, p.z - Math.cos(facing) * dist);
  }

  /** 組み合っている時刻の、組の向き（ゆっくり回り、つかみ合いでは大きく回る）。 */
  private pairAngle(pair: Pair, time: number): number {
    const since = time - pair.engage;
    let a = pair.angle + Math.sin(since * 0.45 + pair.phase) * 0.35 * smooth(since / 1.2);
    for (const b of pair.beats) {
      if (b.kind !== 'clinch' || time < b.start) continue;
      a += (b.by === 0 ? 1 : -1) * 1.5 * smooth((time - b.start) / b.len);
    }
    return a;
  }

  /** 組んでいる選手の、組み合っている間の位置と動作。 */
  private fight(m: Member, time: number): Fight {
    const pair = m.pair!;
    const side = m.side!;
    const angle = this.pairAngle(pair, time);
    const face = side === 0 ? angle : angle + Math.PI;
    const beat = pair.beats.find((b) => time >= b.start && time < b.start + b.len);
    if (!beat) {
      // 間合いをはかってにらみ合い、軽く押し合う。
      const sway = Math.sin(time * 4 + pair.phase) * 0.08;
      return { pos: this.slotOf(pair, side, angle, sway), facing: face, anim: 'shove', t: time };
    }
    const u = time - beat.start;
    const attacker = beat.by === side;
    switch (beat.kind) {
      case 'shove': {
        const w = Math.sin(u * 5 + pair.phase) * 0.12;
        return { pos: this.slotOf(pair, side, angle, side === 0 ? w : -w), facing: face, anim: 'shove', t: u };
      }
      case 'punch': {
        // 拳が届く瞬間（0.28 秒）に相手がのけぞって下がる。
        const shift = attacker
          ? keys(u, [[0, 0], [0.28, 0.22], [0.9, 0]])
          : -keys(u, [[0, 0], [0.28, 0], [0.42, 0.5], [0.9, 0]]);
        return { pos: this.slotOf(pair, side, angle, shift), facing: face, anim: attacker ? 'punch' : 'recoil', t: attacker ? u : Math.max(0, u - 0.28) };
      }
      case 'kick': {
        const shift = attacker ? keys(u, [[0, 0], [0.52, 0.15], [1.3, 0]]) : -keys(u, [[0, 0], [0.5, 0], [0.68, 0.65], [1.3, 0]]);
        return { pos: this.slotOf(pair, side, angle, shift), facing: face, anim: attacker ? 'kick' : 'recoil', t: attacker ? u : Math.max(0, u - 0.5) };
      }
      case 'clinch': {
        // つかみ合って体を寄せ、もつれながら回る。
        const gap = keys(u, [[0, GAP], [0.3, 0.55], [beat.len - 0.3, 0.55], [beat.len, GAP]]);
        const p = this.slotOf(pair, side, angle, 0, gap);
        const wob = Math.sin(u * 3.2 + pair.phase) * 0.25;
        return { pos: v3(p.x + Math.cos(angle) * wob, 0, p.z - Math.sin(angle) * wob), facing: face, anim: 'grab', t: u };
      }
      case 'tackle': {
        // 仕掛けた側が飛びかかって押し倒し、馬乗りになる。倒れた側はしばらくして起き上がる。
        const shift = attacker
          ? keys(u, [[0, 0], [0.3, 0.2], [0.75, 2.5], [2.2, 2.5], [3.0, 0]])
          : -keys(u, [[0, 0], [0.4, 0], [0.8, 0.7], [2.2, 0.7], [3.0, 0]]);
        return { pos: this.slotOf(pair, side, angle, shift), facing: face, anim: attacker ? 'tackle' : 'down', t: u };
      }
    }
  }

  /** カメラが見る点：はじめは打者、もみ合いが始まったら真ん中。 */
  focus(time: number): Vec3 {
    const k = Math.min(1, Math.max(0, (time - HURT) / 2));
    return lerp(this.setup.batter, CENTER, k * k * (3 - 2 * k));
  }

  /** いま乱闘になっているか（画面の見出し）。 */
  brawling(time: number): boolean {
    return time >= BENCHES_CLEAR && time < BREAK_UP + 1;
  }

  /** もみ合いの間（引き上げる前）の位置と動作。 */
  private brawlFigure(key: string, m: Member, time: number): BrawlFigure {
    const a = travel(m.from, m.slot, m.speed, m.start, time);
    if (a.moving) return { pos: a.pos, facing: a.facing, anim: 'run', t: time };
    if (time < m.start) return { pos: m.from, facing: key === 'P' ? facingTo(m.from, this.setup.batter) : facingTo(m.from, CENTER), anim: 'idle', t: time };
    if (m.manager) {
      const sway = Math.sin(time * 3 + m.slot.x) * 0.1;
      const dir = facingTo(m.slot, m.foe!);
      return { pos: v3(m.slot.x + Math.sin(dir) * sway, 0, m.slot.z + Math.cos(dir) * sway), facing: dir, anim: 'point', t: time };
    }
    if (m.holds) {
      // 味方の後ろから羽交い締めにする。味方が押し倒されたら、上に乗った相手を引きはがしに行く。
      const mate = this.members.get(m.holds)!;
      const mf = this.brawlFigure(m.holds, mate, time);
      let target = this.behind(mf.pos, mf.facing, 0.5);
      let facing = mf.facing;
      const pair = mate.pair!;
      const beat = pair.beats.find((b) => b.kind === 'tackle' && b.by !== mate.side && time >= b.start && time < b.start + b.len);
      if (beat && mf.anim !== 'run') {
        const foeKey = pair.keys[mate.side === 0 ? 1 : 0];
        const ff = this.brawlFigure(foeKey, this.members.get(foeKey)!, time);
        const w = keys(time - beat.start, [[0.5, 0], [1.0, 1], [2.2, 1], [2.8, 0]]);
        const pull = this.behind(ff.pos, ff.facing, 0.5);
        target = lerp(target, pull, w);
        facing = w > 0.5 ? ff.facing : mf.facing;
      }
      const ready = m.start + distXZ(m.from, m.slot) / m.speed;
      const k = smooth((time - ready) / 0.4);
      return { pos: lerp(m.slot, target, k), facing, anim: 'hold', t: time };
    }
    if (m.pair && time >= m.pair.engage) {
      const f = this.fight(m, time);
      // 組み合った直後は駆けつけた位置から寄せる。
      const k = smooth((time - m.pair.engage) / 0.3);
      return { ...f, pos: lerp(m.slot, f.pos, k) };
    }
    // 先に着いた側は、相手が来るまで構えて待つ。
    const pair = m.pair!;
    const other = this.members.get(pair.keys[m.side === 0 ? 1 : 0])!;
    return { pos: m.slot, facing: facingTo(m.slot, other.slot), anim: 'shove', t: time };
  }

  private figure(key: string, time: number): BrawlFigure | null {
    const m = this.members.get(key);
    if (!m) return null;
    if (key === 'batter' && time < HURT) return { pos: m.from, facing: facingTo(m.from, this.setup.pitcher), anim: 'hurt', t: time };
    if (time < BREAK_UP) return this.brawlFigure(key, m, time);
    // 引き上げ：もみ合っていた場所からベンチ・守備位置・塁へ戻る。
    const last = this.brawlFigure(key, m, BREAK_UP - 1e-3).pos;
    const jog = !m.manager;
    const a = travel(last, m.home, jog ? JOG : WALK, BREAK_UP + (jog ? 0 : 0.6), time);
    return { pos: a.pos, facing: a.moving ? a.facing : facingTo(m.home, CENTER), anim: a.moving ? (jog ? 'run' : 'walk') : 'idle', t: time };
  }

  /** 打者（攻撃側の 0 番）と、走者（いた塁の番号）。 */
  offense(time: number): (BrawlFigure | null)[] {
    return [this.figure('batter', time), this.figure('r1', time), this.figure('r2', time), this.figure('r3', time)];
  }

  /** 守備の選手（FIELD_POSITIONS の順）。 */
  fielders(time: number): BrawlFigure[] {
    return FIELD_POSITIONS.map((pos) => this.figure(pos, time)!);
  }

  /** ベンチの選手（BENCH_PLAYERS 人）と、最後に監督。team は 'offense' か 'defense'。 */
  bench(team: 'offense' | 'defense', time: number): BrawlFigure[] {
    const t = team === 'offense' ? 'o' : 'd';
    return [...Array.from({ length: BENCH_PLAYERS }, (_, k) => this.figure(`${t}${k}`, time)!), this.figure(`${t}m`, time)!];
  }
}
