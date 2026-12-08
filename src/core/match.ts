// 試合の進行。投球前 → 投球動作 → 投球 → インプレー → 結果表示 をくり返す。
// 合間に、リプレイ（本塁打・ダイビングキャッチ）、攻守交代、投手交代、投球練習の場面をはさむ。
// どのモードでも同じ流れを通り、違うのは「どちらのチームを人が操作するか」だけ。判定は rules.ts に任せる。

import { choosePitch, decideIntentionalWalk, decidePickoff, decideSteal, DEFAULT_STRATEGY, DIFFICULTY_ERROR, DIFFICULTY_HEART, DIFFICULTY_WINDOW, hittingPower, pickoffOutChance, planSwing, type Difficulty, type Strategy } from './ai.ts';
import { batContact, evaluateSwing, STANCE_RANGE, SWING_DURATION, timingWindow, type BatContact, type SwingCommand, type SwingMode } from './batting.ts';
import { Brawl } from './brawl.ts';
import { BASE_DISTANCE, batterBox, bullpenGate, DEFAULT_FIELD_POSITIONS, dugoutPos, parkOf, type Park } from './field.ts';
import { battingTeam, benchBatters, benchPitchers, createGameState, findBatter, score, currentBatter, currentPitcher, EXTRA_INNINGS, fieldingTeam, type GameState, type Innings, type MatchMode, type TeamIndex } from './gameState.ts';
import { HomeRunTrot } from './homerunTrot.ts';
import { clamp } from './math.ts';
import { PickoffScene } from './pickoffScene.ts';
import { StealScene } from './stealScene.ts';
import { LEAD, NO_INPUT, PlaySim, runnerSpeed, stealMargin, type PlayInput } from './play.ts';
import { AIM_RANGE, createPitch, hitsBatter, PITCH_AIM_RANGE, PITCH_TIME_SCALE, PITCHER_SHIFT_RANGE, DEFAULT_ZONE, fatigue, isStrike, pitchLimit, WINDUP_TIME, type Pitch, type PitchCommand, type PlatePoint } from './pitching.ts';
import { PitchingChange } from './relief.ts';
import { Rng } from './rng.ts';
import { FRAGILITY, injuryChance } from './registration.ts';
import { applyPickoff, applyPlay, applySteal, intentionalWalk, pitchCall, substitute, substitutionError, type PitchCall, type Substitution } from './rules.ts';
import { gameDayTeam, hookOf, ROLE_LABEL, roleOf, type Batter, type Pitcher, type PitchingHook, type TeamData } from './teams.ts';
import { POSITION_LABEL, type PitchType } from './types.ts';
import { Warmup } from './warmup.ts';

/** 手動モードの守備を人が操作するか、CPU に任せるか。 */
export type FieldingControl = 'manual' | 'auto';
/** 人が打つときの操作。標準はミートカーソル＋タイミング、かんたんはタイミングだけ。 */
export type BattingControl = 'standard' | 'easy';
/** 手動モードで人が攻撃するとき、指示していない走者を CPU が判断して走らせるか。手動ならフォースと帰塁だけ自動。 */
export type RunningControl = 'manual' | 'auto';

export type Phase = 'pre-pitch' | 'windup' | 'pitch' | 'play' | 'result' | 'replay' | 'change' | 'relief' | 'warmup' | 'over';

export interface MatchConfig {
  away: TeamData;
  home: TeamData;
  innings?: number;
  /** 延長の回数。省略すると規定イニングに応じた回数（EXTRA_INNINGS）。 */
  extraInnings?: number;
  /** 指名打者制。省略時は従来どおりDHあり。 */
  dh?: boolean;
  mode?: MatchMode;
  /** 人のチーム。手動モードで操作し、監督モードで方針を指示する。 */
  humanTeam?: TeamIndex;
  /** 手動モードの守備の操作（既定は手動）。 */
  fielding?: FieldingControl;
  /** 人が打つときの操作（既定は標準）。 */
  batting?: BattingControl;
  /** 手動モードの走塁（既定はオート）。 */
  running?: RunningControl;
  difficulty?: Difficulty;
  seed?: number;
}

export type MessageKind = 'call' | 'out' | 'hit' | 'run' | 'info';
export interface MatchMessage {
  text: string;
  kind: MessageKind;
}

const CURSOR_SPEED = 0.95;
/** 立ち位置を動かす速さ（m/秒）。 */
const SHIFT_SPEED = 0.6;
const START = { x: 0, y: (DEFAULT_ZONE.bottom + DEFAULT_ZONE.top) / 2 };
/** 判定の表示時間（秒）。自動モードでは短くする。 */
const RESULT_TIME = { call: 0.9, play: 1.8 };
/** 攻守交代の場面の長さ（秒）。守っていたチームがベンチへ戻り、次に守るチームが守備位置へ散る。自動モードでは短くする。 */
const CHANGE_TIME = 6;
/** ラッキーセブン（9回の試合の7回の攻撃の前）で、ジェット風船を飛ばすぶん攻守交代の場面を延ばす（秒）。 */
const LUCKY_SEVEN_TIME = 3.5;
/** 自動モードで、合間の場面（交代・投球練習）を早回しにする速さ。 */
const AUTO_SCENE_RATE = 1 / 0.6;
/** リプレイの再生速度。スローのあと、同じ投球を等速でもう一度見せる。 */
const REPLAY_SLOW_SPEED = 0.7;
const REPLAY_NORMAL_SPEED = 1;
/** 人が申告敬遠するとき、K をもう一度押して確かめるまでの猶予（秒）。 */
const IBB_CONFIRM_TIME = 2;
/** 牽制を受けた走者は、盗塁のスタートが遅れる（牽制1球あたりの秒、上限 2 球ぶん）。 */
const HELD_JUMP = 0.05;
/** CPU の投手が、投球前の場面になってから投げるまでの間合い（秒）。自動モードは見ているだけなので短め。 */
const AI_PITCH_DELAY = { normal: 2.0, auto: 0.8 };
/** 救援投手の力の目安（球速・制球・変化球）。 */
const power = (p: Pitcher) => (p.velocity - 130) * 2 + p.control + p.breaking;
/** CPU の中継ぎ・抑えが、回の頭で交代するまでに投げる球数の目安（1イニング投げていなくても）。 */
const RELIEVER_PITCHES = 22;
/** 序盤の継投や点差のついた試合では、中継ぎに2イニングまで任せる。そのときのアウト数と球数の目安。 */
const LONG_RELIEF = { outs: 6, pitches: 35 };
/** これ以上の点差なら、DHなしの試合で中継ぎに代打を出さない。 */
const BLOWOUT = 5;
/** これ以上の点差なら、終盤でも勝負どころではない。 */
const LONG_RELIEF_MARGIN = 4;
/** CPU チームが投手を代える疲れ（fatigue）の目安。監督の継投の早さで変わる。 */
const CPU_RELIEF_FATIGUE: Record<PitchingHook, number> = { quick: 0.95, normal: 1, patient: 1.05 };
/**
 * CPU チームの打ち込まれた投手の代えどき（NPB の継投を参考に）。失点数で機械的には代えず、確率で揺らす。
 * 先発は回の頭で考える：失点が free 点を超えた分だけ perRun ずつ代えたくなる（4点以上リードなら1点多く我慢）。
 * 5回を投げきるまでは勝ち投手の権利も考えて early 倍に抑える。
 * 回の途中は、その回に midRuns 点以上取られて走者がいるときだけ、打者ごとに midPerRun ずつ代えたくなる。
 * 終盤の接戦で late 失点し、その回も取られて得点圏に走者がいれば lateChance で代える。
 * 中継ぎ・抑えは reliever 失点か、blown 失点でリードを失って走者がいれば、回の途中は relieverChance で代える。
 * 早めの監督は失点の目安が1点少なく、我慢の監督は1点多い（HOOK_SHIFT）。
 */
const KNOCKOUT = { free: 3, perRun: 0.16, early: 0.5, earlyOuts: 15, midRuns: 4, midPerRun: 0.1, late: 3, lateChance: 0.5, reliever: 3, blown: 2, relieverChance: 0.35 };
const HOOK_SHIFT: Record<PitchingHook, number> = { quick: -1, normal: 0, patient: 1 };
/**
 * 先発が好投している（失点が runs 以下）あいだは、完投・完封を狙って引っぱる。
 * 疲れでは代えず、投げられる球数の目安（pitchLimit）を extra 球超えるまで続投し、最終回も抑えに代えない。
 * 打たれて失点が増えれば好投ではなくなり、ふだんの目安で代わる。ノーヒットなら NO_HITTER_EXTRA 球さらに粘る。
 */
