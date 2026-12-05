// 選べる年度。いまのシーズン（SEASON_YEAR）はペナントの試合、過去の年度は記録に残らない練習試合で、その年の顔ぶれ・スタメンで戦う。
// 2026年は終了時の名簿を保存し、2025年はその名簿に当時の選手を戻して作る（PAST_ROSTERS）。2024年は2025年の名簿から同じように1年さかのぼり、2020年は2024年の名簿から4年さかのぼる。
// 毎年の入れ替え（新人・新外国人が入り、引退・退団した選手が抜ける）は swaps で表す：今いる選手（out）の枠に、
// その年だけいた選手が入る。その年の成績も、その枠の選手のものを引き継ぐ（renameSwapped）。
// ドラフトで入った新人は absent、FA・トレードで移ってきた選手は前の球団の transferred、1年分の成長・衰えは changes で表す。
import { SEASON_YEAR } from './pennant.ts';
import archived2026 from '../data/teams-2026.json' with { type: 'json' };
import { parseTeams, roleOf, type Batter, type Pitcher, type Squad, type TeamData } from './teams.ts';

/** オフシーズンで次の年へ進めた年の名簿（その年の終わりの名簿。練習試合に使う）。 */
const archived = new Map<number, TeamData[]>();
export function addArchivedRosters(year: number, teams: TeamData[]) {
  archived.set(year, teams);
}

/** 選べる年度（新しい順）：いまのシーズン、オフシーズンで進めた年、2026・2025・2024・2020年。 */
export function seasonYears(): number[] {
  return [...new Set([SEASON_YEAR, ...[...archived.keys()].sort((a, b) => b - a), 2026, 2025, 2024, 2020])].filter((y) => y <= SEASON_YEAR);
}
/** 2026年終了時の選手名簿。翌年の1軍入れ替えに影響されない。 */
const teams2026 = parseTeams(archived2026);

/**
 * 入れ替え：今いる選手 out（その年はまだいない）の枠に、その年だけいた選手が入る。
 * 能力・守備位置・役割は out を元に changes で変え、背番号は out と同じ（空いた番号を翌年 out が付けた）。
 */
export interface Swap {
  out: string;
  name: string;
  number?: number;
  changes?: Partial<Batter & Pitcher>;
}

/** 入れ替えで入った選手の id。 */
export const swappedId = (year: number, out: string) => `${out}-${year}`;

/** その年にいて、今はいない選手と、その年のスタメン、故障で長く離れていた選手。 */
export interface PastRoster {
  team: string;
  swaps?: Swap[];
  batters?: Batter[];
  pitchers?: Pitcher[];
  /** その年はまだいなかった選手（id）。球団から外す。 */
  absent?: string[];
  /** 故障で長く離れていた選手（id と、故障の残りの日数）。1軍から外して2軍で故障中にする。 */
  injured?: { id: string; days: number }[];
  /** その年の監督（翌年の名簿の監督と違うとき）。背番号はそのまま。 */
  managerName?: string;
  /** その年の打順（野手の id を9人）。省略すれば今と同じ。 */
  lineup?: string[];
  /** その年の指名打者（打順にいる野手の id）。省略すれば翌年と同じ選手、その選手が打順にいなければ打順から決める（designatedHitter）。 */
  dh?: string;
  startingPitcher?: string;
  /** 今もいる選手の、その年の能力・守備位置（1年分の成長・衰えや、コンバート前の守備位置）。 */
  changes?: Record<string, Partial<Batter & Pitcher>>;
  /**
   * その年はこの球団の1軍にいて、今はほかの球団（from）にいる選手（FA・トレードで移った）。
   * 今の球団では absent に入れる。背番号はこの球団でのもの。
   */
  transferred?: { id: string; from: string; number: number; changes?: Partial<Batter & Pitcher>; how?: 'fa' | 'trade' | 'active-draft' | 'release-signing'; announced?: boolean }[];
  /** 手書きの記事で発表ずみの退団・新外国人の入団（id）。名簿の違いからは記事を作らない。 */
  announced?: string[];
  /** その年のあとに抜けた選手（その年の id）の抜け方。書かなければ、外国人は退団、日本人は成績で引退か戦力外（core/news.ts）。 */
  departed?: Record<string, 'retire' | 'release' | 'overseas'>;
  /** その年だけ2軍・育成にいた選手（シーズン後に戦力外になった）。 */
  minors?: { farm?: Squad; development?: Squad };
  /** その年は1軍にいて、今は2軍にいる選手（id）。 */
  promoted?: string[];
  /**
   * シーズン後の監督の去就（記事にする）。監督・コーチが代わったかどうかは、翌年の首脳陣との違いで決まる。
   * stays は続投、note は続投・退任のわけ、successor は新しい監督の経歴。
   */
  manager?: { stays?: boolean; note: string; successor?: string };
  /**
   * シーズン後に海外から戻ってくる、この球団にいた選手と、獲得調査に動く球団（id）。
   * record は見出しで名前の前に付ける言葉（「メジャーで323本塁打の」）。
   * ability は戻ってきたときの能力（契約が決まって名簿に入れるときに使う）。
   */
  returning?: { name: string; role: string; record: string; body: string[]; scouted: string[]; offers?: { team: string; years: number; total: number }[]; ability?: Partial<Batter & Pitcher> }[];
}

