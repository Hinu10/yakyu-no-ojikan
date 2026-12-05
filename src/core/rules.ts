// 野球のルール。試合状態（GameState）を書き換えるのはこのファイルだけ。
// 手動・監督・自動のどのモードも、投球の判定とプレーの結果をここに渡す。

import { battingTeam, benchBatters, benchPitchers, currentBatter, emptyLine, emptyPitchingLine, fieldingTeam, pitcherAsBatter, score, type BattingLine, type GameState, type PitchingLine, type TeamIndex } from './gameState.ts';

export type PitchCall = 'ball' | 'called-strike' | 'swinging-strike' | 'foul' | 'foul-bunt' | 'hit-by-pitch';
export type PlateAppearanceEnd = 'strikeout' | 'walk' | 'hit-by-pitch' | null;

export type OutKind = 'force' | 'tag' | 'fly';

export interface PlayOut {
  playerId: string;
  kind: OutKind;
  /** プレー開始からの秒。得点が認められるかの判定に使う。 */
  time: number;
  /** 打者走者が一塁に着く前のアウト。 */
  batterBeforeFirst?: boolean;
}

export interface PlayRun {
  playerId: string;
  time: number;
}

export type Bases = GameState['bases'];

/** インプレーの打球1つの結果。プレーのシミュレーション（play.ts）が作る。 */
export interface PlayResult {
  outs: PlayOut[];
  runs: PlayRun[];
  /** プレー後の塁。アウトになった走者・生還した走者は含めない。 */
  bases: Bases;
  /** 記録上の安打（0 = 安打でない、4 = 本塁打）。 */
  hit: 0 | 1 | 2 | 3 | 4;
  text: string;
  /** 失策で打者が生きた。 */
  error?: boolean;
  /** 送りバント（打数に数えない）。 */
  sacrifice?: boolean;
  /** フェンス越えの本塁打。サヨナラでも全走者の得点を認める。 */
  outOfParkHomeRun?: boolean;
  /** フェンス越えの本塁打の推定飛距離（m）。 */
  homeRunDistance?: number;
}

function log(s: GameState, text: string, runs: number) {
  s.log.push({ inning: s.inning, half: s.half, batterId: currentBatter(s).id, text, runs });
}

/** いま投げている投手の成績。 */
function pitcherLine(s: GameState): PitchingLine {
  return (s.pitching[s.teams[fieldingTeam(s)].pitcher.id] ??= emptyPitchingLine());
}

/** いまの打者を、マウンドの投手が出した走者として覚える（打者が出塁・生還したときの失点の責任）。 */
function holdResponsible(s: GameState) {
  (s.responsible ??= {})[currentBatter(s).id] = s.teams[fieldingTeam(s)].pitcher.id;
}

/** 生還した走者 scorers の得点を足す。失点は、その走者を出塁させた投手につける（記録がなければマウンドの投手）。 */
function addRuns(s: GameState, scorers: string[]) {
  const bat = battingTeam(s);
  const t = s.teams[bat];
  while (t.runsByInning.length < s.inning) t.runsByInning.push(0);
  const lead = () => score(s, bat) - score(s, (1 - bat) as TeamIndex);
  const mound = s.teams[fieldingTeam(s)].pitcher.id;
  // 失策がなければ3アウトで終わっていた回なら、そのあとの失点は自責点にしない。
  const extended = s.outs + (s.inningErrors ?? 0) >= 3;
  for (const id of scorers) {
    const before = lead();
    t.runsByInning[s.inning - 1] += 1;
    const pid = s.responsible?.[id] ?? mound;
    const line = (s.pitching[pid] ??= emptyPitchingLine());
    line.r += 1;
    if (!extended && !s.unearned?.includes(id)) line.er = (line.er ?? 0) + 1;
    if (s.responsible) delete s.responsible[id];
    // リードを奪ったら、攻撃側の投手が勝利投手、その得点の走者を出した投手が敗戦投手の候補になる。
    if (before <= 0 && lead() > 0) s.decision = { win: t.pitcher.id, lose: pid };
  }
}

/** その試合に投げた投手（登板順）。交代した投手は removed に順に入るので、最初の投手が先発。 */
function pitchersUsed(s: GameState, team: TeamIndex): string[] {
  const t = s.teams[team];
  const isPitcher = (id: string) => t.team.pitchers.some((p) => p.id === id);
  return [...new Set([...t.removed.filter(isPitcher), t.pitcher.id])];
}

const leadOf = (s: GameState, team: TeamIndex) => score(s, team) - score(s, (1 - team) as TeamIndex);

