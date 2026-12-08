import { writeFileSync } from 'node:fs';
import { Rng } from '../src/core/rng.ts';
import { parseTeams, type Batter, type Pitcher } from '../src/core/teams.ts';
import { PITCH_TYPES } from '../src/core/types.ts';

/** 6球団（北から）。都道府県・旧国名に、その土地にちなんだ愛称をつける。実在の球団・クラブと同じ名前は避けている。 */
const clubs = [
  ['akita', 'Akita Ogres', '秋田オーガーズ', '秋田', 'AKO', '#a3262a', '#f0c75e'],
  ['shinshu', 'Shinshu Snow Monkeys', '信州スノーモンキーズ', '信州', 'SSM', '#2f5d8a', '#f2b8a8'],
  ['suruga', 'Suruga Tunas', '駿河ツナーズ', '駿河', 'SRT', '#14365e', '#8fd0e8'],
  ['kyoto', 'Kyoto Tengus', '京都テングース', '京都', 'KYT', '#5b2c7a', '#d9b45a'],
  ['tosa', 'Tosa Katsuos', '土佐カツオーズ', '土佐', 'TSK', '#1f7a5a', '#f2d24b'],
  ['satsuma', 'Satsuma Volcanoes', '薩摩ボルケーノズ', '薩摩', 'SMV', '#3a3236', '#f26b21'],
];

const familyNames = '青垣 朝比奈 綾瀬 伊佐木 一ノ瀬 犬飼 岩代 魚住 雨宮 梅園 榎並 大戸 奥津 音羽 風見 片桐 葛城 金春 神楽 川代 如月 桐谷 久賀 倉科 黒羽 香月 小鳥遊 小早川 斎賀 早乙女 篠宮 白峰 新堂 水月 杉森 涼風 瀬尾 高辻 立浪 椿 寺杣 遠峰 鴇田 常盤 鳥海 鳴海 新見 錦織 禰津 野々宮 蓮見 花房 春日井 火野 久遠 日比野 氷室 深見 藤代 二神 船越 宝生 星名 真柴 松浦 水城 御影 三澤 美濃宮 宮瀬 向坂 八神 矢代 柳瀬 雪平 結城 弓削 和久井'.split(' ');
const givenNames = '蒼玄 朔弥 遥士 碧斗 絃哉 伊吹 岳臣 佳月 圭吾 玄馬 航玖 晃之 凌路 修吾 柊成 朱鷺 士弥 泉輝 昴流 宗史 泰景 澄也 大河 千紘 哲弦 透理 直生 凪人 望海 一颯 日向 緋色 文弥 月緒 柾季 翠司 湊介 幹久 宗篤 泰杜 夕晴 雄玄 柚一 理久 凛平 玲吾 蓮二 路生 和弦 亘朗'.split(' ');
const imports = ['アルバレス', 'コルテス', 'モラレス', 'バルデス', 'サンタナ', 'オルティス', 'セラーノ', 'メディナ', 'ソリアーノ', 'ペラルタ', 'バウティスタ', 'ロサレス', 'マッケイ', 'カーライル', 'マードック', 'ブレナン', 'ハーグリーブス', 'ソーン', 'ウォルシュ', 'ケラハー', 'オールブライト', 'ディラード', 'カリントン', 'アーチボルド', 'マテオ', 'ロルダン', 'イバラ', 'アギラール', 'ロチャ', 'フェレイラ', 'カブラル', 'ルセロ', 'ソラーノ', 'カマチョ', 'リバス', 'アルメイダ', 'ラモント', 'ケンドリック', 'ハドリー', 'マッキントッシュ', 'ベントリー', 'チャドウィック', 'モントローズ', 'コルヴィル', 'グリーソン', 'マッケンジー', 'ウォルコット', 'エリントン'];
const roles = ['監督', 'ヘッドコーチ', '投手コーチ', '打撃コーチ', '内野守備走塁コーチ', '外野守備走塁コーチ', 'バッテリーコーチ', '二軍監督'];
const positions: Batter['position'][] = ['CF', '2B', 'RF', '1B', 'CF', '3B', 'LF', 'SS', 'C', 'C', '1B', '2B', '3B', 'SS', 'LF', 'RF'];