export const PAST_ROSTERS: Record<number, PastRoster[]> = {
  // 2020年は2024年の名簿からさかのぼる（id は2024年の名簿のもの）。2021〜2024年のドラフトで入った選手は absent、その間に抜けた主力・外国人は swaps。
  2020: [
    {
      team: 'kanbu',
      // 監督は中本 昌平。
      managerName: '中本 昌平',
      // 井崎が4番を打っていた時代。正捕手はベテランの青山で、渕野はまだ控えの若手捕手。大森も伸び盛りで、理坂も今ほどの球威はなく中継ぎで、抑えは攣羽。駆橋（今はファクロム）もいた。灘木はまだ入団前で、川鷺も2023年に入った（右翼は鷲見）。DH はトレンディーナで、エースはサスンの前の外国人のパレント。
      absent: ['kbt-p3', 'kbt-d01', 'kbt-fp5', 'kbt-fp3', 'kbt-f08', 'kbt-f06', 'kbt-f07', 'kbt-fp2'],
      minors: {
        farm: {
          batters: [{ id: 'kanbu-r20-1', name: '川島 誠治', number: 98, position: 'LF', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'kanbu-r20-2', name: '長尾 光', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: {
        'kbt-izaki': { position: 'LF', meet: 84, power: 90, speed: 62, fielding: 66 },
        'kbt-fuchino': { meet: 60, power: 72 },
        'kbt-04': { meet: 74, power: 82 },
        'kbt-01': { meet: 86, power: 60 }, 'kbt-p15': { velocity: 160, control: 88, breaking: 90, role: 'reliever' },
        'kbt-p5': { role: 'closer' }
      },
      lineup: ['kbt-01', 'kbt-02-2020', 'kbt-04', 'kbt-izaki', 'kbt-03-2020', 'kbt-fretty-2020', 'kbt-08-2020', 'kbt-05-2020', 'kbt-14-2020'],
      startingPitcher: 'kbt-p2-2020',
      swaps: [
        // パレントは10種類の変化球で三振を奪う技巧派のエース。
        {
          out: 'kbt-p2',
          name: 'パレント',
          changes: { velocity: 152, control: 92, breaking: 95, pitches: ['fastball', 'twoseam', 'cutter', 'shoot', 'curve', 'knucklecurve', 'slider', 'fork', 'changeup', 'palm'] }
        },
        { out: 'kbt-03', name: '鷲見 豪', changes: { meet: 72, power: 80, speed: 52 } },
        { out: 'kbt-14', name: '鳳 大和', changes: { meet: 66, power: 60 } },
        { out: 'kbt-p7', name: '久我 鉄平', changes: { velocity: 149, control: 72, breaking: 70 } },
        { out: 'kbt-fretty', name: 'トレンディーナ', changes: { meet: 70, power: 88 } },
        { out: 'kbt-08', name: '本田 学', changes: { meet: 81, power: 79, speed: 39 } },
        { out: 'kbt-02', name: '小山 大和', changes: { meet: 74, power: 54, speed: 75 } },
        { out: 'kbt-05', name: '青山 悠真', changes: { meet: 64, power: 74, speed: 40 } },
        { out: 'kbt-07', name: '野村 優斗', changes: { meet: 69, power: 68, speed: 46 } },
        { out: 'kbt-13-2024', name: '加藤 勇気', changes: { meet: 53, power: 59, speed: 45 } },
        { out: 'tkc-12', name: '広田 洋平', changes: { meet: 54, power: 67, speed: 51 } },
        { out: 'kbt-p6', name: '北村 直樹', changes: { velocity: 147, control: 69, breaking: 70 } },
        { out: 'kbt-p10', name: '中島 亮', changes: { velocity: 160, control: 65, breaking: 65 } },
        { out: 'kbt-p12', name: '高木 純', changes: { velocity: 152, control: 80, breaking: 68 } },
        { out: 'kbt-p9-2024', name: '小島 晴人', changes: { velocity: 149, control: 65, breaking: 65 } },
        { out: 'kbt-p14-2025', name: '前田 拓也', changes: { velocity: 147, control: 74, breaking: 68 } },
        { out: 'kbt-p11', name: '遠藤 航', changes: { velocity: 153, control: 63, breaking: 69 } }
      ]
    },
    {
      team: 'manyama',
      // 物垣・九頭竜・武摂はまだ入団前。
      // 久留米津（今は花桜の先発）は、この年は万山のセットアッパー。吾和（今は神山国）はこの年は万山の若手の控えで、2023年の現役ドラフトで神山国へ移った。
      transferred: [
        { id: 'hnz-p15', from: 'hanazakura', number: 29, changes: { role: 'reliever', velocity: 151, control: 70, breaking: 76 } },
        { id: 'kmy-17', from: 'kamiyama', number: 37, changes: { meet: 44, power: 74 }, how: 'active-draft' }
      ],
      absent: ['myg-d01', 'myg-fp6', 'myg-fp5', 'myg-f08', 'myg-f06', 'myg-f07', 'myg-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'manyama-r20-1', name: '猛田 一心', number: 98, position: '1B', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'manyama-r20-2', name: '荒川 豪', number: 99, throws: 'L', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'myg-05': { meet: 74, power: 90 } },
      startingPitcher: 'myg-p1',
      swaps: [
        { out: 'myg-12', name: '豪雷 大地', changes: { meet: 70, power: 80 } },
        { out: 'myg-07', name: '鬼瓦 権蔵', changes: { meet: 50, power: 88 } },
        { out: 'myg-p6', name: '剛腕 鉄平', changes: { velocity: 153, control: 62, breaking: 74 } },
        { out: 'myg-16-2025', name: 'ロサリオ', changes: { meet: 56, power: 90 } },
        { out: 'myg-10', name: '嵐山寺 牙', changes: { meet: 54, power: 56, speed: 85 } },
        { out: 'myg-08-2024', name: '豪炎 轟太', changes: { meet: 57, power: 66, speed: 65 } },
        { out: 'myg-03', name: '荒獅 迅', changes: { meet: 42, power: 75, speed: 48 } },
        { out: 'myg-01', name: '獄門 剛', changes: { meet: 45, power: 60, speed: 43 } },
        { out: 'myg-04', name: '黒鉄 剛志', changes: { meet: 63, power: 67, speed: 39 } },
        { out: 'myg-09', name: '龍牙 龍之介', changes: { meet: 39, power: 57, speed: 76 } },
        { out: 'sml-14', name: '鬼神 雷太', changes: { meet: 48, power: 24, speed: 46 } },
        { out: 'myg-p5', name: '鉄拳 龍之介', changes: { velocity: 149, control: 51, breaking: 74 } },
        { out: 'myg-p2', name: '獅堂 猛', changes: { velocity: 154, control: 40, breaking: 75 } },
        { out: 'myg-p7', name: '金剛 鉄平', changes: { velocity: 149, control: 81, breaking: 58 } },
        { out: 'myg-p9', name: '鋼田 龍之介', changes: { velocity: 156, control: 54, breaking: 75 } },
        { out: 'myg-p11', name: '鬼頭山 迅', changes: { velocity: 157, control: 50, breaking: 75 } },
        { out: 'myg-p12-2025', name: 'ジャクソン', changes: { velocity: 155, control: 42, breaking: 64 } },
        { out: 'myg-p13-2025', name: '岩獅 迅', changes: { velocity: 149, control: 57, breaking: 65 } },
        { out: 'myg-p15', name: '雷牙 牙', changes: { velocity: 155, control: 55, breaking: 60 } }
      ]
    },
    {
      team: 'sackstars',
      // 迫田・臥龍はまだ入団前で、乙部も先発の柱になる前。
      absent: ['sks-d01', 'sks-fp6', 'sks-fp5', 'sks-f08', 'sks-f06', 'sks-f07', 'sks-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'sackstars-r20-1', name: '小野 拓也', number: 98, position: 'SS', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'sackstars-r20-2', name: '杉田 翔', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      startingPitcher: 'sks-p4',
      swaps: [
        { out: 'sks-05', name: '榊 竜也', changes: { meet: 68, power: 84 } },
        { out: 'sks-14', name: '神門 大輔', changes: { meet: 64, power: 66 } },
        { out: 'sks-p6', name: '真鍋 秀一', changes: { velocity: 148, control: 74, breaking: 66 } },
        { out: 'sks-16-2025', name: 'デービス', changes: { meet: 60, power: 84 } },
        { out: 'sks-10', name: '栗田 輝', changes: { meet: 75, power: 75, speed: 67 } },
        { out: 'sks-08', name: '西村 拓海', changes: { meet: 67, power: 60, speed: 77 } },
        { out: 'sks-13', name: '池田 拓海', changes: { meet: 71, power: 66, speed: 75 } },
        { out: 'sks-02', name: '松本 晴人', changes: { meet: 67, power: 71, speed: 41 } },
        { out: 'sks-04', name: '近藤 直樹', changes: { meet: 72, power: 91, speed: 44 } },
        { out: 'sks-11', name: '永田 涼', changes: { meet: 71, power: 79, speed: 56 } },
        { out: 'sks-15-2025', name: '谷 博之', changes: { meet: 77, power: 55, speed: 70 } },
        { out: 'sks-p3', name: '小川 光太郎', changes: { velocity: 151, control: 80, breaking: 64 } },
        { out: 'sks-p1', name: '清水 優斗', changes: { velocity: 154, control: 65, breaking: 66 } },
        { out: 'ont-p5', name: '桜井 学', changes: { velocity: 152, control: 83, breaking: 79 } },
        { out: 'sks-p7', name: '菊池 祐樹', changes: { velocity: 158, control: 91, breaking: 80 } },
        { out: 'sks-p14', name: '星 正人', changes: { velocity: 156, control: 79, breaking: 77 } },
        { out: 'sks-p8', name: '荒井 一樹', changes: { velocity: 162, control: 77, breaking: 74 } },
        { out: 'sks-p13-2024', name: '木下 圭', changes: { velocity: 152, control: 82, breaking: 72 } },
        { out: 'sks-p15', name: '赤松 大和', changes: { velocity: 154, control: 78, breaking: 76 } },
        { out: 'sks-p10-2025', name: '天野 修', changes: { velocity: 156, control: 76, breaking: 60 } }
      ]
    },
    {
      team: 'onetar',
      // 南条・秋津・瀬名はまだ入団前。嵯峨も2021年のドラフトで入った。
      absent: ['ont-d01', 'ont-fp6', 'ont-fp5', 'ont-f08', 'mrk-09', 'ont-f06', 'ont-f07', 'ont-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'onetar-r20-1', name: '坂上 大輔', number: 98, position: 'C', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'onetar-r20-2', name: '清水 亮', number: 99, throws: 'L', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      startingPitcher: 'ont-p1-2020',
      swaps: [
        { out: 'ont-10', name: '藤枝 誠', changes: { meet: 68, power: 58 } },
        { out: 'ont-07', name: '御子柴 透', changes: { meet: 64, power: 72 } },
        { out: 'ont-p1', name: '芹川 修', changes: { velocity: 149, control: 76, breaking: 72 } },
        { out: 'ont-16', name: 'フォード', changes: { meet: 62, power: 82 } },
        { out: 'ont-12', name: '林 康平', changes: { meet: 72, power: 63, speed: 75 } },
        { out: 'ont-08', name: '岡 真吾', changes: { meet: 67, power: 54, speed: 72 } },
        { out: 'ont-15', name: '島田 拓也', changes: { meet: 76, power: 71, speed: 59 } },
        { out: 'ont-11-2024', name: '近藤 健', changes: { meet: 64, power: 53, speed: 61 } },
        { out: 'ont-02', name: '横田 竜也', changes: { meet: 72, power: 60, speed: 51 } },
        { out: 'ont-06', name: '小林 晴人', changes: { meet: 66, power: 62, speed: 79 } },
        { out: 'ont-14-2025', name: '久保 優斗', changes: { meet: 68, power: 67, speed: 70 } },
        { out: 'ont-p3', name: '大島 剛', changes: { velocity: 142, control: 74, breaking: 75 } },
        { out: 'ont-p15', name: '今井 達也', changes: { velocity: 157, control: 79, breaking: 75 } },
        { out: 'ont-p9', name: '大石 直樹', changes: { velocity: 155, control: 80, breaking: 68 } },
        { out: 'ont-p10', name: '服部 正人', changes: { velocity: 153, control: 73, breaking: 78 } },
        { out: 'ont-p13-2025', name: '片岡 大地', changes: { velocity: 146, control: 76, breaking: 77 } },
        { out: 'ont-p14-2025', name: 'キング', changes: { velocity: 154, control: 80, breaking: 69 } },
        { out: 'ont-p7', name: '渡辺 隼人', changes: { velocity: 148, control: 77, breaking: 72 } },
        { out: 'kmy-p10', name: '石川 剛', changes: { velocity: 155, control: 46, breaking: 61 } }
      ]
    },
    {
      team: 'kanenodunk',
      // 剣持・菅生はまだ入団前で、二塁は豊城（釘宮はサックスターズ）。
      absent: ['knd-d01', 'knd-fp6', 'knd-fp5', 'knd-f08', 'sks-09', 'knd-f06', 'knd-f07', 'knd-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'kanenodunk-r20-1', name: '関本 光', number: 98, position: 'CF', bats: 'L', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'kanenodunk-r20-2', name: '篠田 誠', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      lineup: ['knd-09-2020', 'knd-12', 'knd-04-2024-2020', 'knd-11-2020', 'knd-03', 'knd-15-2020', 'knd-16-2025-2020', 'knd-06', 'knd-07-2020'],
      startingPitcher: 'knd-p4-2020',
      swaps: [
        { out: 'knd-09', name: '香坂 啓介', changes: { meet: 68, power: 56 } },
        { out: 'knd-11', name: '富樫 剛', changes: { meet: 64, power: 72 } },
        { out: 'knd-p4', name: '桐谷 浩', changes: { velocity: 147, control: 72, breaking: 66 } },
        { out: 'knd-16-2025', name: 'アルバレス', changes: { meet: 60, power: 80 } },
        { out: 'knd-04-2024', name: 'バーガス', changes: { meet: 59, power: 75, speed: 58 } },
        { out: 'knd-15', name: '寺田 祐樹', changes: { meet: 63, power: 67, speed: 73 } },
        { out: 'knd-07', name: '石田 大輔', changes: { meet: 50, power: 75, speed: 42 } },
        { out: 'knd-01', name: '清水 昌弘', changes: { meet: 62, power: 77, speed: 35 } },
        { out: 'knd-05', name: '島田 昌弘', changes: { meet: 70, power: 72, speed: 42 } },
        { out: 'knd-08', name: '金田 雄太', changes: { meet: 78, power: 55, speed: 73 } },
        { out: 'knd-13-2025', name: '飯田 正人', changes: { meet: 66, power: 56, speed: 88 } },
        { out: 'knd-p2', name: '永田 拓也', changes: { velocity: 146, control: 66, breaking: 61 } },
        { out: 'knd-p1', name: '白井 雄太', changes: { velocity: 149, control: 61, breaking: 54 } },
        { out: 'knd-p13', name: '近藤 勇気', changes: { velocity: 153, control: 74, breaking: 72 } },
        { out: 'knd-p15', name: '吉田 翼', changes: { velocity: 152, control: 69, breaking: 66 } },
        { out: 'knd-p12-2025', name: 'テイラー', changes: { velocity: 156, control: 70, breaking: 68 } },
        { out: 'knd-p8', name: '坂本 圭', changes: { velocity: 143, control: 65, breaking: 72 } },
        { out: 'knd-p10', name: '田中 恭介', changes: { velocity: 148, control: 64, breaking: 65 } },
        { out: 'knd-p14-2025', name: '野村 駿', changes: { velocity: 141, control: 68, breaking: 52 } }
      ]
    },
    {
      team: 'merry',
      // 稲垣・長部はまだ入団前。DH はジョーンズ。
      absent: ['mrk-d01', 'mrk-fp6', 'mrk-fp5', 'mrk-f08', 'mrk-f06', 'mrk-f07', 'mrk-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'merry-r20-1', name: '浅井 隆', number: 98, position: '3B', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'merry-r20-2', name: '相馬 圭', number: 99, throws: 'L', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      startingPitcher: 'mrk-p3',
      swaps: [
        { out: 'mrk-01', name: '大内 康弘', changes: { meet: 60, power: 70 } },
        { out: 'mrk-04', name: '本城 隆', changes: { meet: 66, power: 76 } },
        { out: 'mrk-p1', name: '奥寺 浩', changes: { velocity: 146, control: 70, breaking: 66 } },
        { out: 'mrk-05', name: 'ジョーンズ', changes: { meet: 62, power: 82 } },
        { out: 'mrk-13', name: '原 拓海', changes: { meet: 65, power: 57, speed: 82 } },
        { out: 'mrk-08', name: '山本 直樹', changes: { meet: 60, power: 53, speed: 57 } },
        { out: 'ont-09', name: '小川 亮', changes: { meet: 68, power: 72, speed: 82 } },
        { out: 'mrk-15', name: '塚本 颯太', changes: { meet: 48, power: 77, speed: 71 } },
        { out: 'mrk-02', name: '富田 翔', changes: { meet: 75, power: 42, speed: 32 } },
        { out: 'mrk-07', name: '稲田 誠', changes: { meet: 69, power: 67, speed: 64 } },
        { out: 'mrk-14', name: '栗田 裕介', changes: { meet: 59, power: 69, speed: 59 } },
        { out: 'myg-14', name: '前田 祐樹', changes: { meet: 62, power: 63, speed: 49 } },
        { out: 'mrk-p4', name: '佐藤 拓也', changes: { velocity: 150, control: 63, breaking: 72 } },
        { out: 'mrk-p5', name: '秋元 颯太', changes: { velocity: 137, control: 67, breaking: 68 } },
        { out: 'mrk-p9', name: '小林 慎也', changes: { velocity: 154, control: 69, breaking: 69 } },
        { out: 'mrk-p15', name: '藤本 輝', changes: { velocity: 152, control: 67, breaking: 74 } },
        { out: 'mrk-p7', name: '小島 秀樹', changes: { velocity: 145, control: 70, breaking: 66 } },
        { out: 'mrk-p10', name: '増田 修', changes: { velocity: 151, control: 63, breaking: 69 } },
        { out: 'mrk-p13', name: '水野 圭', changes: { velocity: 148, control: 61, breaking: 62 } },
        { out: 'mrk-p14-2025', name: 'グリーン', changes: { velocity: 154, control: 61, breaking: 64 } }
      ]
    },
    {
      team: 'kamiyama',
      // 監督は長田 鋭治、正捕手は金井。
      managerName: '長田 鋭治',
      // 福田・宗像・秋山はまだ入団前で、吾和はこの年は万山にいた（2023年の現役ドラフトで移籍）。ナローダンは2022年に来日（ファクロム）し、2024年に神山国へ。
      absent: ['kmy-d01', 'kmy-fp6', 'kmy-fp3', 'kmy-f08', 'kmy-17', 'kmy-f06', 'kmy-f07', 'kmy-fp4', 'kmy-p14'],
      minors: {
        farm: {
          batters: [{ id: 'kamiyama-r20-1', name: '松井 拓', number: 98, position: '2B', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'kamiyama-r20-2', name: '片山 透', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'kmy-01': { meet: 66 }, 'kmy-02': { meet: 64, power: 56 }, 'kmy-04': { meet: 54, power: 74 }, 'kmy-p1': { velocity: 146, control: 60, breaking: 58 }, 'kmy-p2': { control: 60, breaking: 62 }, 'kmy-p4': { velocity: 145, control: 58, breaking: 62 } },
      startingPitcher: 'kmy-p1',
      swaps: [
        { out: 'kmy-18', name: '辰巳 一平', changes: { meet: 56, power: 58 } },
        { out: 'kmy-06', name: '石神 剛', changes: { meet: 56, power: 64 } },
        { out: 'kmy-p7', name: '藤代 敏行', changes: { velocity: 143, control: 56, breaking: 52 } },
        { out: 'kmy-05-2024', name: 'ハリス', changes: { meet: 58, power: 86 } },
        { out: 'kmy-03', name: '石田 恭介', changes: { meet: 48, power: 49, speed: 67 } },
        { out: 'kmy-07', name: '小川 剛', changes: { meet: 54, power: 64, speed: 58 } },
        { out: 'kmy-08', name: '金井 拓真', changes: { meet: 60, power: 64, speed: 36 } },
        { out: 'kmy-10', name: '岩田 大地', changes: { meet: 52, power: 46, speed: 39 } },
        { out: 'kmy-12-2025', name: '大石 圭', changes: { meet: 49, power: 71, speed: 64 } },
        { out: 'kmy-14', name: '黒田 智也', changes: { meet: 48, power: 49, speed: 46 } },
        { out: 'mrk-10', name: '加藤 圭吾', changes: { meet: 58, power: 54, speed: 75 } },
        { out: 'kmy-p6', name: '松本 圭吾', changes: { velocity: 138, control: 50, breaking: 46 } },
        { out: 'kmy-p3', name: '広田 光', changes: { velocity: 151, control: 42, breaking: 55 } },
        { out: 'kmy-p8', name: '増田 康平', changes: { velocity: 152, control: 38, breaking: 53 } },
        { out: 'kmy-p11', name: '杉山 達也', changes: { velocity: 140, control: 30, breaking: 67 } },
        { out: 'kmy-p12-2025', name: '岡田 雄太', changes: { velocity: 142, control: 47, breaking: 32 } }
      ]
    },
    {
      team: 'facrom',
      // 2021年ごろのスタメン：1番 来候、2番 北野、3番 モイエロ、4番 浅永（メジャーへ行く前）、5番 加藤（20本塁打前後を打っていたころ）、
      // 6番 鈴木 洋太、7番 広島（卓三が入る日もあった）、8番 捕手の大浦、9番は遊撃の赤松（指名打者があるので投手の打順には入れない）。望・加賀美の台頭はこのあと。
      absent: ['fcx-d01', 'fcx-fp6', 'fcx-fp8', 'fcx-f08', 'fcx-f06', 'fcx-f07', 'fcx-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'facrom-r20-1', name: '藤川 修', number: 98, position: 'C', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'facrom-r20-2', name: '高木 涼', number: 99, throws: 'L', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      // 浅永は2024年にはメジャーにいたので、2024年の名簿にいない。ここで戻す。
      batters: [{ id: 'fcx-04', name: '浅永 誠吾', number: 36, position: '1B', bats: 'L', meet: 80, power: 86, speed: 46, arm: 58, fielding: 58 }],
      changes: {
        'fcx-06': { meet: 58, power: 68 },
        'fcx-01': { meet: 66, power: 36, speed: 95 },
        'fcx-16': { position: '3B', meet: 66, power: 76, speed: 50 },
        'fcx-07': { meet: 63, power: 58, speed: 66 },
        'fcx-08': { meet: 43, power: 54 },
        'fcx-09': { meet: 61, power: 56 },
        'fcx-p5': { velocity: 150, control: 66, stamina: 84 }
      },
      lineup: ['fcx-01', 'fcx-02-2024', 'fcx-05-2024-2020', 'fcx-04', 'fcx-16', 'fcx-07', 'fcx-09', 'fcx-08', 'fcx-03-2020'],
      dh: 'fcx-05-2024-2020',
      startingPitcher: 'fcx-p4',
      swaps: [
        { out: 'fcx-p1', name: '大城 修', changes: { velocity: 147, control: 70, breaking: 68 } },
        { out: 'fcx-05-2024', name: 'モイエロ', changes: { meet: 70, power: 84 } },
        { out: 'kbt-11', name: '増田 光太郎', changes: { meet: 66, power: 67, speed: 74 } },
        { out: 'fcx-03', name: '赤松 健', changes: { meet: 57, power: 50, speed: 69 } },
        { out: 'fcx-11', name: '西川 剛', changes: { meet: 63, power: 29, speed: 83 } },
        { out: 'fcx-13', name: '塚本 豊', changes: { meet: 54, power: 42, speed: 79 } },
        { out: 'ont-03', name: '岡田 涼', changes: { meet: 56, power: 66, speed: 49 } },
        { out: 'fcx-p6', name: '今井 翼', changes: { velocity: 145, control: 59, breaking: 58 } },
        { out: 'fcx-p7', name: '鈴木 直樹', changes: { velocity: 147, control: 53, breaking: 34 } },
        { out: 'fcx-p3', name: '横田 和也', changes: { velocity: 157, control: 48, breaking: 62 } },
        { out: 'fcx-p8', name: '金田 光太郎', changes: { velocity: 146, control: 42, breaking: 43 } },
        { out: 'fcx-p10', name: '柴田 祐樹', changes: { velocity: 148, control: 51, breaking: 34 } },
        { out: 'fcx-p11', name: '坂本 修', changes: { velocity: 148, control: 49, breaking: 58 } },
        { out: 'fcx-p13-2025', name: '近藤 航', changes: { velocity: 144, control: 36, breaking: 50 } },
        { out: 'fcx-p14-2024', name: '小川 駿', changes: { velocity: 144, control: 52, breaking: 37 } }
      ]
    },
    {
      team: 'jogawa',
      // 三鷹・牙城はまだ入団前で、井宮・大門は伸び盛りの若手でスタメン。
      absent: ['osw-d01', 'osw-fp6', 'osw-fp5', 'osw-f08', 'osw-f06', 'osw-f07', 'osw-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'jogawa-r20-1', name: '岡本 誠', number: 98, position: 'RF', bats: 'L', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'jogawa-r20-2', name: '三浦 圭', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'osw-03': { meet: 64, power: 68 }, 'osw-04': { meet: 58, power: 86 } },
      startingPitcher: 'osw-p1-2020',
      swaps: [
        { out: 'osw-01', name: '堂島 誠', changes: { meet: 64, power: 46 } },
        { out: 'osw-p1', name: '黒川 純一', changes: { velocity: 147, control: 72, breaking: 64 } },
        { out: 'osw-05-2024', name: 'ゴメス', changes: { meet: 60, power: 82 } },
        { out: 'osw-akiyoshi', name: '水野 智也', changes: { meet: 68, power: 65, speed: 53 } },
        { out: 'osw-06', name: '池田 昌弘', changes: { meet: 67, power: 52, speed: 81 } },
        { out: 'osw-08', name: '大川 大和', changes: { meet: 51, power: 55, speed: 29 } },
        { out: 'osw-07', name: '三浦 大輔', changes: { meet: 55, power: 64, speed: 42 } },
        { out: 'osw-10', name: '大塚 秀樹', changes: { meet: 56, power: 25, speed: 82 } },
        { out: 'osw-12', name: '中川 正人', changes: { meet: 55, power: 67, speed: 42 } },
        { out: 'osw-14-2025', name: '藤本 勇気', changes: { meet: 63, power: 55, speed: 37 } },
        { out: 'osw-16-2025', name: '宮崎 光太郎', changes: { meet: 69, power: 71, speed: 34 } },
        { out: 'osw-p6', name: '島田 隼人', changes: { velocity: 149, control: 55, breaking: 57 } },
        { out: 'osw-p7', name: '竹内 洋平', changes: { velocity: 145, control: 48, breaking: 46 } },
        { out: 'osw-p15', name: '栗田 航', changes: { velocity: 143, control: 65, breaking: 59 } },
        { out: 'osw-p3', name: '柴田 竜也', changes: { velocity: 157, control: 42, breaking: 50 } },
        { out: 'osw-p8', name: '土屋 祐樹', changes: { velocity: 149, control: 47, breaking: 71 } },
        { out: 'osw-p11', name: '本田 隆', changes: { velocity: 148, control: 40, breaking: 66 } },
        { out: 'osw-p12-2024', name: '川村 恭介', changes: { velocity: 146, control: 60, breaking: 45 } },
        { out: 'osw-p14-2025', name: '塚本 隼人', changes: { velocity: 143, control: 63, breaking: 57 } }
      ]
    },
    {
      team: 'maikai',
      // 岸本・神崎はまだ入団前。二塁は若手の来田野がスタメン。
      lineup: ['tkc-01', 'tkc-02-2020', 'tkc-03-2020', 'tkc-04', 'tkc-05-2020', 'tkc-06-2024-2020', 'tkc-15-2025-2020', 'tkc-17', 'tkc-11-2020'],
      absent: ['tkc-d01', 'tkc-fp6', 'tkc-fp5', 'tkc-f08', 'tkc-f06', 'tkc-f07', 'tkc-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'maikai-r20-1', name: '戸田 隆', number: 98, position: 'SS', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'maikai-r20-2', name: '西村 浩', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'tkc-01': { meet: 70 }, 'tkc-04': { power: 80 }, 'tkc-17': { meet: 64, power: 56 } },
      startingPitcher: 'tkc-p1-2020',
      swaps: [
        { out: 'tkc-03', name: '宗方 修二', changes: { meet: 70, power: 68 } },
        { out: 'tkc-07', name: '若松 健吾', changes: { meet: 66, power: 44 } },
        { out: 'tkc-p1', name: '飯塚 隆盛', changes: { velocity: 146, control: 70, breaking: 62 } },
        { out: 'tkc-06-2024', name: 'ロバートソン', changes: { meet: 62, power: 84 } },
        { out: 'tkc-02', name: '田中 颯太', changes: { meet: 73, power: 41, speed: 73 } },
        { out: 'tkc-05', name: '白井 大輔', changes: { meet: 72, power: 73, speed: 59 } },
        { out: 'tkc-15-2025', name: '金田 修', changes: { meet: 70, power: 57, speed: 57 } },
        { out: 'tkc-11', name: '大石 健太', changes: { meet: 61, power: 53, speed: 31 } },
        { out: 'tkc-08', name: '原 陸', changes: { meet: 48, power: 45, speed: 33 } },
        { out: 'tkc-10', name: '森田 達也', changes: { meet: 63, power: 36, speed: 85 } },
        { out: 'tkc-14', name: '赤松 隆', changes: { meet: 62, power: 38, speed: 39 } },
        { out: 'hnz-16', name: '市川 亮', changes: { meet: 46, power: 68, speed: 71 } },
        { out: 'tkc-p6', name: '石川 大輔', changes: { velocity: 149, control: 72, breaking: 51 } },
        { out: 'tkc-p7', name: '東 弘樹', changes: { velocity: 150, control: 74, breaking: 52 } },
        { out: 'tkc-p3', name: '奥野 恭介', changes: { velocity: 155, control: 48, breaking: 54 } },
        { out: 'tkc-p8', name: '佐藤 学', changes: { velocity: 149, control: 61, breaking: 63 } },
        { out: 'tkc-p10-2024', name: '竹内 拓也', changes: { velocity: 150, control: 60, breaking: 64 } },
        { out: 'tkc-p11', name: '藤本 洋平', changes: { velocity: 154, control: 55, breaking: 67 } },
        { out: 'tkc-p13-2025', name: '柴田 涼', changes: { velocity: 152, control: 60, breaking: 47 } }
      ]
    },
    {
      team: 'hanazakura',
      // 1番は左翼の菊沢。
      lineup: ['hnz-09-2020', 'hnz-01', 'hnz-02', 'hnz-bizen-2020', 'hnz-04', 'hnz-05-2024-2020', 'hnz-03-2020', 'hnz-14-2020', 'hnz-12-2025-2020'],
      // 備前・霧島・久留米津はまだ入団前で、有馬・鷲尾も若手。香山は海外にいた（2024年に加入）。DH はクルーズ。
      absent: ['hnz-kayama', 'hnz-d01', 'hnz-fp6', 'hnz-fp8', 'hnz-f08', 'hnz-f06', 'hnz-f07', 'hnz-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'hanazakura-r20-1', name: '日野 健', number: 98, position: '1B', bats: 'L', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'hanazakura-r20-2', name: '中井 誠', number: 99, throws: 'R', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'hnz-04': { meet: 62, power: 88 }, 'hnz-01': { meet: 84 }, 'hnz-02': { meet: 84 }, 'hnz-p1': { velocity: 155, control: 80, breaking: 74 }, 'hnz-p2': { control: 86, breaking: 80 } },
      startingPitcher: 'hnz-p1',
      swaps: [
        { out: 'hnz-bizen', name: '久慈 達郎', changes: { meet: 62, power: 60 } },
        { out: 'hnz-03', name: '南 雄二', changes: { meet: 66, power: 42 } },
        { out: 'hnz-p15', name: '古川 正樹', changes: { velocity: 146, control: 72, breaking: 66 } },
        { out: 'hnz-05-2024', name: 'クルーズ', changes: { meet: 66, power: 84 } },
        { out: 'hnz-14', name: '青山 弘樹', changes: { meet: 75, power: 54, speed: 81 } },
        { out: 'hnz-12-2025', name: '土屋 智也', changes: { meet: 74, power: 71, speed: 51 } },
        { out: 'hnz-09', name: '菊沢 颯', changes: { meet: 84, power: 40, speed: 84 } },
        { out: 'hnz-06', name: '野村 康平', changes: { meet: 69, power: 68, speed: 59 } },
        { out: 'hnz-08', name: '星 健二', changes: { meet: 67, power: 54, speed: 46 } },
        { out: 'hnz-11', name: '鈴木 博之', changes: { meet: 70, power: 40, speed: 80 } },
        { out: 'hnz-15-2025', name: '柴田 啓太', changes: { meet: 66, power: 64, speed: 72 } },
        { out: 'hnz-p5', name: '西村 一樹', changes: { velocity: 152, control: 77, breaking: 57 } },
        { out: 'hnz-p6', name: '中島 颯太', changes: { velocity: 143, control: 68, breaking: 63 } },
        { out: 'hnz-p7', name: '松本 海斗', changes: { velocity: 149, control: 64, breaking: 53 } },
        { out: 'hnz-p3', name: '田中 友哉', changes: { velocity: 157, control: 53, breaking: 65 } },
        { out: 'hnz-p8', name: '池田 慎吾', changes: { velocity: 153, control: 74, breaking: 72 } },
        { out: 'hnz-p10', name: '稲田 慎吾', changes: { velocity: 148, control: 61, breaking: 58 } },
        { out: 'hnz-p11', name: '長谷川 匠', changes: { velocity: 156, control: 43, breaking: 67 } },
        { out: 'hnz-p13-2024', name: '村上 光', changes: { velocity: 148, control: 68, breaking: 61 } },
        { out: 'hnz-p14-2025', name: 'カーター', changes: { velocity: 157, control: 61, breaking: 56 } }
      ]
    },
    {
      team: 'smarlins',
      // 正捕手は今の監督の澤。監督は黒沼 雅彦。
      managerName: '黒沼 雅彦',
      // 立花・篠宮・氷室はまだ入団前。
      absent: ['sml-d01', 'sml-fp6', 'sml-fp8', 'sml-f08', 'sml-f06', 'sml-f07', 'sml-fp4'],
      minors: {
        farm: {
          batters: [{ id: 'smarlins-r20-1', name: '前川 亮', number: 98, position: 'CF', bats: 'R', meet: 46, power: 44, speed: 56, arm: 54, fielding: 52 }],
          pitchers: [{ id: 'smarlins-r20-2', name: '秋田 純', number: 99, throws: 'L', velocity: 142, control: 48, stamina: 56, breaking: 44, pitches: ['fastball', 'slider'], arm: 48, fielding: 48, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'sml-02': { meet: 76 }, 'sml-09': { meet: 76, power: 56 }, 'sml-p1': { control: 68, breaking: 70 }, 'sml-p4': { control: 74, breaking: 68 } },
      startingPitcher: 'sml-p2-2020',
      swaps: [
        { out: 'sml-01', name: '大須賀 亮', changes: { meet: 70, power: 36 } },
        { out: 'sml-06', name: '桑原 隆', changes: { meet: 62, power: 60 } },
        { out: 'sml-p2', name: '北条 晃', changes: { velocity: 145, control: 66, breaking: 60 } },
        { out: 'sml-16-2025', name: 'ケリー', changes: { meet: 58, power: 78 } },
        { out: 'sml-03', name: '佐藤 祐樹', changes: { meet: 65, power: 54, speed: 75 } },
        { out: 'sml-05-2024', name: 'フィリップス', changes: { meet: 65, power: 84, speed: 44 } },
        { out: 'sml-07', name: '伊藤 翼', changes: { meet: 70, power: 64, speed: 67 } },
        { out: 'sml-15-2025', name: '澤 海人', changes: { meet: 63, power: 48, speed: 27 } },
        { out: 'sml-04', name: '吉川 啓太', changes: { meet: 64, power: 77, speed: 55 } },
        { out: 'sml-10', name: '内山 駿', changes: { meet: 50, power: 42, speed: 56 } },
        { out: 'sml-12-2025', name: '平田 輝', changes: { meet: 64, power: 61, speed: 70 } },
        { out: 'sml-p6', name: '松本 雄太', changes: { velocity: 153, control: 60, breaking: 57 } },
        { out: 'sml-p7', name: '中川 浩二', changes: { velocity: 141, control: 58, breaking: 45 } },
        { out: 'sml-p3', name: '赤松 武', changes: { velocity: 151, control: 51, breaking: 57 } },
        { out: 'sml-p8', name: '森田 亮', changes: { velocity: 152, control: 66, breaking: 73 } },
        { out: 'sml-p10-2025', name: 'フローレス', changes: { velocity: 156, control: 62, breaking: 43 } },
        { out: 'sml-p11-2024', name: '千葉 悠真', changes: { velocity: 147, control: 55, breaking: 63 } },
        { out: 'sml-p13-2025', name: '小島 圭吾', changes: { velocity: 153, control: 49, breaking: 55 } },
        { out: 'sml-p14', name: '小林 颯太', changes: { velocity: 154, control: 62, breaking: 71 } },
        { out: 'osw-p9', name: '吉田 光太郎', changes: { velocity: 151, control: 63, breaking: 70 } }
      ]
    }
  ],
  // 2024年は2025年の名簿からさかのぼる（id は2025年の名簿のもの）。2024年秋のドラフトで入った選手（育成2人・2軍1人）は absent。
  2024: [
    {
      team: 'kanbu',
      // 郷田はこの年サックスターズにいて、オフに FA で移ってきた。
      absent: ['kbt-12', 'kbt-dp2', 'kbt-dp3', 'kbt-fp6'],
      minors: {
        farm: {
          batters: [{ id: 'kanbu-r24-1', name: '宮田 光輝', number: 96, position: 'SS', bats: 'R', meet: 44, power: 38, speed: 66, arm: 58, fielding: 60 }],
          pitchers: [{ id: 'kanbu-r24-2', name: '原田 圭吾', number: 97, throws: 'R', velocity: 142, control: 46, stamina: 58, breaking: 44, pitches: ['fastball', 'slider'], arm: 50, fielding: 50, speed: 40, role: 'reliever' }]
        }
      },
      // エースの風嵐はこの年は1年を通して投げ、開幕投手も務めた。
      promoted: ['kbt-p1'],
      startingPitcher: 'kbt-p1',
      // 川鷺が右翼の先発で、井崎は左翼。渕野は三冠王の前の年で、まだ打率4割には届かない。
      changes: {
        'kbt-fuchino': { meet: 76, power: 96 },
        'kbt-04': { meet: 74, power: 88 },
        'kbt-03': { meet: 74, power: 90 },
        'kbt-08': { meet: 72, power: 78 },
        'kbt-izaki': { position: 'LF', meet: 58, power: 68, speed: 58, fielding: 62 }
      },
      lineup: ['kbt-01', 'kbt-04', 'kbt-08', 'kbt-fuchino', 'kbt-03', 'kbt-izaki', 'kbt-fretty', 'kbt-02', 'kbt-14'],
      swaps: [
        { out: 'kbt-p9', name: '石動 和臣', changes: { velocity: 148, control: 70, breaking: 66 } },
        { out: 'kbt-13', name: '桐ヶ谷 修', changes: { meet: 58, power: 56, speed: 50 } }
      ]
    },
    {
      team: 'manyama',
      absent: ['myg-dp1', 'myg-dp2', 'myg-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'manyama-r24-1', name: '大熊 剛志', number: 96, position: '1B', bats: 'R', meet: 40, power: 66, speed: 38, arm: 52, fielding: 44 }],
          pitchers: [{ id: 'manyama-r24-2', name: '岩鉄 拓馬', number: 97, throws: 'R', velocity: 147, control: 38, stamina: 55, breaking: 50, pitches: ['fastball', 'fork'], arm: 55, fielding: 45, speed: 38, role: 'reliever' }]
        }
      },
      startingPitcher: 'myg-p4',
      changes: { 'myg-12': { meet: 76, power: 84 }, 'myg-p6': { velocity: 154, control: 80, breaking: 88 } },
      // 二塁はベテランの鉄心で、黒岩は控え。
      lineup: ['myg-10', 'myg-08-2024', 'myg-12', 'myg-05', 'myg-16-2025', 'myg-15', 'myg-11', 'myg-07', 'myg-03'],
      swaps: [
        { out: 'myg-p10', name: '荒獅子 剛', changes: { velocity: 151, control: 55 } },
        { out: 'myg-08', name: '鉄心 豪', changes: { position: '2B', meet: 58, power: 70 } }
      ]
    },
    {
      team: 'sackstars',
      // 郷田（のちに寛ブへ FA で移る）が左翼の主力。
      transferred: [{ id: 'kbt-12', from: 'kanbu', number: 6, how: 'fa' }],
      absent: ['sks-dp2', 'sks-dp3', 'sks-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'sackstars-r24-1', name: '佐久間 亮', number: 96, position: 'CF', bats: 'L', meet: 50, power: 32, speed: 74, arm: 55, fielding: 58 }],
          pitchers: [{ id: 'sackstars-r24-2', name: '星野 航大', number: 97, throws: 'L', velocity: 140, control: 52, stamina: 66, breaking: 48, pitches: ['fastball', 'curve'], arm: 46, fielding: 50, speed: 42, role: 'starter' }]
        }
      },
      changes: { 'sks-05': { meet: 74, power: 94 } },
      lineup: ['sks-06', 'sks-10', 'sks-08', 'sks-05', 'kbt-12', 'sks-14', 'sks-01', 'sks-16-2025', 'sks-13'],
      startingPitcher: 'sks-p2',
      swaps: [
        { out: 'sks-p13', name: '宮園 拓', changes: { velocity: 149, control: 76 } },
        { out: 'sks-12', name: '久遠 大吾', changes: { meet: 62, power: 50 } }
      ]
    },
    {
      team: 'onetar',
      // 嵯峨はこの年オネタールの控えの遊撃手で、オフにトレードでメリーへ移った。
      transferred: [{ id: 'mrk-09', from: 'merry', number: 6, how: 'trade' }],
      absent: ['ont-dp1', 'ont-dp3', 'ont-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'onetar-r24-1', name: '水野 拓海', number: 96, position: 'C', bats: 'R', meet: 42, power: 44, speed: 40, arm: 64, fielding: 55 }],
          pitchers: [{ id: 'onetar-r24-2', name: '松原 一真', number: 97, throws: 'R', velocity: 145, control: 50, stamina: 40, breaking: 46, pitches: ['fastball', 'slider'], arm: 52, fielding: 48, speed: 45, role: 'reliever' }]
        }
      },
      changes: { 'ont-10': { meet: 72, power: 70 } },
      // 左翼はベテランの朝比奈。
      lineup: ['ont-12', 'ont-10', 'ont-05', 'ont-07', 'ont-01', 'ont-08', 'ont-16', 'ont-15', 'ont-11-2024'],
      startingPitcher: 'ont-p2',
      swaps: [
        { out: 'ont-p12', name: '霧峰 隆', changes: { velocity: 147, control: 74 } },
        { out: 'ont-11', name: '朝比奈 誠', changes: { meet: 62, power: 58 } }
      ]
    },
    {
      team: 'kanenodunk',
      absent: ['knd-dp1', 'knd-dp3', 'knd-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'kanenodunk-r24-1', name: '吉沢 隆之', number: 96, position: 'LF', bats: 'L', meet: 48, power: 50, speed: 55, arm: 50, fielding: 46 }],
          pitchers: [{ id: 'kanenodunk-r24-2', name: '河村 翼', number: 97, throws: 'R', velocity: 143, control: 48, stamina: 60, breaking: 42, pitches: ['fastball', 'changeup'], arm: 48, fielding: 50, speed: 40, role: 'starter' }]
        }
      },
      // 一塁はこの年までベルトラン。ロペスは翌年入った。
      changes: { 'knd-11': { meet: 66, power: 78 } },
      startingPitcher: 'knd-p6',
      swaps: [
        { out: 'knd-04', name: 'ベルトラン', changes: { meet: 64, power: 78 } },
        { out: 'knd-p9', name: '津田 和輝', changes: { velocity: 148, control: 66 } }
      ]
    },
    {
      team: 'merry',
      // 遊撃は波佐見（嵯峨はまだオネタール）。
      absent: ['mrk-09', 'mrk-dp2', 'mrk-dp3', 'mrk-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'merry-r24-1', name: '奥田 陽平', number: 96, position: '2B', bats: 'R', meet: 46, power: 36, speed: 62, arm: 50, fielding: 56 }],
          pitchers: [{ id: 'merry-r24-2', name: '石井 雄大', number: 97, throws: 'L', velocity: 138, control: 54, stamina: 62, breaking: 50, pitches: ['fastball', 'curve'], arm: 44, fielding: 52, speed: 38, role: 'starter' }]
        }
      },
      changes: { 'mrk-04': { power: 92 }, 'mrk-08': { meet: 60, power: 56 } },
      lineup: ['mrk-06', 'mrk-13', 'mrk-01', 'mrk-04', 'mrk-08', 'mrk-11', 'ont-09', 'mrk-15', 'mrk-05'],
      swaps: [
        { out: 'mrk-p8', name: '真柴 亘', changes: { velocity: 150, control: 58 } },
        { out: 'mrk-16', name: 'ブラウン', changes: { meet: 60, power: 74 } }
      ]
    },
    {
      team: 'kamiyama',
      // 岩城はこの年花桜にいて、オフに FA で移ってきた。
      absent: ['kmy-p5', 'kmy-dp2', 'kmy-dp3', 'kmy-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'kamiyama-r24-1', name: '森下 大樹', number: 96, position: 'RF', bats: 'L', meet: 50, power: 46, speed: 64, arm: 58, fielding: 52 }],
          pitchers: [{ id: 'kamiyama-r24-2', name: '服部 亮介', number: 97, throws: 'R', velocity: 144, control: 50, stamina: 56, breaking: 46, pitches: ['fastball', 'slider'], arm: 50, fielding: 48, speed: 42, role: 'reliever' }]
        }
      },
      changes: { 'kmy-18': { meet: 76, power: 80 } },
      startingPitcher: 'kmy-p2',
      swaps: [
        { out: 'kmy-05', name: 'パーカー', changes: { meet: 56, power: 90 } },
        { out: 'kmy-p9', name: '高城 恭平', changes: { velocity: 147, control: 64 } }
      ]
    },
    {
      team: 'facrom',
      // 浅永はこの年メジャーにいて、オフにファクロムへ戻ってきた。一塁は加賀美、三塁はベテランの加藤。二塁はまだ北野（三田村は2025年の途中に寛ブからトレードで来る）。
      absent: ['fcx-04', 'fcx-dp2', 'fcx-dp3', 'fcx-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'facrom-r24-1', name: '小松 達也', number: 96, position: '3B', bats: 'R', meet: 46, power: 52, speed: 48, arm: 60, fielding: 50 }],
          pitchers: [{ id: 'facrom-r24-2', name: '吉田 拓郎', number: 97, throws: 'R', velocity: 146, control: 44, stamina: 48, breaking: 44, pitches: ['fastball', 'fork'], arm: 52, fielding: 46, speed: 40, role: 'reliever' }]
        }
      },
      changes: { 'fcx-06': { position: '1B' } },
      lineup: ['fcx-01', 'fcx-02-2024', 'kbt-11', 'fcx-06', 'fcx-05-2024', 'fcx-16', 'fcx-07', 'fcx-08', 'fcx-09'],
      swaps: [
        { out: 'fcx-02', name: '北野 拓真', changes: { bats: 'R', meet: 76, power: 46 } },
        { out: 'fcx-05', name: 'モリーナ', changes: { meet: 62, power: 86 } },
        { out: 'fcx-p14', name: '片岡 慎吾', changes: { velocity: 149, control: 60 } }
      ]
    },
    {
      team: 'jogawa',
      // 一塁は久保がこの年だけ当たり年で主力になった。
      absent: ['osw-dp1', 'osw-dp2', 'osw-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'jogawa-r24-1', name: '谷口 修也', number: 96, position: 'LF', bats: 'R', meet: 48, power: 48, speed: 58, arm: 52, fielding: 50 }],
          pitchers: [{ id: 'jogawa-r24-2', name: '大谷 浩二', number: 97, throws: 'L', velocity: 141, control: 50, stamina: 60, breaking: 46, pitches: ['fastball', 'slider'], arm: 46, fielding: 50, speed: 42, role: 'starter' }]
        }
      },
      changes: { 'osw-03': { meet: 70, power: 76 }, 'osw-07': { meet: 68, power: 78 } },
      lineup: ['osw-01', 'osw-02', 'osw-03', 'osw-akiyoshi', 'osw-04', 'osw-05-2024', 'osw-07', 'osw-06', 'osw-08'],
      startingPitcher: 'osw-p4',
      swaps: [
        { out: 'osw-05', name: 'ディアス', changes: { meet: 58, power: 84 } },
        { out: 'osw-p12', name: '中条 敦', changes: { velocity: 147, control: 62 } }
      ]
    },
    {
      team: 'maikai',
      absent: ['tkc-dp2', 'tkc-dp3', 'tkc-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'maikai-r24-1', name: '石原 健太', number: 96, position: 'CF', bats: 'L', meet: 50, power: 34, speed: 70, arm: 52, fielding: 58 }],
          pitchers: [{ id: 'maikai-r24-2', name: '永井 隆', number: 97, throws: 'R', velocity: 144, control: 50, stamina: 60, breaking: 44, pitches: ['fastball', 'curve'], arm: 48, fielding: 48, speed: 40, role: 'starter' }]
        }
      },
      // 来田野はまだ若手で、二塁は早川。
      changes: { 'tkc-17': { meet: 68, power: 60 }, 'tkc-01': { meet: 78 } },
      lineup: ['tkc-01', 'tkc-02', 'tkc-03', 'tkc-04', 'tkc-05', 'tkc-06-2024', 'tkc-15-2025', 'tkc-07', 'tkc-11'],
      startingPitcher: 'tkc-p5',
      swaps: [
        { out: 'tkc-06', name: 'ヘルナンデス', changes: { meet: 60, power: 82 } },
        { out: 'tkc-p10', name: '中野 雄一', changes: { velocity: 147, control: 62 } }
      ]
    },
    {
      team: 'hanazakura',
      // 岩城（のちに神山国へ FA で移る）が先発の柱。有馬・久留米津はまだ伸び盛り。海外から戻った香山が加入1年目から4番。
      transferred: [{ id: 'kmy-p5', from: 'kamiyama', number: 24 }],
      // 山下（2025年オフの現役ドラフトで寛ブへ）は2025年の入団。
      absent: ['hnz-dp2', 'hnz-dp3', 'hnz-fp7', 'kbt-f03'],
      minors: {
        farm: {
          batters: [{ id: 'hanazakura-r24-1', name: '岡田 和真', number: 96, position: '3B', bats: 'R', meet: 48, power: 50, speed: 52, arm: 58, fielding: 50 }],
          pitchers: [{ id: 'hanazakura-r24-2', name: '菊池 遼', number: 97, throws: 'L', velocity: 140, control: 54, stamina: 52, breaking: 48, pitches: ['fastball', 'changeup'], arm: 44, fielding: 50, speed: 44, role: 'reliever' }]
        }
      },
      changes: { 'hnz-04': { meet: 68, power: 86 }, 'hnz-kayama': { meet: 72, power: 82 }, 'hnz-p15': { velocity: 151, control: 74, breaking: 80 } },
      startingPitcher: 'kmy-p5',
      swaps: [
        { out: 'hnz-05', name: 'トーレス', changes: { meet: 64, power: 82 } },
        { out: 'hnz-p13', name: '稲葉 徹', changes: { velocity: 147, control: 58 } }
      ]
    },
    {
      team: 'smarlins',
      absent: ['sml-dp1', 'sml-dp3', 'sml-fp7'],
      minors: {
        farm: {
          batters: [{ id: 'smarlins-r24-1', name: '黒木 翔', number: 96, position: 'SS', bats: 'R', meet: 44, power: 34, speed: 64, arm: 56, fielding: 56 }],
          pitchers: [{ id: 'smarlins-r24-2', name: '山根 浩平', number: 97, throws: 'R', velocity: 143, control: 46, stamina: 62, breaking: 42, pitches: ['fastball', 'fork'], arm: 50, fielding: 46, speed: 40, role: 'starter' }]
        }
      },
      changes: { 'sml-01': { meet: 74 } },
      startingPitcher: 'sml-p1',
      swaps: [
        { out: 'sml-05', name: 'マーティン', changes: { meet: 60, power: 80 } },
        { out: 'sml-p11', name: '岡島 純', changes: { velocity: 146, control: 52 } }
      ]
    }
  ],
  2025: [
    // 寛ブの正捕手で4番。三冠王（.418・88本・231打点）を取り、シーズン後に海外へ移った。
    {
      team: 'kanbu',
      // 12月の現役ドラフトで移った選手と、戦力外後にファクロムへ入った駆橋。
      transferred: [{ id: 'tkc-12', from: 'maikai', number: 31, how: 'active-draft' }, { id: 'fcx-p16', from: 'facrom', number: 35, how: 'release-signing' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'kanbu-r25-1', name: '金子 卓', number: 41, position: 'C', bats: 'R', meet: 42, power: 57, speed: 69, arm: 66, fielding: 47 }
          ],
          pitchers: [
            { id: 'kanbu-r25-2', name: '菅原 将太', number: 43, throws: 'R', velocity: 141, control: 54, stamina: 81, breaking: 40, pitches: ['fastball', 'curve'], arm: 51, fielding: 53, speed: 40, role: 'starter' },
            { id: 'kanbu-r25-3', name: '久保田 伸也', number: 45, throws: 'L', velocity: 139, control: 44, stamina: 70, breaking: 47, pitches: ['fastball', 'fork'], arm: 48, fielding: 58, speed: 44, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'kanbu-r25-4', name: '早川 健吾', number: 100, position: 'CF', bats: 'R', meet: 36, power: 34, speed: 41, arm: 66, fielding: 51 }
          ],
          pitchers: [
            { id: 'kanbu-r25-5', name: '相沢 哲也', number: 101, throws: 'R', velocity: 135, control: 30, stamina: 31, breaking: 46, pitches: ['fastball', 'fork'], arm: 64, fielding: 55, speed: 45, role: 'reliever' }
          ]
        }
      },
      batters: [
        // 限界突破：ミート・パワーが今の実力の上限（100）を超えている。
        { id: 'kbt-fuchino', name: '渕野 剛臣', number: 10, position: 'C', bats: 'R', meet: 130, power: 130, speed: 55, arm: 88, fielding: 80, limitBreak: true },
        // 指名打者に入った外国人選手（本職は一塁）。翌年はミラーに代わった。
        { id: 'kbt-fretty', name: 'フレッティー', number: 49, position: '1B', bats: 'R', meet: 72, power: 82, speed: 35, arm: 50, fielding: 45 }
      ],
      // 原はまだファクロム。山岸・町田は2025年秋のドラフトで入った。
      absent: ['kbt-16', 'kbt-11', 'kbt-d03', 'kbt-fp4', 'kbt-d02', 'kbt-dp1', 'kbt-fp8', 'kbt-fp7', 'kbt-f04', 'kbt-f03'],
      departed: { 'kbt-fuchino': 'overseas' },
      // 右翼の先発で15本塁打（翌年は川鷺が右翼に戻り、2軍へ）。川鷺はこの年、代打が多かった。
      promoted: ['kbt-izaki'],
      changes: { 'kbt-14': { meet: 70, power: 70 }, 'kbt-izaki': { meet: 62, power: 74, speed: 58, fielding: 65 } },
      lineup: ['kbt-01', 'kbt-04', 'kbt-08', 'kbt-fuchino', 'kbt-izaki', 'kbt-12', 'kbt-fretty', 'kbt-02', 'kbt-14'],
      // エースの風嵐はシーズンの多くを故障で離れていた。
      injured: [{ id: 'kbt-p1', days: 90 }],
      swaps: [
        { out: 'kbt-p8', name: 'ハミルトン', changes: { velocity: 156, control: 64, pitches: ['fastball', 'twoseam', 'slider'] } },
        { out: 'kbt-p14', name: '大河内 陸斗', changes: { velocity: 147, control: 74, breaking: 70 } }
      ]
    },
    {
      team: 'maikai',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'hnz-16', from: 'hanazakura', number: 33, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'maikai-r25-1', name: '高野 智也', number: 40, position: '1B', bats: 'R', meet: 53, power: 40, speed: 60, arm: 57, fielding: 48 },
            { id: 'maikai-r25-2', name: '遠藤 修平', number: 45, position: 'SS', bats: 'L', meet: 52, power: 51, speed: 72, arm: 49, fielding: 49 }
          ],
          pitchers: [
            { id: 'maikai-r25-3', name: '沢田 達也', number: 52, throws: 'L', velocity: 139, control: 50, stamina: 63, breaking: 41, pitches: ['fastball', 'fork'], arm: 40, fielding: 47, speed: 30, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'maikai-r25-4', name: '秋山 弘樹', number: 100, position: 'C', bats: 'R', meet: 38, power: 41, speed: 49, arm: 63, fielding: 42 }
          ],
          pitchers: [
            { id: 'maikai-r25-5', name: '酒井 祐介', number: 102, throws: 'R', velocity: 143, control: 35, stamina: 32, breaking: 43, pitches: ['fastball', 'changeup'], arm: 41, fielding: 47, speed: 53, role: 'reliever' }
          ]
        }
      },
      // 左翼は引退したベテランの大槻、捕手は山内。小池・青木はまだ若手。
      swaps: [
        { out: 'tkc-16', name: '宇野 達也', changes: { power: 64 } },
        { out: 'tkc-p13', name: '石毛 亮太' },
        { out: 'tkc-p12', name: 'ブライアント', changes: { velocity: 156 } },
        { out: 'tkc-15', name: '大槻 修平', changes: { position: 'LF', meet: 70, power: 58, speed: 52 } }
      ],
      absent: ['maikai-new-foreign-1', 'tkc-d03', 'tkc-fp3', 'tkc-f05', 'tkc-12', 'tkc-d02', 'tkc-dp1'],
      changes: {
        'tkc-08': { meet: 50, power: 46 },
        'tkc-09': { meet: 60 },
        'tkc-11': { meet: 56, power: 50 },
        'tkc-04': { power: 89 },
        'tkc-p4': { control: 60, stamina: 82 }
      },
      lineup: ['tkc-01', 'tkc-02', 'tkc-03', 'tkc-04', 'tkc-05', 'tkc-06', 'tkc-15-2025', 'tkc-17', 'tkc-11']
    },
    {
      team: 'jogawa',
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'jogawa-r25-1', name: '泉 健吾', number: 44, position: '1B', bats: 'R', meet: 48, power: 53, speed: 58, arm: 54, fielding: 57 }
          ],
          pitchers: [
            { id: 'jogawa-r25-2', name: '浜野 拓也', number: 45, throws: 'R', velocity: 139, control: 42, stamina: 82, breaking: 51, pitches: ['fastball', 'changeup'], arm: 62, fielding: 54, speed: 51, role: 'starter' },
            { id: 'jogawa-r25-3', name: '酒井 伸也', number: 46, throws: 'L', velocity: 139, control: 42, stamina: 34, breaking: 54, pitches: ['fastball', 'curve'], arm: 42, fielding: 38, speed: 37, role: 'reliever' }
          ]
        },
        development: {
          batters: [
            { id: 'jogawa-r25-4', name: '村井 智也', number: 100, position: 'C', bats: 'R', meet: 41, power: 46, speed: 50, arm: 60, fielding: 57 }
          ],
          pitchers: [
            { id: 'jogawa-r25-5', name: '関口 一平', number: 101, throws: 'L', velocity: 138, control: 35, stamina: 80, breaking: 35, pitches: ['fastball', 'cutter'], arm: 53, fielding: 57, speed: 52, role: 'starter' }
          ]
        }
      },
      // 左翼はベテランの秋吉。一塁は真鍋。エースは牙城で、池上はまだ伸び盛り。
      batters: [{ id: 'osw-akiyoshi', name: '秋吉 慎一', number: 1, position: 'LF', bats: 'L', meet: 70, power: 63, speed: 48, arm: 60, fielding: 60 }],
      swaps: [
        { out: 'osw-14', name: '佐野 真太郎' },
        { out: 'osw-p14', name: '長谷部 康平' },
        { out: 'osw-p10', name: 'サンチェス', changes: { velocity: 157 } },
        { out: 'osw-16', name: '真鍋 大吾', changes: { meet: 66, power: 74, speed: 35 } }
      ],
      transferred: [{ id: 'fcx-15', from: 'facrom', number: 41, how: 'active-draft' }],
      absent: ['jogawa-new-foreign-1', 'osw-d03', 'osw-fp4', 'osw-dp3', 'osw-p9', 'osw-d02', 'osw-fp8'],
      changes: {
        'osw-01': { meet: 68 },
        'osw-07': { meet: 60, power: 62 },
        'osw-09': { meet: 54 },
        'osw-p15': { control: 66, stamina: 76, breaking: 62 }
      },
      lineup: ['osw-01', 'osw-02', 'osw-03', 'osw-akiyoshi', 'osw-04', 'osw-05', 'osw-16-2025', 'osw-06', 'osw-08'],
      startingPitcher: 'osw-p1'
    },
    {
      team: 'smarlins',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'osw-p9', from: 'jogawa', number: 44, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'smarlins-r25-1', name: '坂口 恭平', number: 40, position: '1B', bats: 'R', meet: 40, power: 49, speed: 56, arm: 47, fielding: 54 },
            { id: 'smarlins-r25-2', name: '浜野 秀人', number: 41, position: 'C', bats: 'L', meet: 44, power: 47, speed: 35, arm: 60, fielding: 58 }
          ],
          pitchers: [
            { id: 'smarlins-r25-3', name: '宮本 浩二', number: 43, throws: 'R', velocity: 142, control: 51, stamina: 63, breaking: 36, pitches: ['fastball', 'slider'], arm: 47, fielding: 55, speed: 46, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'smarlins-r25-4', name: '天野 達也', number: 100, position: '1B', bats: 'R', meet: 44, power: 43, speed: 57, arm: 70, fielding: 45 }
          ],
          pitchers: [
            { id: 'smarlins-r25-5', name: '小野寺 誠', number: 101, throws: 'R', velocity: 136, control: 31, stamina: 37, breaking: 29, pitches: ['fastball', 'curve'], arm: 47, fielding: 54, speed: 52, role: 'reliever' }
          ]
        }
      },
      // 一塁は外国人のハワード、捕手はベテランの大河原。開幕投手は氷室で、三雲はまだ若手。
      swaps: [
        { out: 'sml-12', name: '宮内 潤一' },
        { out: 'sml-p13', name: '小田切 友也' },
        { out: 'sml-p10', name: 'リベラ', changes: { velocity: 155 } },
        { out: 'sml-16', name: 'ハワード', changes: { meet: 60, power: 80, speed: 35 } },
        { out: 'sml-15', name: '大河原 純', changes: { position: 'C', meet: 55, power: 40, speed: 30, arm: 65, fielding: 70 } }
      ],
      absent: ['smarlins-new-foreign-1', 'sml-d02', 'sml-fp4', 'sml-dp2', 'sml-14', 'sml-d03'],
      changes: {
        'sml-08': { meet: 48 },
        'sml-p1': { velocity: 147, control: 54 }
      },
      lineup: ['sml-01', 'sml-02', 'sml-03', 'sml-16-2025', 'sml-05', 'sml-06', 'sml-07', 'sml-15-2025', 'sml-09'],
      startingPitcher: 'sml-p2'
    },
    {
      team: 'hanazakura',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'kbt-f03', from: 'kanbu', number: 47, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'hanazakura-r25-1', name: '青木 啓介', number: 40, position: '3B', bats: 'L', meet: 40, power: 47, speed: 43, arm: 56, fielding: 43 }
          ],
          pitchers: [
            { id: 'hanazakura-r25-2', name: '宮本 修平', number: 41, throws: 'L', velocity: 145, control: 37, stamina: 72, breaking: 48, pitches: ['fastball', 'changeup'], arm: 47, fielding: 44, speed: 46, role: 'starter' },
            { id: 'hanazakura-r25-3', name: '植村 哲也', number: 45, throws: 'R', velocity: 140, control: 43, stamina: 64, breaking: 37, pitches: ['fastball', 'curve'], arm: 44, fielding: 53, speed: 37, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'hanazakura-r25-4', name: '宮下 亮太', number: 100, position: 'C', bats: 'L', meet: 41, power: 47, speed: 65, arm: 47, fielding: 50 }
          ],
          pitchers: [
            { id: 'hanazakura-r25-5', name: '島崎 亮太', number: 101, throws: 'L', velocity: 136, control: 35, stamina: 71, breaking: 29, pitches: ['fastball', 'curve'], arm: 49, fielding: 47, speed: 37, role: 'starter' }
          ]
        }
      },
      // 4番・右翼は香山（2024年に海外から加入）で、ベテランの大和田は控え。三塁は安田。正捕手は備前で、3番を打つ。開幕投手は緋村で、久留米津は翌年に大きく伸びた。
      swaps: [
        { out: 'hnz-15', name: '林 寛太' },
        { out: 'hnz-p12', name: '柴崎 恭平' },
        { out: 'hnz-p14', name: 'ウォーカー', changes: { velocity: 156 } },
        { out: 'hnz-12', name: '大和田 剛', changes: { meet: 68, power: 66, speed: 50 } }
      ],
      absent: ['hanazakura-new-foreign-1', 'hnz-d03', 'hnz-fp3', 'hnz-f05', 'hnz-16', 'hnz-d02', 'hnz-dp1'],
      changes: {
        'hnz-03': { meet: 72, power: 44 },
        'hnz-06': { meet: 62, power: 64 },
        'hnz-07': { meet: 66 },
        'hnz-14': { position: '3B' },
        'hnz-p15': { velocity: 155, control: 80, breaking: 88 }
      },
      lineup: ['hnz-01', 'hnz-02', 'hnz-bizen', 'hnz-kayama', 'hnz-04', 'hnz-05', 'hnz-03', 'hnz-14', 'hnz-09'],
      startingPitcher: 'hnz-p1'
    },
    {
      team: 'kamiyama',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'mrk-10', from: 'merry', number: 34, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'kamiyama-r25-1', name: '西田 恭平', number: 40, position: 'C', bats: 'R', meet: 46, power: 39, speed: 44, arm: 52, fielding: 58 }
          ],
          pitchers: [
            { id: 'kamiyama-r25-2', name: '杉本 直人', number: 41, throws: 'R', velocity: 146, control: 52, stamina: 48, breaking: 44, pitches: ['fastball', 'cutter'], arm: 59, fielding: 39, speed: 46, role: 'reliever' },
            { id: 'kamiyama-r25-3', name: '大石 敦', number: 43, throws: 'R', velocity: 141, control: 52, stamina: 39, breaking: 51, pitches: ['fastball', 'changeup'], arm: 56, fielding: 39, speed: 35, role: 'reliever' }
          ]
        },
        development: {
          batters: [
            { id: 'kamiyama-r25-4', name: '天野 啓介', number: 100, position: 'SS', bats: 'R', meet: 30, power: 37, speed: 56, arm: 51, fielding: 65 }
          ],
          pitchers: [
            { id: 'kamiyama-r25-5', name: '岩崎 哲也', number: 101, throws: 'L', velocity: 137, control: 39, stamina: 37, breaking: 33, pitches: ['fastball', 'fork'], arm: 59, fielding: 60, speed: 32, role: 'reliever' }
          ]
        }
      },
      // 福田は神山国の生え抜き。吾和（2023年の現役ドラフトで万山から入り、2024年から神山国）はこの年はまだ控えで、一塁は飯島。
      swaps: [
        { out: 'kmy-12', name: '宮本 一誠' },
        { out: 'kmy-p12', name: '中川 雅紀' },
        { out: 'kmy-p13', name: 'ラミレス', changes: { velocity: 157 } }
      ],
      absent: ['kamiyama-new-foreign-1', 'kmy-d03', 'kmy-fp4', 'kmy-p10', 'kmy-d02', 'kmy-dp1', 'kmy-fp8', 'kmy-f03'],
      changes: { 'kmy-03': { meet: 57, power: 63 }, 'kmy-17': { meet: 52, power: 88 } },
      lineup: ['kmy-01', 'kmy-02', 'kmy-03', 'kmy-18', 'kmy-04', 'kmy-06', 'kmy-05', 'kmy-07', 'kmy-08']
    },
    {
      team: 'facrom',
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'facrom-r25-1', name: '天野 大地', number: 42, position: '3B', bats: 'R', meet: 51, power: 51, speed: 71, arm: 66, fielding: 60 },
            { id: 'facrom-r25-2', name: '金子 秀人', number: 47, position: 'LF', bats: 'L', meet: 41, power: 43, speed: 43, arm: 49, fielding: 42 }
          ],
          pitchers: [
            { id: 'facrom-r25-3', name: '宮下 大地', number: 49, throws: 'R', velocity: 135, control: 41, stamina: 67, breaking: 36, pitches: ['fastball', 'changeup'], arm: 56, fielding: 51, speed: 32, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'facrom-r25-4', name: '足立 慎也', number: 100, position: '1B', bats: 'L', meet: 31, power: 35, speed: 45, arm: 62, fielding: 46 }
          ],
          pitchers: [
            { id: 'facrom-r25-5', name: '宇佐美 祐介', number: 101, throws: 'R', velocity: 138, control: 34, stamina: 38, breaking: 36, pitches: ['fastball', 'slider'], arm: 63, fielding: 38, speed: 48, role: 'reliever' }
          ]
        }
      },
      // 遊撃は原（シーズン後に FA で寛ブへ）、三塁はベテランの加藤（この年まではまだ打てていた）。浅永はメジャーから戻ってきて4番。
      // 控えの外野手は名前だけの卓三（2020年ごろから在籍）。二塁の三田村は、シーズンの途中に寛ブからトレードで加入（名簿は1年に1つなので、この年はファクロムの選手として扱う）。
      // 駆橋は寛ブを戦力外になったあと加入。開幕投手は山口。
      swaps: [
        { out: 'fcx-p13', name: '藤原 修斗' },
        { out: 'fcx-p12', name: 'クラーク', changes: { velocity: 156 } }
      ],
      transferred: [{ id: 'ont-03', from: 'onetar', number: 22, how: 'active-draft' }, { id: 'kbt-11', from: 'kanbu', number: 8, changes: { meet: 72, power: 70 } }],
      absent: ['facrom-new-foreign-1', 'fcx-p16', 'fcx-d02', 'fcx-fp4', 'fcx-15', 'fcx-d03', 'fcx-dp1'],
      changes: {
        'fcx-03': { meet: 60 },
        'fcx-06': { meet: 64, power: 78 },
        'fcx-p1': { velocity: 155, control: 68 },
        'fcx-16': { position: '3B', meet: 68, power: 72, speed: 45 }
      },
      lineup: ['fcx-01', 'fcx-02', 'kbt-11', 'fcx-04', 'fcx-05', 'fcx-16', 'fcx-07', 'fcx-08', 'fcx-09'],
      startingPitcher: 'fcx-p2'
    },
    {
      team: 'manyama',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'sml-14', from: 'smarlins', number: 52, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'manyama-r25-1', name: '福井 隼', number: 40, position: 'RF', bats: 'L', meet: 41, power: 46, speed: 73, arm: 61, fielding: 50 },
            { id: 'manyama-r25-2', name: '古川 渉', number: 47, position: '3B', bats: 'L', meet: 41, power: 41, speed: 66, arm: 42, fielding: 57 }
          ],
          pitchers: [
            { id: 'manyama-r25-3', name: '大川 直人', number: 49, throws: 'R', velocity: 139, control: 52, stamina: 64, breaking: 41, pitches: ['fastball', 'curve'], arm: 49, fielding: 44, speed: 44, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'manyama-r25-4', name: '内山 伸也', number: 100, position: 'C', bats: 'L', meet: 40, power: 42, speed: 53, arm: 58, fielding: 64 }
          ],
          pitchers: [
            { id: 'manyama-r25-5', name: '内山 康平', number: 101, throws: 'R', velocity: 134, control: 34, stamina: 65, breaking: 33, pitches: ['fastball', 'fork'], arm: 58, fielding: 53, speed: 51, role: 'starter' }
          ]
        }
      },
      // DH は外国人のペーニャ、捕手は剛田。開幕投手はベテランの豪徳寺。
      swaps: [
        { out: 'myg-13', name: '剛力 勝人' },
        { out: 'myg-p13', name: '鬼塚 賢治' },
        { out: 'myg-p12', name: 'ゴンザレス', changes: { velocity: 157 } },
        { out: 'myg-16', name: 'ペーニャ', changes: { meet: 55, power: 90 } }
      ],
      absent: ['manyama-new-foreign-1', 'myg-d03', 'myg-fp2', 'myg-dp3', 'myg-14', 'myg-d02', 'myg-fp8', 'myg-f03'],
      changes: {
        'myg-02': { meet: 50, power: 68 },
        'myg-03': { meet: 46 },
        'myg-p6': { velocity: 157, control: 84 }
      },
      lineup: ['myg-10', 'myg-06', 'myg-12', 'myg-05', 'myg-16-2025', 'myg-15', 'myg-11', 'myg-07', 'myg-03'],
      startingPitcher: 'myg-p1'
    },
    {
      team: 'onetar',
      // 12月の現役ドラフトで移った選手（翌年はほかの球団）。
      transferred: [{ id: 'kmy-p10', from: 'kamiyama', number: 25, how: 'active-draft' }],
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'onetar-r25-1', name: '川上 智也', number: 40, position: 'LF', bats: 'R', meet: 50, power: 44, speed: 55, arm: 59, fielding: 47 }
          ],
          pitchers: [
            { id: 'onetar-r25-2', name: '古川 和人', number: 42, throws: 'R', velocity: 143, control: 54, stamina: 33, breaking: 46, pitches: ['fastball', 'changeup'], arm: 57, fielding: 38, speed: 48, role: 'reliever' },
            { id: 'onetar-r25-3', name: '安田 浩二', number: 45, throws: 'R', velocity: 142, control: 49, stamina: 79, breaking: 55, pitches: ['fastball', 'slider'], arm: 41, fielding: 51, speed: 38, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'onetar-r25-4', name: '相沢 龍也', number: 100, position: 'RF', bats: 'R', meet: 34, power: 35, speed: 62, arm: 61, fielding: 61 }
          ],
          pitchers: [
            { id: 'onetar-r25-5', name: '土屋 亮太', number: 101, throws: 'R', velocity: 136, control: 37, stamina: 33, breaking: 34, pitches: ['fastball', 'slider'], arm: 43, fielding: 40, speed: 39, role: 'reliever' }
          ]
        }
      },
      // 左翼はベテランの鳴神、二塁は羽柴。前田はまだメリー、鍋島はまだサックスにいた。
      swaps: [
        { out: 'ont-14', name: '久世 和人' },
        { out: 'ont-p13', name: '柏木 健一' },
        { out: 'ont-p14', name: 'スミス', changes: { velocity: 155 } },
        { out: 'ont-13', name: '鳴神 光太郎', changes: { position: 'LF', meet: 72, power: 62, speed: 55 } }
      ],
      absent: ['onetar-new-foreign-1', 'onetar-new-foreign-2', 'ont-09', 'ont-p5', 'ont-d02', 'ont-fp4', 'ont-dp2', 'ont-03', 'ont-d03', 'ont-fp8'],
      changes: {
        'ont-06': { meet: 66, power: 66 },
        'ont-08': { position: '2B' },
        'ont-11': { meet: 64 }
      },
      lineup: ['ont-12', 'ont-10', 'ont-05', 'ont-07', 'ont-01', 'ont-08', 'ont-16', 'ont-15', 'ont-13-2025']
    },
    {
      team: 'sackstars',
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'sackstars-r25-1', name: '荻野 和樹', number: 40, position: 'CF', bats: 'R', meet: 46, power: 40, speed: 51, arm: 48, fielding: 48 }
          ],
          pitchers: [
            { id: 'sackstars-r25-2', name: '江口 聡', number: 42, throws: 'R', velocity: 139, control: 52, stamina: 36, breaking: 46, pitches: ['fastball', 'fork'], arm: 57, fielding: 36, speed: 38, role: 'reliever' },
            { id: 'sackstars-r25-3', name: '浜野 啓介', number: 43, throws: 'R', velocity: 143, control: 50, stamina: 72, breaking: 49, pitches: ['fastball', 'fork'], arm: 46, fielding: 56, speed: 50, role: 'starter' }
          ]
        },
        development: {
          batters: [
            { id: 'sackstars-r25-4', name: '天野 誠', number: 100, position: 'LF', bats: 'R', meet: 32, power: 37, speed: 47, arm: 58, fielding: 56 }
          ],
          pitchers: [
            { id: 'sackstars-r25-5', name: '宮本 啓介', number: 101, throws: 'L', velocity: 141, control: 38, stamina: 72, breaking: 43, pitches: ['fastball', 'fork'], arm: 57, fielding: 49, speed: 33, role: 'starter' }
          ]
        }
      },
      // DH は外国人のウィルソン、三塁は雲井。釘宮はまだ金ノダンク。開幕投手は乙部で、鍋島（シーズン後に FA でオネタールへ）もいた。
      swaps: [
        { out: 'sks-15', name: '霧生 遥斗' },
        { out: 'sks-p10', name: '早坂 文哉' },
        { out: 'sks-p9', name: 'アダムス', changes: { velocity: 156 } },
        { out: 'sks-16', name: 'ウィルソン', changes: { meet: 62, power: 82, speed: 40 } }
      ],
      transferred: [{ id: 'knd-p11', from: 'kanenodunk', number: 44, how: 'active-draft' }, { id: 'ont-p5', from: 'onetar', number: 45 }],
      absent: ['sackstars-new-foreign-1', 'sks-09', 'sks-d03', 'sks-fp3', 'sks-dp1', 'sks-p12', 'sks-d02', 'sks-fp8', 'sks-f03'],
      changes: {
        'sks-07': { meet: 70, power: 66 },
        'sks-08': { position: '3B' },
        'sks-p4': { control: 70, breaking: 74 }
      },
      lineup: ['sks-06', 'sks-10', 'sks-08', 'sks-05', 'sks-14', 'sks-11', 'sks-01', 'sks-16-2025', 'sks-13'],
      startingPitcher: 'sks-p6'
    },
    {
      team: 'merry',
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'merry-r25-1', name: '荻野 健吾', number: 44, position: 'LF', bats: 'R', meet: 41, power: 42, speed: 37, arm: 41, fielding: 44 },
            { id: 'merry-r25-2', name: '竹中 将太', number: 46, position: '2B', bats: 'R', meet: 42, power: 53, speed: 50, arm: 47, fielding: 63 }
          ],
          pitchers: [
            { id: 'merry-r25-3', name: '早川 浩二', number: 47, throws: 'R', velocity: 137, control: 51, stamina: 43, breaking: 47, pitches: ['fastball', 'fork'], arm: 59, fielding: 56, speed: 54, role: 'reliever' }
          ]
        },
        development: {
          batters: [
            { id: 'merry-r25-4', name: '中島 浩二', number: 100, position: '3B', bats: 'L', meet: 45, power: 34, speed: 75, arm: 42, fielding: 44 }
          ],
          pitchers: [
            { id: 'merry-r25-5', name: '秋山 哲也', number: 101, throws: 'R', velocity: 136, control: 43, stamina: 77, breaking: 46, pitches: ['fastball', 'curve'], arm: 48, fielding: 53, speed: 48, role: 'starter' }
          ]
        }
      },
      // 三塁は前田（シーズン後に FA でオネタールへ）、DH は葉山。開幕投手は湊川。
      swaps: [
        { out: 'mrk-12', name: '寺尾 祐介' },
        { out: 'mrk-p12', name: '篠原 康二' },
        { out: 'mrk-p14', name: 'ヤング', changes: { velocity: 155 } }
      ],
      transferred: [{ id: 'myg-14', from: 'manyama', number: 12, how: 'active-draft' }, { id: 'ont-09', from: 'onetar', number: 31, changes: { position: '3B' } }],
      absent: ['merry-new-foreign-1', 'merry-new-foreign-2', 'mrk-d02', 'mrk-fp2', 'mrk-f07', 'mrk-10', 'mrk-d03', 'mrk-dp1', 'mrk-fp8'],
      changes: {
        'mrk-09': { meet: 66, power: 72 },
        'mrk-15': { meet: 50 }
      },
      lineup: ['mrk-06', 'mrk-13', 'mrk-01', 'mrk-04', 'mrk-09', 'mrk-11', 'ont-09', 'mrk-15', 'mrk-05'],
      dh: 'mrk-05',
      startingPitcher: 'mrk-p2'
    },
    {
      team: 'kanenodunk',
      // シーズン後に戦力外になった2軍・育成の選手。
      minors: {
        farm: {
          batters: [
            { id: 'kanenodunk-r25-1', name: '松田 達也', number: 40, position: '3B', bats: 'L', meet: 50, power: 48, speed: 64, arm: 51, fielding: 62 }
          ],
          pitchers: [
            { id: 'kanenodunk-r25-2', name: '柳田 竜也', number: 44, throws: 'R', velocity: 137, control: 55, stamina: 44, breaking: 44, pitches: ['fastball', 'fork'], arm: 47, fielding: 54, speed: 42, role: 'reliever' },
            { id: 'kanenodunk-r25-3', name: '牛島 卓', number: 48, throws: 'R', velocity: 147, control: 39, stamina: 41, breaking: 44, pitches: ['fastball', 'curve'], arm: 40, fielding: 49, speed: 45, role: 'reliever' }
          ]
        },
        development: {
          batters: [
            { id: 'kanenodunk-r25-4', name: '岡崎 弘樹', number: 100, position: '3B', bats: 'L', meet: 39, power: 46, speed: 38, arm: 63, fielding: 43 }
          ],
          pitchers: [
            { id: 'kanenodunk-r25-5', name: '富田 敦', number: 101, throws: 'R', velocity: 140, control: 30, stamina: 42, breaking: 42, pitches: ['fastball', 'changeup'], arm: 46, fielding: 49, speed: 38, role: 'reliever' }
          ]
        }
      },
      // 二塁は釘宮（シーズン後にトレードでサックスへ）、DH は外国人のカブレラ。開幕投手は島村。
      swaps: [
        { out: 'knd-13', name: '高峰 正輝' },
        { out: 'knd-p14', name: '岡部 誠斗' },
        { out: 'knd-p12', name: 'モーガン', changes: { velocity: 156 } },
        { out: 'knd-16', name: 'カブレラ', changes: { meet: 60, power: 80 } }
      ],
      transferred: [{ id: 'sks-p12', from: 'sackstars', number: 49, how: 'active-draft' }, { id: 'sks-09', from: 'sackstars', number: 8, changes: { position: '2B' }, how: 'trade' }],
      absent: ['knd-d03', 'knd-fp4', 'knd-dp2', 'knd-p11', 'knd-d02', 'knd-fp8', 'knd-f03'],
      changes: {
        'knd-09': { meet: 72 },
        'knd-06': { meet: 60 }
      },
      lineup: ['knd-09', 'knd-12', 'knd-04', 'knd-11', 'knd-03', 'knd-15', 'knd-16-2025', 'sks-09', 'knd-07'],
      startingPitcher: 'knd-p4'
    }
  ],
  2026: [
    // 2026年のシーズンのあと：引退（departed）・戦力外（翌年の名簿にいない2軍・育成の選手）と首脳陣の入れ替え。2027年の名簿は teams.json（10月23日のドラフトで指名した選手は「球団-d26-順位」の id で2軍・育成に入れた）。
    {
      team: 'kanbu',
      // 今季限りで引退する2軍のベテラン（溝口・鶴岡）。
      // ミラーは退団し、争奪戦の末にスマーリンズへ。記事は手書き（core/lateNews.ts）なので、名簿の違いからは作らない（announced）。
      // 新外国人のロハス（中継ぎ）と、2023-24年に在籍したラレンディンガールとの再契約の記事も手書き。板垣は戦力外のあとスマーリンズへ、石田は現役ドラフトでサックスへ。
      departed: { 'kbt-f06': 'retire', 'kbt-fp1': 'retire' },
      transferred: [
        { id: 'kbt-16', from: 'kanbu', number: 9, how: 'fa', announced: true },
        { id: 'kbt-f01', from: 'kanbu', number: 48, how: 'release-signing' },
        { id: 'kbt-fp3', from: 'kanbu', number: 49, how: 'active-draft' },
        // 皐月はオネタールの河合との交換トレードでオネタールへ。記事は手書き。
        { id: 'kbt-09', from: 'kanbu', number: 29, how: 'trade', announced: true },
        // 牧瀬はメリーの滝口との交換トレードでメリーへ。記事は手書き。
        { id: 'kbt-10', from: 'kanbu', number: 56, how: 'trade', announced: true }
      ],
      announced: ['kbt-nf27-1', 'kbt-larendin'],
      manager: { stays: true, note: '今季は95勝47敗でリーグ優勝を果たし、ニーマシリーズも4連勝で制して日本一に輝いた。球団は手腕を高く評価し、来季も指揮を託す。' },
      // 2025年に三冠王を取ってメジャーへ移った渕野が、1年で戻ってくる。
      returning: [
        {
          name: '渕野 剛臣',
          role: '捕手',
          record: 'メジャーで323本塁打の',
          // 2025年（ミート・パワー130）から、それぞれ20上がった。ほかは2025年のまま。
          ability: { position: 'C', bats: 'R', meet: 150, power: 150, speed: 55, arm: 88, fielding: 80, limitBreak: true },
          body: [
            '渕野は2025年に寛ブの4番・正捕手として打率.418、88本塁打、231打点で三冠王に輝き、シーズン後に海外へ移った。',
            '移籍1年目の今季はメジャーで323本塁打を放ち、海の向こうでも規格外の打撃を見せつけた。ミート・パワーはいずれも2025年の130から20上がり、150になった。',
            '捕手も打てる長距離砲とあって、正捕手や4番打者を課題に抱える球団がこぞって調査を進めている。古巣の寛ブは駒井が正捕手に定着しているが、指名打者や一塁での起用も視野に復帰を強く望んでいる。'
          ],
          scouted: ['kanbu', 'manyama', 'jogawa', 'smarlins', 'maikai', 'kanenodunk', 'merry', 'onetar', 'sackstars'],
          // 提示額（推定、億円）。複数年の総額。ニーマ球界の相場はメジャーより日本に近いが、渕野だけは別格で、年平均25〜38億円と相場の数倍に跳ね上がった。
          offers: [
            { team: 'manyama', years: 10, total: 300 },
            { team: 'kanbu', years: 8, total: 280 },
            { team: 'jogawa', years: 7, total: 210 },
            { team: 'kanenodunk', years: 5, total: 190 },
            { team: 'merry', years: 6, total: 150 }
          ]
        }
      ]
    },
    {
      team: 'hanazakura',
      // 今季限りで引退する2軍のベテラン（野田）。
      departed: { 'hnz-fp2': 'retire' },
      // 有馬は FA で寛ブへ。記事は手書き（core/lateNews.ts）なので、名簿の違いからは作らない（announced）。
      transferred: [
        { id: 'hnz-04', from: 'hanazakura', number: 5, how: 'fa', announced: true },
        { id: 'hnz-p7', from: 'hanazakura', number: 57, how: 'active-draft' }
      ],
      // 有馬の抜けた一塁に、新外国人のベイカー（記事は手書き）。
      announced: ['hnz-nf27-1'],
      // かつての花桜のエース左腕。
      returning: [
        {
          name: '哉田 堅志',
          role: '先発投手',
          record: '元花桜のエース左腕・',
          ability: { throws: 'L', velocity: 160, control: 78, stamina: 145, breaking: 88, limitBreak: true },
          body: [
            '哉田はかつて花桜で先発ローテーションの柱を担った左腕。海外に渡り、メジャーのマウンドで経験を積んだ。',
            '先発の駒を求める球団が多く、古巣の花桜も復帰を視野に入れて調査を進めている。'
          ],
          scouted: ['hanazakura', 'smarlins', 'maikai', 'kanenodunk', 'merry', 'jogawa']
        }
      ]
    },
    {
      team: 'manyama',
      departed: { 'myg-fp3': 'retire' },
      transferred: [{ id: 'myg-fp6', from: 'manyama', number: 48, how: 'active-draft' }],
      // 新外国人のドミンゲス（先発）の記事は手書き。
      announced: ['myg-nf27-1'],
      manager: { stays: true, note: '今季は72勝65敗でリーグ3位。球団は若手の底上げを進めた手腕を評価し、来季も指揮を託す。' } },
    {
      team: 'maikai',
      departed: { 'tkc-fp4': 'retire', 'tkc-fp1': 'retire' },
      // 早川は金ノダンクの大野との交換トレードで金ノダンクへ（記事は手書き）。
      transferred: [{ id: 'tkc-f02', from: 'maikai', number: 44, how: 'active-draft' }, { id: 'tkc-07', from: 'maikai', number: 4, how: 'trade', announced: true }],
      manager: { stays: true, note: '今季は54勝86敗でリーグ5位に沈んだが、球団はチームの立て直しを任せ、来季も続投させる。' } },
    {
      team: 'facrom',
      // 今季限りで引退する2軍のベテラン（根本）。
      departed: { 'fcx-fp8': 'retire' },
      transferred: [
        { id: 'fcx-fp3', from: 'facrom', number: 106, how: 'release-signing' },
        { id: 'fcx-fp1', from: 'facrom', number: 41, how: 'active-draft' }
      ],
      manager: { note: '今季は70勝65敗でリーグ3位。契約満了を機に、今季限りでユニフォームを脱ぐ。', successor: '投手コーチとして投手陣の整備に手腕を発揮してきた。選手からの信頼も厚く、昇格が決まった。' }
    },
    {
      team: 'jogawa',
      // 今季限りで引退する2軍のベテラン（泉田・瑞木）。
      departed: { 'osw-f01': 'retire', 'osw-fp5': 'retire' },
      transferred: [
        { id: 'osw-f05', from: 'jogawa', number: 101, how: 'release-signing' },
        { id: 'osw-fp3', from: 'jogawa', number: 41, how: 'active-draft' }
      ],
      manager: { note: '今季は68勝69敗でリーグ4位。Aクラス入りを逃した責任を取り、辞任を申し入れた。', successor: '球団OBで、引退後は評論家として活動していた。現場への復帰は初めてとなる。' }
    },
    {
      team: 'smarlins',
      // 今季限りで引退する2軍のベテラン（生駒・藤田）。
      departed: { 'sml-fp2': 'retire', 'sml-fp3': 'retire' },
      transferred: [
        { id: 'sml-f05', from: 'smarlins', number: 49, how: 'release-signing' },
        { id: 'sml-f06', from: 'smarlins', number: 56, how: 'active-draft' }
      ],
      manager: { note: '今季は40勝95敗でリーグ最下位に沈み、成績不振の責任を取って辞任した。', successor: 'ヘッドコーチとして監督を支えてきた。チームの内情を知る人物として、立て直しを託された。' }
    },
    {
      team: 'kanenodunk',
      // 今季限りで引退する2軍のベテラン（藤井・工藤）。
      departed: { 'knd-f04': 'retire', 'knd-f07': 'retire' },
      // 大野はマイカイの早川との交換トレードでマイカイへ（記事は手書き）。
      transferred: [{ id: 'knd-fp6', from: 'kanenodunk', number: 48, how: 'active-draft' }, { id: 'knd-fp2', from: 'kanenodunk', number: 26, how: 'trade', announced: true }],
      manager: { note: '今季は55勝84敗でリーグ最下位。球団は体制の一新が必要と判断した。', successor: '他球団でコーチを歴任し、投手陣の再建に定評がある。' }
    },
    // 飯島はサックスの雲井との交換トレードでサックスへ（記事は手書き）。
    // ナローダン（2022・2023年ファクロム、2024年から神山国）は今季限りで現役を引退し、来季から神山国のブルペンコーチ。
    { team: 'kamiyama', departed: { 'kmy-fp1': 'retire', 'kmy-p14': 'retire' }, transferred: [{ id: 'kmy-fp4', from: 'kamiyama', number: 53, how: 'active-draft' }, { id: 'kmy-04', from: 'kamiyama', number: 1, how: 'trade', announced: true }] },
    // 鴻上は FA でメリーへ（記事は core/lateNews.ts）。
    // 指名打者には新外国人のハリス（記事は手書き）。
    {
      team: 'onetar',
      departed: { 'ont-f04': 'retire' },
      transferred: [
        { id: 'ont-01', from: 'onetar', number: 29, how: 'fa', announced: true },
        { id: 'manyama-r25-1', from: 'onetar', number: 101, how: 'release-signing' },
        { id: 'ont-fp5', from: 'onetar', number: 50, how: 'active-draft' },
        // 河合は寛ブの皐月との交換トレードで寛ブへ（背番号は29）。記事は手書き。
        { id: 'ont-fp6', from: 'onetar', number: 66, how: 'trade', announced: true }
      ],
      announced: ['ont-nf27-1']
    },
    // 能登は FA で金ノダンクへ。抜けた先発には新外国人のテイラー（どちらも記事は手書き）。
    {
      team: 'sackstars',
      departed: { 'sks-fp2': 'retire' },
      transferred: [
        { id: 'sks-p2', from: 'sackstars', number: 17, how: 'fa', announced: true },
        { id: 'sks-d03', from: 'sackstars', number: 103, how: 'release-signing' },
        { id: 'sks-fp5', from: 'sackstars', number: 49, how: 'active-draft' },
        // 雲井は神山国の飯島との交換トレードで神山国へ。記事は手書き。
        { id: 'sks-08', from: 'sackstars', number: 59, how: 'trade', announced: true }
      ],
      announced: ['sks-nf27-1']
    },
    // 滝口は寛ブの牧瀬との交換トレードで寛ブへ（記事は手書き）。
    { team: 'merry', departed: { 'mrk-fp1': 'retire' }, transferred: [{ id: 'mrk-fp6', from: 'merry', number: 43, how: 'active-draft' }, { id: 'mrk-f03', from: 'merry', number: 25, how: 'trade', announced: true }] }
  ]
};

