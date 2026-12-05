// 12球団の選手・首脳陣を自動生成して src/data/teams.json に書き出す。
//   node scripts/generate-teams.ts        （既定の種 2027）
//   node scripts/generate-teams.ts 42     （種を変えると別の選手・別の強さになる）
// 球団の名前・色は CLUBS に書く。選手の名前は12球団で重ならない。能力は守備位置・役割ごとの目安に、球団の強さと個人差を足して決める。
import { writeFileSync } from 'node:fs';
import { Rng } from '../src/core/rng.ts';
import { parseTeams, type Batter, type Pitcher, type StaffMember, type TeamColors, type TeamData } from '../src/core/teams.ts';
import type { LineupPosition, PitchType } from '../src/core/types.ts';

export const LEAGUES = ['サンライズ・リーグ', 'サンセット・リーグ'] as const;

interface Club {
  id: string;
  name: string;
  nameJa: string;
  shortName: string;
  abbr: string;
  league: (typeof LEAGUES)[number];
  colors: TeamColors;
}

export const CLUBS: Club[] = [
  { id: 'morino', name: 'Morino Foxies', nameJa: '森野フォクシーズ', shortName: '森野', abbr: 'MRF', league: LEAGUES[0], colors: { primary: '#3f8f2f', secondary: '#a4d65e', uniform: '#f6faf2', cap: '#2e6b22' } },
  { id: 'benisaka', name: 'Benisaka Bears', nameJa: '紅坂ベアーズ', shortName: '紅坂', abbr: 'BSB', league: LEAGUES[0], colors: { primary: '#c8102e', secondary: '#1a1a1a', uniform: '#fdf6f0', cap: '#1a1a1a' } },
  { id: 'shiomi', name: 'Shiomi Sailors', nameJa: '潮見セイラーズ', shortName: '潮見', abbr: 'SMS', league: LEAGUES[0], colors: { primary: '#a9dcf2', secondary: '#4a8db7', uniform: '#f9fdff', cap: '#a9dcf2' } },
  { id: 'sakuraba', name: 'Sakuraba Rabbits', nameJa: '桜庭ラビッツ', shortName: '桜庭', abbr: 'SRB', league: LEAGUES[0], colors: { primary: '#c48a9a', secondary: '#6e3550', uniform: '#fcf7f8', cap: '#c48a9a' } },
  { id: 'tetsumine', name: 'Tetsumine Condors', nameJa: '鉄嶺コンドルズ', shortName: '鉄嶺', abbr: 'TMC', league: LEAGUES[0], colors: { primary: '#f2c300', secondary: '#1f2a44', uniform: '#fffdf3', cap: '#f2c300' } },
  { id: 'aoto', name: 'Aoto Volts', nameJa: '青都ボルツ', shortName: '青都', abbr: 'AOV', league: LEAGUES[0], colors: { primary: '#0a1a4a', secondary: '#b8c2d6', uniform: '#eef1f7', cap: '#0a1a4a' } },
  { id: 'hirono', name: 'Hirono Lynxes', nameJa: '広野リンクス', shortName: '広野', abbr: 'HRL', league: LEAGUES[1], colors: { primary: '#dca212', secondary: '#1a1a1a', uniform: '#fffaf0', cap: '#1a1a1a' } },
  { id: 'hoshigaoka', name: 'Hoshigaoka Owls', nameJa: '星ヶ丘オウルズ', shortName: '星ヶ丘', abbr: 'HGO', league: LEAGUES[1], colors: { primary: '#121214', secondary: '#a8862a', uniform: '#e9e8e4', cap: '#121214' } },
  { id: 'jonan', name: 'Jonan Otters', nameJa: '城南オッターズ', shortName: '城南', abbr: 'JNO', league: LEAGUES[1], colors: { primary: '#26b5c0', secondary: '#0e4d5a', uniform: '#f7fcfc', cap: '#0e4d5a' } },
  { id: 'sakyu', name: 'Sakyu Comets', nameJa: '砂丘コメッツ', shortName: '砂丘', abbr: 'SKC', league: LEAGUES[1], colors: { primary: '#f0eee6', secondary: '#e0b13a', uniform: '#ffffff', cap: '#f0eee6' } },
  { id: 'yumemidai', name: 'Yumemidai Squirrels', nameJa: '夢見台スクワラルズ', shortName: '夢見台', abbr: 'YMS', league: LEAGUES[1], colors: { primary: '#ae7a2c', secondary: '#4a2f1c', uniform: '#fdf8ef', cap: '#4a2f1c' } },
  { id: 'kogane', name: 'Kogane Raccoons', nameJa: '黄金ラクーンズ', shortName: '黄金', abbr: 'KGR', league: LEAGUES[1], colors: { primary: '#d0b35c', secondary: '#1c1c1c', uniform: '#fbf8ef', cap: '#d0b35c' } }
];