/** セーブ（公認野球規則 9.19）：3点差以内で1回以上、同点の走者が塁・打席・次打者にいて登板、または3回以上を投げて試合を締めた。 */
function earnedSave(entry: { lead: number; tying: boolean } | undefined, outs: number): boolean {
  if (!entry || entry.lead <= 0) return false;
  return (entry.lead <= 3 && outs >= 3) || (entry.tying && outs >= 1) || outs >= 9;
}

/** 救援投手が降板するとき：リードを守った、または同点のまま失点せず1アウト以上取っていれば、ホールドの候補にする（NPB の規定）。 */
function closeRelief(s: GameState, team: TeamIndex) {
  const id = s.teams[team].pitcher.id;
  const entry = s.relief?.[id];
  const line = s.pitching[id];
  if (!entry || !line || line.outs < 1) return;
  const now = leadOf(s, team);
  const led = entry.lead > 0 && (entry.lead <= 3 || entry.tying || line.outs >= 9) && now > 0;
  const tied = entry.lead === 0 && now >= 0 && line.r === 0;
  if (led || tied) (s.holds ??= []).push(id);
}

/** 救援投手の登板：その時点のリードと、同点の走者の条件を覚える。 */
function openRelief(s: GameState, team: TeamIndex, id: string) {
  const lead = leadOf(s, team);
  const runners = fieldingTeam(s) === team ? s.bases.filter(Boolean).length : 0;
  (s.relief ??= {})[id] = { lead, tying: lead > 0 && lead <= runners + 2 };
}

/** 試合終了時の投手の記録：先発・完投・救援勝利・セーブ・ホールド。 */
function creditPitchers(s: GameState) {
  const line = (id: string) => (s.pitching[id] ??= emptyPitchingLine());
  for (const team of [0, 1] as const) {
    const used = pitchersUsed(s, team);
    line(used[0]).gs = (line(used[0]).gs ?? 0) + 1;
    if (used.length === 1) line(used[0]).cg = (line(used[0]).cg ?? 0) + 1;
  }
  const d = s.decision;
  if (s.winner !== null && d) {
    const used = pitchersUsed(s, s.winner);
    const finisher = s.teams[s.winner].pitcher.id;
    if (d.win !== used[0]) line(d.win).rw = (line(d.win).rw ?? 0) + 1;
    if (finisher !== d.win && finisher !== used[0] && earnedSave(s.relief?.[finisher], line(finisher).outs)) line(finisher).sv = (line(finisher).sv ?? 0) + 1;
  }
  for (const id of new Set(s.holds ?? [])) {
    if (d && s.winner !== null && (id === d.win || id === d.lose)) continue;
    line(id).hld = (line(id).hld ?? 0) + 1;
  }
}

/** 6回以上の試合で、先発投手が勝利投手になるのに投げなければならないアウトの数（5回。公認野球規則 9.17(b)）。 */
const STARTER_WIN_OUTS = 15;

/**
 * 先発が5回を投げずにリードを奪っていたら、勝利投手は救援投手のうちいちばん長く投げた投手にする（同じなら先に投げた投手）。
 * 5回までの短い試合（3回など）では、先発のままにする。
 */
function winningPitcher(s: GameState, team: TeamIndex, win: string): string {
  const used = pitchersUsed(s, team);
  const starter = used[0];
  if (s.innings < 6 || win !== starter || (s.pitching[starter]?.outs ?? 0) >= STARTER_WIN_OUTS) return win;
  const relievers = used.slice(1);
  if (!relievers.length) return win;
  return relievers.reduce((best, id) => ((s.pitching[id]?.outs ?? 0) > (s.pitching[best]?.outs ?? 0) ? id : best));
}

function endGame(s: GameState, reason: GameState['endReason']) {
  s.over = true;
  s.endReason = reason;
  const away = score(s, 0);
  const home = score(s, 1);
  s.winner = away === home ? null : away > home ? 0 : 1;
  if (s.winner !== null && s.decision) {
    s.decision.win = winningPitcher(s, s.winner, s.decision.win);
    (s.pitching[s.decision.win] ??= emptyPitchingLine()).w += 1;
    (s.pitching[s.decision.lose] ??= emptyPitchingLine()).l += 1;
  }
  creditPitchers(s);
}

/** 最終回以降の裏に後攻がリードしたらサヨナラ。 */
function checkWalkoff(s: GameState): boolean {
  if (s.half === 'bottom' && s.inning >= s.innings && score(s, 1) > score(s, 0)) {
    endGame(s, 'walkoff');
    return true;
  }
  return false;
}