/** その年のシーズン中に FA 権を取った選手（id）。domestic は国内 FA 権、overseas は海外 FA 権（国内は取得済み）。 */
export interface FaRight {
  id: string;
  kind: 'domestic' | 'overseas';
  /** シーズン後に獲得調査に動いている球団（id）。書けば、その記事も出る。 */
  scouted?: string[];
  /** シーズン後の決断：declare は権利の行使（FA 宣言）、stay は行使せずに残留。書けば、その記事も出る。 */
  decision?: 'declare' | 'stay';
  /** FA 宣言のあとに各球団が示した条件（推定。years 年で総額 total 億円）。宣言した球団の残留の条件も入れてよい。 */
  offers?: { team: string; years: number; total: number }[];
  /** 交渉の途中経過（まだ決まっていない）。favorite は最有力とみられる球団、stances は球団ごとの動き。 */
  talks?: { favorite: string; stances: { team: string; text: string }[] };
}
/**
 * シーズン中の FA 権の取得。出場選手登録の日数が規定に達した選手。
 * 若手（小池・青木・池上・三雲・久留米津）、移籍して間もない選手、権利を持っているベテランは入れない。
 */
export const FA_RIGHTS: Record<number, FaRight[]> = {
  2026: [
    { id: 'tkc-04', kind: 'domestic' },
    { id: 'tkc-p5', kind: 'domestic' },
    { id: 'osw-03', kind: 'overseas' },
    { id: 'osw-p5', kind: 'domestic' },
    { id: 'sml-01', kind: 'domestic' },
    { id: 'sml-p6', kind: 'domestic' },
    // 37本塁打の有馬には、一塁・長打力の補強を考える3球団が調査に動く。
    {
      id: 'hnz-04',
      kind: 'domestic',
      scouted: ['kanbu', 'manyama', 'jogawa'],
      decision: 'declare',
      // 本塁打王・打点王の二冠。花桜は残留の条件を示し、3球団がそれを上回る条件で迎えに行く。
      offers: [
        { team: 'hanazakura', years: 4, total: 16 },
        { team: 'manyama', years: 5, total: 22 },
        { team: 'kanbu', years: 4, total: 18 },
        { team: 'jogawa', years: 3, total: 13.5 }
      ],
      talks: {
        favorite: 'manyama',
        stances: [
          { team: 'manyama', text: '初交渉には鬼頭監督が自ら同席し、「来季は4番を任せたい」と直接伝えた。最も長い5年契約を示したことも評価されているとみられる。' },
          { team: 'kanbu', text: '渕野の復帰交渉と並行して交渉を進める。日本一の打線にさらに長距離砲を加えたい考えで、ジョガワと並んで年平均で最も高い条件を用意した。' },
          { team: 'jogawa', text: '新監督の静谷氏が「チームを変える一打を打てる選手」と高く評価。契約年数の上積みも検討している。' },
          { team: 'hanazakura', text: '残留を求めて条件の上積みを検討している。球団幹部は「チームの主砲。最後まで誠意を尽くす」と話す。' }
        ]
      }
    },
    { id: 'hnz-p1', kind: 'overseas' },
    // 二塁を打てる宇佐美には、二塁が課題の2球団。
    {
      id: 'kmy-02',
      kind: 'domestic',
      scouted: ['smarlins', 'onetar'],
      decision: 'declare',
      offers: [
        { team: 'smarlins', years: 3, total: 6 },
        { team: 'onetar', years: 2, total: 3.6 },
        { team: 'kamiyama', years: 3, total: 5.4 }
      ],
      talks: {
        favorite: 'smarlins',
        stances: [
          { team: 'smarlins', text: '新監督の潮見氏が「二遊間の要になってほしい」と評価。3年契約に加え、出来高の上積みも用意しているとみられる。' },
          { team: 'onetar', text: '二塁の補強を最優先に掲げるが、提示は2年契約にとどまる。年数の見直しも検討している。' },
          { team: 'kamiyama', text: '残留を求めて3年契約を提示。球団幹部は「内野の中心として欠かせない」と話す。' }
        ]
      }
    },
    { id: 'kmy-p6', kind: 'domestic' },
    { id: 'fcx-06', kind: 'overseas' },
    { id: 'fcx-p6', kind: 'domestic' },
    { id: 'kbt-01', kind: 'domestic' },
    { id: 'kbt-p3', kind: 'overseas' },
    // 一塁の白虎には4球団。花桜は有馬が抜けたときに備える。
    { id: 'myg-05', kind: 'domestic', scouted: ['hanazakura', 'jogawa', 'kanenodunk', 'merry'], decision: 'stay' },
    { id: 'myg-p2', kind: 'domestic' },
    // 22本塁打の捕手・鴻上は FA 宣言。正捕手が打てない3球団が手を挙げる（寛ブは駒井がいるので動かない）。
    {
      id: 'ont-01',
      kind: 'domestic',
      scouted: ['jogawa', 'merry', 'smarlins'],
      decision: 'declare',
      offers: [
        { team: 'merry', years: 4, total: 9 },
        { team: 'jogawa', years: 3, total: 7.5 },
        { team: 'smarlins', years: 3, total: 6.6 },
        { team: 'onetar', years: 3, total: 6 }
      ],
      talks: {
        favorite: 'merry',
        stances: [
          { team: 'merry', text: '唯一の4年契約を示し、正捕手として迎える方針を伝えた。初交渉では投手陣を引っ張る役割にも期待を寄せた。' },
          { team: 'jogawa', text: '静谷新監督が「打てる捕手は優勝に欠かせない」と話し、2度目の交渉の場を設ける予定。' },
          { team: 'smarlins', text: '最下位からの立て直しの柱として期待するが、条件の上積みには慎重な姿勢も見せる。' },
          { team: 'onetar', text: '残留を求めて交渉を続ける。若手捕手の育成役としても必要だと伝えている。' }
        ]
      }
    },
    { id: 'ont-p3', kind: 'domestic' },
    { id: 'sks-05', kind: 'overseas' },
    // 防御率2.36の先発・能登も FA 宣言。先発が足りない3球団が獲得へ。
    {
      id: 'sks-p2',
      kind: 'domestic',
      scouted: ['maikai', 'kanenodunk', 'smarlins'],
      decision: 'declare',
      offers: [
        { team: 'kanenodunk', years: 4, total: 11 },
        { team: 'maikai', years: 4, total: 10 },
        { team: 'sackstars', years: 4, total: 9.2 },
        { team: 'smarlins', years: 3, total: 8.4 }
      ],
      talks: {
        favorite: 'kanenodunk',
        stances: [
          { team: 'kanenodunk', text: '投手陣の再建に定評のある白金新監督が交渉に同席し、「開幕ローテーションの柱を任せたい」と伝えた。最も高い条件も評価されているとみられる。' },
          { team: 'maikai', text: '金ノダンクと同じ4年契約を示し、差は小さい。球団幹部が直接、熱心に思いを伝えている。' },
          { team: 'sackstars', text: '残留を求めて4年契約を提示。エースとしての役割を約束し、条件の上積みも検討している。' },
          { team: 'smarlins', text: '先発の補強を急ぐが、3年契約の提示にとどまっている。' }
        ]
      }
    },
    { id: 'mrk-09', kind: 'domestic' },
    { id: 'mrk-p5', kind: 'domestic' },
    { id: 'knd-11', kind: 'domestic' },
    { id: 'knd-p4', kind: 'domestic' }
  ]
};

