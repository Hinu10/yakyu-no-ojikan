// オフシーズン：シーズンの成績をもとに、翌年の名簿を作る。2025年の名簿（core/seasons.ts）で手で行ったことを毎年自動で起こす。
// 1. 引退：出番の少なかった1軍の控えと、2軍のベテランの一部が抜ける
// 2. 外国人：成績の振るわなかった外国人選手は退団し、各球団は新しい外国人選手と契約する
// 3. FA：1軍で8年（海外は9年）過ごした選手が権利を行使する。残留・移籍・海外があり、ランクA・Bの選手が移ると補償がある
// 4. ドラフト：1位は入札と抽選、2位以下はウェーバーと逆ウェーバーを交互に。支配下の新人は2軍、育成の新人は育成に入る
// 5. 戦力外：名簿が増え続けないように、2軍・育成で力の落ちる選手から整理する
// 6. 戦力外からの獲得：他球団が放出した選手と支配下・育成で契約する
// 7. 現役ドラフト：各球団の出場機会が少ない選手を1人ずつ移す
// 8. 金銭トレード：控え選手の移籍が起きる
// 9. 1軍の選び直し：人数はそのままに、守備位置・役割と外国人枠を守って力のある選手を1軍にし、抜けたスタメンを埋める
// 10. 支配下の上限（70人）を超えた分は育成契約に切り替える
import { battingAverage, earnedRunAverage, type BattingLine, type PitchingLine } from './gameState.ts';
import { emptyRecord, interleagueWins, leagues, standings, winPct, type Pennant } from './pennant.ts';
import { registeredCount, REGISTERED_LIMIT } from './registration.ts';
import { allBatters, allPitchers, designatedHitter, FOREIGN_LIMIT, isForeign, roleOf, withinForeignLimit, type Batter, type Pitcher, type TeamData } from './teams.ts';
import type { LineupPosition, PitchType } from './types.ts';

export type OffseasonKind = 'retire' | 'release' | 'release-signing' | 'active-draft' | 'trade' | 'foreign-out' | 'foreign-in' | 'fa' | 'fa-declare' | 'fa-stay' | 'fa-overseas' | 'compensation' | 'draft' | 'draft-dev';
export const OFFSEASON_LABEL: Record<OffseasonKind, string> = {
  retire: '引退',
  release: '戦力外',
  'release-signing': '戦力外から獲得',
  'active-draft': '現役ドラフト',
  trade: '金銭トレード',
  'foreign-out': '外国人 退団',
  'foreign-in': '外国人 入団',
  fa: 'FA 移籍',
  'fa-declare': 'FA 宣言',
  'fa-stay': 'FA 残留',
  'fa-overseas': '海外 FA',
  compensation: 'FA 人的補償',
  draft: 'ドラフト',
  'draft-dev': '育成ドラフト'
};

/** オフの動き。team はその選手の新しい球団（退団・引退は元の球団）、from は移籍元の球団。 */
export interface OffseasonMove {
  kind: OffseasonKind;
  team: string;
  name: string;
  from?: string;
  /** 守備位置・役割と、ドラフトの順位など。 */
  note: string;
}

/** 支配下のドラフトで各球団が指名する人数と、育成ドラフトの人数（NPB と同じくらい：支配下6人・育成3人）。 */
export const DRAFT = { picks: 6, development: 3 };
/** 戦力外になる2軍・育成の選手の最少の数（ふだんはオフの前の人数に戻るまで）。NPB は1球団6〜8人くらい。 */
export const MIN_RELEASES = 6;
/** 各球団が戦力外後に残す人数の目安（支配下60人台＋育成）。2026年の初期名簿は約54人なので、毎年少しずつ増えてここへ近づく。 */
export const ROSTER_TARGET = { registered: 66, development: 15 };
export const ROSTER_BASELINE = ROSTER_TARGET.registered + ROSTER_TARGET.development;
/** NPBの2025年進路調査に合わせた、12球団合計の再契約人数（支配下・育成）。 */
export const RELEASE_SIGNINGS = { registered: 10, development: 48 };
/** FA 権を取るのに要る1軍の年数（国内・海外）と、権利を使った選手が次の権利を取るまでの年数。 */
export const FA_YEARS = { domestic: 8, overseas: 9, again: 4 };
/** FA 権を持つ選手が宣言する確率（活躍した選手・ほかの選手）。 */
export const FA_DECLARE = { standout: 0.4, other: 0.04 };
/** 宣言した選手が残留する確率と、海外の権利を持つ選手が海外へ出る確率。 */
export const FA_STAY = 0.4;
export const FA_OVERSEAS = 0.25;
/** 補償：球団の中で能力の順位が3位までならランクA、10位までならランクB、それ以外はC（年俸がないので能力で代える）。ランクA・Bで人的補償を選ぶ確率。 */
export const FA_RANKS = { a: 3, b: 10, humanChance: 0.6 };
/** 補償で守られる選手の数（プロテクト）。 */
export const PROTECTED = 28;
/** 外国人選手の目安の人数（1軍の枠より少し多く抱える）。 */
export const FOREIGN_TARGET = { min: 3, max: 5 };