function nextBatter(s: GameState) {
  const t = s.teams[battingTeam(s)];
  t.battingIndex = (t.battingIndex + 1) % t.lineup.length;
  s.balls = 0;
  s.strikes = 0;
}

/** 3アウトで攻守交代。試合終了（最終回裏の省略・規定回や延長の終了）もここで決まる。 */
export function endHalfInning(s: GameState) {
  s.outs = 0;
  s.balls = 0;
  s.strikes = 0;
  s.bases = [null, null, null, null];
  s.responsible = {};
  s.unearned = [];
  s.inningErrors = 0;
  // 0 点のイニングもラインスコアに残す。
  const t = s.teams[battingTeam(s)];
  while (t.runsByInning.length < s.inning) t.runsByInning.push(0);
  if (s.half === 'top') {
    if (s.inning >= s.innings && score(s, 1) > score(s, 0)) {
      endGame(s, 'skip-bottom');
      return;
    }
    s.half = 'bottom';
  } else {
    // 規定回で決着がつくか、同点のまま延長の上限まで終われば試合終了（引き分け）。
    if (s.inning >= s.innings && (score(s, 0) !== score(s, 1) || s.inning >= s.innings + s.extraInnings)) {
      endGame(s, 'regulation');
      return;
    }
    s.inning += 1;
    s.half = 'top';
  }
}

function recordOut(s: GameState, n: number) {
  s.outs += n;
  if (s.outs >= 3) endHalfInning(s);
}

/**
 * 盗塁の結果を反映する。safe なら次の塁へ、アウトなら走者を消してアウトを1つ増やす（3アウトなら攻守交代）。
 * 打席の結果ではないので、ログ（打席の記録）には残さない。
 */
export function applySteal(s: GameState, attempts: { from: 1 | 2; safe: boolean }[]) {
  if (s.over) return;
  for (const a of [...attempts].sort((x, y) => y.from - x.from)) {
    const id = s.bases[a.from];
    if (!id) continue;
    s.bases[a.from] = null;
    if (a.safe) {
      s.bases[a.from + 1] = id;
      const l = (s.batting[id] ??= emptyLine());
      l.sb = (l.sb ?? 0) + 1;
      continue;
    }
    pitcherLine(s).outs += 1;
    recordOut(s, 1);
    if (s.outs === 0) return;
  }
}

/** 牽制アウト。走者を消してアウトを1つ増やす（3アウトなら攻守交代）。打席は続く（ログには残さない）。 */
export function applyPickoff(s: GameState, base: 1 | 2 | 3) {
  if (s.over || !s.bases[base]) return;
  s.bases[base] = null;
  pitcherLine(s).outs += 1;
  recordOut(s, 1);
}

/** 申告敬遠：投球せずに打者を一塁へ歩かせる。記録は四球（投球数は増えない）。 */
export function intentionalWalk(s: GameState) {
  if (s.over) return;
  const scorers = forceAdvanceBatter(s);
  const runs = scorers.length;
  pitcherLine(s).bb += 1;
  log(s, runs ? '申告敬遠（押し出し）' : '申告敬遠', runs);
  recordPlateAppearance(s, { rbi: runs, bb: 1 });
  addRuns(s, scorers);
  if (!checkWalkoff(s)) nextBatter(s);
}

/** 四球・死球：打者が一塁へ。押し出しで詰まった走者だけが進む。 */
function forceAdvanceBatter(s: GameState): string[] {
  const b = s.bases;
  const batter = currentBatter(s).id;
  const runs: string[] = [];
  holdResponsible(s);
  if (b[1]) {
    if (b[2]) {
      if (b[3]) runs.push(b[3]);
      b[3] = b[2];
    }
    b[2] = b[1];
  }
  b[1] = batter;
  return runs;
}

/** いまの打者の打席の結果を成績に足す。nextBatter より前に呼ぶ。 */
function recordPlateAppearance(s: GameState, line: Partial<BattingLine>) {
  const id = currentBatter(s).id;
  const l = (s.batting[id] ??= emptyLine());
  l.pa += 1;
  l.ab += line.ab ?? 0;
  l.h += line.h ?? 0;
  l.hr += line.hr ?? 0;
  l.rbi += line.rbi ?? 0;
  l.bb = (l.bb ?? 0) + (line.bb ?? 0);
  if (line.hbp) l.hbp = (l.hbp ?? 0) + line.hbp;
  if (line.sf) l.sf = (l.sf ?? 0) + line.sf;
  l.so = (l.so ?? 0) + (line.so ?? 0);
}