/** その年の秋のドラフトの注目選手（指名されるまではどの球団にもいない）。stats は記事に書く成績、teams は1位指名を検討している（して、入札した）球団（id）。 */
export interface Prospect {
  name: string;
  /** 高校・大学・社会人の所属。 */
  school: string;
  /** 「右投手」「遊撃手」など。 */
  position: string;
  stats: string;
  note: string;
  teams: string[];
  /** ドラフト会議（10月23日）で交渉権を得た球団（id）。teams が2球団以上なら抽選で決まった。書けば、その記事も出る。 */
  won?: string;
}
export const DRAFT_PROSPECTS: Record<number, Prospect[]> = {
  2026: [
    { name: '霧島 蒼真', school: '創成大', position: '右投手', stats: '最速158キロ、リーグ通算28勝、防御率0.98', note: '大学球界ナンバーワン右腕。150キロ台後半の直球と縦に落ちるフォークで三振を奪う。', teams: ['smarlins', 'kanenodunk', 'maikai'], won: 'kanenodunk' },
    { name: '竜崎 大河', school: '明峰高', position: '遊撃手', stats: '高校通算64本塁打、打率.480、50メートル6秒0', note: '走攻守がそろった高校生の遊撃手。夏の全国大会では3試合連続で本塁打を放った。', teams: ['jogawa', 'manyama', 'merry'], won: 'jogawa' },
    { name: '葛城 隼人', school: '東邦製鉄', position: '左投手', stats: '最速152キロ、都市対抗で2完封', note: '社会人の即戦力左腕。制球の良さと試合をつくる力が光る。', teams: ['kanbu', 'sackstars'], won: 'sackstars' },
    { name: '天羽 颯', school: '帝都大', position: '中堅手', stats: 'リーグ通算61盗塁、打率.352、50メートル5秒7', note: 'リーグ記録の盗塁数を持つ俊足の外野手。守備範囲の広さも魅力。', teams: ['onetar', 'hanazakura'], won: 'hanazakura' },
    { name: '鳴海 湊', school: '北陵高', position: '捕手', stats: '二塁送球1.78秒、高校通算31本塁打', note: '強肩強打の高校生捕手。正捕手の育成を急ぐ球団の評価が高い。', teams: ['kamiyama', 'facrom'], won: 'kamiyama' }
  ]
};