const GOOD_OUTING: Record<PitchingHook, { runs: number; extra: number }> = {
  quick: { runs: 0, extra: 5 },
  normal: { runs: 1, extra: 10 },
  patient: { runs: 2, extra: 20 }
};
const NO_HITTER_EXTRA = 15;
/** 好投中の先発でも、最終回の頭にこれより疲れていれば抑えに代える。 */
const GOOD_OUTING_CLOSER_FATIGUE = 0.8;
/** 回の頭で、疲れの目安の RAMP_BEFORE 手前から RAMP 幅をかけて、代える確率が 0 から 1 へ上がる。 */
const TIRED_RAMP = { before: 0.15, width: 0.2 };
/** 投げられる球数の目安（pitchLimit）をこれだけ超えたら、回の途中でも代える。 */
const EXHAUSTED_EXTRA = 12;
/** 勝ちパターンの中継ぎ（セットアッパー）の人数。 */
const SETUP_COUNT = 2;
/** 勝ちパターンの中継ぎ：中継ぎのうち力のある順に SETUP_COUNT 人。 */
export const setupMen = (t: TeamData): Pitcher[] => t.pitchers.filter((p) => roleOf(p) === 'reliever').sort((a, b) => power(b) - power(a)).slice(0, SETUP_COUNT);
/** 投手が打者1人ごとに負傷で降板する確率（故障しやすさ 30 の投手。9回の試合でおよそ200試合に1度）。 */
const INJURY_PER_BATTER = 0.00015;

/**
 * 試合の途中経過（投球前の場面だけで取る）。端末に保存して、開き直しても続きから遊べるようにする。
 * JSON にできる値だけを持つ。
 */
export interface MatchSnapshot {
  state: GameState;
  rng: number;
  clock: number;
  humanTeam: TeamIndex;
  difficulty: Difficulty;
  fielding: FieldingControl;
  batting: BattingControl;
  running: RunningControl;
  strategy: Strategy;
  cpuStrategy: Strategy;
  swingMode: SwingMode;
  /** 人のチームが強振を使える残りの回数。以前の保存データには無い。 */
  powerLeft?: number;
  pitcherShift: number;
  batterStance: number;
  shiftOwner: { pitcher: string; batter: string };
  inningStart: { key: string; pitcherId: string; runs: number };
}

/** 人のチームが1試合で強振を使える回数（イニング数と同じ。3回制なら3回、9回制なら9回）。延長では増えない。 */
export const powerSwingLimit = (innings: number): number => innings;

export class Match {
  readonly state: GameState;
  /** 試合をする球場（ホームの球団の本拠地）。 */
  readonly park: Park;
  readonly humanTeam: TeamIndex;
  difficulty: Difficulty;
  phase: Phase = 'pre-pitch';
  phaseTime = 0;
  /** 本塁打の後、打者と走者がダイヤモンドを回る場面（結果を出しているあいだだけ）。時刻は phaseTime。J でとばせる。 */
  trot: HomeRunTrot | null = null;
  /** 死球の後の乱闘の場面（結果を出しているあいだだけ）。時刻は phaseTime。J でとばせる。 */
  brawl: Brawl | null = null;
  /** 試合開始からの時間（ゲーム内の秒）。 */
  clock = 0;

  pitchCmd: PitchCommand | null = null;
  pitch: Pitch | null = null;
  pitchTime = 0;
  swing: SwingCommand | null = null;
  swingDone = false;
  lastSwingMissed = false;
  play: PlaySim | null = null;
  message: MatchMessage | null = null;
  /** 攻守交代の場面の長さ（秒。phase が 'change' のあいだの時刻は phaseTime）。 */
  changeDuration = CHANGE_TIME;
  /** 今の投球前の場面が何回の表か裏か。結果のあとで変わっていれば攻守交代の場面をはさむ。 */
  private halfKey = '';
  /** ラッキーセブンの攻守交代の場面なら、ジェット風船を飛ばすチーム（次に攻撃するチーム）。 */
  luckySeven: TeamIndex | null = null;
  /** 投手交代の場面（phase が 'relief' のあいだ）と、投球練習の場面（'warmup' のあいだ）。時刻は phaseTime。 */
  relief: PitchingChange | null = null;
  warmup: Warmup | null = null;
  /** 投手が代わったので、次の投球前に投手交代の場面をはさむ。 */
  private reliefPending = false;
  /**
   * リプレイ（phase が 'replay' のあいだ）：投球動作からプレー終了までの clock を speed 倍で見せる。記録と再生は画面側（render/view.ts）。
   * 本塁打とダイビングキャッチのあと、結果を出し終えてから見せる。自動モードでは見せない。
   */
  replay: { from: number; to: number; speed: number; pass: 'slow' | 'normal' } | null = null;
  private replayPending: { from: number; to: number } | null = null;
  /** 現在の投球動作が始まった clock。 */
  replayStartClock = 0;
  /** 球審のコール（ストライク・三振）。clock はコールした時刻。表示だけ。 */
  umpireCall: { kind: 'strike' | 'strikeout'; clock: number } | null = null;

  /** 投手側のコースカーソルと球種、打者側のミートカーソルと打撃モード。 */
  aim: PlatePoint = { ...START };
  pitchType: PitchType = 'fastball';
  batCursor: PlatePoint = { ...START };
  swingMode: SwingMode = 'meet';
  /** 人のチームが、この試合で強振を使える残りの回数（振ったら1つ減る。空振りでも減る。1点取るごとに1つ増える）。 */
  powerLeft: number;
  /** 強振を増やすために見ている、人のチームの得点。 */
  private scoredForPower = 0;
  buntStance = false;
  /** 投手のプレート上の位置と、打者の打席での立ち位置（m、一塁側が +）。投手・打者が代わるまで保つ。 */
  pitcherShift = 0;
  batterStance = 0;
  /** 盗塁のスタート（投球動作に入ってからの秒、まだなら null）と、走る走者の元の塁。 */
  stealStart: number | null = null;
  stealers: (1 | 2)[] = [];
  /** 盗塁の送球の場面（結果の場面のあいだ）。アウト・セーフは場面の終わりに試合へ反映する。 */
  stealScene: StealScene | null = null;
  /** 牽制の場面（結果の場面のあいだ）。アウトなら場面の終わりに試合へ反映する。 */
  pickoffScene: PickoffScene | null = null;
  /** この打席で牽制した回数（走者は牽制されるほどリードが小さくなる）。 */
  pickoffs = 0;
  /** 人が K を1回押して申告敬遠を確かめているあいだ（clock の時刻まで）。 */
  ibbArmedUntil = -1;
  /** 直前の打球がバットのどこに当たったか（表示用）。 */
  lastContact: BatContact | null = null;
  private shiftOwner = { pitcher: '', batter: '' };

  /** 人のチームの方針（監督モード・自動モードで AI が使う）。CPU チームは通常。 */
  strategy: Strategy = { ...DEFAULT_STRATEGY };
  readonly cpuStrategy: Strategy = { ...DEFAULT_STRATEGY };

  /** 手動モードの守備の操作。変えると次の打球から反映される。 */
  fielding: FieldingControl;
  /** 人が打つときの操作。変えると次の投球から反映される。 */
  batting: BattingControl;
  /** 手動モードの走塁。変えると次の打球から反映される。 */
  running: RunningControl;

  /** 次の投球前に切り替えるモード。 */
  pendingMode: MatchMode | null = null;

  /** タイム（選手交代）の要求。次の投球前になったら画面側が交代画面を開いて false に戻す。 */
  timeoutRequested = false;
  /** 直近の選手交代の知らせ（clock は知らせた時刻）。 */
  notice: { text: string; clock: number } | null = null;

  private readonly rng: Rng;
  private aiDelay = 1;
  private resultTime = 0;
  /** いまの投手が、この回に入ったとき（回の途中で出てきたときは登板したとき）までの失点。 */
  private inningStart = { key: '', pitcherId: '', runs: 0 };
  /** CPU の代打・申告敬遠を決めた打席（打席のはじめに一度だけ決める）。 */
  private pinchDecided = '';
  private walkDecided = '';
  /** この投球前の場面で、CPU が牽制するかを決めたか。 */
  private pickoffDecided = false;