// 名前の材料。ありふれた名字は少なめにしている。
const SURNAMES = `朝霧 雨宮 綾瀬 嵐山 伊吹 岩城 鵜飼 卯月 打越 浦部 江波 榎本 大槻 大鳥 尾関 柏葉 春日井 片桐 鹿野 神楽 唐沢 川瀬 菊川 木暮 桐生 久遠 楠木 九条 国見 熊谷 倉科 栗林 黒沼 東風谷 駒ヶ嶺 才賀 榊 佐久間 笹倉 颯田 鮫島 椎名 志賀 篠宮 柴崎 島袋 下柳 白鳥 新城 菅生 鈴鹿 瀬戸口 千石 外園 高嶺 鷹取 滝沢 竹ノ内 多々良 立花 辰巳 楯岡 千早 月岡 柘植 津島 鶴見 天童 東堂 十和田 戸叶 富樫 豊島 鳥羽 那珂 長嶺 七瀬 鍋島 南雲 錦戸 丹羽 沼尻 根岸 野々宮 羽生 葉山 速水 半田 比嘉 氷室 平良 蛭田 深町 吹石 舟木 古谷 北条 穂積 真壁 槇原 真田 間宮 円山 御影 三雲 水城 御堂 南野 宮城 三好 武藤 村雨 望月 桃井 八雲 矢吹 柳生 山吹 結城 湯浅 由良 横溝 吉良 米倉 六車 若狭 鷲尾 渡会 相沢 青柳 赤羽 秋月 芦田 東雲 安住 天野 綾部 粟津 生田 石動 磯貝 市来 一ノ瀬 稲葉 犬飼 今泉 入江 岩見 植草 臼井 内海 宇野 梅津 江口 海老原 遠野 大河内 鳳 小笠原 荻野 奥寺 長船 小野寺 折原 甲斐 筧 葛城 香取 金城 鏑木 上条 亀井 神田 岸辺 北見 木場 京極 霧島 草薙 久住 国枝 久米 蔵本 黒川 桑原 郡司 小早川 古賀 小杉 五島 小日向 権藤 西條 坂上 相良 桜木 佐竹 里見 沢渡 三条 塩谷 重松 宍戸 品川 島津 下地 白洲 城戸 新堂 陣内 末永 杉浦 須賀 諏訪 関口 瀬川 仙道 曽我 園田 高峰 宝田 田川 竜崎 舘 玉置 檀 津田 土橋 筒井 坪内 寺岡 遠山 時任 徳永 冨岡 友部 中条 永瀬 長門 名取 浪岡 成瀬 新見 西島 二宮 沼田 野上 萩尾 蓮見 長谷部 畑中 八田 花房 浜辺 早瀬 原口 春名 坂東 東山 樋渡 姫野 平賀 広瀬 深沢 福留 藤代 二見 舟橋 古館 別所 保科 細川 堀内 本庄 前園 真崎 増井 松葉 黛 丸岡 三上 溝口 三田村 皆川 嶺 美濃部 宮園 三輪 向井 室井 毛利 元木 籾山 諸星 八木沢 薬師寺 矢島 柳沢 山県 弓削 横峯 依田 若松 和久井 鷲見`.split(/\s+/);
const GIVEN = `蒼 碧 朝陽 旭 篤史 敦也 綾人 歩 郁也 一輝 樹 壱成 一真 伊織 海斗 魁 楓 和真 克己 叶多 奏太 要 寛太 岳 匡平 恭介 響 銀次 啓吾 慶太 健吾 剛 煌 光希 豪 虎太郎 琥珀 才人 朔 桜介 颯 颯真 悟 慧 獅童 静馬 七生 柊 駿 隼人 俊介 庄吾 丈 晋作 仁 迅 新太 涼 澄人 青葉 晴 誠吾 星哉 瀬名 惣一 壮真 創 大河 大輝 泰成 鷹也 拓海 匠 武蔵 達郎 環 千明 智哉 宙 司 椿 鉄平 輝 天馬 斗真 透 時生 徳馬 虎鉄 直哉 渚 凪 夏樹 七海 稔 遥斗 遼 陽向 光 彪 秀明 英寿 響也 風真 楓雅 文哉 冬馬 平馬 鳳介 誠 将 雅也 真尋 湊 岬 碧斗 睦 宗一郎 恵太 元気 康平 大和 勇吾 悠真 雄大 侑 弓弦 洋平 頼人 雷 嵐 陸 理人 龍之介 亮 凛 琉生 玲央 礼 蓮 朗 航 亘 一平 栄斗 慎吾 大吾 創真 竜也 晃 克也 和樹 正宗 光太郎 卓也 達也 秀人 幸成 啓介 弘樹 照 銀河 研人 京介 千里 十和 那智 比呂 未来 有希 由宇`.split(/\s+/);
const STAFF_GIVEN = `茂 勝彦 義信 幸雄 正典 敏夫 健一 博之 昌平 秀樹 達夫 康弘 伸行 孝之 浩一 和夫 隆司 克典 弘道 裕二 恒夫 清志 守 修 稔彦 健治 信二 公平 一郎 慎一 哲也 雅人 典之 剛志 義和 輝彦`.split(/\s+/);
const FOREIGN = `アルバレス バルデス ペーニャ カブレラ モリーナ ソト レイエス オルティス グリフィン マクレーン ハミルトン ブラッドリー フィッシャー オコナー ジェンキンス ウォルシュ スタントン クーパー ハリソン ローレンス ウェルズ モンロー パーカー ダンカン エリクソン ルンド ヤンセン ベタンコート セペダ メンドーサ カスティーヨ ビスカイーノ アキーノ ウレーニャ フランコ ゲレーロ イバニェス キンタナ サラサール トーレス ベラスケス ロサリオ サンタナ エスコバー ヌニェス オスナ パディーヤ シエラ テハダ アルシア デラクルス ブランコ コルデロ ハーパー ケリー マーフィー ブレナン オルセン ニールセン ホランド スペンサー ギブソン リード ターナー ホーキンス グラント ノートン ベネット コリンズ フォスター ドーソン`.split(/\s+/);

