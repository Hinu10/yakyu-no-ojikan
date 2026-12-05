// 2026年以前のシーズンに、記録にない形式の分を足す。history.json の順位・成績・タイトル・シリーズには触らず、画面に出すときに作る。
// 乱数は年で決めるので、何度開いても同じ結果になる。
// セーブ・ホールドと交流戦は当時の試合の記録がないので、残っている成績に合うように割り振った推定。
import { playAllStar, type AllStarResult } from './allStar.ts';
import { seasonAwards, type AwardWinner, type SeasonAwards } from './awards.ts';
import { emptyMiniLeague, farmDay, playPreseason, type MiniLeague } from './farm.ts';
import type { PitchingLine } from './gameState.ts';
import type { Season } from './history.ts';
import { emptyPennant, emptyRecord, leagues, titleRaces, winPct, type InterleagueRecord, type Pennant, type TitleRace } from './pennant.ts';
import { Rng } from './rng.ts';
import { allBatters, allPitchers, roleOf, type TeamData } from './teams.ts';

/** このシーズンまでは、ゲームの記録に形式の分が残っていない。 */
export const LAST_RECORDED_YEAR = 2026;
/** チームの勝ち数のうちセーブがつく割合（シーズンを通して試した値）と、抑えが取る割合。 */
const SAVE_SHARE = 0.44;
const CLOSER_SHARE = 0.75;
/** 1チーム1試合あたりのホールドの数。 */
const HOLDS_PER_GAME = 0.49;
/** 交流戦の力関係：ガイア・リーグが大きく勝ち越し、寛ブが飛び抜けて1位、万山が2位。teams は18試合の負け数、otherMax はほかのガイアの球団の勝ち数の上限。 */
const INTERLEAGUE_EDGE = { league: 0.27, teams: { kanbu: 2, manyama: 4 } as Record<string, number>, otherMax: 12 };

const SEASON_SEED = (year: number, salt: number) => year * 100 + salt;
const seeded = (year: number, salt: number) => {
  const r = new Rng(SEASON_SEED(year, salt));
  return () => r.next();
};

/** 記録の残っている成績から、計算に使うペナントを作る。 */
export function pastPennant(s: Season): Pennant {
  const rows = s.leagues.flatMap((l) => l.rows);
  const teams = Object.fromEntries(rows.map((r) => [r.team, { ...emptyRecord(), w: r.w, l: r.l, t: r.t, rs: r.rs, ra: r.ra, innings: (r.w + r.l + r.t) * 9 }]));
  return { ...emptyPennant(), teams, batting: s.stats?.batting ?? {}, pitching: s.stats?.pitching ?? {} };
}