  constructor(c: MatchConfig) {
    const innings = c.innings ?? 3;
    const extra = c.extraInnings ?? EXTRA_INNINGS[innings as Innings] ?? 0;
    this.state = createGameState(gameDayTeam(c.away), gameDayTeam(c.home), innings, c.mode ?? 'manual', extra, c.dh ?? true);
    this.powerLeft = powerSwingLimit(innings);
    this.park = parkOf(c.home.id);
    this.humanTeam = c.humanTeam ?? 1;
    this.difficulty = c.difficulty ?? 'normal';
    this.fielding = c.fielding ?? 'manual';
    this.batting = c.batting ?? 'standard';
    this.running = c.running ?? 'auto';
    this.rng = new Rng(c.seed ?? Date.now() % 2 ** 31);
    this.enterPrePitch();
  }

  /** いまの途中経過。投球前の場面（投手交代の場面を待っていない）でなければ null。 */
  snapshot(): MatchSnapshot | null {
    if (this.phase !== 'pre-pitch' || this.reliefPending || this.pendingMode) return null;
    return structuredClone({
      state: this.state,
      rng: this.rng.state,
      clock: this.clock,
      humanTeam: this.humanTeam,
      difficulty: this.difficulty,
      fielding: this.fielding,
      batting: this.batting,
      running: this.running,
      strategy: this.strategy,
      cpuStrategy: this.cpuStrategy,
      swingMode: this.swingMode,
      powerLeft: this.powerLeft,
      pitcherShift: this.pitcherShift,
      batterStance: this.batterStance,
      shiftOwner: this.shiftOwner,
      inningStart: this.inningStart
    });
  }

  /** 途中経過から試合を作り直す。打順・投手は球団の選手と同じもの（同じ参照）に戻す。 */
  static restore(snap: MatchSnapshot): Match {
    const s = structuredClone(snap.state);
    for (const t of s.teams) {
      t.lineup = t.lineup.map((b) => t.team.batters.find((x) => x.id === b.id) ?? b);
      t.pitcher = t.team.pitchers.find((p) => p.id === t.pitcher.id) ?? t.pitcher;
    }
    const m = new Match({ away: s.teams[0].team, home: s.teams[1].team, innings: s.innings, extraInnings: s.extraInnings, mode: s.mode, humanTeam: snap.humanTeam, difficulty: snap.difficulty, fielding: snap.fielding, batting: snap.batting, running: snap.running, seed: 1 });
    Object.assign(m.state, s);
    m.rng.state = snap.rng;
    m.clock = snap.clock;
    m.strategy = snap.strategy;
    Object.assign(m.cpuStrategy, snap.cpuStrategy);
    m.swingMode = snap.swingMode;
    m.powerLeft = snap.powerLeft ?? m.powerLeft;
    m.scoredForPower = score(m.state, m.humanTeam);
    m.pitcherShift = snap.pitcherShift;
    m.batterStance = snap.batterStance;
    m.shiftOwner = snap.shiftOwner;
    m.inningStart = snap.inningStart;
    m.enterPrePitch(false);
    return m;
  }

  get mode(): MatchMode {
    return this.state.mode;
  }

  /**
   * モードを切り替える。投球前ならすぐ、投球が始まっていれば次の投球前に切り替わる。
   * 試合状態はモードに関係なく共通なので、切り替えても変わらない。
   */
  requestMode(mode: MatchMode) {
    if (this.phase === 'over') return;
    if (this.phase === 'pre-pitch' && !this.pitchCmd) {
      this.pendingMode = mode;
      this.enterPrePitch();
      return;
    }
    this.pendingMode = mode === this.state.mode ? null : mode;
  }

  /** 次に切り替わる予定のモード（予約がなければ今のモード）。 */
  get nextMode(): MatchMode {
    return this.pendingMode ?? this.state.mode;
  }

  /** 監督モードの方針（人のチームの AI が使う）。 */
  setStrategy(s: Partial<Strategy>) {
    this.strategy = { ...this.strategy, ...s };
  }

  /** 投球前で、まだ投球が始まっていない（選手交代ができる）。 */
  get canSubstitute(): boolean {
    return this.phase === 'pre-pitch' && !this.pitchCmd;
  }

  requestTimeout() {
    if (this.phase !== 'over') this.timeoutRequested = true;
  }

  /** 人のチームの選手交代。投球前だけ。できなければ理由を返す。 */
  substitute(sub: Substitution): string | null {
    if (!this.canSubstitute) return '投球前だけ交代できます';
    const error = substitutionError(this.state, this.humanTeam, sub);
    if (error) return error;
    this.applySubstitution(this.humanTeam, sub);
    if (sub.kind === 'pitcher') this.reliefPending = true;
    this.enterPrePitch();
    return null;
  }

  private applySubstitution(team: TeamIndex, sub: Substitution, reason?: string) {
    const s = this.state;
    const t = s.teams[team];
    let text: string;
    if (sub.kind === 'pitcher') {
      const next = t.team.pitchers.find((p) => p.id === sub.playerId)!;
      text = `${reason ?? '投手交代'}　${t.pitcher.name} → ${next.name}（${ROLE_LABEL[roleOf(next)]}）`;
    } else {
      const out = t.lineup[sub.slot];
      const inName = t.team.batters.find((b) => b.id === sub.playerId)!.name;
      const batting = battingTeam(s) === team;
      const label =
        batting && t.battingIndex === sub.slot ? '代打' : batting && s.bases.includes(out.id) ? '代走' : `${POSITION_LABEL[t.positions[sub.slot]]}の交代`;
      text = `${label}　${out.name} → ${inName}`;
    }
    substitute(s, team, sub);
    this.notice = { text, clock: this.clock };
  }

  /** CPU チーム（自動モードでは人のチームも）は、打席の合間に疲れた投手・打ち込まれた投手・負傷した投手を代える。 */
  private cpuRelief() {
    const s = this.state;
    const team = fieldingTeam(s);
    // 人のチームは自分で代える。自動モードは見ているだけなので AI が代える。
    if (s.over || (team === this.humanTeam && s.mode !== 'auto') || s.balls || s.strikes) return;
    const t = s.teams[team];
    const bench = benchPitchers(t);
    if (!bench.length) return;
    const pick = (role: string) => bench.filter((p) => roleOf(p) === role);
    const lead = score(s, team) - score(s, (1 - team) as TeamIndex);
    const late = s.inning >= s.innings - 2;
    const pattern = (pool: Pitcher[]) => this.pattern(team, pool);
    const relieve = (reason?: string) => this.applySubstitution(team, { kind: 'pitcher', playerId: this.nextReliever(team).id }, reason);
    // ごくまれに、投手が負傷して降板する。故障しやすい投手、疲れた投手ほど起きやすい。
    const fragile = injuryChance(t.pitcher) / FRAGILITY.perDay;
    if (this.rng.chance(INJURY_PER_BATTER * fragile * (1 + fatigue(t.pitcher, t.pitchCount)))) {
      relieve('負傷降板');
      return;
    }
    const hook = hookOf(t.team);
    const line = s.pitching[t.pitcher.id];
    const tired = fatigue(t.pitcher, t.pitchCount);
    const starter = roleOf(t.pitcher) === 'starter';
    const good = starter && (line?.r ?? 0) <= GOOD_OUTING[hook].runs;
    // 継投は基本、回の頭（無死・走者なし）で。回の途中で代えるのは、打ち込まれたときと勝負どころ（終盤の接戦で得点圏に走者）、投げきれないほど疲れたときだけ。
    const fresh = s.outs === 0 && !s.bases.some((b) => b);
    const crunch = late && Math.abs(lead) <= 2 && !!(s.bases[2] || s.bases[3]);
    // 最終回に1〜3点リードしていれば、回の頭から抑えを出す（好投中でまだ余力のある先発は続投）。
    const closer = bench.find((p) => roleOf(p) === 'closer');
    const keepStarter = good && tired < GOOD_OUTING_CLOSER_FATIGUE;
    if (closer && roleOf(t.pitcher) !== 'closer' && !keepStarter && s.inning >= s.innings && lead >= 1 && lead <= 3 && fresh) {
      this.applySubstitution(team, { kind: 'pitcher', playerId: closer.id });
      return;
    }
    // 中継ぎ・抑えは基本1イニング：回の頭で、もう1イニング投げていれば次の中継ぎに代える。序盤や点差のついた試合は2イニングまで任せる。
    const long = !late || Math.abs(lead) >= LONG_RELIEF_MARGIN;
    const done = (line?.outs ?? 0) >= (long ? LONG_RELIEF.outs : 3) || t.pitchCount >= (long ? LONG_RELIEF.pitches : RELIEVER_PITCHES);
    if (!starter && done && fresh && pick('reliever').length) {
      this.applySubstitution(team, { kind: 'pitcher', playerId: this.pickReliever(pattern(pick('reliever'))).id });
      return;
    }
    if (this.knockedOut(lead, HOOK_SHIFT[hook], fresh)) {
      relieve();
      return;
    }
    if (good) {
      const extra = GOOD_OUTING[hook].extra + (line?.h ? 0 : NO_HITTER_EXTRA);
      if (t.pitchCount >= pitchLimit(t.pitcher) + extra && (fresh || crunch || t.pitchCount >= pitchLimit(t.pitcher) + extra + EXHAUSTED_EXTRA)) relieve();
      return;
    }
    // 疲れた先発は回の頭で代える。回の途中は勝負どころか、限界を超えて投げているときだけ。
    const limit = CPU_RELIEF_FATIGUE[hook];
    const wearing = fresh && this.rng.chance(clamp((tired - limit + TIRED_RAMP.before) / TIRED_RAMP.width, 0, 1));
    if (wearing || (crunch && tired >= Math.min(limit, 1)) || t.pitchCount >= pitchLimit(t.pitcher) + EXHAUSTED_EXTRA) relieve();
  }