const POSITIONS: LineupPosition[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
const SURNAMES = '青山 秋元 浅野 東 有田 安藤 池田 石井 石原 市川 伊藤 稲葉 今井 岩田 上野 内田 大川 大塚 大野 岡田 小川 奥田 柏木 片岡 加藤 金田 川口 菊池 北川 木村 久保 黒田 小島 小松 近藤 坂本 桜井 佐藤 柴田 島田 清水 杉山 鈴木 関 高田 高橋 竹内 田中 谷口 千葉 塚本 戸田 中川 中野 中村 西村 野口 橋本 長谷川 服部 浜田 林 原田 平田 福田 藤井 藤本 星野 堀 本田 前田 松井 松本 丸山 三浦 宮崎 村上 森 矢野 山口 山崎 山本 吉田 若林 渡辺'.split(' ');
const GIVEN = '蒼 新 一真 一輝 海斗 和也 大河 健太 健斗 航 光 康介 駿 翔 翔太 慎吾 拓海 匠 剛 大輝 大和 拓真 樹 悠斗 悠真 勇気 陽太 隼人 颯 隆之介 涼 亮 凌 蓮 和真 晴人 優斗 雄大 陸 律 怜 湊 智也 直樹 瑛太 将 修 誠 遼 葵 朔 奏太 想 碧 晴 楓'.split(' ');
const FOREIGN_NAMES = 'アルバレス アンダーソン ウォーカー エスコバー オルティス カーター カブレラ ガルシア クルーズ ゴメス サンチェス ジョーンズ スミス ソト テイラー デービス トーレス ナバーロ ハリス バルガス ピアース フローレス ブラウン ベリオス ペレス マーティン マルティネス メヒア モリーナ ラミレス リベラ ルイス レイエス ロハス ロビンソン ロペス ウィリアムズ ヘルナンデス ミラー ムーア アギラール アルカンタラ アローヨ イバラ エバンス オコナー カスティーヨ カストロ カミネロ ガント クラーク グリーン コルデロ サンタナ シルバ スアレス セデーニョ ディアス ドミンゲス バウティスタ パーカー ビラー フィリップス フランコ ブリトー ベネット ベルナルド マクレーン マチャド マルケス モンテロ ラウル リチャーズ リード ルケーロ ロサリオ ワトソン'.split(' ');

/** 能力の目安（registration.ts の入れ替えと同じ考え方）。 */
export const rating = (p: Batter | Pitcher): number =>
  'position' in p ? p.meet + p.power + 0.3 * p.speed + 0.3 * p.fielding : p.control + p.breaking + (p.velocity - 130) * 2.5;

const clamp = (v: number, lo = 20, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

export interface Ctx {
  random: () => number;
  used: Set<string>;
  serial: number;
  year: number;
}

const pick = <T>(c: Ctx, list: T[]): T => list[Math.floor(c.random() * list.length)];
const between = (c: Ctx, lo: number, hi: number) => lo + c.random() * (hi - lo);

/** だれとも重ならない名前。 */
function newName(c: Ctx, foreign: boolean): string {
  for (let i = 0; i < 200; i++) {
    const name = foreign ? pick(c, FOREIGN_NAMES) : `${pick(c, SURNAMES)} ${pick(c, GIVEN)}`;
    if (!c.used.has(name)) {
      c.used.add(name);
      return name;
    }
  }
  const name = foreign ? `${pick(c, FOREIGN_NAMES)}・ジュニア${c.serial}` : `${pick(c, SURNAMES)} ${pick(c, GIVEN)}${c.serial}`;
  c.used.add(name);
  return name;
}

const newId = (c: Ctx, team: string) => `${team}-y${c.year}-${++c.serial}`;

/** 空いている背番号（支配下は 0〜99、育成は 100〜199）。 */
export function freeNumber(t: TeamData, development: boolean): number {
  const used = new Set([...t.staff.map((m) => m.number), ...allBatters(t).map((p) => p.number), ...allPitchers(t).map((p) => p.number)]);
  const [from, to] = development ? [100, 199] : [0, 99];
  // 新人は空いていれば 30 番台以降から。
  const order = development ? [] : Array.from({ length: to - 29 }, (_, i) => 30 + i);
  for (const n of [...order, ...Array.from({ length: to - from + 1 }, (_, i) => from + i)]) if (!used.has(n)) return n;
  return to;
}

/** 新しい野手。level は能力の中心（2軍の新人なら 50 前後、即戦力なら 65 前後）。 */
export function newBatter(c: Ctx, team: TeamData, o: { level: number; position?: LineupPosition; foreign?: boolean; development?: boolean }): Batter {
  const position = o.position ?? pick(c, POSITIONS);
  const slugger = o.foreign || c.random() < 0.3;
  const v = (bias: number) => clamp(o.level + bias + between(c, -10, 10));
  return {
    id: newId(c, team.id),
    name: newName(c, !!o.foreign),
    number: freeNumber(team, !!o.development),
    position,
    bats: c.random() < 0.35 ? 'L' : 'R',
    meet: v(slugger ? -6 : 2),
    power: v(slugger ? 14 : -4),
    speed: v(slugger ? -14 : 6),
    arm: v(0),
    fielding: v(position === 'DH' ? -15 : 0),
    ...(o.foreign && { foreign: true })
  };
}

/** 新しい投手。 */
export function newPitcher(c: Ctx, team: TeamData, o: { level: number; role?: Pitcher['role']; foreign?: boolean; development?: boolean }): Pitcher {
  const role = o.role ?? (c.random() < 0.45 ? 'starter' : 'reliever');
  const v = (bias: number) => clamp(o.level + bias + between(c, -10, 10));
  const breaking: PitchType[] = ['slider', 'curve', 'fork', 'changeup', 'cutter', 'twoseam', 'shoot'];
  const pitches: PitchType[] = ['fastball', pick(c, breaking)];
  if (c.random() < 0.6) pitches.push(pick(c, breaking.filter((x) => !pitches.includes(x))));
  return {
    id: newId(c, team.id),
    name: newName(c, !!o.foreign),
    number: freeNumber(team, !!o.development),
    throws: c.random() < 0.3 ? 'L' : 'R',
    velocity: Math.round(Math.min(162, 136 + (o.level - 40) * 0.45 + between(c, -4, 5) + (role === 'reliever' ? 3 : 0))),
    control: v(0),
    stamina: role === 'starter' ? clamp(70 + between(c, -8, 18)) : clamp(40 + between(c, -10, 12)),
    breaking: v(2),
    pitches,
    arm: v(0),
    fielding: v(-5),
    speed: v(-10),
    role,
    ...(o.foreign && { foreign: true })
  };
}

/** シーズンの成績で、振るわなかった外国人選手か（出番が少なかった選手も）。 */
function foreignFlop(p: Batter | Pitcher, batting: Record<string, BattingLine>, pitching: Record<string, PitchingLine>): boolean {
  if ('position' in p) {
    const l = batting[p.id];
    if (!l || l.pa < 150) return true;
    return (battingAverage(l) ?? 0) < 0.25 && l.hr < 18;
  }
  const l = pitching[p.id];
  if (!l || l.outs < 90) return true;
  return (earnedRunAverage(l) ?? 99) > 3.6;
}

/** 活躍した選手か（FA を考える）。 */
function standout(p: Batter | Pitcher, batting: Record<string, BattingLine>, pitching: Record<string, PitchingLine>): boolean {
  if ('position' in p) {
    const l = batting[p.id];
    return !!l && l.pa >= 400 && ((battingAverage(l) ?? 0) >= 0.29 || l.hr >= 25);
  }
  const l = pitching[p.id];
  return !!l && l.outs >= 360 && (earnedRunAverage(l) ?? 99) <= 2.8;
}

/** 球団から選手を外す（1軍・2軍・育成のどこにいても）。 */
export function without(t: TeamData, ids: Set<string>): TeamData {
  const keep = <P extends { id: string }>(list: P[]) => list.filter((p) => !ids.has(p.id));
  return {
    ...t,
    batters: keep(t.batters),
    pitchers: keep(t.pitchers),
    farm: { batters: keep(t.farm?.batters ?? []), pitchers: keep(t.farm?.pitchers ?? []) },
    development: { batters: keep(t.development?.batters ?? []), pitchers: keep(t.development?.pitchers ?? []) }
  };
}

/** 2軍（または育成）に選手を足す。 */
export function toFarm(t: TeamData, p: Batter | Pitcher, development = false): TeamData {
  const key = development ? 'development' : 'farm';
  const sq = t[key] ?? { batters: [], pitchers: [] };
  const next = 'position' in p ? { ...sq, batters: [...sq.batters, p] } : { ...sq, pitchers: [...sq.pitchers, p as Pitcher] };
  return { ...t, [key]: next };
}

/**
 * 1軍を選び直す。人数（野手・投手）は元のまま、各守備位置に1人以上（捕手は2人）、先発5人以上と抑え1人、外国人枠を守る。
 * スタメンは元の打順を保ち、抜けた選手の穴は同じ守備位置でいちばん力のある選手で埋める。
 * 新しく入った選手がスタメンの選手よりはっきり上なら、その守備位置のスタメンになる。
 */
export function rebuildRoster(t: TeamData, original: TeamData, before: Set<string>): TeamData {
  const sizes = { batters: original.batters.length, pitchers: original.pitchers.length };
  const bats = convertForMissing([...t.batters, ...(t.farm?.batters ?? [])]).sort((a, b) => rating(b) - rating(a));
  const arms = [...t.pitchers, ...(t.farm?.pitchers ?? [])].sort((a, b) => rating(b) - rating(a));
  const chosenB: Batter[] = [];
  const chosenP: Pitcher[] = [];
  const fits = (p: Batter | Pitcher) =>
    'position' in p ? withinForeignLimit([...chosenB, p], chosenP) : withinForeignLimit(chosenB, [...chosenP, p as Pitcher]);
  const takeB = (b: Batter | undefined) => b && !chosenB.includes(b) && fits(b) && chosenB.push(b);
  const takeP = (p: Pitcher | undefined) => p && !chosenP.includes(p) && fits(p) && chosenP.push(p);
  for (const pos of POSITIONS) takeB(bats.find((b) => b.position === pos && !chosenB.includes(b) && fits(b)));
  takeB(bats.find((b) => b.position === 'C' && !chosenB.includes(b) && fits(b)));
  // 前の年の指名打者（本職は守備位置のまま）。
  const oldDh = designatedHitter(original);
  takeB(bats.find((b) => (b.id === oldDh || b.position === 'DH') && !chosenB.includes(b) && fits(b)));
  for (const b of bats) if (chosenB.length < sizes.batters) takeB(b);
  const starters = arms.filter((p) => roleOf(p) === 'starter');
  // 抑えは元の抑えが残っていればその投手、いなければいちばん力のある中継ぎ。
  const closer = arms.find((p) => roleOf(p) === 'closer' && fits(p)) ?? arms.find((p) => roleOf(p) === 'reliever' && fits(p));
  takeP(closer);
  const closerId = closer?.id;
  for (const p of starters) if (chosenP.filter((x) => roleOf(x) === 'starter').length < 6) takeP(p);
  for (const p of arms) if (chosenP.length < sizes.pitchers) takeP(p);
  const inB = new Set(chosenB.map((b) => b.id));
  const inP = new Set(chosenP.map((p) => p.id));

  // スタメン：元の打順を保ち、いない選手の穴を同じ守備位置の選手で埋める。新しい選手がはっきり上なら入れ替える。
  // 守備位置の決まった打順から先に埋め、指名打者は最後に残りの選手から選ぶ。
  const slots: (Batter | null)[] = t.lineup.map(() => null);
  const byId = new Map(chosenB.map((b) => [b.id, b]));
  // 打順の各枠の守備位置は、オフの前の名簿で決まる（その選手が抜けていても）。
  const posOf = t.lineup.map((id) => (id === oldDh ? 'DH' : original.batters.find((b) => b.id === id)?.position ?? 'DH'));
  const order = posOf.map((pos, i) => ({ pos, i })).sort((a, b) => Number(a.pos === 'DH') - Number(b.pos === 'DH'));
  for (const { pos, i } of order) {
    const taken = new Set(slots.filter(Boolean).map((b) => b!.id));
    // 元のスタメンでも、守備位置が変わった（コンバートされた）選手はその枠に残さない。
    const kept = byId.get(t.lineup[i]);
    const stay = kept && (pos === 'DH' || kept.position === pos) ? kept : undefined;
    const candidates = chosenB.filter((b) => !taken.has(b.id) && (pos === 'DH' || b.position === pos));
    const best = candidates.reduce<Batter | null>((a, b) => (!a || hitting(b) > hitting(a) ? b : a), null);
    const newcomer = !!best && !before.has(best.id) && (!stay || rating(best) - rating(stay) >= 15);
    slots[i] = stay && !taken.has(stay.id) && !newcomer ? stay : best;
  }
  const lineupIds = slots.filter((b): b is Batter => !!b).map((b) => b.id);
  // 指名打者に入った選手は、本職の守備位置のまま指名打者として打つ（dh）。
  const dh = order.filter((o) => o.pos === 'DH').map((o) => slots[o.i]?.id).find((id) => !!id);
  const batters = chosenB;
  const pitchers = chosenP.map((p) => (p.id === closerId ? { ...p, role: 'closer' as const } : roleOf(p) === 'closer' ? { ...p, role: 'reliever' as const } : p));
  const startingPitcher = pitchers.some((p) => p.id === t.startingPitcher)
    ? t.startingPitcher
    : pitchers.filter((p) => roleOf(p) === 'starter').sort((a, b) => rating(b) - rating(a))[0]?.id ?? pitchers[0].id;
  return {
    ...t,
    batters,
    pitchers,
    lineup: lineupIds,
    dh,
    startingPitcher,
    farm: { batters: bats.filter((b) => !inB.has(b.id)), pitchers: arms.filter((p) => !inP.has(p.id)) }
  };
}

const hitting = (b: Batter) => b.meet + b.power + 0.3 * b.speed;

/** その守備位置の選手がいないときに回す（コンバートする）、近い守備位置。 */
const NEAR: Record<LineupPosition, LineupPosition[]> = {
  P: [],
  C: ['1B', '3B'],
  '1B': ['3B', 'DH', 'LF', 'RF'],
  '2B': ['SS', '3B'],
  '3B': ['SS', '2B', '1B'],
  SS: ['2B', '3B'],
  LF: ['RF', 'CF', 'DH', '1B'],
  CF: ['LF', 'RF'],
  RF: ['LF', 'CF'],
  DH: ['1B', 'LF', 'RF', '3B', 'C']
};

/** 守備位置の選手がいなければ、近い守備位置でいちばん力のある選手をその位置に回す（その選手が元の位置の最後の1人なら回さない）。 */
function convertForMissing(bats: Batter[]): Batter[] {
  let list = [...bats];
  for (const pos of POSITIONS) {
    if (list.some((b) => b.position === pos)) continue;
    const count = (q: LineupPosition) => list.filter((b) => b.position === q).length;
    const from = NEAR[pos].flatMap((q) => list.filter((b) => b.position === q && count(q) > (q === 'C' ? 2 : 1)));
    const best = from.reduce<Batter | null>((a, b) => (!a || rating(b) > rating(a) ? b : a), null);
    if (best) list = list.map((b) => (b === best ? { ...b, position: pos } : b));
  }
  return list;
}

/** 球団でいちばん人数の少ない守備位置（ドラフトで野手を指名するとき）。 */
function neededPosition(t: TeamData): LineupPosition {
  const all = allBatters(t);
  const want = (pos: LineupPosition) => all.filter((b) => b.position === pos).length / (pos === 'C' ? 2 : 1);
  return POSITIONS.reduce((a, b) => (want(b) < want(a) ? b : a));
}

/**
 * ウェーバーの順番：下位の球団から、交流戦で負け越したリーグを先に、両リーグ交互に並べる。
 * 2位・4位…はこの順、3位・5位…は逆順（逆ウェーバー）。
 */
export function waiverOrder(p: Pennant, teams: TeamData[]): string[] {
  const ls = leagues(teams);
  const wins = interleagueWins(p, teams);
  const [first, second] = [...ls].sort((a, b) => (wins.find((w) => w.name === a.name)?.wins ?? 0) - (wins.find((w) => w.name === b.name)?.wins ?? 0));
  const low = (l: (typeof ls)[number]) => standings(p, l.teams).map((r) => r.team.id).reverse();
  const a = low(first);
  const b = second ? low(second) : [];
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);
}

/**
 * 1軍の年数の初期値。名簿の記録が飛び飛びなので、最初に1軍で見た年から最後の年までを続けて数える。
 * いちばん古い記録の年にもう1軍にいた選手は、それ以前の年数が分からないので、id から決まる0〜6年を足す。
 */
export function estimateService(rosters: Record<number, string[]>): Record<string, number> {
  const years = Object.keys(rosters).map(Number).sort((a, b) => a - b);
  const span = new Map<string, [number, number]>();
  for (const y of years) for (const id of rosters[y]) span.set(id, [span.get(id)?.[0] ?? y, y]);
  const extra = (id: string) => [...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 7;
  return Object.fromEntries([...span].map(([id, [first, last]]) => [id, last - first + 1 + (first === years[0] ? extra(id) : 0)]));
}

/** シーズン（p）を終えた球団 teams から、翌年（year）の名簿とオフの動きを作る。service は1軍の年数（省略すると全員が FA 権を持つ）。 */
export function runOffseason(teams: TeamData[], p: Pennant, year: number, random: () => number = Math.random, service?: Record<string, number>): { teams: TeamData[]; moves: OffseasonMove[]; service: Record<string, number> } {
  const c: Ctx = { random, used: new Set(teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.name))), serial: 0, year };
  const moves: OffseasonMove[] = [];
  const role = (x: Batter | Pitcher) => ('position' in x ? x.position : { starter: '先発', reliever: '中継ぎ', closer: '抑え' }[roleOf(x)]);
  const before = new Set(teams.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.id)));
  const releasedPool: { from: string; player: Batter | Pitcher }[] = [];
  let next = teams.map((t) => ({ ...t }));

  // 1. 引退
  next = next.map((t) => {
    const out = new Set<string>();
    // 1軍の控えで出番の少なかった選手は、たまに引退する。
    const bench = t.batters.filter((b) => !t.lineup.includes(b.id) && !isForeign(b) && (p.batting[b.id]?.pa ?? 0) < 60);
    if (bench.length && random() < 0.6) {
      const x = bench.reduce((a, b) => (rating(b) < rating(a) ? b : a));
      out.add(x.id);
      moves.push({ kind: 'retire', team: t.id, name: x.name, note: role(x) });
    }
    // 2軍のベテラン（今季も1軍で出番のあった選手）も、たまに引退する。
    const veterans = [...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? [])].filter((x) => !isForeign(x) && ((p.batting[x.id]?.pa ?? 0) > 0 || (p.pitching[x.id]?.outs ?? 0) > 0));
    if (veterans.length && random() < 0.6) {
      const x = veterans.reduce((a, b) => (rating(b) < rating(a) ? b : a));
      out.add(x.id);
      moves.push({ kind: 'retire', team: t.id, name: x.name, note: role(x) });
    }
    return without(t, out);
  });

  // 2. 外国人：振るわなかった選手のうち1人を退団させ、毎年1〜2人の新戦力を迎える。
  next = next.map((t) => {
    const foreigners = [...allBatters(t), ...allPitchers(t)].filter(isForeign);
    const poor = foreigners.filter((x) => foreignFlop(x, p.batting, p.pitching)).sort((a, b) => rating(a) - rating(b));
    // 契約満了による入れ替えもあるが、実績のある外国人を一度に全員入れ替えない。
    const flops = poor.slice(0, 1);
    if (!flops.length && foreigners.length >= FOREIGN_TARGET.max) flops.push([...foreigners].sort((a, b) => rating(a) - rating(b))[0]);
    for (const x of flops) moves.push({ kind: 'foreign-out', team: t.id, name: x.name, note: role(x) });
    let u = without(t, new Set(flops.map((x) => x.id)));
    const have = [...allBatters(u), ...allPitchers(u)].filter(isForeign).length;
    const target = Math.min(FOREIGN_TARGET.max, Math.max(FOREIGN_TARGET.min, have + 1));
    for (let i = have; i < target; i++) {
      const fb = [...allBatters(u)].filter(isForeign).length;
      const fp = [...allPitchers(u)].filter(isForeign).length;
      // 野手と投手を半々くらいに（片方が枠の上限なら、もう片方）。
      const batter = fb >= FOREIGN_LIMIT.side ? false : fp >= FOREIGN_LIMIT.side ? true : fb <= fp && random() < 0.6;
      const x = batter
        ? newBatter(c, u, { level: 68, position: pick(c, ['1B', 'LF', 'RF', '3B'] as LineupPosition[]), foreign: true })
        : newPitcher(c, u, { level: 66, role: random() < 0.5 ? 'starter' : 'reliever', foreign: true });
      u = toFarm(u, x);
      moves.push({ kind: 'foreign-in', team: t.id, name: x.name, note: role(x) });
    }
    return u;
  });

  // 今年1軍にいた選手の年数を1つ進める（シーズンの終わりに登録されていた選手）。
  const years: Record<string, number> = { ...service };
  for (const t of teams) for (const id of p.registrations[t.id]?.active ?? [...t.batters, ...t.pitchers].map((x) => x.id)) years[id] = (years[id] ?? 0) + 1;
  const yearsOf = (id: string) => (service ? (years[id] ?? 0) : FA_YEARS.overseas);

  // 3. FA：権利を持つ日本人選手の宣言、残留・海外・移籍と、移ったときの補償。
  const pct = (id: string) => winPct(p.teams[id] ?? emptyRecord());
  for (const t of [...next]) {
    const ranked = [...allBatters(t), ...allPitchers(t)].sort((a, b) => rating(b) - rating(a)).map((x) => x.id);
    const holders = [...t.batters, ...t.pitchers, ...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? [])].filter((x) => !isForeign(x) && before.has(x.id) && yearsOf(x.id) >= FA_YEARS.domestic);
    for (const x of holders) {
      const star = standout(x, p.batting, p.pitching);
      if (random() >= (star ? FA_DECLARE.standout : FA_DECLARE.other)) continue;
      const overseas = star && yearsOf(x.id) >= FA_YEARS.overseas;
      moves.push({ kind: 'fa-declare', team: t.id, name: x.name, note: overseas ? '海外も視野にFA権の行使を表明した' : '国内FA権の行使を表明した' });
      years[x.id] = Math.max(0, FA_YEARS.domestic - FA_YEARS.again);
      if (random() < FA_STAY) {
        moves.push({ kind: 'fa-stay', team: t.id, name: x.name, note: role(x) });
        continue;
      }
      const from = next.findIndex((o) => o.id === t.id);
      if (overseas && random() < FA_OVERSEAS) {
        next[from] = without(next[from], new Set([x.id]));
        moves.push({ kind: 'fa-overseas', team: t.id, name: x.name, note: role(x) });
        continue;
      }
      const others = next.filter((o) => o.id !== t.id && registeredCount(o) < REGISTERED_LIMIT);
      if (!others.length) continue;
      const weights = others.map((o) => 0.3 + pct(o.id));
      let r = random() * weights.reduce((a, b) => a + b, 0);
      const to = others.find((_, i) => (r -= weights[i]) <= 0) ?? others[others.length - 1];
      const dest = next.findIndex((o) => o.id === to.id);
      next[from] = without(next[from], new Set([x.id]));
      next[dest] = toFarm(next[dest], { ...x, number: freeNumber(next[dest], false) });
      const rank = ranked.indexOf(x.id) + 1;
      const grade = rank <= FA_RANKS.a ? 'A' : rank <= FA_RANKS.b ? 'B' : 'C';
      moves.push({ kind: 'fa', team: to.id, from: t.id, name: x.name, note: `${role(x)}・ランク${grade}` });
      if (grade === 'C') continue;
      // 補償：人的補償なら、守られなかった選手から1人を移す。そうでなければ金銭だけ。
      if (random() >= FA_RANKS.humanChance) continue;
      const pool = [...next[dest].batters, ...next[dest].pitchers, ...(next[dest].farm?.batters ?? []), ...(next[dest].farm?.pitchers ?? [])].sort((a, b) => rating(b) - rating(a));
      const comp = pool.slice(PROTECTED).find((y) => !isForeign(y) && !moves.some((m) => m.name === y.name));
      if (!comp) continue;
      next[dest] = without(next[dest], new Set([comp.id]));
      next[from] = toFarm(next[from], { ...comp, number: freeNumber(next[from], false) });
      moves.push({ kind: 'compensation', team: t.id, from: to.id, name: comp.name, note: role(comp) });
    }
  }

  // 4. ドラフト：1位は入札と抽選（外れた球団は残りの候補に入札し直す）。2位からはウェーバーと逆ウェーバーを交互に。
  const waiver = waiverOrder(p, next);
  const pool = Array.from({ length: next.length + 4 }, (_, i) => {
    const level = 65 - i * 0.5;
    const asPitcher = random() < 0.5;
    const stub = next[0];
    return asPitcher ? newPitcher(c, stub, { level }) : newBatter(c, stub, { level });
  });
  const firstPick = new Map<string, { player: Batter | Pitcher; rivals: number }>();
  let left = [...waiver];
  while (left.length) {
    const bids = new Map<number, string[]>();
    for (const id of left) {
      const open = pool.map((_, i) => i).filter((i) => ![...firstPick.values()].some((x) => x.player === pool[i]));
      const i = open[Math.min(open.length - 1, Math.floor(random() * random() * 5))];
      bids.set(i, [...(bids.get(i) ?? []), id]);
    }
    for (const [i, ids] of bids) {
      const winner = ids[Math.floor(random() * ids.length)];
      firstPick.set(winner, { player: pool[i], rivals: ids.length });
    }
    left = left.filter((id) => !firstPick.has(id));
  }
  const draftTeam = (id: string, x: Batter | Pitcher, development: boolean, note: string) => {
    const i = next.findIndex((t) => t.id === id);
    next[i] = toFarm(next[i], x, development);
    moves.push({ kind: development ? 'draft-dev' : 'draft', team: id, name: x.name, note });
  };
  for (const id of waiver) {
    const { player, rivals } = firstPick.get(id)!;
    const t = next.find((o) => o.id === id)!;
    const x = { ...player, id: newId(c, id), number: freeNumber(t, false) };
    draftTeam(id, x, false, `1位・${role(x)}${rivals > 1 ? `（${rivals}球団競合）` : ''}`);
  }
  for (let round = 2; round <= DRAFT.picks + DRAFT.development; round++) {
    const development = round > DRAFT.picks;
    for (const id of round % 2 ? [...waiver].reverse() : waiver) {
      const t = next.find((o) => o.id === id)!;
      const level = development ? 38 : 54 - round * 2;
      // 野手と投手を半々くらい。投手が少なければ投手。
      const arms = allPitchers(t).length;
      const pitcher = arms < allBatters(t).length * 0.9 || random() < 0.5;
      const x = pitcher ? newPitcher(c, t, { level, development }) : newBatter(c, t, { level, development, position: neededPosition(t) });
      draftTeam(id, x, development, `${development ? '育成' : ''}${development ? round - DRAFT.picks : round}位・${role(x)}`);
    }
  }

  // 5. 戦力外：名簿を基準人数に戻す（少なくとも MIN_RELEASES 人）。今年の新人と、FA で移ってきた・宣言して残留した選手は外さない。
  next = next.map((t) => {
    const size = (x: TeamData) => allBatters(x).length + allPitchers(x).length;
    const count = Math.max(MIN_RELEASES, size(t) - ROSTER_BASELINE);
    const minor = [...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? []), ...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])]
      .filter((x) => !isForeign(x) && before.has(x.id) && !moves.some((m) => (m.kind === 'fa' || m.kind === 'compensation' || m.kind === 'fa-stay') && m.name === x.name))
      .sort((a, b) => rating(a) - rating(b));
    // 捕手は球団に3人より少なくならないように残す。
    let catchers = allBatters(t).filter((b) => b.position === 'C').length;
    const out = new Set<string>();
    for (const x of minor) {
      if (out.size >= count) break;
      if ('position' in x && x.position === 'C') {
        if (catchers <= 3) continue;
        catchers--;
      }
      out.add(x.id);
      releasedPool.push({ from: t.id, player: x });
      moves.push({ kind: 'release', team: t.id, name: x.name, note: role(x) });
    }
    return without(t, out);
  });

  // 6. 他球団の戦力外選手を補強。NPBの進路調査と同程度の人数を支配下10人・育成48人で迎える。
  // 元育成選手が支配下入りするケースはここでは扱わず、支配下枠は元支配下選手から選ぶ。
  const signingsByTeam = new Map(next.map((t) => [t.id, 0]));
  const signReleased = (development: boolean, target: number) => {
    for (let i = 0; i < target; i++) {
      const options = releasedPool
        .filter((x) => development || x.player.number < 100)
        .sort((a, b) => rating(b.player) - rating(a.player));
      if (!options.length) break;
      const chosen = options[Math.floor(random() * Math.min(5, options.length))];
      const destinations = next
        .filter((t) => t.id !== chosen.from && t.id !== 'kanbu')
        .map((t) => ({ team: t, score: signingsByTeam.get(t.id)! + random() * 3 }))
        .sort((a, b) => a.score - b.score);
      const dest = destinations[0].team;
      const index = next.findIndex((t) => t.id === dest.id);
      releasedPool.splice(releasedPool.indexOf(chosen), 1);
      const player = { ...chosen.player, number: freeNumber(dest, development) };
      next[index] = toFarm(dest, player, development);
      signingsByTeam.set(dest.id, signingsByTeam.get(dest.id)! + 1);
      moves.push({ kind: 'release-signing', team: dest.id, from: chosen.from, name: player.name, note: `${development ? '育成契約' : '支配下契約'}・${role(player)}` });
    }
  };
  signReleased(false, RELEASE_SIGNINGS.registered);
  signReleased(true, RELEASE_SIGNINGS.development);

  // 7. 現役ドラフト。各球団が2軍の支配下選手を1人出し、別の球団から1人迎える。
  const joinedThisOffseason = new Set(moves.filter((m) => m.kind === 'fa' || m.kind === 'compensation' || m.kind === 'release-signing').map((m) => m.name));
  const offered = next.map((t) => {
    const candidates = [...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? [])]
      .filter((x) => !isForeign(x) && before.has(x.id) && !x.injured && !joinedThisOffseason.has(x.name))
      .sort((a, b) => rating(b) - rating(a));
    return candidates[Math.floor(random() * Math.min(3, candidates.length))];
  });
  if (offered.every(Boolean)) {
    const offset = 1 + Math.floor(random() * (next.length - 1));
    next = next.map((t, i) => without(t, new Set([offered[i].id])));
    for (let i = 0; i < next.length; i++) {
      const dest = (i + offset) % next.length;
      const player = { ...offered[i], number: freeNumber(next[dest], false) };
      next[dest] = toFarm(next[dest], player);
      moves.push({ kind: 'active-draft', team: next[dest].id, from: teams[i].id, name: player.name, note: role(player) });
    }
  }

  // 8. 出番の少ない支配下選手が、金銭トレードで別の球団へ移ることもある。
  const activeDraftees = new Set(moves.filter((m) => m.kind === 'active-draft').map((m) => m.name));
  if (random() < 0.7) {
    const source = Math.floor(random() * next.length);
    const destination = (source + 1 + Math.floor(random() * (next.length - 1))) % next.length;
    const candidates = [...(next[source].farm?.batters ?? []), ...(next[source].farm?.pitchers ?? [])]
      .filter((x) => !isForeign(x) && before.has(x.id) && !x.injured && !joinedThisOffseason.has(x.name) && !activeDraftees.has(x.name))
      .sort((a, b) => rating(b) - rating(a));
    const player = candidates[Math.floor(random() * Math.min(3, candidates.length))];
    if (player) {
      const from = next[source].id;
      next[source] = without(next[source], new Set([player.id]));
      next[destination] = toFarm(next[destination], { ...player, number: freeNumber(next[destination], false) });
      moves.push({ kind: 'trade', team: next[destination].id, from, name: player.name, note: role(player) });
    }
  }

  // 9. 1軍の選び直し
  next = next.map((t) => rebuildRoster(t, teams.find((o) => o.id === t.id)!, before));

  // 10. 支配下の上限：70人を超えたら、力の落ちる2軍の選手を育成契約に切り替える。
  next = next.map((t) => {
    let u = t;
    while (registeredCount(u) > REGISTERED_LIMIT) {
      const x = [...(u.farm?.batters ?? []), ...(u.farm?.pitchers ?? [])].filter((y) => !isForeign(y) && before.has(y.id)).sort((a, b) => rating(a) - rating(b))[0];
      if (!x) break;
      u = toFarm(without(u, new Set([x.id])), { ...x, number: freeNumber(u, true) }, true);
    }
    return u;
  });
  return { teams: next, moves, service: years };
}