const STAFF_ROLES = ['監督', 'ヘッドコーチ', '投手コーチ', '打撃コーチ', '内野守備走塁コーチ', '外野守備走塁コーチ', 'バッテリーコーチ', '二軍監督'];

type FieldPos = Exclude<LineupPosition, 'DH' | 'P'>;
/** 守備位置ごとの能力の目安（ミート・パワー・走力・肩・守備）。 */
const PROFILE: Record<FieldPos, [number, number, number, number, number]> = {
  C: [52, 50, 40, 74, 70],
  '1B': [60, 70, 40, 58, 58],
  '2B': [62, 48, 70, 64, 74],
  '3B': [60, 64, 52, 72, 66],
  SS: [58, 48, 72, 76, 78],
  LF: [60, 64, 58, 60, 60],
  CF: [62, 50, 78, 70, 74],
  RF: [60, 66, 58, 78, 64]
};
const REGULARS: FieldPos[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
const BENCH: FieldPos[] = ['C', 'SS', '3B', 'CF', 'LF', 'RF', '2B'];
/** 変化球の出やすさ。 */
const BREAKING: [PitchType, number][] = [['slider', 20], ['curve', 19], ['fork', 17], ['cutter', 6], ['changeup', 6], ['twoseam', 5], ['knucklecurve', 3], ['palm', 3], ['shoot', 3]];

type Tier = 'star' | 'regular' | 'bench' | 'farm' | 'dev';
const TIER_BONUS: Record<Tier, number> = { star: 12, regular: 0, bench: -9, farm: -15, dev: -21 };

export function generateTeams(seed: number): TeamData[] {
  const rng = new Rng(seed);
  const r = () => rng.next();
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const gauss = (sd: number) => (r() + r() + r() - 1.5) * sd * 2;
  const clamp = (v: number, lo = 25, hi = 99) => Math.max(lo, Math.min(hi, Math.round(v)));
  const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)];
  const shuffle = <T>(list: T[]) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const used = new Set<string>();
  const uniqueName = (make: () => string) => {
    for (;;) {
      const n = make();
      if (!used.has(n)) {
        used.add(n);
        return n;
      }
    }
  };
  const jpName = () => uniqueName(() => `${pick(SURNAMES)} ${pick(GIVEN)}`);
  const staffName = () => uniqueName(() => `${pick(SURNAMES)} ${pick(STAFF_GIVEN)}`);
  const foreignName = () => uniqueName(() => pick(FOREIGN));
  // 球団の強さ（-1〜1）。種ごとに並びが変わる。
  const strength = shuffle(CLUBS.map((_, i) => -1 + (2 * i) / (CLUBS.length - 1)));

  return CLUBS.map((club, ci) => {
    const s = strength[ci];
    const numbers = new Set<number>();
    const takeNumber = (prefer: number[], pool: number[]) => {
      const n = [...shuffle(prefer), ...shuffle(pool)].find((x) => !numbers.has(x))!;
      numbers.add(n);
      return n;
    };
    const ALL = Array.from({ length: 70 }, (_, i) => i);
    const PITCHER_NUMBERS = [...Array.from({ length: 20 }, (_, i) => 11 + i), ...Array.from({ length: 29 }, (_, i) => 41 + i)];
    const BATTER_NUMBERS = [...Array.from({ length: 11 }, (_, i) => i), ...Array.from({ length: 10 }, (_, i) => 31 + i), ...Array.from({ length: 20 }, (_, i) => 44 + i)];
    const DEV_NUMBERS = Array.from({ length: 40 }, (_, i) => 101 + i);
    let serial = 0;
    const nextId = (kind: string) => `${club.id}-${kind}${String(++serial).padStart(2, '0')}`;
    const service = (tier: Tier) => ({ star: int(4, 14), regular: int(2, 12), bench: int(1, 10), farm: int(0, 5), dev: int(0, 2) })[tier];

    const batter = (pos: FieldPos, tier: Tier, o: { foreign?: boolean; dh?: boolean } = {}): Batter => {
      const [m, p, sp, a, f] = PROFILE[pos];
      const t = TIER_BONUS[tier];
      const team = s * 5;
      const power = o.foreign ? 8 : o.dh ? 6 : 0;
      const dev = tier === 'dev' || tier === 'farm';
      const b: Batter = {
        id: nextId(dev ? (tier === 'dev' ? 'db' : 'fb') : 'b'),
        name: o.foreign ? foreignName() : jpName(),
        number: tier === 'dev' ? takeNumber(DEV_NUMBERS, DEV_NUMBERS) : takeNumber(BATTER_NUMBERS, ALL),
        position: pos,
        bats: pos === 'C' || pos === 'SS' ? (r() < 0.8 ? 'R' : 'L') : r() < 0.58 ? 'R' : 'L',
        meet: clamp(m + t + team + gauss(6) - (o.foreign ? 3 : 0)),
        power: clamp(p + t + team + power + gauss(7)),
        speed: clamp(sp + t / 2 + gauss(7)),
        arm: clamp(a + t / 2 + gauss(6)),
        fielding: clamp(f + t / 2 + team / 2 + gauss(6) - (o.dh ? 6 : 0))
      };
      if (o.foreign) b.foreign = true;
      return b;
    };
    const pitcher = (role: NonNullable<Pitcher['role']>, tier: Tier, o: { foreign?: boolean; ace?: boolean } = {}): Pitcher => {
      const t = TIER_BONUS[tier] + (o.ace ? 10 : 0);
      const team = s * 5;
      const dev = tier === 'dev' || tier === 'farm';
      const k = role === 'starter' ? int(2, 4) : int(1, 3);
      const pitches: PitchType[] = ['fastball'];
      while (pitches.length < k + 1) {
        const total = BREAKING.reduce((n, [, w]) => n + w, 0);
        let x = r() * total;
        const pt = BREAKING.find(([, w]) => (x -= w) < 0)![0];
        if (!pitches.includes(pt)) pitches.push(pt);
      }
      const base = { starter: 148, reliever: 150, closer: 153 }[role];
      const p: Pitcher = {
        id: nextId(dev ? (tier === 'dev' ? 'dp' : 'fp') : 'p'),
        name: o.foreign ? foreignName() : jpName(),
        number: tier === 'dev' ? takeNumber(DEV_NUMBERS, DEV_NUMBERS) : takeNumber(o.ace ? [18] : PITCHER_NUMBERS, ALL),
        throws: r() < 0.3 ? 'L' : 'R',
        velocity: clamp(base + t / 4 + s * 2 + (o.foreign ? 2 : 0) + gauss(3.5), 136, 162),
        control: clamp(64 + t + team + gauss(7)),
        stamina: clamp((role === 'starter' ? 74 : role === 'closer' ? 46 : 42) + t / 3 + gauss(7)),
        breaking: clamp(64 + t + team + gauss(7)),
        pitches,
        arm: clamp(70 + gauss(7)),
        fielding: clamp(64 + gauss(8)),
        speed: clamp(52 + gauss(7)),
        role
      };
      if (o.foreign) p.foreign = true;
      return p;
    };
    const withService = <P extends Batter | Pitcher>(p: P, tier: Tier, rookie = false): P => (rookie ? { ...p, service: 0, rookie: true } : { ...p, service: p.foreign ? int(0, 3) : service(tier) });

    // 1軍の野手：8つの守備位置のレギュラー、指名打者（外国人の強打者）、控え7人。2人は主力。
    const stars = new Set(shuffle(REGULARS).slice(0, 2));
    const regulars = REGULARS.map((pos) => withService(batter(pos, stars.has(pos) ? 'star' : 'regular'), stars.has(pos) ? 'star' : 'regular'));
    const dh = withService(batter(pick<FieldPos>(['1B', 'LF', 'RF']), 'regular', { foreign: true, dh: true }), 'regular');
    const bench = BENCH.map((pos) => withService(batter(pos, 'bench'), 'bench'));
    // 1軍の投手：先発6（3番手は外国人）・中継ぎ8・抑え1。先頭はエース。
    const starters = Array.from({ length: 6 }, (_, i) => withService(pitcher('starter', i === 0 ? 'star' : 'regular', { ace: i === 0, foreign: i === 2 }), i === 0 ? 'star' : 'regular'));
    const relievers = Array.from({ length: 8 }, (_, i) => withService(pitcher('reliever', i < 3 ? 'regular' : 'bench'), i < 3 ? 'regular' : 'bench'));
    const closer = withService(pitcher('closer', 'star'), 'star');
    // 2軍：野手11・投手11（うち新人が野手2・投手3、外国人が野手1・投手1）。育成：野手4・投手4（新人が2人）。
    const farmPos: FieldPos[] = ['C', 'C', '1B', '2B', '3B', 'SS', 'SS', 'LF', 'CF', 'RF', '2B'];
    const farmBatters = farmPos.map((pos, i) => withService(batter(pos, 'farm', { foreign: i === 9 }), 'farm', i < 2));
    const farmPitchers = Array.from({ length: 11 }, (_, i) => withService(pitcher(i < 5 ? 'starter' : 'reliever', 'farm', { foreign: i === 10 }), 'farm', i < 3));
    const devBatters = (['C', 'SS', 'CF', '3B'] as FieldPos[]).map((pos, i) => withService(batter(pos, 'dev'), 'dev', i === 0));
    const devPitchers = Array.from({ length: 4 }, (_, i) => withService(pitcher(i < 2 ? 'starter' : 'reliever', 'dev'), 'dev', i === 0));

    // 打順：1番は足と打率、2番は打率、3・4・5番は長打、残りは打力の順。
    const hitting = (b: Batter) => b.meet + b.power;
    const order: Batter[] = [];
    const left = [...regulars, dh];
    const take = (score: (b: Batter) => number) => {
      const best = left.reduce((a, b) => (score(b) > score(a) ? b : a));
      left.splice(left.indexOf(best), 1);
      order.push(best);
    };
    take((b) => b.speed * 1.2 + b.meet);
    take((b) => b.meet * 1.5 + b.speed * 0.5);
    take(hitting);
    take((b) => b.power * 2 + b.meet);
    take(hitting);
    while (left.length) take(hitting);
    const lineup = order;

    const staff: StaffMember[] = STAFF_ROLES.map((role, i) => ({ role, name: staffName(), number: i === 0 ? int(77, 90) : 0 }));
    const staffNumbers = new Set([staff[0].number]);
    for (const m of staff.slice(1)) {
      let n: number;
      do n = int(70, 99);
      while (staffNumbers.has(n));
      staffNumbers.add(n);
      m.number = n;
    }
    staff[0].hook = pick(['quick', 'normal', 'patient'] as const);

    return {
      ...club,
      staff,
      batters: [...regulars, dh, ...bench],
      pitchers: [...starters, ...relievers, closer],
      lineup: lineup.map((b) => b.id),
      dh: dh.id,
      startingPitcher: starters[0].id,
      farm: { batters: farmBatters, pitchers: farmPitchers },
      development: { batters: devBatters, pitchers: devPitchers }
    };
  });
}