  /** 勝ちパターン（リードか同点の終盤）なら力のある中継ぎ（セットアッパー）、それ以外は残りの中継ぎ（負けパターン）を選ぶ。 */
  private pattern(team: TeamIndex, pool: Pitcher[]): Pitcher[] {
    const s = this.state;
    const t = s.teams[team];
    const lead = score(s, team) - score(s, (1 - team) as TeamIndex);
    const winning = s.inning >= s.innings - 2 && lead >= 0 && lead <= 3;
    const setup = new Set(setupMen(t.team).map((p) => p.id));
    const [main, rest] = [pool.filter((p) => setup.has(p.id) === winning), pool.filter((p) => setup.has(p.id) !== winning)];
    return main.length ? main : rest;
  }

  /**
   * 次にマウンドへ上げる投手。代わりは中継ぎから（勝ちパターンか負けパターンか）。
   * 最終回に1〜3点リードしていれば抑え。中継ぎがいなければ抑え、最後に先発。
   */
  private nextReliever(team: TeamIndex): Pitcher {
    const s = this.state;
    const bench = benchPitchers(s.teams[team]);
    const pick = (role: string) => bench.filter((p) => roleOf(p) === role);
    const lead = score(s, team) - score(s, (1 - team) as TeamIndex);
    const save = s.inning >= s.innings && lead >= 1 && lead <= 3 && pick('closer').length;
    const pool = save ? pick('closer') : [this.pattern(team, pick('reliever')), pick('closer'), bench].find((x) => x.length)!;
    return this.pickReliever(pool);
  }

  /**
   * DHなしの試合で投手の打順に代打を出していたら、守りにつくときに投手を代える（代打を出した投手はもう投げられない）。
   * 人のチームでも自動で代える。代えたら true。
   */
  private replacePinchHitPitcher(): boolean {
    const s = this.state;
    if (s.over) return false;
    const team = fieldingTeam(s);
    const t = s.teams[team];
    const slot = t.positions.indexOf('P');
    if (slot < 0 || t.lineup[slot].id === t.pitcher.id || !benchPitchers(t).length) return false;
    this.applySubstitution(team, { kind: 'pitcher', playerId: this.nextReliever(team).id }, '代打の後の投手交代');
    return true;
  }

  /**
   * CPU の代打（DHなしの試合で投手の打席）。NPB の監督の考え方に寄せる：
   * 中継ぎ・抑えにはほぼ必ず代打を出す（大差の試合では打たせる）。
   * 先発は、疲れて代えどきか打ち込まれていれば代打。終盤（9回なら6回から）は、負けているか同点で得点圏に走者がいれば勝負に出る。
   * 好投中でリードしている先発はそのまま打たせる。控え捕手が1人しかいなければ代打に使わない。
   */
  private cpuPinchHit() {
    const s = this.state;
    const team = battingTeam(s);
    // 人のチームは自分で代打を出す（自動モードは AI に任せる）。
    if (s.over || (team === this.humanTeam && s.mode !== 'auto')) return;
    const t = s.teams[team];
    if (t.positions[t.battingIndex] !== 'P' || t.lineup[t.battingIndex].id !== t.pitcher.id) return;
    const bench = benchBatters(t);
    if (!bench.length || !benchPitchers(t).length) return;
    const p = t.pitcher;
    const lead = score(s, team) - score(s, (1 - team) as TeamIndex);
    const scoring = !!(s.bases[2] || s.bases[3]);
    const late = s.inning >= Math.ceil(s.innings * 0.67);
    const runs = s.pitching[p.id]?.r ?? 0;
    let go: boolean;
    // 大差の試合では、ブルペンを休ませるため中継ぎにそのまま打たせる（負けていて得点圏に走者がいれば代打）。
    if (roleOf(p) !== 'starter') go = Math.abs(lead) < BLOWOUT || (lead < 0 && scoring);
    else {
      const tired = fatigue(p, t.pitchCount);
      const good = runs <= 1 && lead > 0;
      if (tired >= 0.7 || runs >= 5) go = true;
      else if (good) go = false;
      else if (late && lead <= 0 && (scoring || s.inning >= s.innings - 1)) go = this.rng.chance(0.85);
      else if (late && lead <= 0) go = this.rng.chance(0.45);
      else if (s.inning >= Math.ceil(s.innings * 0.5) && lead < 0 && scoring && s.outs < 2) go = this.rng.chance(0.3);
      else go = false;
    }
    if (!go) return;
    const catchers = bench.filter((b) => b.position === 'C');
    const pool = catchers.length === 1 && bench.length > 1 ? bench.filter((b) => b.position !== 'C') : bench;
    const ranked = [...pool].sort((a, b) => hittingPower(b) - hittingPower(a));
    const hitter: Batter = this.rng.weighted(ranked.map((b, i) => ({ value: b, weight: 1 / (i + 1) })));
    this.applySubstitution(team, { kind: 'batter', slot: t.battingIndex, playerId: hitter.id });
  }

  /** いまの投手が打ち込まれていて、代えどきか。KNOCKOUT の考え方に、監督の継投の早さ shift を足す。fresh は回の頭。 */
  private knockedOut(lead: number, shift: number, fresh: boolean): boolean {
    const s = this.state;
    const p = s.teams[fieldingTeam(s)].pitcher;
    const line = s.pitching[p.id];
    const runs = line?.r ?? 0;
    const key = `${s.inning}${s.half}`;
    if (this.inningStart.key !== key || this.inningStart.pitcherId !== p.id) this.inningStart = { key, pitcherId: p.id, runs };
    const inningRuns = runs - this.inningStart.runs;
    const runners = s.bases.some((b) => b);
    if (roleOf(p) !== 'starter') {
      const hit = runs >= KNOCKOUT.reliever + shift || (runs >= KNOCKOUT.blown && lead <= 0 && runners);
      return hit && (fresh || this.rng.chance(KNOCKOUT.relieverChance));
    }
    if (fresh) {
      const over = runs - (KNOCKOUT.free + shift + (lead >= 4 ? 1 : 0));
      const early = (line?.outs ?? 0) < KNOCKOUT.earlyOuts ? KNOCKOUT.early : 1;
      return this.rng.chance(clamp(over * KNOCKOUT.perRun * early, 0, 1));
    }
    // 回の途中で代えるのは、この回に崩れたとき。
    if (runners && inningRuns >= KNOCKOUT.midRuns + shift && this.rng.chance(KNOCKOUT.midPerRun * (inningRuns - KNOCKOUT.midRuns - shift + 1))) return true;
    // 終盤（9回なら7回から）の接戦で、この回に点を取られて得点圏に走者を背負った。
    const late = s.inning >= Math.ceil(s.innings * 0.7);
    return late && Math.abs(lead) <= 2 && runs >= KNOCKOUT.late + shift && inningRuns >= 1 && !!(s.bases[2] || s.bases[3]) && this.rng.chance(KNOCKOUT.lateChance);
  }

