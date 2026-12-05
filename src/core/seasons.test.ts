import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { SEASON_YEAR } from './pennant.ts';
import { PAST_ROSTERS, seasonYears, swappedId, teamsOf } from './seasons.ts';
import { applyLineupEdit } from './lineupEdit.ts';
import { lineupOf, parseTeams } from './teams.ts';

const teams = parseTeams(raw);

test('いまのシーズンは球団データのまま、2025年は寛ブに渕野が戻り4番・捕手で出る', () => {
  assert.equal(seasonYears()[0], SEASON_YEAR);
  assert.equal(teamsOf(SEASON_YEAR, teams), teams);
  const kanbu = teamsOf(2025, teams).find((t) => t.id === 'kanbu')!;
  const order = lineupOf(kanbu);
  assert.equal(order[3].name, '渕野 剛臣');
  assert.equal(order[3].position, 'C');
  const returned = teams.find((t) => t.id === 'kanbu')!.batters.find((b) => b.name === '渕野 剛臣')!;
  assert.equal(returned.meet, order[3].meet + 20);
  assert.equal(returned.power, order[3].power + 20);
  for (const key of ['speed', 'arm', 'fielding'] as const) assert.equal(returned[key], order[3][key]);
  // DH はフレッティーで、ミラーはまだいない。
  assert.equal(order[6].name, 'フレッティー');
  assert.ok(![...kanbu.batters, ...kanbu.farm!.batters].some((b) => b.name === 'ミラー'));
  // 右翼は井崎で、川鷺は控え（代打）。
  assert.equal(order[4].name, '井崎 涼介');
  assert.ok(!order.some((b) => b.name === '川鷺 尤輔') && kanbu.batters.some((b) => b.name === '川鷺 尤輔'));
  // エースの風嵐は故障で2軍にいて、開幕投手はほかの先発。
  assert.ok(!kanbu.pitchers.some((p) => p.name === '風嵐 柊弥'));
  assert.ok(kanbu.farm!.pitchers.find((p) => p.name === '風嵐 柊弥')!.injured! > 0);
  assert.notEqual(kanbu.startingPitcher, 'kbt-p1');
  assert.ok(kanbu.pitchers.some((p) => p.id === kanbu.startingPitcher));
});

test('2026年の名簿は2027年の変更から独立した練習試合用の名簿', () => {
  assert.deepEqual(seasonYears(), [2027, 2026, 2025, 2024, 2020]);
  const archived = teamsOf(2026, teams);
  assert.notEqual(archived, teams);
  // 2027年の打順が変わったのは、FA 移籍があった花桜・寛ブ（有馬）とオネタール・メリー（鴻上）、ミラーが入ったスマーリンズだけ。
  // 花桜（ベイカー）とオネタール（ハリス）は新外国人も打順に入った。2026年の花桜は4番が香山、5番が有馬のまま。
  // 12月のトレードで、オネタール（皐月）・神山国（雲井）・サックス（飯島）・金ノダンク（早川）も打順が変わった。
  const moved = new Set(['hanazakura', 'kanbu', 'onetar', 'merry', 'smarlins', 'kamiyama', 'sackstars', 'kanenodunk']);
  const others = (list: typeof teams) => list.filter((t) => !moved.has(t.id)).map((t) => t.lineup);
  assert.deepEqual(others(archived), others(teams));
  assert.deepEqual(archived.find((t) => t.id === 'hanazakura')!.lineup.slice(3, 5), ['hnz-kayama', 'hnz-04']);
  assert.ok(teams.find((t) => t.id === 'kanbu')!.lineup.includes('hnz-04'));
  assert.equal(archived.find((t) => t.id === 'kanbu')!.batters.some((b) => b.name === '渕野 剛臣'), false);
});

test('毎年の入れ替え：2025年は今いる選手の枠に、その年だけいた選手が同じ背番号・役割で入る', () => {
  const past = teamsOf(2025, teams);
  for (const r of PAST_ROSTERS[2025]) {
    const now = teams.find((t) => t.id === r.team)!;
    const then = past.find((t) => t.id === r.team)!;
    const all = (t: typeof now) => [...t.batters, ...t.pitchers, ...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? []), ...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])];
    for (const sw of r.swaps ?? []) {
      const before = all(now).find((p) => p.id === sw.out)!;
      const after = all(then).find((p) => p.id === swappedId(2025, sw.out))!;
      assert.ok(after, `${sw.name} がいない`);
      assert.equal(after.name, sw.name);
      assert.equal(after.number, before.number);
      assert.ok(!all(then).some((p) => p.id === sw.out), `${before.name} は2025年にはまだいない`);
    }
    // 打順に入れ替えた選手がいれば、新しい id に置き換わっている。
    for (const id of then.lineup) assert.ok(then.batters.some((b) => b.id === id));
  }
});