/** teams.json の書き方（球団ごとに複数行、選手は1行に1人）。 */
export function formatTeams(teams: TeamData[]): string {
  const line = (o: unknown) => JSON.stringify(o).replace(/^\{/, '{ ').replace(/\}$/, ' }').replace(/","/g, '", "').replace(/,"/g, ', "').replace(/":/g, '": ');
  const list = (items: unknown[], indent: string) => (items.length ? `[\n${items.map((x) => `${indent}  ${line(x)}`).join(',\n')}\n${indent}]` : '[]');
  const squad = (q: { batters: unknown[]; pitchers: unknown[] }, indent: string) => `{\n${indent}  "batters": ${list(q.batters, `${indent}  `)},\n${indent}  "pitchers": ${list(q.pitchers, `${indent}  `)}\n${indent}}`;
  const team = (t: TeamData) => {
    const i = '      ';
    const head = (['id', 'name', 'nameJa', 'shortName', 'abbr', 'league'] as const).map((k) => `${i}"${k}": ${JSON.stringify(t[k])}`);
    return `    {\n${[
      ...head,
      `${i}"colors": ${line(t.colors)}`,
      `${i}"staff": ${list(t.staff, i)}`,
      `${i}"batters": ${list(t.batters, i)}`,
      `${i}"pitchers": ${list(t.pitchers, i)}`,
      `${i}"lineup": ${JSON.stringify(t.lineup).replace(/,/g, ', ')}`,
      `${i}"dh": ${JSON.stringify(t.dh)}`,
      `${i}"startingPitcher": ${JSON.stringify(t.startingPitcher)}`,
      `${i}"farm": ${squad(t.farm!, i)}`,
      `${i}"development": ${squad(t.development!, i)}`
    ].join(',\n')}\n    }`;
  };
  return `{\n  "teams": [\n${teams.map(team).join(',\n')}\n  ]\n}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seed = Number(process.argv[2] ?? 2027);
  const teams = generateTeams(seed);
  const text = formatTeams(teams);
  parseTeams(JSON.parse(text));
  writeFileSync(new URL('../src/data/teams.json', import.meta.url), text);
  console.log(`種 ${seed} で12球団を書き出しました（選手 ${teams.reduce((n, t) => n + t.batters.length + t.pitchers.length + t.farm!.batters.length + t.farm!.pitchers.length + t.development!.batters.length + t.development!.pitchers.length, 0)}人）`);
}