  /** 次に出す投手。毎試合同じ投手ばかりにならないよう、力のある順に重みを付けて選ぶ（いちばん上が出やすい）。 */
  private pickReliever(pool: Pitcher[]): Pitcher {
    const ranked = [...pool].sort((a, b) => power(b) - power(a));
    return this.rng.weighted(ranked.map((p, i) => ({ value: p, weight: 1 / (i + 1.5) })));
  }

  /** 自動モードで、試合終了まで一気に進める。 */
  skipToEnd(maxSeconds = 4 * 3600) {
    if (this.state.mode !== 'auto') this.requestMode('auto');
    this.timeoutRequested = false;
    const dt = 1 / 30;
    for (let t = 0; t < maxSeconds && this.phase !== 'over'; t += dt) this.tick(dt);
  }

  /** そのチームを人が直接操作しているか（手動モードの人のチーム）。 */
  isHuman(team: TeamIndex): boolean {
    return this.state.mode === 'manual' && team === this.humanTeam;
  }

  get humanPitching() {
    return this.isHuman(fieldingTeam(this.state));
  }

  get humanBatting() {
    return this.isHuman(battingTeam(this.state));
  }

  /** 打球が飛んだあと、守備の選手を人が操作するか（守備オートなら CPU に任せる）。 */
  get humanFielding() {
    return this.humanPitching && this.fielding === 'manual';
  }

  /** 人がかんたん打撃で打っているか。 */
  get easyBatting() {
    return this.humanBatting && this.batting === 'easy';
  }

  /** 人のスイング。かんたん打撃では上下の入力で打球の狙いを決める。 */
  private humanSwing(time: number, input: PlayInput, bunt = false): SwingCommand {
    // 強振は回数に限りがある。使い切ったらミートで振る。
    if (this.swingMode === 'power' && !bunt) {
      if (this.powerLeft > 0) this.powerLeft--;
      else this.swingMode = 'meet';
    }
    const sw: SwingCommand = { mode: this.swingMode, cursor: this.batCursor, time, stance: this.batterStance, windowScale: DIFFICULTY_WINDOW[this.difficulty], ...(bunt ? { bunt } : {}) };
    if (this.easyBatting) sw.easy = { lift: Math.abs(input.move.y) > 0.5 ? Math.sign(input.move.y) : 0 };
    return sw;
  }

  strategyOf(team: TeamIndex): Strategy {
    return team === this.humanTeam ? this.strategy : this.cpuStrategy;
  }

  /** 人と対戦する CPU チームか（自動モードは CPU 同士なので、難易度をかけずに五分にする）。 */
  private isOpponentCpu(team: TeamIndex) {
    return team !== this.humanTeam && this.state.mode !== 'auto';
  }

  private errorScaleOf(team: TeamIndex) {
    return this.isOpponentCpu(team) ? DIFFICULTY_ERROR[this.difficulty] : 1;
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseTime = 0;
  }

  /** 投球前の場面へ。relief なら CPU の継投を決める（投球練習のあとは、継投を決めてから練習したので決め直さない）。 */
  protected enterPrePitch(relief = true) {
    if (this.pendingMode) {
      this.state.mode = this.pendingMode;
      this.pendingMode = null;
    }
    // 代打を出した投手の交代は、ふつうは回の頭（攻守交代の場面）で済ませている。残っていればここで代える。
    if (this.replacePinchHitPitcher()) this.reliefPending = true;
    else if (relief && this.changesPitcher()) this.reliefPending = true;
    this.setPhase(this.state.over ? 'over' : 'pre-pitch');
    this.relief = null;
    this.warmup = null;
    this.replay = null;
    this.pitch = null;
    this.pitchCmd = null;
    this.swing = null;
    this.swingDone = false;
    this.play = null;
    this.trot = null;
    this.brawl = null;
    this.aim = { ...START };
    this.pitchType = 'fastball';
    this.batCursor = { ...START };
    this.buntStance = false;
    this.lastContact = null;
    this.stealStart = null;
    this.stealers = [];
    this.pickoffScene = null;
    this.pickoffDecided = false;
    this.ibbArmedUntil = -1;
    if (!this.humanBatting || this.powerLeft <= 0) this.swingMode = 'meet';
    // 投手・打者が代わったら、立ち位置を標準に戻す。
    if (!this.state.over) {
      const pid = currentPitcher(this.state).id;
      const bid = currentBatter(this.state).id + ':' + this.state.log.length;
      if (pid !== this.shiftOwner.pitcher) this.pitcherShift = 0;
      if (bid !== this.shiftOwner.batter) {
        this.batterStance = 0;
        this.pickoffs = 0;
      }
      this.shiftOwner = { pitcher: pid, batter: bid };
      // 打席のはじめに一度だけ、CPU の代打を決める（投手交代の場面を待っているあいだは決めない）。
      if (!this.reliefPending && this.pinchDecided !== bid && !this.state.balls && !this.state.strikes) {
        this.cpuPinchHit();
        // 代打が出たら打者が代わるので、代わった打者の打席として覚え直す。
        this.shiftOwner.batter = this.pinchDecided = currentBatter(this.state).id + ':' + this.state.log.length;
      }
      this.halfKey = `${this.state.inning}${this.state.half}`;
    }
    this.aiDelay = this.state.mode === 'auto' ? AI_PITCH_DELAY.auto : AI_PITCH_DELAY.normal;
  }

  /** 投球前にコースとプレート上の立ち位置を設定する。 */
  setPitchPlacement(aim: PlatePoint, shift = this.pitcherShift) {
    if (!this.humanPitching || this.phase !== 'pre-pitch') return;
    this.aim = { x: clamp(aim.x, -PITCH_AIM_RANGE.x, PITCH_AIM_RANGE.x), y: clamp(aim.y, PITCH_AIM_RANGE.yMin, PITCH_AIM_RANGE.yMax) };
    this.pitcherShift = clamp(shift, -PITCHER_SHIFT_RANGE, PITCHER_SHIFT_RANGE);
  }

  private moveCursor(c: PlatePoint, input: PlayInput, dt: number, range = AIM_RANGE) {
    c.x = clamp(c.x + input.move.x * CURSOR_SPEED * dt, -range.x, range.x);
    c.y = clamp(c.y + input.move.y * CURSOR_SPEED * dt, range.yMin, range.yMax);
  }

  /** dt 秒進める。input は人の操作（人が操作していない場面では無視される）。 */
  tick(dt: number, input: PlayInput = NO_INPUT) {
    this.rewardRuns();
    if (this.phase === 'over') return;
    this.clock += dt;
    this.phaseTime += dt;
    const human = this.humanPitching || this.humanBatting;
    const inp = human ? input : NO_INPUT;
    switch (this.phase) {
      case 'pre-pitch':
        if (this.reliefPending) this.enterRelief();
        else this.updatePrePitch(dt, inp);
        break;
      case 'windup':
        this.updateBatterInput(dt, inp);
        if (this.phaseTime >= WINDUP_TIME) this.release();
        break;
      case 'pitch':
        this.updatePitch(dt, inp);
        break;
      case 'play':
        this.updatePlay(dt, input);
        break;
      case 'result':
        // 本塁打・乱闘の場面は、誰の操作でもとばせる（自動モードでも）。
        if ((this.trot || this.brawl) && input.primary) this.resultTime = 0;
        this.resultTime -= dt;
        if (this.stealScene && this.phaseTime >= this.stealScene.call) this.message = this.stealScene.final;
        if (this.pickoffScene && this.phaseTime >= this.pickoffScene.call) this.message = this.pickoffScene.final;
        if (this.resultTime <= 0) {
          if (this.pickoffScene) {
            this.finishPickoff();
            break;
          }
          this.finishSteal();
          if (this.replayPending) this.enterReplay();
          else this.afterResult();
        }
        break;
      case 'replay':
        // 1回の操作で現在の映像だけを飛ばし、次の等速映像は先頭から再生する。
        this.resultTime -= dt;
        if (input.primary || this.resultTime <= 0) {
          if (this.replay?.pass === 'slow') this.enterNormalReplay();
          else this.afterResult();
        }
        break;
      // 合間の場面は、誰の操作でもとばせる。
      case 'change':
      case 'relief':
      case 'warmup':
        if (input.primary) this.resultTime = 0;
        this.resultTime -= dt;
        if (this.resultTime > 0) break;
        if (this.phase === 'change') {
          // 回の頭の継投は、投球練習の前に済ませる。
          if (this.changesPitcher()) this.enterRelief();
          else this.enterWarmup();
        } else if (this.phase === 'relief') this.enterWarmup();
        else this.enterPrePitch(false);
        break;
    }
  }

