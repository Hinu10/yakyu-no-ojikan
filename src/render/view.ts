// 試合の 3D 表示。Match（core）の状態を読んで、球場・選手・ボールを描くだけで、判定はしない。
import * as THREE from 'three';
import { batterBox, coachBox, DEFAULT_FIELD_POSITIONS, DEFAULT_PARK, basePos, dugoutDoor, dugoutSpot, onDeckPos, UMPIRE_POSITIONS, type Park, type UmpireRole } from '../core/field.ts';
import { battingTeam, currentBatter, fieldingTeam, findBatter, type TeamIndex } from '../core/gameState.ts';
import type { Match, Phase } from '../core/match.ts';
import type { PickoffScene } from '../core/pickoffScene.ts';
import type { StealScene } from '../core/stealScene.ts';
import { GATHER } from '../core/relief.ts';
import { clamp, v3, type Vec3 } from '../core/math.ts';
import { PlaySim, type PlayEvent } from '../core/play.ts';
import { BENCH_PLAYERS } from '../core/brawl.ts';
import { GREETERS } from '../core/homerunTrot.ts';
import { deliveryOf, pitchPosition, WINDUP_TIME } from '../core/pitching.ts';
import type { Position } from '../core/types.ts';
import { FIELD_POSITIONS } from '../core/types.ts';
import { CameraRig } from './cameraRig.ts';
import { basic, mat, mesh } from './materials.ts';
import { Overlays } from './overlays.ts';
import { PlayerFigure, type PitchForm, type PoseName } from './player.ts';
import { uniformLook, type UniformLook } from './uniforms.ts';
import type { Crowd } from './crowd.ts';
import { buildStadium, Scoreboard, type Stadium } from './stadium.ts';
import { detail } from './detail.ts';
import type { TeamColors } from '../core/teams.ts';

const facingTo = (from: Vec3, to: Vec3) => Math.atan2(to.x - from.x, to.z - from.z);
const HOME = v3(0, 0, 0);
const FIGURE_SCALE = 1.05;
/** ベンチの長椅子に座る位置（ベンチの中の座標。x は外野寄りが +、z はグラウンド側が +）。並びきらない選手は手すりの前に立つ。 */
const BENCH_SEATS: ({ x: number; z: number } | undefined)[] = [-3.1, -2.4, -1.2, -0.5, 0.7, 2.1].map((x) => ({ x, z: -0.8 }));
/** ふつうの球場の明かりの強さ。 */
const LIGHT = 1.6;

interface Actor {
  figure: PlayerFigure;
  shadow: THREE.Mesh;
}

/** place に渡したもの（選手・位置・向き・動作・その秒・見せるか・打席・投げる手）。 */
type Placement = [Actor, Vec3, number, PoseName, number, boolean, ('R' | 'L')?, ('R' | 'L')?, PitchForm?];

/** リプレイ用に記録した1コマ：投球動作からプレー終了までの時刻と、選手・ボール。 */
interface ReplayFrame {
  t: number;
  phase: 'windup' | 'pitch' | 'play';
  batterSide: 'R' | 'L';
  close: boolean;
  places: Placement[];
  ball: Vec3;
  ballVisible: boolean;
  ballAir: boolean;
}

/** 審判の服（紺の上着と帽子）。 */
const UMPIRE_LOOK: UniformLook = { primary: '#1c2230', secondary: '#3a4150', uniform: '#1c2230', pants: '#20242b', cap: '#141821', trim: '#5b6672', pattern: 'piping', lettering: '#ffffff' };
const UMPIRE_ROLES: UmpireRole[] = ['home', '1B', '2B', '3B'];
/** 審判の判定の動きを続ける秒。 */
const UMPIRE_ACT = 1.4;