/** 整数の合計を、重みの比で割り振る。 */
function share(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const out = weights.map((w) => Math.floor((total * w) / sum));
  const order = weights.map((w, i) => [(total * w) / sum - out[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (let i = 0, left = total - out.reduce((a, b) => a + b, 0); left > 0; i++, left--) out[order[i % order.length][1]] += 1;
  return out;
}

/** 投手の成績にセーブ・ホールドの推定を足す。勝敗などの数字は変えない。登板数を超えては割り振らない。 */
export function withEstimatedSaves(s: Season, teams: TeamData[]): Record<string, PitchingLine> {
  const stats = s.stats?.pitching ?? {};
  const out = { ...stats };
  for (const t of teams) {
    const row = s.leagues.flatMap((l) => l.rows).find((r) => r.team === t.id);
    if (!row) continue;
    const arms = allPitchers(t).filter((p) => stats[p.id] && roleOf(p) !== 'starter');
    const closers = arms.filter((p) => roleOf(p) === 'closer');
    const relievers = arms.filter((p) => roleOf(p) === 'reliever');
    const games = (id: string) => stats[id].g ?? 0;
    const saves = Math.round(row.w * SAVE_SHARE);
    const toClosers = closers.length ? Math.round(saves * CLOSER_SHARE) : 0;
    const sv = new Map<string, number>();
    share(toClosers, closers.map((p) => games(p.id))).forEach((n, i) => sv.set(closers[i].id, n));
    share(saves - toClosers, relievers.map((p) => games(p.id))).forEach((n, i) => sv.set(relievers[i].id, n));
    const hold = new Map<string, number>();
    share(Math.round((row.w + row.l + row.t) * HOLDS_PER_GAME), relievers.map((p) => games(p.id))).forEach((n, i) => hold.set(relievers[i].id, n));
    for (const p of arms) {
      const g = games(p.id);
      const save = Math.min(g, sv.get(p.id) ?? 0);
      out[p.id] = { ...stats[p.id], sv: save, hld: Math.min(g - save, hold.get(p.id) ?? 0) };
    }
  }
  return out;
}

/** 記録に無いタイトルの表（打撃・投手）。s.titles に足すと二冠・三冠の記事が変わるので、別に作る。 */
export function extraTitleRaces(s: Season, teams: TeamData[], league: TeamData[], top = 3): TitleRace[] {
  const p = { ...pastPennant(s), pitching: withEstimatedSaves(s, teams) };
  const r = titleRaces(p, league, top);
  return [...r.batting, ...r.pitching].filter((x) => ['sb', 'obp', 'wpct', 'sv', 'hp'].includes(x.key));
}

/** 2026年のニュースに出ている表彰（名前は空白なし）。作った表彰をこのとおりに置き換える。 */
const ANNOUNCED: Record<number, { league: string; mvp: string; nine: Record<string, string[]> }[]> = {
  2026: [
    { league: 'ガイア・リーグ', mvp: '風嵐柊弥', nine: { 投手: ['風嵐柊弥'], 捕手: ['鴻上英寿'], 一塁手: ['迫田史弥'], 二塁手: ['中座玲'], 三塁手: ['大森煌大'], 遊撃手: ['畑見一樹'], 外野手: ['物垣龍司', '川鷺尤輔', '郷田紬'] } },
    { league: 'コスモ・リーグ', mvp: '本郷弘人', nine: { 投手: ['本郷弘人'], 捕手: ['備前託斗'], 一塁手: ['有馬創'], 二塁手: ['宇佐美鉄平'], 三塁手: ['井宮将吾'], 遊撃手: ['霧島暁'], 外野手: ['大門獅童', '鷲尾悠成', '鈴木洋太'] } }
  ]
};

function announcedWinners(s: Season, teams: TeamData[], list: AwardWinner[], a: (typeof ANNOUNCED)[number][number]): AwardWinner[] {
  const find = (name: string, award: string): AwardWinner[] => {
    for (const t of teams) {
      const p = [...allBatters(t), ...allPitchers(t)].find((x) => x.name.replace(/\s/g, '') === name);
      if (p) {
        const b = s.stats?.batting[p.id];
        const l = s.stats?.pitching[p.id];
        const note = 'position' in p && b ? `打率${b.ab ? (b.h / b.ab).toFixed(3).replace(/^0/, '') : '-'}・${b.hr}本・${b.rbi}打点` : l ? `${l.w}勝${l.l}敗・${l.so}奪三振` : '';
        return [{ award, name: p.name, team: t.id, note }];
      }
    }
    return [];
  };
  const rest = list.filter((w) => w.award !== 'MVP' && !(w.award.startsWith('ベストナイン') && w.award !== 'ベストナイン 指名打者'));
  const nine = Object.entries(a.nine).flatMap(([pos, names]) => names.flatMap((n) => find(n, `ベストナイン ${pos}`)));
  return [...find(a.mvp, 'MVP'), ...rest.filter((w) => w.award === '新人王'), ...nine, ...rest.filter((w) => w.award !== '新人王')];
}

/** 過去の年の表彰。前の年の名簿にいなかった日本人選手を新人とみなす（名簿の無い年は新人王なし）。 */
export function pastAwards(s: Season, teams: TeamData[], previous: TeamData[] | null): SeasonAwards {
  const ids = (list: TeamData[]) => list.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.id));
  const before = new Set(previous ? ids(previous) : ids(teams));
  const rookies = new Set(ids(teams).filter((id) => !before.has(id)));
  const a = seasonAwards(pastPennant(s), teams, rookies);
  const announced = ANNOUNCED[s.year];
  if (!announced) return a;
  return { ...a, leagues: a.leagues.map((l) => {
    const fixed = announced.find((x) => x.league === l.name);
    return fixed ? { ...l, winners: announcedWinners(s, teams, l.winners, fixed) } : l;
  }) };
}

/** 交流戦の推定：各組3試合を、その年の勝率と得点・失点に合わせて作る。 */
export function pastInterleague(s: Season, teams: TeamData[]): Pick<Pennant, 'interleague' | 'headToHead'> {
  const random = seeded(s.year, 1);
  const p = pastPennant(s);
  const inter: Record<string, InterleagueRecord> = {};
  const head: Record<string, number> = {};
  const line = (id: string) => (inter[id] ??= { ...emptyRecord(), outsFor: 0, outsAgainst: 0 });
  const [a, b] = leagues(teams);
  const gamesOf = new Map<string, number>();
  const perGame = (id: string, k: 'rs' | 'ra') => {
    const r = p.teams[id];
    return r ? r[k] / Math.max(1, r.w + r.l + r.t) : 3.5;
  };
  for (const x of a.teams) for (const y of b.teams) for (let g = 0; g < 3; g++) {
    const gaiaSide = y.league === 'ガイア・リーグ' ? y : x;
    const n = gamesOf.get(gaiaSide.id) ?? 0;
    gamesOf.set(gaiaSide.id, n + 1);
    const fixed = INTERLEAGUE_EDGE.teams[gaiaSide.id];
    let rx = Math.round(((perGame(x.id, 'rs') + perGame(y.id, 'ra')) / 2) * (0.4 + random() * 1.2));
    let ry = Math.round(((perGame(y.id, 'rs') + perGame(x.id, 'ra')) / 2) * (0.4 + random() * 1.2));
    {
      // 寛ブと万山は負け数を決めてある（18試合に均等に散らす）。ほかは勝率を見て、勝ち数の上限で止める。
      const form = (winPct(p.teams[gaiaSide.id] ?? emptyRecord()) - 0.5) * 0.3;
      let gaiaWins = fixed !== undefined ? (n * fixed) % 18 >= fixed : random() < 0.5 + INTERLEAGUE_EDGE.league + form;
      if (fixed === undefined && gaiaWins && (inter[gaiaSide.id]?.w ?? 0) >= INTERLEAGUE_EDGE.otherMax) gaiaWins = false;
      const xWins = gaiaWins === (gaiaSide === x);
      if (xWins !== rx > ry) [rx, ry] = [ry, rx];
      if (rx === ry) xWins ? (rx += 1) : (ry += 1);
      const k = xWins ? `${x.id}|${y.id}` : `${y.id}|${x.id}`;
      head[k] = (head[k] ?? 0) + 1;
    }
    for (const [id, mine, theirs] of [[x.id, rx, ry], [y.id, ry, rx]] as const) {
      const r = line(id);
      if (mine > theirs) r.w += 1;
      else if (mine < theirs) r.l += 1;
      else r.t += 1;
      r.rs += mine;
      r.ra += theirs;
      r.outsFor += 27;
      r.outsAgainst += 27;
    }
  }
  return { interleague: inter, headToHead: head };
}

export interface PastExtras {
  /** 交流戦の順位の計算に使うペナント。 */
  interleague: Pennant;
  allStar: AllStarResult;
  farm: MiniLeague;
  preseason: MiniLeague;
}

const memo = new Map<number, PastExtras>();

/** 過去の年の交流戦・オールスター・2軍・オープン戦。少し重いので、初めて開いたときに作って覚えておく。 */
export function pastExtras(s: Season, teams: TeamData[]): PastExtras {
  const known = memo.get(s.year);
  if (known) return known;
  const p = pastPennant(s);
  const farmRandom = seeded(s.year, 2);
  let farm = emptyMiniLeague();
  const games = Math.max(...s.leagues.flatMap((l) => l.rows.map((r) => r.w + r.l + r.t)));
  for (let day = 0; day < games; day++) farm = farmDay(farm, teams, {}, day, farmRandom);
  const extras: PastExtras = {
    interleague: { ...p, ...pastInterleague(s, teams), day: games },
    allStar: playAllStar(p, teams, SEASON_SEED(s.year, 3)),
    farm,
    preseason: playPreseason(teams, seeded(s.year, 4))
  };
  memo.set(s.year, extras);
  return extras;
}