  /** 人のチームが点を取ったら、取った点の数だけ強振を使える回数を増やす。 */
  private rewardRuns() {
    const runs = score(this.state, this.humanTeam);
    if (runs > this.scoredForPower) this.powerLeft += runs - this.scoredForPower;
    this.scoredForPower = runs;
  }

  private updateBatterInput(dt: number, input: PlayInput) {
    if (!this.humanBatting || this.swing) return;
    if (!this.easyBatting) this.moveCursor(this.batCursor, input, dt);
    this.batterStance = clamp(this.batterStance + (input.shift ?? 0) * SHIFT_SPEED * dt, -STANCE_RANGE, STANCE_RANGE);
    if (input.switch && this.phase !== 'pitch') {
      if (this.swingMode === 'meet' && this.powerLeft <= 0) this.notice = { text: 'この試合の強振はもう使えません', clock: this.clock };
      else this.swingMode = this.swingMode === 'meet' ? 'power' : 'meet';
    }
    if (input.secondary) this.buntStance = !this.buntStance;
    if (input.steal && this.phase !== 'pitch') this.orderSteal(input);
  }

  /** 盗塁できる走者（元の塁）。先の塁が空いているか、その塁の走者も走るとき。本盗はしない。 */
  stealCandidates(): (1 | 2)[] {
    const b = this.state.bases;
    const out: (1 | 2)[] = [];
    if (b[2] && !b[3]) out.push(2);
    if (b[1] && (!b[2] || out.includes(2))) out.push(1);
    return out;
  }

  /**
   * 盗塁のサイン。投球前に出せば投球動作と同時に、投球動作中なら押した時点でスタートする。投球前ならもう一度で取り消し。
   * 上（か左）に倒して押せば二塁走者だけ（三盗）、右に倒して押せば一塁走者だけ（二盗）。倒さなければ走れる走者全員。
   */
  private orderSteal(input: PlayInput = NO_INPUT) {
    const all = this.stealCandidates();
    const onlySecond = input.move.y > 0.5 || input.move.x < -0.5;
    const onlyFirst = !onlySecond && input.move.x > 0.5;
    // 一塁走者だけが走れるのは、二塁が空いているときだけ。
    const pick = onlySecond ? all.filter((b) => b === 2) : onlyFirst ? all.filter((b) => b === 1 && !this.state.bases[2]) : all;
    if (this.stealers.length) {
      if (this.phase !== 'pre-pitch') return;
      // 同じサインなら取り消し、違う走者を選んだら出し直す。
      const same = pick.length === this.stealers.length && pick.every((b) => this.stealers.includes(b));
      this.stealers = same ? [] : pick;
      if (!same && pick.length) this.notice = { text: this.stealSign(pick), clock: this.clock };
      return;
    }
    if (!pick.length) {
      if (all.length && onlyFirst) this.notice = { text: '二塁に走者がいるので、一塁走者だけでは走れません', clock: this.clock };
      return;
    }
    this.stealers = pick;
    this.stealStart = this.phase === 'windup' ? this.phaseTime : null;
    if (all.length > 1) this.notice = { text: this.stealSign(pick), clock: this.clock };
  }

  /** 盗塁のサインの説明（だれが走るか）。 */
  stealSign(from: (1 | 2)[] = this.stealers) {
    return from.length > 1 ? 'ダブルスチールのサイン' : from[0] === 2 ? '二塁走者だけ走る（三盗）' : '一塁走者だけ走る（二盗）';
  }

  /** 盗塁中の走者の位置（塁間の割合 u）。走っていなければ null。 */
  stealPosition(from: 1 | 2): number | null {
    if (!this.stealers.includes(from) || (this.phase !== 'windup' && this.phase !== 'pitch')) return null;
    const start = this.stealStart ?? 0;
    const t = (this.phase === 'windup' ? this.phaseTime : WINDUP_TIME + this.pitchTime) - start;
    if (t < 0) return null;
    const id = this.state.bases[from]!;
    const speed = runnerSpeed(findBatter(this.state, id)!.speed);
    const lead = from === 2 ? LEAD * 1.6 : LEAD;
    // 画面の投球はゆっくり進めているので、走者もそれに合わせて進める（打ったときの位置にも使う）。
    return from + Math.min(0.92, lead + (t * PITCH_TIME_SCALE * speed) / BASE_DISTANCE);
  }

  /** 見送り・空振りで盗塁を判定する。捕手は先の走者に投げ、後ろの走者はセーフ。 */
  private resolveSteal(): { safe: boolean; text: string; runners: StealScene['runners'] } {
    const s = this.state;
    const team = s.teams[fieldingTeam(s)];
    const catcher = team.lineup[team.positions.indexOf('C')];
    const lead = Math.max(...this.stealers) as 1 | 2;
    const id = s.bases[lead]!;
    const runner = findBatter(s, id)!;
    const jump = (this.stealStart === null ? 0 : this.stealStart * 0.6) + HELD_JUMP * Math.min(2, this.pickoffs);
    const margin = stealMargin({ speed: runner.speed, catcherArm: catcher.arm, from: lead, breaking: this.pitch?.type !== 'fastball', jump }) + this.rng.gauss(0, 0.18);
    const safe = margin > 0;
    const runners = this.stealers.map((from) => ({ from, u: Math.min(from + 0.9, this.stealPosition(from) ?? from + LEAD), safe: from !== lead || safe }));
    const what = this.stealers.length > 1 ? 'ダブルスチール' : lead === 2 ? '三盗' : '二盗';
    return { safe, runners, text: safe ? `${what}成功！` : `${what}失敗（${runner.name}）` };
  }

  private updatePrePitch(dt: number, input: PlayInput) {
    this.updateBatterInput(dt, this.humanBatting ? input : NO_INPUT);
    const pitcher = currentPitcher(this.state);
    if (this.humanPitching) {
      this.moveCursor(this.aim, input, dt, PITCH_AIM_RANGE);
      this.pitcherShift = clamp(this.pitcherShift + (input.shift ?? 0) * SHIFT_SPEED * dt, -PITCHER_SHIFT_RANGE, PITCHER_SHIFT_RANGE);
      if (input.switch) {
        const list = pitcher.pitches;
        this.pitchType = list[(list.indexOf(this.pitchType) + 1) % list.length];
      }
      if (input.primary) this.startWindup({ type: this.pitchType, target: { ...this.aim }, shift: this.pitcherShift });
      // R で牽制（右へ倒していれば一塁、上か左なら二塁。倒していなければ一塁を優先）。
      else if (input.steal) this.humanPickoff(input);
      // K を2回で申告敬遠（1回目で確かめる）。
      else if (input.secondary) {
        if (this.clock <= this.ibbArmedUntil) this.walkIntentionally();
        else {
          this.ibbArmedUntil = this.clock + IBB_CONFIRM_TIME;
          this.notice = { text: 'もう一度選ぶと申告敬遠', clock: this.clock };
        }
      }
      return;
    }
    // CPU の牽制：投げる前の間合いの途中で、走者を見て牽制するかを決める。
    if (!this.pickoffDecided && this.phaseTime >= this.aiDelay * 0.6) {
      this.pickoffDecided = true;
      if (this.cpuPickoff()) return;
    }
    if (this.phaseTime >= this.aiDelay) {
      const s = this.state;
      // 打席のはじめに一度だけ、申告敬遠するかを決める。
      if (!s.balls && !s.strikes && this.cpuIntentionalWalk()) return;
      const cmd = choosePitch(pitcher, s, this.strategyOf(fieldingTeam(s)).pitching, this.rng, this.isOpponentCpu(fieldingTeam(s)) ? DIFFICULTY_HEART[this.difficulty] : 1);
      this.pitchType = cmd.type;
      this.aim = { ...cmd.target };
      this.startWindup({ ...cmd, shift: this.pitcherShift });
    }
  }

  /** 牽制できる塁（その走者が盗塁できる＝次の塁が空いている）。 */
  pickoffBases(): (1 | 2)[] {
    const b = this.state.bases;
    const out: (1 | 2)[] = [];
    if (b[1] && !b[2]) out.push(1);
    if (b[2] && !b[3]) out.push(2);
    return out;
  }