/** 投球数を数える。インプレー以外の判定（pitchCall）とインプレー（applyPlay）の両方から呼ぶ。 */
function countPitch(s: GameState) {
  s.teams[fieldingTeam(s)].pitchCount += 1;
  pitcherLine(s);
}

/** ボール・ストライク・ファウル・死球の判定を反映する。打席が終わったら 'strikeout'・'walk'・'hit-by-pitch'。 */
export function pitchCall(s: GameState, call: PitchCall): PlateAppearanceEnd {
  if (s.over) return null;
  countPitch(s);
  // 死球：カウントに関係なく打者は一塁へ。四球とは別に記録する。
  if (call === 'hit-by-pitch') {
    const scorers = forceAdvanceBatter(s);
    const runs = scorers.length;
    pitcherLine(s).hbp = (pitcherLine(s).hbp ?? 0) + 1;
    log(s, runs ? '死球（押し出し）' : '死球', runs);
    recordPlateAppearance(s, { rbi: runs, hbp: 1 });
    addRuns(s, scorers);
    if (!checkWalkoff(s)) nextBatter(s);
    return 'hit-by-pitch';
  }
  if (call === 'ball') {
    s.balls += 1;
    if (s.balls < 4) return null;
    const scorers = forceAdvanceBatter(s);
    const runs = scorers.length;
    pitcherLine(s).bb += 1;
    log(s, runs ? '四球（押し出し）' : '四球', runs);
    recordPlateAppearance(s, { rbi: runs, bb: 1 });
    addRuns(s, scorers);
    if (!checkWalkoff(s)) nextBatter(s);
    return 'walk';
  }
  // 2ストライクからのファウルはカウントが増えない。バントのファウルは三振になる。
  if (call === 'foul' && s.strikes >= 2) return null;
  s.strikes += 1;
  if (s.strikes < 3) return null;
  log(s, call === 'foul-bunt' ? 'スリーバント失敗' : call === 'called-strike' ? '見逃し三振' : '空振り三振', 0);
  recordPlateAppearance(s, { ab: 1, so: 1 });
  const p = pitcherLine(s);
  p.so += 1;
  p.outs += 1;
  nextBatter(s);
  recordOut(s, 1);
  return 'strikeout';
}

/** 第3アウトの種類から、そのプレーで認められる得点を決める（公認野球規則 5.08）。 */
export function countedRuns(outsBefore: number, r: PlayResult): PlayResult['runs'] {
  const outs = [...r.outs].sort((a, b) => a.time - b.time);
  if (outsBefore + outs.length < 3) return r.runs;
  const third = outs[2 - outsBefore];
  // 捕球で打者がアウトになった場合も一塁到達前の第3アウト。捕球前の生還は得点にならない。
  if (third.kind === 'force' || third.kind === 'fly' || third.batterBeforeFirst) return [];
  // タッチアウトなら、それより前に本塁に着いた走者だけ得点。
  return r.runs.filter((run) => run.time < third.time);
}

/** サヨナラの通常のプレーは決勝点まで。本塁打だけは全員の生還を記録する。 */
function gameEndingRuns(s: GameState, r: PlayResult, runs: PlayRun[]): PlayRun[] {
  if (s.half !== 'bottom' || s.inning < s.innings || r.outOfParkHomeRun) return runs;
  const needed = score(s, 0) - score(s, 1) + 1;
  return needed > 0 && runs.length >= needed ? [...runs].sort((a, b) => a.time - b.time).slice(0, needed) : runs;
}

/**
 * サヨナラ安打（本塁打のフェンス越え以外）は、決勝点の走者が進んだ塁の数までしか安打の塁打にしない（公認野球規則 9.06(f)）。
 * 二塁打を打っても、三塁の走者が還って決まれば単打。
 */
function walkoffHit(s: GameState, r: PlayResult, runs: PlayRun[]): Pick<PlayResult, 'hit' | 'text'> {
  const needed = score(s, 0) - score(s, 1) + 1;
  if (!r.hit || r.outOfParkHomeRun || s.half !== 'bottom' || s.inning < s.innings || needed < 1 || runs.length < needed) return r;
  const winner = [...runs].sort((a, b) => a.time - b.time)[needed - 1].playerId;
  const from = ([1, 2, 3] as const).find((b) => s.bases[b] === winner) ?? 0;
  const bases = Math.min(r.hit, 4 - from) as PlayResult['hit'];
  if (bases === r.hit) return r;
  return { hit: bases, text: ['', 'サヨナラヒット', 'サヨナラツーベース', 'サヨナラスリーベース'][bases] };
}