export class MatchView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 600);
  readonly rig = new CameraRig(this.camera);
  /** core の座標系（+x が一塁側）。画面で一塁側が右に来るよう x を反転して表示する。 */
  readonly root = new THREE.Group();
  readonly scoreboard = new Scoreboard();
  readonly overlays = new Overlays();
  private stadium!: Stadium;
  private time = 0;

  private readonly fielders: [Actor[], Actor[]];
  private readonly offense: [Actor[], Actor[]];
  /** ベンチの選手（本塁打の出迎え・乱闘で出てくる）と、最後に監督。 */
  private readonly bench: [Actor[], Actor[]];
  /** ランナーコーチ（一塁、三塁）。攻撃中のチームだけ出る。 */
  private readonly coaches: [Actor[], Actor[]] = [[], []];
  /** 攻守交代の場面に入る直前に、選手が立っていた位置。ここから歩かせて、瞬間移動に見えないようにする。 */
  private changeFrom = new Map<Actor, Vec3>();
  private lastPhase: Phase | null = null;
  /** 塁審の判定を出した盗塁の場面。 */
  private judgedSteal: StealScene | null = null;
  private judgedPickoff: PickoffScene | null = null;
  private readonly ball: THREE.Mesh;
  private readonly ballShadow: THREE.Mesh;
  private match: Match | null = null;
  /** 球審と塁審。判定（アウト・セーフ）の動きは、打球の出来事を見て近い審判にさせる。 */
  private readonly umpires: Record<UmpireRole, Actor>;
  private readonly umpireAct: Partial<Record<UmpireRole, { pose: PoseName; clock: number; facing: number }>> = {};
  private umpirePlay: PlaySim | null = null;
  private umpireEvents = 0;
  /** リプレイの記録（いちばん最近の投球のぶん）。 */
  private frames: ReplayFrame[] = [];
  private recordedPitchClock = -1;
  private recordedOffense: TeamIndex = 0;
  private lastReplayPass: 'slow' | 'normal' | null = null;
  private recording: ReplayFrame['places'] | null = null;
  /** ラッキーセブンのジェット風船を飛ばした攻守交代（同じ場面で二度飛ばさない）。 */
  private balloonKey = '';

  constructor() {
    this.root.scale.x = -1;
    this.scene.add(this.root);
    this.scene.add(this.scoreboard.object);
    this.scene.add(this.hemi, this.sun);
    this.sun.position.set(-40, 80, -30);
    this.setPark(DEFAULT_PARK);

    const shadowGeo = new THREE.CircleGeometry(0.6, 20);
    const shadowMat = basic('#000000', 0.13);
    const actor = (look: PlayerFigure): Actor => {
      const shadow = mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.05;
      this.root.add(look.root, shadow);
      return { figure: look, shadow };
    };
    // 両チームとも、守備用9人と攻撃用4人（打者＋走者3人）＋本塁打で出迎える仲間を用意しておき、表裏で出し分ける。
    this.fielders = [[], []];
    this.offense = [[], []];
    this.bench = [[], []];
    this.ball = mesh(new THREE.SphereGeometry(0.14, 16, 12), mat('#ffffff', { emissive: '#666666' }));
    this.ballShadow = mesh(new THREE.CircleGeometry(0.16, 16), basic('#000000', 0.35));
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.root.add(this.ball, this.ballShadow, this.overlays.group);
    this.actor = actor;
    this.umpires = Object.fromEntries(UMPIRE_ROLES.map((r) => [r, actor(new PlayerFigure(UMPIRE_LOOK, '', { manager: true }))])) as Record<UmpireRole, Actor>;
    // 球審はマスクをつける。
    this.umpires.home.figure.gear = 'umpire';
  }

  private readonly actor: (f: PlayerFigure) => Actor;
  /** グラウンドを照らす明かり。球場によって暗くする（Stadium.fieldLight）。 */
  private readonly hemi = new THREE.HemisphereLight('#ffffff', '#6a8f4e', LIGHT);
  private readonly sun = new THREE.DirectionalLight('#fff6e0', LIGHT);

  get crowd(): Crowd {
    return this.stadium.crowd;
  }

  get park(): Park {
    return this.stadium.park;
  }

  /** 軽量表示（観客・座席を少ない面で描く）に切り替える。変わったら球場を作り直す。 */
  setLowDetail(low: boolean) {
    if (detail.low === low) return;
    detail.low = low;
    const fans = this.crowd.teams;
    this.setPark(this.stadium.park, fans ?? undefined, true);
  }

  /** 球場を切り替える（同じ球場なら何もしない。rebuild なら作り直す）。fans を渡すと観客をその2チームのファンにする。 */
  setPark(park: Park, fans?: [TeamColors, TeamColors], rebuild = false) {
    if (rebuild || this.stadium?.park.id !== park.id) {
      if (this.stadium) {
        this.root.remove(this.stadium.group);
        this.stadium.dispose();
      }
      this.stadium = buildStadium(park);
      this.root.add(this.stadium.group);
      this.scene.background = new THREE.Color(this.stadium.sky);
      this.scene.fog = new THREE.Fog(this.stadium.sky, 180, 420);
      this.scoreboard.setStadium(this.stadium);
      const light = this.stadium.fieldLight;
      this.hemi.intensity = this.sun.intensity = LIGHT * (light?.intensity ?? 1);
      this.hemi.color.set(light?.color ?? '#ffffff');
      this.sun.color.set(light?.color ?? '#fff6e0');
    }
    if (fans) this.crowd.setTeams(fans);
  }

  /** 試合を表示する。チームの色で選手を作り直す。 */
  attach(m: Match) {
    this.match = m;
    this.frames = [];
    this.recordedPitchClock = -1;
    this.lastReplayPass = null;
    for (const t of [0, 1] as TeamIndex[]) {
      for (const a of [...this.fielders[t], ...this.offense[t], ...this.bench[t], ...this.coaches[t]]) this.root.remove(a.figure.root, a.shadow);
      const team = m.state.teams[t].team;
      const look = uniformLook(team, t === 1 ? 'home' : 'visitor');
      this.fielders[t] = FIELD_POSITIONS.map(() => this.actor(new PlayerFigure(look, team.abbr)));
      this.offense[t] = [0, 1, 2, 3].map(() => this.actor(new PlayerFigure(look, team.abbr)));
      // 打者・走者はヘルメット、捕手はマスクをつける。
      for (const a of this.offense[t]) a.figure.gear = 'helmet';
      this.fielders[t][FIELD_POSITIONS.indexOf('C')].figure.gear = 'catcher';
      this.bench[t] = Array.from({ length: BENCH_PLAYERS + 1 }, (_, k) => this.actor(new PlayerFigure(look, team.abbr, { manager: k === BENCH_PLAYERS })));
      this.coaches[t] = [0, 1].map(() => this.actor(new PlayerFigure(look, team.abbr)));
      const reserves = [...team.batters, ...team.pitchers].filter((p) => !team.lineup.includes(p.id));
      for (let k = 0; k < BENCH_PLAYERS; k++) this.bench[t][k].figure.setCharacter(reserves[k % reserves.length]);
    }
    this.setPark(m.park, [m.state.teams[0].team.colors, m.state.teams[1].team.colors]);
    this.rig.setMode('A');
    this.rig.snap({ ball: v3(0, 1, 18), ballAirborne: false });
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    // 縦長の画面でも球場が入るよう、狭いときは画角を広げる。
    this.rig.baseFov = w / h < 1.2 ? 62 : 48;
    this.camera.fov = this.rig.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** チーム t のベンチ入りの選手を、ベンチの中に座らせる（何人かは手すりから身を乗り出し、監督は手すりの前に立つ）。 */
  private seatBench(t: TeamIndex, clock: number) {
    const side = t === 1 ? 1 : -1;
    this.bench[t].forEach((a, k) => {
      const manager = k === BENCH_PLAYERS;
      const seat = BENCH_SEATS[k];
      const spot = manager ? { x: -0.1, z: 0.95 } : seat ?? { x: k === 6 ? -2.1 : 1.3, z: 0.98 };
      const { pos, facing } = dugoutSpot(this.park, side, spot.x, spot.z);
      const pose = seat && !manager ? 'sit' : 'lean';
      this.place(a, pos, facing + (pose === 'lean' ? 0 : (k % 3 - 1) * 0.15), pose, clock + k * 3.7);
    });
  }

  private place(a: Actor, p: Vec3, facing: number, pose: PoseName, t: number, visible = true, bats?: 'R' | 'L', throws?: 'R' | 'L', form?: PitchForm) {
    this.recording?.push([a, { ...p }, facing, pose, t, visible, bats, throws, form]);
    a.figure.root.visible = visible;
    a.shadow.visible = visible;
    if (!visible) return;
    a.figure.root.position.set(p.x, p.y, p.z);
    // 約1.85mのモデルを実寸に近い大きさで置く（判定には影響しない）。
    a.figure.root.scale.setScalar(FIGURE_SCALE);
    a.figure.root.rotation.y = facing;
    a.shadow.position.set(p.x, 0.05, p.z);
    a.figure.pose({ name: pose, t, bats, throws, form });
  }

  /**
   * メニュー表示中：球場の上をゆっくり回る。
   * tour（球場を見る画面）なら、屋外の球場は周りの景色まで見えるよう、引いて高い所から回る（ドームは屋根の中から）。
   */
  idle(dt: number, tour = false) {
    this.time += dt;
    this.match = null;
    this.stadium.update(dt);
    for (const a of this.allActors()) this.place(a, HOME, 0, 'idle', 0, false);
    this.ball.visible = false;
    this.ballShadow.visible = false;
    this.overlays.group.visible = false;
    this.crowd.setBatter(null);
    const a = this.time * 0.06;
    const wide = tour && !this.stadium.park.dome;
    const r = wide ? 185 : 70;
    this.camera.position.set(-Math.sin(a) * r, wide ? 70 : 38, 45 - Math.cos(a) * r);
    this.camera.lookAt(0, wide ? 8 : 0, 45);
    this.scoreboard.update(null);
  }

  private readonly worldPos = new THREE.Vector3();

  /**
   * カメラから遠い選手は、顔の部品やユニフォームのラインを描かない（画面では1ピクセルにも満たず、描画の回数だけ増えるので）。
   * ズームしているときは画角に合わせて近く扱う。カメラを動かしたあと、描画の直前に呼ぶ。
   */
  cullDetail() {
    const near = detail.low ? 16 : 32;
    const zoom = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(24));
    const limit = (near / zoom) ** 2;
    const cam = this.camera.position;
    for (const a of this.allActors()) {
      if (!a.figure.root.visible) continue;
      a.figure.setFineDetail(a.figure.root.getWorldPosition(this.worldPos).distanceToSquared(cam) < limit);
    }
  }

  private allActors(): Actor[] {
    return [...this.fielders[0], ...this.fielders[1], ...this.offense[0], ...this.offense[1], ...this.bench[0], ...this.bench[1], ...this.coaches[0], ...this.coaches[1], ...Object.values(this.umpires)];
  }

  /** ネクストバッターズサークルで、打者（打順 order）が素振りして待つ。ベンチの GREETERS 番目の選手が務める。 */
  private placeOnDeck(m: Match, off: TeamIndex, order: number) {
    const t = m.state.teams[off];
    const b = t.lineup[order % t.lineup.length];
    const p = onDeckPos(off === 1 ? 1 : -1);
    this.place(this.bench[off][GREETERS], p, facingTo(p, HOME) + (b.bats === 'R' ? Math.PI / 2 : -Math.PI / 2), 'warmup', m.clock + order * 0.7, true, b.bats);
  }

  /** 審判を立たせる。球審は投球のあいだ構え、コールのときは動く。塁審は判定のときだけ動く。 */
  private placeUmpires(m: Match, play: PlaySim | null) {
    // 打球の出来事（アウト・セーフ）を、いちばん近い審判に判定させる。
    if (play !== this.umpirePlay) {
      this.umpirePlay = play;
      this.umpireEvents = 0;
    }
    if (play) {
      for (const e of play.events.slice(this.umpireEvents)) if (e.type === 'out' || e.type === 'safe') this.judge(e, m.clock);
      this.umpireEvents = play.events.length;
    }
    const call = m.umpireCall && m.clock - m.umpireCall.clock < UMPIRE_ACT ? m.umpireCall : null;
    for (const role of UMPIRE_ROLES) {
      const p = UMPIRE_POSITIONS[role];
      const act = this.umpireAct[role];
      const acting = act && m.clock - act.clock < UMPIRE_ACT ? act : null;
      if (role === 'home') {
        // 投球の場面（カメラ A）：捕手と本塁が隠れないよう、打者と反対側へずらして小さめに描き、投球前からかがんで構える。
        // 人が投げる・打つときの近い視点では描かない（捕手と同じ）。
        const atBat = m.phase === 'pre-pitch' || m.phase === 'windup' || m.phase === 'pitch' || (m.phase === 'result' && !m.trot && !m.brawl);
        const close = (m.humanBatting || m.humanPitching) && atBat;
        const bats = currentBatter(m.state).bats;
        // 投球練習のあいだも、捕手の横に立って見守る。
        const aside = atBat || m.phase === 'warmup';
        const spot = aside ? v3(bats === 'R' ? 0.75 : -0.75, 0, p.z - 0.3) : p;
        if (acting) this.place(this.umpires.home, spot, acting.facing, acting.pose, m.clock - acting.clock, !close);
        else if (call && m.phase === 'result') this.place(this.umpires.home, spot, 0, call.kind === 'strikeout' ? 'strikeout' : 'call', m.clock - call.clock, !close);
        else this.place(this.umpires.home, spot, 0, atBat ? 'crouch' : 'idle', m.clock, !close);
        if (aside) this.umpires.home.figure.root.scale.setScalar(1.05);
        continue;
      }
      if (acting) this.place(this.umpires[role], p, acting.facing, acting.pose, m.clock - acting.clock);
      else this.place(this.umpires[role], p, facingTo(p, v3(0, 0, 12)), 'idle', m.clock);
    }
  }

  private judge(e: PlayEvent, clock: number) {
    const role = UMPIRE_ROLES.reduce((a, b) => (Math.hypot(UMPIRE_POSITIONS[b].x - e.pos.x, UMPIRE_POSITIONS[b].z - e.pos.z) < Math.hypot(UMPIRE_POSITIONS[a].x - e.pos.x, UMPIRE_POSITIONS[a].z - e.pos.z) ? b : a));
    this.umpireAct[role] = { pose: e.type === 'out' ? 'call' : 'safe', clock, facing: facingTo(UMPIRE_POSITIONS[role], e.pos) };
  }

  /** リプレイ：投球はカメラ A、打球はカメラ R で、記録した場面を再生する。 */
  private playReplay(m: Match, r: NonNullable<Match['replay']>, dt: number) {
    const target = r.from + m.phaseTime * r.speed;
    let frame = this.frames[0];
    for (const f of this.frames) if (f.t <= target) frame = f;
    for (const a of this.allActors()) this.place(a, HOME, 0, 'idle', 0, false);
    if (!frame) return;
    // 結果の反映で打順や塁上の選手が変わっていても、映像には元の打者・走者を出す。
    if (m.play) for (const [i, runner] of m.play.runners.entries()) {
      const slot = frame.phase === 'play' ? i : runner.origin;
      this.offense[this.recordedOffense][slot].figure.setCharacter(findBatter(m.state, runner.playerId));
    }
    for (const args of frame.places) this.place(...args);
    this.ball.visible = this.ballShadow.visible = frame.ballVisible;
    this.ball.position.set(frame.ball.x, frame.ball.y, frame.ball.z);
    this.ballShadow.position.set(frame.ball.x, 0.06, frame.ball.z);
    this.rig.setMode(frame.phase === 'play' ? 'R' : 'A');
    const focus = { ball: frame.ball, ballAirborne: frame.ballAir, batterSide: frame.batterSide, close: frame.close };
    if (this.lastReplayPass !== r.pass) this.rig.snap(focus);
    else this.rig.update(dt, focus);
    this.lastReplayPass = r.pass;
  }

  /** core の座標を画面上の位置（CSS ピクセル）にする。カメラの後ろなら null。 */
  project(p: Vec3, width: number, height: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(-p.x, p.y, p.z).project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
  }

  /** 画面上の点からカメラの光線を伸ばし、指定した奥行きで core の座標へ戻す。 */
  unprojectAtDepth(x: number, y: number, z: number, width: number, height: number): Vec3 | null {
    const origin = this.camera.position;
    const ray = new THREE.Vector3(x / width * 2 - 1, 1 - y / height * 2, 0.5).unproject(this.camera).sub(origin);
    const distance = (z - origin.z) / ray.z;
    if (!Number.isFinite(distance) || distance <= 0) return null;
    return { x: -(origin.x + ray.x * distance), y: origin.y + ray.y * distance, z };
  }

  update(dt: number) {
    const m = this.match;
    if (!m) return;
    this.time += dt;
    this.stadium.update(dt);
    this.overlays.group.visible = true;
    this.overlays.update(m, this.time);
    const s = m.state;
    for (const t of [0, 1] as TeamIndex[]) {
      const side = s.teams[t];
      FIELD_POSITIONS.forEach((pos, i) => {
        const player = pos === 'P' ? side.pitcher : side.lineup[side.positions.indexOf(pos)];
        this.fielders[t][i].figure.setCharacter(player);
      });
      this.offense[t][0].figure.setCharacter(side.lineup[side.battingIndex]);
      for (const base of [1, 2, 3] as const) {
        const runner = s.bases[base] ? findBatter(s, s.bases[base]!) : undefined;
        this.offense[t][base].figure.setCharacter(runner);
      }
    }
    this.scoreboard.update(s);
    const def = fieldingTeam(s);
    const off = battingTeam(s);
    const atBat = s.teams[off].lineup[s.teams[off].battingIndex];
    this.crowd.setBatter(s.over ? null : { id: atBat.id, name: atBat.name, team: off });
    // ラッキーセブン：攻守交代の場面に入ったら、次に攻撃するチームのファンがジェット風船を飛ばす。
    const lucky = m.phase === 'change' && m.luckySeven !== null ? `${s.inning}${s.half}` : '';
    if (lucky && lucky !== this.balloonKey && m.phaseTime > 0.8) {
      this.balloonKey = lucky;
      this.crowd.releaseBalloons(m.luckySeven!);
    }
    if (m.phase === 'change' && this.lastPhase !== 'change') {
      this.changeFrom = new Map(this.allActors().filter((a) => a.figure.root.visible).map((a) => [a, { ...a.figure.root.position }]));
    }
    this.lastPhase = m.phase;
    if (m.phase === 'replay' && m.replay) {
      this.playReplay(m, m.replay, dt);
      return;
    }
    this.lastReplayPass = null;
    const other = (t: TeamIndex) => (t === 0 ? 1 : 0) as TeamIndex;
    for (const a of [...this.coaches[0], ...this.coaches[1]]) this.place(a, HOME, 0, 'idle', 0, false);
    // 守っていないチームの守備用・攻撃していないチームの攻撃用は隠す。
    for (const a of this.fielders[other(def)]) this.place(a, HOME, 0, 'idle', 0, false);
    for (const a of this.offense[other(off)]) this.place(a, HOME, 0, 'idle', 0, false);
    // ベンチの選手と監督は、本塁打の出迎えと乱闘の場面だけ出てくる。
    for (const a of [...this.bench[0], ...this.bench[1]]) this.place(a, HOME, 0, 'idle', 0, false);

    const play = m.play;
    // 投球動作からプレー終了までを記録する。次の投球が始まったら前の記録を捨てる。
    const record = dt > 0 && (m.phase === 'windup' || m.phase === 'pitch' || m.phase === 'play');
    if (record && this.recordedPitchClock !== m.replayStartClock) {
      this.recordedPitchClock = m.replayStartClock;
      this.recordedOffense = off;
      this.frames = [];
    }
    this.recording = record ? [] : null;
    if (record) for (const a of this.allActors()) this.place(a, HOME, 0, 'idle', 0, false);
    // ベンチの選手と監督は、ふだんはベンチの中にいる（後攻が一塁側）。出迎え・乱闘・継投などの場面では下で上書きする。
    for (const t of [0, 1] as const) this.seatBench(t, m.clock);
    const trot = m.phase === 'result' ? m.trot : null;
    const steal = m.phase === 'result' ? m.stealScene : null;
    const trotTime = m.phaseTime;
    const brawl = m.phase === 'result' ? m.brawl : null;
    let ballPos: Vec3 = v3(0, 1.6, 18);
    let ballVisible = true;
    let ballAir = false;
    /** 出迎えの場面でカメラ D を置く向き。 */
    let greetFrom: Vec3 | undefined;

    if (brawl) {
      // 乱闘の場面：打者・走者・守備・両軍のベンチと監督が、本塁とマウンドの間でもみ合う。
      const t = m.phaseTime;
      brawl.offense(t).forEach((f, i) => this.place(this.offense[off][i], f?.pos ?? HOME, f?.facing ?? 0, f?.anim ?? 'idle', f?.t ?? 0, !!f));
      brawl.fielders(t).forEach((f, i) => this.place(this.fielders[def][i], f.pos, f.facing, f.anim, f.t));
      brawl.bench('offense', t).forEach((f, i) => this.place(this.bench[off][i], f.pos, f.facing, f.anim, f.t));
      brawl.bench('defense', t).forEach((f, i) => this.place(this.bench[def][i], f.pos, f.facing, f.anim, f.t));
      if (brawl.brawling(t)) {
        this.crowd.cheer(0.6, off);
        this.crowd.cheer(0.6, def);
      }
      ballVisible = false;
    } else if (m.phase === 'change') {
      // 攻守交代の場面：攻撃していた打者・走者・コーチと守っていた選手は、いた場所からベンチの中まで走って入る。
      // 次に守る選手と次のコーチ・打者は、ベンチの中から持ち場へ走る。場面の終わりにちょうど着くので、誰も急に現れたり消えたりしない。
      const k = m.phaseTime / m.changeDuration;
      const offSide = off === 1 ? 1 : -1;
      const defSide = def === 1 ? 1 : -1;
      const run = (a: Actor, from: Vec3, to: Vec3, i: number, leaving: boolean) => {
        // 少しずつずらして走り出す。
        const u = clamp((k - (i % 9) * 0.02) / 0.85, 0, 1);
        const p = v3(from.x + (to.x - from.x) * u, 0, from.z + (to.z - from.z) * u);
        this.place(a, p, u < 1 ? facingTo(from, to) : facingTo(to, HOME), u < 1 ? 'run' : 'idle', m.clock, leaving ? u < 1 : u > 0);
      };
      FIELD_POSITIONS.forEach((pos, i) => {
        const spot = DEFAULT_FIELD_POSITIONS[pos as Position];
        run(this.fielders[off][i], this.changeFrom.get(this.fielders[off][i]) ?? spot, dugoutDoor(this.park, offSide, i), i, true);
        run(this.fielders[def][i], dugoutDoor(this.park, defSide, i), spot, i, false);
      });
      // 守りに戻る側の打者・走者・ネクストの打者・コーチ。もともと出ていなかった人は出さない。
      [...this.offense[def], this.bench[def][GREETERS], ...this.coaches[def]].forEach((a, i) => {
        const from = this.changeFrom.get(a);
        if (from) run(a, from, dugoutDoor(this.park, defSide, i), i, true);
      });
      this.coaches[off].forEach((a, i) => run(a, dugoutDoor(this.park, offSide, i), coachBox(i === 0 ? 1 : -1), i, false));
      run(this.bench[off][GREETERS], dugoutDoor(this.park, offSide, 0), onDeckPos(offSide), 0, false);
      for (const a of this.offense[off]) this.place(a, HOME, 0, 'idle', 0, false);
      ballVisible = false;
    } else if (m.phase === 'relief' && m.relief) {
      // 投手交代の場面：外野手はその場で待ち、内野手と捕手はマウンドへ。監督とリリーフが来て、代わった投手はベンチへ。
      const r = m.relief;
      const t = m.phaseTime;
      const gather = r.gathering(t);
      FIELD_POSITIONS.forEach((pos, i) => {
        const k = GATHER.indexOf(pos as Position);
        const p = DEFAULT_FIELD_POSITIONS[pos as Position];
        if (pos === 'P') {
          const f = r.reliever(t);
          this.place(this.fielders[def][i], f.pos, f.facing, f.anim, f.t, true, undefined, s.teams[def].pitcher.throws);
        } else if (k >= 0) this.place(this.fielders[def][i], gather[k].pos, gather[k].facing, gather[k].anim, gather[k].t);
        else this.place(this.fielders[def][i], p, facingTo(p, HOME), 'idle', m.clock);
      });
      const mg = r.manager(t);
      this.place(this.bench[def][BENCH_PLAYERS], mg.pos, mg.facing, mg.anim, mg.t);
      const lv = r.leaving(t);
      this.place(this.bench[def][0], lv.pos, lv.facing, lv.anim, lv.t);
      this.placeRunners(m, off);
      this.place(this.offense[off][0], HOME, 0, 'idle', 0, false);
      // 打席に入る打者は、サークルで待つ。
      this.placeOnDeck(m, off, s.teams[off].battingIndex);
      ballVisible = false;
    } else if (m.phase === 'warmup' && m.warmup) {
      // 投球練習の場面：投手が捕手へ投げ、最後に捕手が二塁へ送球する。打席に入る打者はサークルで待つ。
      const w = m.warmup;
      const t = m.phaseTime;
      FIELD_POSITIONS.forEach((pos, i) => {
        const p = DEFAULT_FIELD_POSITIONS[pos as Position];
        const f = pos === 'P' ? w.pitcher(t) : pos === 'C' ? w.catcher(t) : pos === '2B' ? w.cover(t) : null;
        const form = pos === 'P' ? { delivery: deliveryOf(s.teams[def].pitcher), stretch: false } : undefined;
        if (f) this.place(this.fielders[def][i], f.pos, f.facing, f.anim, f.t, true, undefined, pos === 'P' ? s.teams[def].pitcher.throws : undefined, form);
        else this.place(this.fielders[def][i], p, facingTo(p, HOME), 'idle', m.clock);
      });
      for (const a of this.offense[off]) this.place(a, HOME, 0, 'idle', 0, false);
      this.placeOnDeck(m, off, s.teams[off].battingIndex);
      ballPos = w.ball(t);
    } else if (play && trot) {
      // 本塁打の場面：守備の選手はその場で立ち止まり、打者と走者がダイヤモンドを回る。観客は沸き続ける。
      // 本塁の近く（捕手）は、打者がベンチへ向かう道と反対側へよける。
      const aside = v3(-trot.dugoutSide * 4.5, 0, -2.5);
      for (const f of play.fielders) {
        const near = Math.hypot(f.pos.x, f.pos.z) < 6;
        this.place(this.fielders[def][FIELD_POSITIONS.indexOf(f.position)], near ? aside : f.pos, near ? facingTo(aside, HOME) : f.facing, 'idle', m.clock);
      }
      trot.runners(trotTime).forEach((r, i) => this.place(this.offense[off][i], r?.pos ?? HOME, r?.facing ?? 0, r?.anim ?? 'idle', r?.t ?? 0, !!r));
      for (let i = play.runners.length; i < 4; i++) this.place(this.offense[off][i], HOME, 0, 'idle', 0, false);
      trot.greeters(trotTime).forEach((g, k) => this.place(this.bench[off][k], g.pos, g.facing, g.anim, g.t));
      // 次の打者はベンチの残りの1人（GREETERS 番目）が務める。
      const next = trot.nextBatter(trotTime);
      this.place(this.bench[off][GREETERS], next.pos, next.facing, next.anim, next.t);
      this.crowd.cheer(0.8, off);
      ballVisible = false;
    } else if (play) {
      for (const f of play.fielders) this.place(this.fielders[def][FIELD_POSITIONS.indexOf(f.position)], f.pos, f.facing, f.anim, f.animTime);
      play.runners.forEach((r, i) => {
        const a = this.offense[off][i];
        const p = PlaySim.runnerPos(r.u);
        const next = basePos(Math.min(4, Math.floor(r.u + 0.02) + (r.target >= r.u ? 1 : 0)));
        const moving = Math.abs(r.u - r.target) > 0.01;
        // アウトになった走者はしばらく残してから消す。生還した走者は消す。
        const visible = r.state === 'active' || (r.state === 'out' && play.time < 2);
        this.place(a, p, facingTo(p, next), moving ? 'run' : 'idle', play.time, visible);
      });
      for (let i = play.runners.length; i < 4; i++) this.place(this.offense[off][i], HOME, 0, 'idle', 0, false);
      this.placeOnDeck(m, off, s.teams[off].battingIndex + 1);
      ballPos = play.ball.pos;
      ballAir = play.ballMode === 'live' && play.ball.bounces === 0;
      ballVisible = play.ballMode !== 'dead' || !play.homeRun;
    } else {
      // 投球前後：守備位置に立ち、打者は打席、走者は塁上。
      for (const pos of FIELD_POSITIONS) {
        const a = this.fielders[def][FIELD_POSITIONS.indexOf(pos)];
        const p = DEFAULT_FIELD_POSITIONS[pos as Position];
        if (pos === 'P') {
          const pitching = m.phase === 'windup' || m.phase === 'pitch';
          const t = m.phase === 'windup' ? m.phaseTime : m.phase === 'pitch' ? WINDUP_TIME + m.pitchTime : 0;
          const pitcher = s.teams[def].pitcher;
          const form = { delivery: deliveryOf(pitcher), stretch: s.bases.some(Boolean) };
          this.place(a, v3(p.x + m.pitcherShift, 0.25, p.z), Math.PI, pitching ? 'pitch' : 'idle', t, true, undefined, pitcher.throws, form);
        } else if (pos === 'C') {
          // 人が投げる・打つときの打者側の近い視点では、ゾーンが隠れないよう捕手を描かない（投手側からは捕手の前にゾーンが来るので描く）。
          this.place(a, p, 0, 'crouch', m.clock, !(m.humanBatting || m.humanPitching) || this.rig.view === 'pitcher');
        } else {
          this.place(a, p, facingTo(p, HOME), 'idle', m.clock);
        }
      }
      const batter = s.teams[off].lineup[s.teams[off].battingIndex];
      const box = batterBox(batter.bats);
      box.x += m.batterStance;
      const swinging = m.phase === 'pitch' && m.swingStarted();
      const pose: PoseName = m.buntStance ? 'bunt' : swinging ? 'swing' : 'bat';
      const swingT = swinging && m.swing ? m.pitchTime - m.swing.time : 0;
      this.place(this.offense[off][0], box, batter.bats === 'R' ? Math.PI / 2 : -Math.PI / 2, pose, swingT, true, batter.bats);
      // 近い視点では打者が画面をふさがないよう、少し小さく描く。
      if (m.humanBatting || m.humanPitching) this.offense[off][0].figure.root.scale.setScalar(1.1);
      this.placeRunners(m, off);
      if (!s.over) this.placeOnDeck(m, off, s.teams[off].battingIndex + 1);
      if (m.phase === 'pitch' && m.pitch) {
        const bp = pitchPosition(m.pitch, m.pitchTime);
        // 捕手のミットで止まる。
        ballPos = bp.z < -1.0 ? v3(m.pitch.plate.x, m.pitch.plate.y, -1.0) : bp;
      } else if (m.phase === 'result' && m.pitch) {
        ballPos = v3(m.pitch.plate.x, m.pitch.plate.y, -1.0);
      } else {
        ballVisible = false;
      }
      if (steal) {
        this.placeSteal(m, steal, off, def);
        ballPos = steal.ballAt(m.phaseTime);
        ballVisible = true;
      }
      const pickoff = m.phase === 'result' ? m.pickoffScene : null;
      if (pickoff) {
        this.placePickoff(m, pickoff, off, def);
        ballPos = pickoff.ballAt(m.phaseTime);
        ballVisible = true;
      }
    }

    this.placeUmpires(m, play);
    this.ball.visible = ballVisible;
    this.ballShadow.visible = ballVisible;
    this.ball.position.set(ballPos.x, ballPos.y, ballPos.z);
    this.ballShadow.position.set(ballPos.x, 0.06, ballPos.z);

    // カメラ：打球が出たら B、捕球・着地の後は C、次の投球前に A。本塁打の場面は回る打者を追い、本塁に近づいたら出迎えの列を正面から。
    if (brawl) {
      this.rig.setMode('E');
      ballPos = brawl.focus(m.phaseTime);
    } else if (trot) {
      const batter = trot.batterPos(trotTime);
      const greet = trot.greeting(trotTime);
      this.rig.setMode(greet ? 'D' : 'B');
      if (greet) {
        const c = greet.center;
        ballPos = v3(c.x + (batter.x - c.x) * 0.3, 0, c.z + (batter.z - c.z) * 0.3);
        greetFrom = greet.from;
      } else ballPos = batter;
    } else if (steal) {
      this.rig.setMode('C');
    } else if (m.phase === 'change' && m.luckySeven !== null && m.phaseTime > 0.6) {
      // ラッキーセブン：ジェット風船が上がる応援席（ホームは右翼、ビジターは左翼）を見上げる。
      this.rig.setMode('B');
      ballPos = v3((m.luckySeven === 1 ? 1 : -1) * 45, 20, 82);
      ballAir = true;
    } else if (m.phase === 'change') {
      this.rig.setMode('C');
      ballPos = v3(0, 0, 30);
    } else if (m.phase === 'relief') {
      this.rig.setMode('C');
      ballPos = v3(0, 0, 14);
    } else if (m.phase === 'warmup') {
      this.rig.setMode('A');
    } else if (play && m.phase === 'play') {
      const settle = play.ballMode !== 'live' || (play.ball.bounces > 0 && play.time > 0.9) || play.time > 4.5;
      this.rig.setMode(settle ? 'C' : 'B');
    } else if (!play) {
      this.rig.setMode('A');
    }
    if (m.phase !== 'change') this.placeCoaches(m, off, play);
    if (this.recording) this.frames.push({ t: m.clock, phase: m.phase as ReplayFrame['phase'], batterSide: s.teams[off].lineup[s.teams[off].battingIndex].bats, close: (m.humanBatting || m.humanPitching), places: this.recording, ball: { ...ballPos }, ballVisible, ballAir });
    this.recording = null;
    const controlled = play && play.controlled >= 0 ? play.fielders[play.controlled].pos : null;
    const bats = s.teams[off].lineup[s.teams[off].battingIndex].bats;
    const close = (m.humanBatting || m.humanPitching) && m.phase !== 'warmup' && !steal;
    this.rig.update(dt, { ball: ballPos, ballAirborne: ballAir, player: controlled, batterSide: bats, close, from: greetFrom });
  }

  /** 盗塁の場面：捕手が投げ、野手がベースに入り、走者が滑り込み、塁審が判定する。 */
  private placeSteal(m: Match, scene: StealScene, off: TeamIndex, def: TeamIndex) {
    const t = m.phaseTime;
    const b = basePos(scene.base);
    const catcher = DEFAULT_FIELD_POSITIONS.C;
    const cAt = this.fielders[def][FIELD_POSITIONS.indexOf('C')];
    this.place(cAt, catcher, facingTo(catcher, b), t < scene.popTime + 0.5 ? 'throw' : 'idle', t);
    const c = scene.coverAt(t);
    const catching = t >= scene.arrive - 0.1;
    this.place(this.fielders[def][FIELD_POSITIONS.indexOf(scene.cover)], c, catching ? facingTo(c, HOME) : facingTo(c, b), catching ? 'catch' : 'run', catching ? t - scene.arrive + 0.1 : m.clock);
    for (const r of scene.runners) {
      const p = PlaySim.runnerPos(scene.runnerU(r, t));
      const where = scene.runnerState(r, t);
      const a = this.offense[off][r.from];
      if (where === 'there' && !r.safe && t >= scene.call) {
        // アウトになった走者は、ベンチのほうへ歩いて戻る。
        const side = off === 1 ? 1 : -1;
        const door = dugoutDoor(this.park, side, 0);
        const k = Math.min(1, (t - scene.call) * 0.09);
        const q = v3(p.x + (door.x - p.x) * k, 0, p.z + (door.z - p.z) * k);
        this.place(a, q, facingTo(p, door), 'walk', m.clock);
      } else if (where === 'there') {
        this.place(a, p, facingTo(p, HOME), 'idle', m.clock);
      } else {
        const next = basePos(r.from + 1);
        this.place(a, p, facingTo(p, next), where === 'slide' ? 'dive' : 'run', where === 'slide' ? t : m.clock);
      }
    }
    if (t >= scene.call && this.judgedSteal !== scene) {
      this.judgedSteal = scene;
      this.judge({ type: scene.safe ? 'safe' : 'out', pos: b }, m.clock);
    }
  }

  /** 牽制の場面：投手が振り向いて投げ、野手がベースに入り、走者が頭から帰塁する。 */
  private placePickoff(m: Match, scene: PickoffScene, off: TeamIndex, def: TeamIndex) {
    const t = m.phaseTime;
    const b = basePos(scene.base);
    const mound = DEFAULT_FIELD_POSITIONS.P;
    const at = v3(mound.x + m.pitcherShift, 0.25, mound.z);
    // throw の動作はおよそ 0.28 秒でリリースするので、ボールが手を離れる時刻に合わせる。
    const throwT = Math.max(0, t - (scene.turnTime - 0.28));
    this.place(this.fielders[def][FIELD_POSITIONS.indexOf('P')], at, facingTo(at, b), t < scene.turnTime + 0.5 ? 'throw' : 'idle', t < scene.turnTime + 0.5 ? throwT : m.clock, true, undefined, m.state.teams[def].pitcher.throws);
    const c = scene.coverAt(t);
    const catching = t >= scene.arrive - 0.1;
    this.place(this.fielders[def][FIELD_POSITIONS.indexOf(scene.cover)], c, catching ? facingTo(c, PlaySim.runnerPos(scene.startU)) : facingTo(c, b), catching ? 'catch' : 'run', catching ? t - scene.arrive + 0.1 : m.clock);
    const runner = this.offense[off][scene.base];
    const p = PlaySim.runnerPos(scene.runnerU(t));
    const where = scene.runnerState(t);
    if (where === 'there' && scene.out && t >= scene.call) {
      // アウトになった走者は、ベンチのほうへ歩いて戻る。
      const side = off === 1 ? 1 : -1;
      const door = dugoutDoor(this.park, side, 0);
      const k = Math.min(1, (t - scene.call) * 0.09);
      const q = v3(p.x + (door.x - p.x) * k, 0, p.z + (door.z - p.z) * k);
      this.place(runner, q, facingTo(p, door), 'walk', m.clock);
    } else if (where === 'there') this.place(runner, p, facingTo(p, basePos(scene.base + 1)), 'idle', m.clock);
    else this.place(runner, p, facingTo(p, b), where === 'dive' ? 'dive' : 'run', where === 'dive' ? t - (scene.reach - 0.3) : m.clock);
    if (t >= scene.call && this.judgedPickoff !== scene) {
      this.judgedPickoff = scene;
      this.judge({ type: scene.out ? 'out' : 'safe', pos: b }, m.clock);
    }
  }

  /** ランナーコーチ：ふだんは本塁を見て立ち、走者が来ると腕で次の塁を指す。 */
  private placeCoaches(m: Match, off: TeamIndex, play: PlaySim | null) {
    const live = m.phase === 'play' && play ? play.runners.filter((r) => r.state === 'active') : [];
    const first = coachBox(1);
    const third = coachBox(-1);
    const wave = live.some((r) => r.u >= 2 && r.target >= 4);
    const send = live.some((r) => r.u < 1 && r.target >= 2);
    this.place(this.coaches[off][0], first, facingTo(first, send ? basePos(2) : HOME), send ? 'point' : 'idle', m.clock);
    this.place(this.coaches[off][1], third, facingTo(third, wave ? HOME : basePos(2)), wave ? 'point' : 'idle', m.clock);
  }

  /** 塁上の走者（盗塁中は次の塁へ走る）。 */
  private placeRunners(m: Match, off: TeamIndex) {
    const s = m.state;
    for (const b of [1, 2, 3] as const) {
      const a = this.offense[off][b];
      const id = s.bases[b];
      const p = basePos(b);
      const running = b < 3 && m.phase !== 'relief' ? m.stealPosition(b as 1 | 2) : null;
      const lead = running !== null ? PlaySim.runnerPos(running) : v3(p.x + (basePos(b + 1).x - p.x) * 0.1, 0, p.z + (basePos(b + 1).z - p.z) * 0.1);
      this.place(a, lead, facingTo(lead, basePos(b + 1)), running !== null ? 'run' : 'idle', m.clock, !!id);
    }
  }
}