  private humanPickoff(input: PlayInput) {
    const bases = this.pickoffBases();
    if (!bases.length) return;
    const toSecond = input.move.y > 0.5 || input.move.x < -0.5;
    const toFirst = input.move.x > 0.5;
    const base = toFirst && bases.includes(1) ? 1 : toSecond && bases.includes(2) ? 2 : bases[0];
    this.startPickoff(base);
  }

  /** CPU の牽制。したら true。 */
  private cpuPickoff(): boolean {
    const s = this.state;
    for (const base of this.pickoffBases()) {
      const runner = findBatter(s, s.bases[base]!)!;
      if (decidePickoff({ speed: runner.speed, from: base, pickoffs: this.pickoffs }, this.rng)) {
        this.startPickoff(base);
        return true;
      }
    }
    return false;
  }

  /** 牽制する。アウト・セーフはここで決め、場面の終わりに試合へ反映する。 */
  private startPickoff(base: 1 | 2) {
    const s = this.state;
    const runner = findBatter(s, s.bases[base]!)!;
    const pitcher = currentPitcher(s);
    // 人の盗塁のサインで走り出す構えの走者は、逆を突かれやすい。
    const leaning = this.stealers.includes(base);
    const out = this.rng.chance(pickoffOutChance({ speed: runner.speed, pitcherFielding: pitcher.fielding, leaning }));
    this.pickoffs += 1;
    const text = out ? `牽制アウト！（${runner.name}）` : '牽制　セーフ';
    this.pickoffScene = new PickoffScene({ base, out, startU: base + (leaning ? 0.24 : 0.1), pitcherX: this.pitcherShift, final: { text, kind: out ? 'out' : 'info' } });
    this.stealers = [];
    this.message = null;
    this.resultTime = this.state.mode === 'auto' ? this.pickoffScene.duration * 0.8 : this.pickoffScene.duration;
    this.setPhase('result');
  }

  /** 牽制の場面の終わり：アウトなら反映（3アウトならチェンジ）、セーフなら同じ打席の投球前へ戻る。 */
  private finishPickoff() {
    const scene = this.pickoffScene!;
    this.pickoffScene = null;
    const pickoffs = this.pickoffs;
    if (scene.out) {
      applyPickoff(this.state, scene.base);
      this.afterResult();
    } else this.enterPrePitch(false);
    // 投球前の場面に戻っても、この打席で牽制した回数は残す。
    this.pickoffs = pickoffs;
  }

  /** CPU の申告敬遠（打席のはじめに一度だけ決める）。したら true。 */
  private cpuIntentionalWalk(): boolean {
    const s = this.state;
    const key = `${currentBatter(s).id}:${s.log.length}`;
    if (this.walkDecided === key) return false;
    this.walkDecided = key;
    const offense = s.teams[battingTeam(s)];
    const team = fieldingTeam(s);
    const ok = decideIntentionalWalk(
      {
        inning: s.inning,
        innings: s.innings,
        outs: s.outs,
        bases: s.bases,
        lead: score(s, team) - score(s, (1 - team) as TeamIndex),
        batter: currentBatter(s),
        next: offense.lineup[(offense.battingIndex + 1) % offense.lineup.length]
      },
      this.rng
    );
    if (ok) this.walkIntentionally();
    return ok;
  }

  /** 申告敬遠：投げずに打者を一塁へ歩かせる。 */
  private walkIntentionally() {
    const s = this.state;
    intentionalWalk(s);
    const runs = s.log.at(-1)?.runs ?? 0;
    this.ibbArmedUntil = -1;
    this.showResult({ text: runs ? '申告敬遠　押し出し！' : '申告敬遠', kind: 'hit' }, RESULT_TIME.call);
  }

  private startWindup(cmd: PitchCommand) {
    this.pitchCmd = cmd;
    this.replayStartClock = this.clock;
    this.setPhase('windup');
    if (!this.humanBatting) this.cpuSteal();
  }

  /** CPU の攻撃の盗塁。先の走者が走れそうなら、投球動作と同時にスタートする（後ろの走者もつられて走る）。 */
  private cpuSteal() {
    const s = this.state;
    const from = this.stealCandidates();
    if (!from.length) return;
    const lead = Math.max(...from) as 1 | 2;
    const runner = findBatter(s, s.bases[lead]!)!;
    const team = s.teams[fieldingTeam(s)];
    const catcher = team.lineup[team.positions.indexOf('C')];
    const go = decideSteal({ speed: runner.speed, catcherArm: catcher.arm, from: lead, outs: s.outs, balls: s.balls, strikes: s.strikes, running: this.strategyOf(battingTeam(s)).running, held: this.pickoffs }, this.rng);
    if (!go) return;
    this.stealers = from;
    this.stealStart = null;
  }

  private release() {
    const s = this.state;
    const pitcher = currentPitcher(s);
    const team = s.teams[fieldingTeam(s)];
    this.pitch = createPitch(pitcher, this.pitchCmd!, fatigue(pitcher, team.pitchCount), this.rng);
    this.pitchTime = 0;
    this.setPhase('pitch');
    if (!this.humanBatting) {
      const bt = battingTeam(s);
      this.swing = planSwing(
        currentBatter(s),
        this.pitch,
        {
          balls: s.balls,
          strikes: s.strikes,
          outs: s.outs,
          runnerOnFirst: !!s.bases[1],
          runnerOnSecond: !!s.bases[2],
          pitcherVelocity: pitcher.velocity,
          pitcherBreaking: pitcher.breaking,
          breakingBallRead: s.teams[bt].team.breakingBallRead
        },
        this.strategyOf(bt).offense,
        this.errorScaleOf(bt),
        this.rng
      );
      if (this.swing) {
        this.swing.stance = this.batterStance;
        this.swingMode = this.swing.mode;
        this.buntStance = !!this.swing.bunt;
        this.batCursor = { ...this.swing.cursor };
      }
    } else if (this.buntStance) {
      this.swing = this.humanSwing(0, NO_INPUT, true);
    }
  }

  /** CPU のスイングが始まったか（表示用）。 */
  swingStarted(): boolean {
    return !!this.swing && !this.swing.bunt && this.pitchTime >= this.swing.time;
  }

  private updatePitch(dt: number, input: PlayInput) {
    const pitch = this.pitch!;
    this.pitchTime += dt;
    if (this.humanBatting && !this.swing) {
      if (!this.easyBatting) this.moveCursor(this.batCursor, input, dt);
      if (input.primary) this.swing = this.humanSwing(this.pitchTime, input);
    }
    const sw = this.swing;
    if (sw) {
      // 早いスイングは球が来た時点、遅いスイングはバットが本塁上に来た時点で判定する。
      const evalAt = sw.bunt ? pitch.flightTime : Math.max(pitch.flightTime, sw.time + SWING_DURATION);
      if (this.pitchTime >= evalAt) this.resolveSwing(sw);
      return;
    }
    // 見送った球が打者の体に当たれば死球（球が来た時点で決まる）。
    if (this.pitchTime >= pitch.flightTime && hitsBatter(pitch.plate, currentBatter(this.state).bats, this.batterStance)) {
      this.hitByPitch();
      return;
    }
    // 見送り：遅れたスイングも受け付けるため、少し待ってから判定する。
    if (this.pitchTime >= pitch.flightTime + timingWindow(currentBatter(this.state), 'meet') * 1.5) {
      this.callPitch(isStrike(DEFAULT_ZONE, pitch.plate) ? 'called-strike' : 'ball');
    }
  }

  private resolveSwing(sw: SwingCommand) {
    const s = this.state;
    const out = evaluateSwing(currentBatter(s), this.pitch!, { ...sw, cursor: { ...sw.cursor } }, this.rng);
    this.swingDone = true;
    if (out.kind === 'miss') {
      this.lastSwingMissed = true;
      this.callPitch('swinging-strike');
      return;
    }
    this.lastSwingMissed = false;
    if (!sw.bunt) this.lastContact = batContact(out.spot);
    const bt = battingTeam(s);
    this.play = new PlaySim({
      state: s,
      batter: currentBatter(s),
      fielding: s.teams[fieldingTeam(s)],
      origin: out.origin,
      velocity: out.velocity,
      launch: out.launch,
      bunt: !!sw.bunt,
      running: this.strategyOf(bt).running,
      stealing: Object.fromEntries(this.stealers.map((b) => [b, this.stealPosition(b) ?? b + LEAD])),
      humanDefense: this.humanFielding,
      humanOffense: this.isHuman(bt),
      autoRunning: this.running === 'auto',
      rng: this.rng,
      park: this.park
    });
    this.setPhase('play');
  }

