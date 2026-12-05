// SPモード：ニーマの国の球団と、日本のプロ野球（NPB）1軍の球団が戦う特別試合。
// NPB の選手は src/data/npb-2026.json に NPB の中での 0〜100 で書いてあり、ここでニーマの国の尺度に換算する。
// 実在の球団名・選手名が入るので、このファイルは公開しない（.gitignore）。ファイルがなければ NPB の球団は0件で、SPモードは出ない。
// ニーマの国のほうが野球のレベルがかなり高い：NPB の看板選手でも、ニーマの平均的なレギュラーくらいになる。

import { parseTeams, type Batter, type Pitcher, type PitcherRole, type TeamColors, type TeamData } from './teams.ts';
import type { Hand, LineupPosition, PitchType } from './types.ts';

/** SPモードの対象の年度（ニーマの国の球団もこの年の顔ぶれ）。 */
export const SP_YEAR = 2026;

/**
 * NPB の能力 v（0〜100）をニーマの国の尺度に直す係数。
 * 技術（ミート・パワー・制球・変化球）は base + v × skill、体の能力（走力・肩・守備）は bodyBase + v × body。
 * 球速は実際の数字のまま（ニーマの国の投手は平均 150km/h を超える）。
 */
export const NPB_LEVEL = { base: 26, skill: 0.56, bodyBase: 22, body: 0.6, staminaBase: 22, stamina: 0.7 };

type RawBatter = [string, number, LineupPosition, Hand, number, number, number, number, number];
type RawPitcher = [string, number, Hand, number, number, number, number, PitchType[], PitcherRole];
interface RawTeam {
  id: string;
  nameJa: string;
  shortName: string;
  abbr: string;
  league: string;
  colors: TeamColors;
  manager: [string, number];
  batters: RawBatter[];
  pitchers: RawPitcher[];
  lineup: number[];
}

const skill = (v: number) => Math.round(NPB_LEVEL.base + v * NPB_LEVEL.skill);
const body = (v: number) => Math.round(NPB_LEVEL.bodyBase + v * NPB_LEVEL.body);

/** NPB の球団の id は「npb-」で始まる（ペナント・成績の球団と混ざらないように）。 */
export const NPB_PREFIX = 'npb-';
export const isNpbTeam = (id: string): boolean => id.startsWith(NPB_PREFIX);

function build(t: RawTeam): TeamData {
  const id = NPB_PREFIX + t.id;
  const batters: Batter[] = t.batters.map(([name, number, position, bats, meet, power, speed, arm, fielding], i) => ({
    id: `${id}-b${i + 1}`,
    name,
    number,
    position,
    bats,
    meet: skill(meet),
    power: skill(power),
    speed: body(speed),
    arm: body(arm),
    fielding: body(fielding)
  }));
  const pitchers: Pitcher[] = t.pitchers.map(([name, number, throws, velocity, control, stamina, breaking, pitches, role], i) => ({
    id: `${id}-p${i + 1}`,
    name,
    number,
    throws,
    velocity,
    control: skill(control),
    stamina: Math.round(NPB_LEVEL.staminaBase + stamina * NPB_LEVEL.stamina),
    breaking: skill(breaking),
    pitches,
    role,
    arm: body(60),
    fielding: body(60),
    speed: body(45)
  }));
  return {
    id,
    name: t.nameJa,
    nameJa: t.nameJa,
    shortName: t.shortName,
    abbr: t.abbr,
    league: t.league,
    colors: t.colors,
    staff: [{ role: '監督', name: t.manager[0], number: t.manager[1] }],
    batters,
    pitchers,
    lineup: t.lineup.map((i) => batters[i].id),
    startingPitcher: pitchers[0].id
  };
}

const NPB_FILE = 'npb-2026.json';

/** NPB のデータを読む。なければ null。ブラウザ（Vite）では import.meta.glob、node --test では動的 import。 */
async function loadRaw(): Promise<{ teams: RawTeam[] } | null> {
  if (import.meta.env) {
    const files = import.meta.glob<{ teams: RawTeam[] }>('../data/npb-2026.json', { eager: true, import: 'default' });
    return Object.values(files)[0] ?? null;
  }
  try {
    const spec = '../data/' + NPB_FILE;
    return (await import(/* @vite-ignore */ spec, { with: { type: 'json' } })).default as { teams: RawTeam[] };
  } catch {
    return null;
  }
}

const raw = await loadRaw();

/** NPB の12球団（セ・リーグ6、パ・リーグ6）。データのファイルがなければ空。 */
export const npbTeams: TeamData[] = raw ? parseTeams({ teams: raw.teams.map(build) }) : [];

/** SPモードを遊べるか（NPB のデータが手元にあるか）。 */
export const hasNpb = npbTeams.length > 0;