/** インプレーの結果を反映する。 */
export function applyPlay(s: GameState, play: PlayResult) {
  if (s.over) return;
  countPitch(s);
  const runs = gameEndingRuns(s, play, countedRuns(s.outs, play));
  const r = { ...play, ...walkoffHit(s, play, runs) };
  const p = pitcherLine(s);
  p.outs += Math.min(r.outs.length, 3 - s.outs);
  if (r.hit) p.h += 1;
  holdResponsible(s);
  // 失策：守備側に記録し、打者が出塁していれば「失策で出た走者」として覚える。
  if (r.error) {
    const fielding = s.teams[fieldingTeam(s)];
    fielding.errors = (fielding.errors ?? 0) + 1;
    s.inningErrors = (s.inningErrors ?? 0) + 1;
    const batter = currentBatter(s).id;
    if (!r.hit && (Object.values(r.bases).includes(batter) || r.runs.some((run) => run.playerId === batter))) (s.unearned ??= []).push(batter);
  }
  addRuns(s, runs.map((run) => run.playerId));
  if (r.hit) s.teams[battingTeam(s)].hits += 1;
  log(s, r.text, runs.length);
  // 犠打・犠飛は打数に数えない。失策と併殺の得点は打点にしない。
  const batterId = currentBatter(s).id;
  const sacFly = runs.length > 0 && r.outs.some((o) => o.playerId === batterId && o.kind === 'fly');
  const doublePlay = r.outs.length >= 2 && r.outs.some((o) => o.kind === 'force');
  recordPlateAppearance(s, {
    ab: (r.sacrifice && s.outs < 2) || sacFly ? 0 : 1,
    h: r.hit ? 1 : 0,
    hr: r.hit === 4 ? 1 : 0,
    rbi: r.error || doublePlay ? 0 : runs.length,
    sf: sacFly ? 1 : 0
  });
  if (checkWalkoff(s)) return;
  const outsAfter = s.outs + r.outs.length;
  nextBatter(s);
  if (outsAfter >= 3) {
    recordOut(s, r.outs.length);
  } else {
    s.outs = outsAfter;
    s.bases = [null, r.bases[1], r.bases[2], r.bases[3]];
  }
}

/** 選手交代。野手は打順 slot の選手と入れ替わり（代打・代走・守備固め）、投手はマウンドの投手と入れ替わる。 */
export type Substitution = { kind: 'batter'; slot: number; playerId: string } | { kind: 'pitcher'; playerId: string };

/** 交代できなければ理由を返す。 */
export function substitutionError(s: GameState, team: TeamIndex, sub: Substitution): string | null {
  if (s.over) return '試合は終わっています';
  const t = s.teams[team];
  if (sub.kind === 'pitcher') {
    if (!benchPitchers(t).some((p) => p.id === sub.playerId)) return 'その投手は出場できません';
    return null;
  }
  if (!(sub.slot >= 0 && sub.slot < t.lineup.length)) return '打順が不正です';
  if (t.positions[sub.slot] === 'P' && battingTeam(s) !== team) return '投手への代打は攻撃中だけです';
  if (t.positions[sub.slot] === 'P' && !benchPitchers(t).length) return '次に登板できる投手がいません';
  if (!benchBatters(t).some((b) => b.id === sub.playerId)) return 'その野手は出場できません';
  return null;
}

/** 交代を反映する。退いた選手は再出場できない。塁上の選手が代われば代走になる。 */
export function substitute(s: GameState, team: TeamIndex, sub: Substitution) {
  const error = substitutionError(s, team, sub);
  if (error) throw new Error(error);
  const t = s.teams[team];
  if (sub.kind === 'pitcher') {
    closeRelief(s, team);
    openRelief(s, team, sub.playerId);
    if (!t.removed.includes(t.pitcher.id)) t.removed.push(t.pitcher.id);
    t.pitcher = t.team.pitchers.find((p) => p.id === sub.playerId)!;
    const slot = t.positions.indexOf('P');
    if (slot >= 0) {
      const old = t.lineup[slot];
      if (old.id !== t.pitcher.id && !t.removed.includes(old.id)) t.removed.push(old.id);
      t.lineup[slot] = pitcherAsBatter(t.pitcher);
    }
    t.pitchCount = 0;
    return;
  }
  const out = t.lineup[sub.slot];
  t.removed.push(out.id);
  t.lineup[sub.slot] = t.team.batters.find((b) => b.id === sub.playerId)!;
  for (const b of [1, 2, 3] as const) if (s.bases[b] === out.id) s.bases[b] = sub.playerId;
  // 代走は、元の走者を出した投手の責任を引き継ぐ。
  const pid = s.responsible?.[out.id];
  if (pid) s.responsible![sub.playerId] = pid;
}