/** 名簿を作った過去の年度（同じ年を何度も作り直さない）。 */
const built = new Map<number, TeamData[]>();

/** その年度の球団。いまのシーズンならそのまま。 */
export function teamsOf(year: number, teams: TeamData[]): TeamData[] {
  if (year === SEASON_YEAR) return teams;
  if (archived.has(year)) return archived.get(year)!;
  if (year === 2026) return teams2026;
  const past = PAST_ROSTERS[year];
  if (!past) return teams;
  if (!built.has(year)) built.set(year, pastTeams(year, past));
  return built.get(year)!;
}

/** その年度の名簿があるか（いまのシーズン、オフシーズンで進めた年、2026年、PAST_ROSTERS で作る年）。 */
export const hasRoster = (year: number) => year === SEASON_YEAR || archived.has(year) || year === 2026 || !!PAST_ROSTERS[year];

/**
 * 次に名簿のある年（2025年なら2026年終了時の名簿、2024年なら2025年、2020年なら2024年の名簿）から、さかのぼった名簿を作る。
 * 間の年の入れ替えはまとめて書く（2020年の swaps・absent は、2024年までの4年分）。
 */
function pastTeams(year: number, past: PastRoster[]): TeamData[] {
  const later = Object.keys(PAST_ROSTERS).map(Number).filter((y) => y > year && y < 2026).sort((a, b) => a - b)[0];
  const next = later ? teamsOf(later, teams2026) : teams2026;
  // その年のあとに戦力外となった選手の id（「球団-r25-」）。
  const released = `-r${year % 100}-`;
  return next.map((team) => {
    let t = team;
    const r = past.find((x) => x.team === t.id);
    if (!r) return t;
    t = changePlayers(swapPlayers(year, t, r.swaps ?? []), r.changes ?? {});
    const hurt = new Map((r.injured ?? []).map((x) => [x.id, x.days]));
    // 戦力外となって翌年ほかの球団へ移った選手は、移籍先のその年の名簿には入れない。
    const here = (p: { id: string }) => !r.absent?.includes(p.id) && (!p.id.includes(released) || p.id.startsWith(`${t.id}${released}`));
    const moved = (r.transferred ?? []).map((x) => ({ ...playerOf(next, x.from, x.id), ...x.changes, number: x.number }));
    const isPitcher = (p: Batter | Pitcher): p is Pitcher => 'velocity' in p;
    const up = new Set(r.promoted ?? []);
    // 翌年の故障は、その年には関係ない。
    const promoted = [...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? [])].filter((p) => up.has(p.id)).map(({ injured: _, ...p }) => p as Batter | Pitcher);
    t = { ...t, farm: t.farm && { batters: t.farm.batters.filter((p) => !up.has(p.id)), pitchers: t.farm.pitchers.filter((p) => !up.has(p.id)) } };
    const batters = [...t.batters, ...(r.batters ?? []), ...moved.filter((p) => !isPitcher(p)), ...promoted.filter((p) => !isPitcher(p))].filter(here) as Batter[];
    const pitchers = [...t.pitchers, ...(r.pitchers ?? []), ...moved.filter(isPitcher), ...promoted.filter(isPitcher)].filter(here);
    const out = <P extends { id: string }>(list: P[]) => list.filter((p) => hurt.has(p.id)).map((p) => ({ ...p, injured: hurt.get(p.id) }));
    const minor = (key: 'farm' | 'development') => ({ batters: [...(t[key]?.batters ?? []), ...(r.minors?.[key]?.batters ?? [])], pitchers: [...(t[key]?.pitchers ?? []), ...(r.minors?.[key]?.pitchers ?? [])] });
    t = { ...t, farm: minor('farm'), development: minor('development') };
    const active = pitchers.filter((p) => !hurt.has(p.id));
    // 開幕投手が故障なら、ほかの先発の先頭が投げる。
    const opener = r.startingPitcher ?? t.startingPitcher;
    const startingPitcher = hurt.has(opener) ? (active.find((p) => roleOf(p) === 'starter') ?? active[0]).id : opener;
    return {
      ...t,
      batters: batters.filter((b) => !hurt.has(b.id)),
      pitchers: active,
      lineup: r.lineup ?? t.lineup,
      dh: r.dh ?? (t.dh && (r.lineup ?? t.lineup).includes(t.dh) ? t.dh : undefined),
      staff: r.managerName ? [{ ...t.staff[0], name: r.managerName }, ...t.staff.slice(1)] : t.staff,
      startingPitcher,
      farm: { batters: [...out(batters), ...(t.farm?.batters ?? []).filter(here)], pitchers: [...out(pitchers), ...(t.farm?.pitchers ?? []).filter(here)] },
      ...(t.development && { development: { batters: t.development.batters.filter(here), pitchers: t.development.pitchers.filter(here) } })
    };
  });
}