test('過去の年度の球団も、球団データの決まり（背番号・打順・守備位置）を満たす', () => {
  for (const year of Object.keys(PAST_ROSTERS).map(Number)) {
    const past = teamsOf(year, teams);
    assert.doesNotThrow(() => parseTeams(Array.isArray(raw) ? past : { ...(raw as object), teams: past }), `${year}年の球団データがおかしい`);
  }
});

for (const year of [2024, 2025]) {
test(`${year}年：FA・トレードで移った選手は、前の球団にだけいる`, () => {
  const past = teamsOf(year, teams);
  const all = (t: (typeof past)[number]) => [...t.batters, ...t.pitchers, ...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? []), ...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])];
  for (const r of PAST_ROSTERS[year]) {
    for (const x of r.transferred ?? []) {
      const where = past.filter((t) => all(t).some((p) => p.id === x.id)).map((t) => t.id);
      assert.deepEqual(where, [r.team], `${x.id} は${year}年は ${r.team} にだけいる`);
    }
  }
});
}

for (const year of [2024, 2025]) {
test(`${year}年と${year + 1}年で、どの球団も NPB のように選手とスタメンが入れ替わっている`, () => {
  const [then, now] = [teamsOf(year, teams), teamsOf(year + 1, teams)];
  const names = (t: (typeof then)[number]) => new Set([...t.batters, ...t.pitchers, ...(t.farm?.batters ?? []), ...(t.farm?.pitchers ?? []), ...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])].map((p) => p.name));
  const starters = (t: (typeof then)[number]) => t.lineup.map((id) => t.batters.find((b) => b.id === id)!.name);
  let pitcherChanged = 0;
  for (const t26 of now) {
    const t25 = then.find((t) => t.id === t26.id)!;
    const [a, b] = [names(t25), names(t26)];
    const joined = [...b].filter((n) => !a.has(n)).length;
    const left = [...a].filter((n) => !b.has(n)).length;
    assert.ok(joined >= 5 && left >= 3, `${t26.shortName}：入団 ${joined}、退団 ${left}`);
    const lineupChanged = starters(t26).filter((n) => !starters(t25).includes(n)).length;
    assert.ok(lineupChanged >= 1, `${t26.shortName}：スタメンの入れ替わり ${lineupChanged}`);
    if (t25.startingPitcher !== t26.startingPitcher) pitcherChanged++;
  }
  assert.ok(pitcherChanged >= 5, `開幕投手が変わった球団 ${pitcherChanged}`);
});
}

test('福田は2025年も神山国の左翼手で、2026年の打順をそのまま使える', () => {
  const now = teamsOf(2026, teams).find((t) => t.id === 'kamiyama')!;
  const then = teamsOf(2025, teams).find((t) => t.id === 'kamiyama')!;
  const edit = { team: 'kamiyama', slots: lineupOf(now).map((b) => ({ id: b.id, pos: b.position })) };
  const { team, repaired } = applyLineupEdit(then, edit);
  assert.equal(repaired, 0);
  assert.equal(new Set(team.lineup).size, 9);
  for (const id of team.lineup) assert.ok(then.batters.some((b) => b.id === id));
  assert.ok(team.lineup.includes('kmy-18'));
});

test('2024年：寛ブは風嵐が開幕投手で、渕野は三冠王の前の年、川鷺が右翼の先発', () => {
  const kanbu = teamsOf(2024, teams).find((t) => t.id === 'kanbu')!;
  assert.equal(kanbu.startingPitcher, 'kbt-p1');
  assert.equal(kanbu.pitchers.find((p) => p.id === 'kbt-p1')!.injured, undefined);
  const order = lineupOf(kanbu);
  assert.equal(order[3].name, '渕野 剛臣');
  assert.ok(order[3].meet < 130);
  assert.equal(order[4].name, '川鷺 尤輔');
  // 郷田はこの年サックスターズにいた。
  assert.ok(!kanbu.batters.some((b) => b.name === '郷田 紬'));
  assert.ok(lineupOf(teamsOf(2024, teams).find((t) => t.id === 'sackstars')!).some((b) => b.name === '郷田 紬'));
  // 2025年の名簿は2024年を作ったあとも変わらない。
  assert.equal(teamsOf(2025, teams).find((t) => t.id === 'kanbu')!.startingPitcher !== 'kbt-p1', true);
});

test('2020年：2024年の名簿から4年さかのぼり、若手はまだいない', () => {
  const then = teamsOf(2020, teams);
  // 寛ブは井崎が4番の時代で、正捕手は青山。渕野はまだ控えの若手捕手。
  const kanbu = then.find((t) => t.id === 'kanbu')!;
  assert.equal(lineupOf(kanbu)[3].name, '井崎 涼介');
  assert.equal(lineupOf(kanbu)[7].name, '青山 悠真');
  assert.equal(lineupOf(kanbu)[7].position, 'C');
  assert.ok(!lineupOf(kanbu).some((b) => b.name === '渕野 剛臣') && kanbu.batters.some((b) => b.name === '渕野 剛臣'));
  assert.equal(lineupOf(kanbu)[5].name, 'トレンディーナ');
  // ジョガワの三鷹はまだ入団前で、その年だけいた堂島が遊撃を守る。
  const jogawa = then.find((t) => t.id === 'jogawa')!;
  assert.ok(!jogawa.batters.some((b) => b.name === '三鷹 疾風'));
  assert.equal(lineupOf(jogawa)[0].name, '堂島 誠');
});

