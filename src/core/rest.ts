// 投手の連投と登板間隔。ペナントの各節に誰が何アウト投げたかを覚えておき、試合前に疲れの残る投手をベンチから外す（その試合だけ「上がり」）。
// NPB の継投を参考に：中継ぎ・抑えは3連投したら次の日は休み、前の日に2イニング以上投げても休み。先発は中4日たたないと投げない。
import type { PitchingLine } from './gameState.ts';
import { roleOf, type TeamData } from './teams.ts';

/** 選手 id ごとの、投げた節（day）とアウト数（新しいものが後ろ）。 */
export type PitchingUsage = Record<string, { day: number; outs: number }[]>;

/** 中継ぎ・抑えが休む連投の数。 */
export const MAX_STRAIGHT_DAYS = 3;
/** 前の日にこれだけアウトを取った中継ぎ・抑えは休む（2イニング）。 */
export const LONG_RELIEF_OUTS = 6;
/** 先発が次に投げられるまでに空ける節（中4日）。 */
export const STARTER_REST_DAYS = 4;
/** 覚えておく節の数。 */
const KEEP_DAYS = Math.max(MAX_STRAIGHT_DAYS, STARTER_REST_DAYS) + 1;

/** day の節に投げた投手を足し、古い記録を捨てる。 */
export function recordUsage(usage: PitchingUsage, day: number, pitching: Record<string, PitchingLine>): PitchingUsage {
  const next: PitchingUsage = {};
  for (const [id, list] of Object.entries(usage)) {
    const kept = list.filter((x) => x.day > day - KEEP_DAYS);
    if (kept.length) next[id] = kept;
  }
  for (const [id, line] of Object.entries(pitching)) next[id] = [...(next[id] ?? []), { day, outs: line.outs }];
  return next;
}

/** day の節に、その投手が疲れで投げられないか。 */
export function needsRest(usage: PitchingUsage, id: string, starter: boolean, day: number): boolean {
  const list = usage[id] ?? [];
  const on = (d: number) => list.find((x) => x.day === d);
  if (starter) return list.some((x) => x.day >= day - STARTER_REST_DAYS && x.day < day);
  const straight = Array.from({ length: MAX_STRAIGHT_DAYS }, (_, i) => on(day - 1 - i)).every(Boolean);
  return straight || (on(day - 1)?.outs ?? 0) >= LONG_RELIEF_OUTS;
}

/** 先発投手からランダムに1人選ぶ（u は 0 以上 1 未満の乱数）。休みの要る投手は、全員そうでない限り選ばない。 */
export function randomStarter(t: TeamData, usage: PitchingUsage | undefined, day: number, u: number): string {
  const starters = t.pitchers.filter((p) => roleOf(p) === 'starter');
  const ready = usage ? starters.filter((p) => !needsRest(usage, p.id, true, day)) : starters;
  const pool = ready.length ? ready : starters;
  return pool.length ? pool[Math.floor(u * pool.length)].id : t.startingPitcher;
}

/**
 * 疲れの残る投手をその試合のベンチから外した球団（2軍の扱いにする。登録は変えない）。
 * 今日の先発（startingPitcher）がまだ休みの要る投手なら、いちばん間の空いたほかの先発に代える（keepStarter なら代えない：人が選んだ先発）。
 * 今日の先発は外さない。救援が1人もいなくなるときは、いちばん間の空いた投手を残す。
 */
export function restedTeam(t: TeamData, usage: PitchingUsage | undefined, day: number, o: { keepStarter?: boolean } = {}): TeamData {
  if (!usage) return t;
  const last = (id: string) => Math.max(-Infinity, ...(usage[id] ?? []).map((x) => x.day));
  if (!o.keepStarter && needsRest(usage, t.startingPitcher, true, day)) {
    const ready = t.pitchers.filter((p) => roleOf(p) === 'starter' && !needsRest(usage, p.id, true, day)).sort((a, b) => last(a.id) - last(b.id));
    if (ready.length) t = { ...t, startingPitcher: ready[0].id };
  }
  const tired = t.pitchers.filter((p) => p.id !== t.startingPitcher && needsRest(usage, p.id, roleOf(p) === 'starter', day));
  if (!tired.length) return t;
  let resting = tired;
  if (t.pitchers.length - resting.length < 2) {
    const freshest = [...tired].sort((a, b) => last(a.id) - last(b.id))[0];
    resting = tired.filter((p) => p !== freshest);
  }
  return {
    ...t,
    pitchers: t.pitchers.filter((p) => !resting.includes(p)),
    farm: { batters: t.farm?.batters ?? [], pitchers: [...resting, ...(t.farm?.pitchers ?? [])] }
  };
}