/** 翌年の名簿（1軍・2軍・育成のどこでも）にいる選手。 */
function playerOf(next: TeamData[], team: string, id: string): Batter | Pitcher {
  const t = next.find((x) => x.id === team);
  const all = t ? [...t.batters, ...t.pitchers, ...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? []), ...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])] : [];
  const p = all.find((x) => x.id === id);
  if (!p) throw new Error(`${team} に ${id} がいない`);
  return p;
}

/** 今もいる選手の、その年の能力・守備位置にする（1軍・2軍・育成のどこでも）。 */
function changePlayers(t: TeamData, changes: Record<string, Partial<Batter & Pitcher>>): TeamData {
  if (!Object.keys(changes).length) return t;
  const change = <P extends { id: string }>(list: P[]): P[] => list.map((p) => (changes[p.id] ? ({ ...p, ...changes[p.id] } as P) : p));
  const squad = (q: TeamData['farm']) => q && { batters: change(q.batters), pitchers: change(q.pitchers) };
  return {
    ...t,
    batters: change(t.batters),
    pitchers: change(t.pitchers),
    ...(t.farm && { farm: squad(t.farm) }),
    ...(t.development && { development: squad(t.development) })
  };
}

/** 入れ替えの選手を、out の枠（1軍・2軍・育成のどこでも、打順・開幕投手も）に入れる。 */
function swapPlayers(year: number, t: TeamData, swaps: Swap[]): TeamData {
  if (!swaps.length) return t;
  const id = (x: string) => (swaps.some((s) => s.out === x) ? swappedId(year, x) : x);
  const swap = <P extends { id: string; number: number }>(list: P[]): P[] =>
    list.map((p) => {
      const s = swaps.find((x) => x.out === p.id);
      return s ? ({ ...p, ...s.changes, id: swappedId(year, p.id), name: s.name, number: s.number ?? p.number } as P) : p;
    });
  const squad = (q: TeamData['farm']) => q && { batters: swap(q.batters), pitchers: swap(q.pitchers) };
  return {
    ...t,
    batters: swap(t.batters),
    pitchers: swap(t.pitchers),
    lineup: t.lineup.map(id),
    ...(t.dh && { dh: id(t.dh) }),
    startingPitcher: id(t.startingPitcher),
    ...(t.farm && { farm: squad(t.farm) }),
    ...(t.development && { development: squad(t.development) })
  };
}

/** その年の成績の表で、入れ替えた枠の成績を、その年だけいた選手のものにする（out の行を新しい id へ移す）。 */
export function renameSwapped<L>(year: number, rec: Record<string, L>): Record<string, L> {
  const swaps = (PAST_ROSTERS[year] ?? []).flatMap((r) => r.swaps ?? []);
  if (!swaps.length) return rec;
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [swaps.some((s) => s.out === k) ? swappedId(year, k) : k, v]));
}

/** いまのシーズン（ペナントに数える試合）か。 */
export const isCurrentSeason = (year: number) => year === SEASON_YEAR;