/** 6球団で1つのリーグ。 */
const LEAGUE_NAME = '列島リーグ';

// 既定のシードは、6球団の打線・先発の力の差が小さくなるものを選んである。
const seed = Number(process.argv[2] ?? 2049);
if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new Error('シードは 1〜4294967295 の整数を指定してください');
const rng = new Rng(seed);
const int = (min: number, max: number) => Math.floor(rng.range(min, max + 1));
const names = familyNames.flatMap((family) => givenNames.map((given) => `${family} ${given}`));
function draw<T>(list: T[]): T {
  return list.splice(int(0, list.length - 1), 1)[0];
}

const teams = clubs.map(([id, name, nameJa, shortName, abbr, primary, secondary]) => {
  let playerIndex = 0;
  const numbers = Array.from({ length: 70 }, (_, i) => i + 1);
  const person = (development = false) => {
    playerIndex++;
    return { id: `${id}-g${seed}-${playerIndex}`, name: draw(names), number: development ? 100 + playerIndex : draw(numbers) };
  };
  const batter = (position: Batter['position'], level: number): Batter => ({
    ...person(level === -12), position, bats: rng.next() < 0.32 ? 'L' : 'R',
    meet: int(47, 77) + level, power: int(position === 'C' ? 42 : 49, 79) + level,
    speed: int(41, 85) + level, arm: int(51, 82) + level, fielding: int(51, 81) + level
  });
  const pitcher = (role: NonNullable<Pitcher['role']>, level: number): Pitcher => {
    const breakingPitches = PITCH_TYPES.filter((pitch) => pitch !== 'fastball');
    return {
      ...person(level === -12), role, throws: rng.next() < 0.28 ? 'L' : 'R',
      velocity: int(141, 154) + Math.trunc(level / 3), control: int(47, 78) + level,
      stamina: role === 'starter' ? int(69, 89) + level : int(34, 59) + level,
      breaking: int(50, 79) + level, pitches: ['fastball', ...Array.from({ length: int(1, 3) }, () => draw(breakingPitches))],
      speed: int(35, 61), arm: int(63, 88), fielding: int(43, 72)
    };
  };
  const batters = positions.map((position, i) => batter(position, i < 9 ? 8 : 0));
  const pitchers = Array.from({ length: 14 }, (_, i) => pitcher(i < 6 ? 'starter' : i === 13 ? 'closer' : 'reliever', i === 0 ? 9 : 2));
  for (const p of [batters[3], pitchers[13], batters[15], pitchers[12]]) {
    p.name = draw(imports);
    p.foreign = true;
  }
  // アンダースローはめったにいないので、土佐と薩摩の中継ぎに1人ずつ必ず入れる。
  if (id === 'tosa' || id === 'satsuma') pitchers[9].form = { slot: 'submarine' };
  const farm = {
    batters: positions.slice(0, 13).map((position) => batter(position, -6)),
    pitchers: Array.from({ length: 9 }, (_, i) => pitcher(i < 5 ? 'starter' : 'reliever', -6))
  };
  const development = {
    batters: positions.slice(5, 9).map((position) => batter(position, -12)),
    pitchers: Array.from({ length: 4 }, (_, i) => pitcher(i < 2 ? 'starter' : 'reliever', -12))
  };
  return {
    id, name, nameJa, shortName, abbr, league: LEAGUE_NAME,
    colors: { primary, secondary, uniform: '#f7f5ef', cap: primary },
    staff: roles.map((role, i) => ({ role, name: draw(names), number: 80 + i })),
    batters, pitchers, farm, development,
    lineup: batters.slice(0, 9).map((p) => p.id), dh: batters[4].id, startingPitcher: pitchers[0].id
  };
});
const data = { teams };
parseTeams(data);
writeFileSync(new URL('../src/data/teams.json', import.meta.url), JSON.stringify(data, null, 2) + '\n');