test('2020年：灘木・川鷺はまだ寛ブに入団していない', () => {
  const kanbu = teamsOf(2020, teams).find((t) => t.id === 'kanbu')!;
  assert.ok(![...kanbu.pitchers, ...kanbu.farm!.pitchers, ...kanbu.development!.pitchers].some((p) => p.name === '灘木 英世'));
  assert.ok(![...kanbu.batters, ...kanbu.farm!.batters, ...kanbu.development!.batters].some((b) => b.name === '川鷺 尤輔'));
  assert.equal(lineupOf(kanbu)[4].name, '鷲見 豪');
  // サスンもまだいない。開幕投手はその枠の外国人パレント。
  assert.ok(!kanbu.pitchers.some((p) => p.name === 'サスン'));
  assert.equal(kanbu.pitchers.find((p) => p.id === kanbu.startingPitcher)!.name, 'パレント');
  assert.equal(kanbu.pitchers.find((p) => p.name === 'パレント')!.pitches.length, 10);
  assert.ok(teamsOf(2024, teams).find((t) => t.id === 'kanbu')!.pitchers.some((p) => p.name === '灘木 英世'));
});

test('2020年：理坂は寛ブの中継ぎで駆橋もいて、久留米津は万山のセットアッパー', () => {
  const past = teamsOf(2020, teams);
  const kanbu = past.find((t) => t.id === 'kanbu')!;
  assert.equal(kanbu.pitchers.find((p) => p.name === '理坂 友哉')!.role, 'reliever');
  assert.ok(kanbu.pitchers.some((p) => p.name === '駆橋 優'));
  const manyama = past.find((t) => t.id === 'manyama')!;
  assert.equal(manyama.pitchers.find((p) => p.name === '久留米津 煌')!.role, 'reliever');
  assert.ok(!past.find((t) => t.id === 'hanazakura')!.pitchers.some((p) => p.name === '久留米津 煌'));
});

test('2020年：神山国は長田監督で捕手は金井、スマーリンズは澤が捕手、ジョガワは井宮がスタメン、花桜は菊沢が1番', () => {
  const past = teamsOf(2020, teams);
  const team = (id: string) => past.find((t) => t.id === id)!;
  const catcher = (id: string) => lineupOf(team(id)).find((b) => b.position === 'C')!.name;
  assert.equal(team('kamiyama').staff[0].name, '長田 鋭治');
  assert.equal(team('kanbu').staff[0].name, '中本 昌平');
  assert.equal(catcher('kamiyama'), '金井 拓真');
  assert.equal(catcher('smarlins'), '澤 海人');
  assert.notEqual(team('smarlins').staff[0].name, '澤 海人');
  assert.ok(lineupOf(team('jogawa')).some((b) => b.name === '井宮 将吾'));
  assert.equal(lineupOf(team('hanazakura'))[0].name, '菊沢 颯');
  assert.ok(lineupOf(team('maikai')).some((b) => b.name === '来田野 快人'));
  // 監督を書いていない年・球団は、翌年の名簿の監督のまま。
  const manager = (year: number) => teamsOf(year, teams).find((t) => t.id === 'kamiyama')!.staff[0].name;
  assert.equal(manager(2024), manager(2025));
});

test('2026年の寛ブの既定スタメンは、1番中座から9番駒井まで', () => {
  const kanbu = teamsOf(2026, []).find((t) => t.id === 'kanbu')!;
  assert.deepEqual(kanbu.lineup, ['kbt-01', 'kbt-02', 'kbt-03', 'kbt-04', 'kbt-12', 'kbt-08', 'kbt-16', 'kbt-15', 'kbt-07']);
  assert.equal(lineupOf(kanbu)[7].position, 'CF');
});

test('どの年度の名簿にも本職が指名打者の選手はおらず、打順は8つの守備位置と指名打者1人', () => {
  const teams = parseTeams(raw);
  for (const year of seasonYears()) {
    for (const t of teamsOf(year, teams)) {
      const all = [...t.batters, ...(t.farm?.batters ?? []), ...(t.development?.batters ?? [])];
      assert.ok(!all.some((b) => b.position === 'DH'), `${year} ${t.shortName}`);
      const pos = lineupOf(t).map((b) => b.position);
      assert.equal(pos.filter((p) => p === 'DH').length, 1, `${year} ${t.shortName}`);
      assert.equal(new Set(pos).size, 9, `${year} ${t.shortName}`);
    }
  }
});