  private callPitch(call: PitchCall) {
    const s = this.state;
    const half = `${s.inning}${s.half}`;
    const end = pitchCall(s, call);
    if (end === 'strikeout' || call === 'called-strike' || call === 'swinging-strike') this.umpireCall = { kind: end === 'strikeout' ? 'strikeout' : 'strike', clock: this.clock };
    const text =
      end === 'strikeout' ? '三振！' : end === 'walk' ? 'フォアボール' : end === 'hit-by-pitch' ? '死球！' : call === 'ball' ? 'ボール' : call === 'swinging-strike' ? '空振り' : 'ストライク';
    const runs = s.log.at(-1)?.runs ?? 0;
    // 盗塁：四球なら走者は押し出されるだけ、3アウトでチェンジなら判定しない。
    const steal = this.stealers.length && end !== 'walk' && end !== 'hit-by-pitch' && !s.over && `${s.inning}${s.half}` === half ? this.resolveSteal() : null;
    const main = (end === 'walk' || end === 'hit-by-pitch') && runs ? '押し出し！' : text;
    const kind = end === 'strikeout' || end === 'hit-by-pitch' ? 'out' : end === 'walk' ? 'hit' : 'call';
    this.showResult({ text: main, kind }, RESULT_TIME.call);
    if (steal) {
      // まず判定（ボール・ストライク）を出し、送球の場面のあとで盗塁の結果を出す。
      this.stealScene = new StealScene(steal.runners, { text: `${main}　${steal.text}`, kind: steal.safe ? 'hit' : 'out' });
      this.resultTime = this.stealScene.duration;
    }
  }

  /** 死球：打者を一塁へ送り、両軍が入り乱れる乱闘の場面を見せる。 */
  private hitByPitch() {
    const s = this.state;
    const bats = currentBatter(s).bats;
    const box = batterBox(bats);
    const mound = DEFAULT_FIELD_POSITIONS.P;
    const offense = battingTeam(s);
    const setup = {
      batter: { ...box, x: box.x + this.batterStance },
      pitcher: { ...mound, x: mound.x + this.pitcherShift },
      bases: ([1, 2, 3] as const).filter((b) => s.bases[b]),
      offenseDugout: dugoutPos(this.park, offense === 1 ? 1 : -1),
      defenseDugout: dugoutPos(this.park, offense === 1 ? -1 : 1),
      seed: Math.floor(this.rng.range(0, 1e6))
    };
    this.callPitch('hit-by-pitch');
    this.brawl = new Brawl(setup);
    this.resultTime = this.brawl.duration;
  }

  private updatePlay(dt: number, input: PlayInput) {
    const play = this.play!;
    play.tick(dt, input);
    if (!play.done) return;
    const r = play.result();
    if (r.foul) {
      pitchCall(this.state, this.swing?.bunt ? 'foul-bunt' : 'foul');
      this.showResult({ text: 'ファウル', kind: 'call' }, RESULT_TIME.call);
      return;
    }
    const before = this.state.outs;
    const dugout = battingTeam(this.state) === 1 ? 1 : -1;
    applyPlay(this.state, r);
    const runs = this.state.log.at(-1)?.runs ?? 0;
    const kind = runs ? 'run' : r.hit ? 'hit' : r.error ? 'info' : 'out';
    const extra = runs ? `　${runs}点！` : r.outs.length && before + r.outs.length >= 3 ? '　チェンジ' : '';
    // 本塁打は推定飛距離を添える。
    const distance = r.homeRunDistance ? `　推定${r.homeRunDistance}m` : '';
    this.showResult({ text: r.text + distance + extra, kind }, RESULT_TIME.play);
    // 本塁打とダイビングキャッチは、結果のあとでリプレイを見せる。
    const fine = play.events.some((e) => e.type === 'catch' && e.text === 'ダイビングキャッチ！');
    if (this.state.mode !== 'auto' && (play.homeRun || fine)) this.replayPending = { from: this.replayStartClock, to: this.clock };
    if (play.homeRun) {
      // 打者と走者がダイヤモンドを回り、仲間とハイタッチし終えるまで結果を出しておく。
      this.trot = new HomeRunTrot(play.runners.map((x) => (x.state === 'active' ? x.u : null)), dugoutPos(this.park, dugout));
      this.resultTime = this.trot.duration;
    }
  }

  /** 攻守交代の場面。次の回の攻撃を知らせ、選手が入れ替わるのを見せる。J でとばせる。 */
  private enterChange() {
    const s = this.state;
    this.clearScenes();
    // ラッキーセブン：9回の試合の7回表の前はビジター、7回裏の前はホームのファンがジェット風船を飛ばす。
    this.luckySeven = s.innings >= 9 && s.inning === 7 ? battingTeam(s) : null;
    const attack = `${s.inning}回${s.half === 'top' ? '表' : '裏'}　${s.teams[battingTeam(s)].team.nameJa}の攻撃`;
    this.message = { text: this.luckySeven === null ? attack : 'ラッキーセブン！', kind: 'info' };
    const time = CHANGE_TIME + (this.luckySeven === null ? 0 : LUCKY_SEVEN_TIME);
    this.changeDuration = s.mode === 'auto' ? time * 0.6 : time;
    this.resultTime = this.changeDuration;
    this.setPhase('change');
  }

  /** 結果を出し終えたあと：回が変わっていれば攻守交代の場面、そうでなければ次の投球前。 */
  private afterResult() {
    if (!this.state.over && `${this.state.inning}${this.state.half}` !== this.halfKey) this.enterChange();
    else this.enterPrePitch();
  }

  /** 場面の途中のもの（投球・打球・本塁打・乱闘）を片づける。 */
  /** 盗塁の場面の終わり：アウト・セーフを試合に反映する。3つ目のアウトなら、ここでチェンジになる。 */
  private finishSteal() {
    const scene = this.stealScene;
    if (!scene) return;
    this.stealScene = null;
    this.message = scene.final;
    applySteal(this.state, scene.runners.map(({ from, safe }) => ({ from, safe })));
  }

  private clearScenes() {
    this.pitch = null;
    this.play = null;
    this.trot = null;
    this.brawl = null;
  }

  private get sceneRate() {
    return this.state.mode === 'auto' ? AUTO_SCENE_RATE : 1;
  }

  /** CPU の継投を決め、投手が代わったか。 */
  private changesPitcher(): boolean {
    const before = currentPitcher(this.state).id;
    if (!this.replacePinchHitPitcher()) this.cpuRelief();
    return currentPitcher(this.state).id !== before;
  }

  /** 投手交代の場面。守備側のベンチから監督が、同じ側のブルペンからリリーフが出てくる。 */
  private enterRelief() {
    this.reliefPending = false;
    this.clearScenes();
    const side = fieldingTeam(this.state) === 1 ? 1 : -1;
    this.relief = new PitchingChange(dugoutPos(this.park, side), bullpenGate(side), this.sceneRate);
    this.resultTime = this.relief.duration;
    this.setPhase('relief');
  }

  /** 投球練習の場面（攻守交代・投手交代のあと）。 */
  private enterWarmup() {
    this.clearScenes();
    this.relief = null;
    this.message = null;
    this.warmup = new Warmup(this.sceneRate);
    this.resultTime = this.warmup.duration;
    this.setPhase('warmup');
  }

  private enterReplay() {
    const r = this.replayPending!;
    this.replayPending = null;
    this.trot = null;
    this.brawl = null;
    this.replay = { ...r, speed: REPLAY_SLOW_SPEED, pass: 'slow' };
    this.resultTime = (r.to - r.from) / REPLAY_SLOW_SPEED;
    this.setPhase('replay');
  }

  private enterNormalReplay() {
    const r = this.replay!;
    this.replay = { ...r, speed: REPLAY_NORMAL_SPEED, pass: 'normal' };
    this.resultTime = (r.to - r.from) / REPLAY_NORMAL_SPEED;
    this.setPhase('replay');
  }

  private showResult(m: MatchMessage, time: number) {
    this.message = m;
    this.resultTime = this.state.mode === 'auto' ? time * 0.6 : time;
    this.setPhase('result');
  }
}
