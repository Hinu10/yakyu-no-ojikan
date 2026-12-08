import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { DEFAULT_PARK, parkOf } from './field.ts';
import { ballPowerOf, glowColor, hookOf, inkOn, lineupOf, luminance, managerOf, parseTeams, roleOf, rotationStarter, TeamDataError, textColor } from './teams.ts';

const clone = () => structuredClone(raw) as { teams: any[] };

test('同梱の teams.json は6球団とも検証を通る', () => {
  const teams = parseTeams(raw);
  assert.deepEqual(
    teams.map((t) => t.nameJa),
    ['秋田オーガーズ', '信州スノーモンキーズ', '駿河ツナーズ', '京都テングース', '土佐カツオーズ', '薩摩ボルケーノズ']
  );
  for (const t of teams) {
    assert.ok(t.batters.length >= 9);
    assert.ok(t.pitchers.length >= 3);
    assert.equal(lineupOf(t).length, 9);
  }
  assert.equal(new Set(teams.map((t) => t.colors.primary)).size, teams.length);
  assert.equal(new Set(teams.flatMap((t) => [...t.batters, ...t.pitchers].map((p) => p.name))).size, teams.reduce((n, t) => n + t.batters.length + t.pitchers.length, 0));
});

test('チームカラーが明るくても、白い背景・暗い背景で読める文字色を選ぶ', () => {
  for (const t of parseTeams(raw)) {
    assert.ok(luminance(textColor(t.colors)) < 0.3, `${t.nameJa} の文字色`);
    assert.ok(luminance(glowColor(t.colors)) > 0.1, `${t.nameJa} のスコアボードの色`);
    const ink = inkOn(t.colors.primary);
    const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    assert.ok(contrast(ink, t.colors.primary) >= 3, `${t.nameJa} のタブの文字`);
  }
});

test('能力が 0〜100 の外なら弾く（限界突破した打者だけ、ミート・パワーが 100 を超えてよい）', () => {
  const over = clone();
  over.teams[0].batters[0].power = 120;
  assert.throws(() => parseTeams(over), TeamDataError);
  const breakthrough = clone();
  breakthrough.teams[0].batters[0].power = 130;
  breakthrough.teams[0].batters[0].limitBreak = true;
  assert.doesNotThrow(() => parseTeams(breakthrough));
  const speed = clone();
  speed.teams[0].batters[0].speed = 120;
  speed.teams[0].batters[0].limitBreak = true;
  assert.throws(() => parseTeams(speed), TeamDataError);
});

test('球威：100 を超えてよいのは限界突破した投手だけ', () => {
  const over = clone();
  over.teams[0].pitchers[0].ballPower = 120;
  assert.throws(() => parseTeams(over), TeamDataError);
  over.teams[0].pitchers[0].limitBreak = true;
  assert.doesNotThrow(() => parseTeams(over));
  assert.equal(ballPowerOf(parseTeams(over)[0].pitchers[0]), 120);
});

test('球威を書いていない投手は球速から決まる（速い投手ほど球威がある）', () => {
  const slow = ballPowerOf({ id: 'x', velocity: 135 });
  const fast = ballPowerOf({ id: 'x', velocity: 158 });
  assert.ok(fast > slow);
  assert.ok(slow >= 10 && fast <= 100);
});

test('打順の守備位置が欠けていたら弾く', () => {
  const d = clone();
  d.teams[0].batters[0].position = 'SS';
  assert.throws(() => parseTeams(d), /守備位置/);
});

test('打順にいない選手 id や重複を弾く', () => {
  const d = clone();
  d.teams[1].lineup[3] = 'nobody';
  assert.throws(() => parseTeams(d), /野手にいません/);
  const e = clone();
  e.teams[1].lineup[3] = e.teams[1].lineup[2];
  assert.throws(() => parseTeams(e), /2回/);
});

test('知らない球種を弾く', () => {
  const d = clone();
  d.teams[0].pitchers[0].pitches.push('knuckle');
  assert.throws(() => parseTeams(d), /球種/);
});

test('各球団の登録は29〜31人で、先発・中継ぎ・抑えがそろい、先発はローテーションで回る', () => {
  for (const t of parseTeams(raw)) {
    const n = t.batters.length + t.pitchers.length;
    assert.ok(n >= 29 && n <= 31, `${t.nameJa} は ${n} 人`);
    const starters = t.pitchers.filter((p) => roleOf(p) === 'starter');
    assert.ok(starters.length >= 5 && t.pitchers.some((p) => roleOf(p) === 'reliever') && t.pitchers.some((p) => roleOf(p) === 'closer'), t.nameJa);
    assert.equal(rotationStarter(t, 0), t.startingPitcher);
    const order = Array.from({ length: starters.length }, (_, i) => rotationStarter(t, i));
    assert.equal(new Set(order).size, starters.length, '一巡するまで同じ先発は出ない');
    assert.equal(rotationStarter(t, starters.length), t.startingPitcher);
  }
});

test('各球団の首脳陣：先頭が監督で、背番号は選手と重ならない', () => {
  for (const t of parseTeams(raw)) {
    assert.equal(t.staff[0].role, '監督');
    assert.equal(managerOf(t), t.staff[0]);
    const players = new Set([...t.batters, ...t.pitchers].map((p) => p.number));
    for (const m of t.staff) assert.ok(!players.has(m.number), `${t.shortName} ${m.name}`);
  }
});

test('各球団に2軍と育成の選手がいて、育成の背番号は3桁', () => {
  for (const t of parseTeams(raw)) {
    assert.ok(t.farm!.batters.length >= 6 && t.farm!.pitchers.length >= 6, t.shortName);
    assert.ok(t.development!.batters.length && t.development!.pitchers.length, t.shortName);
    for (const p of [...t.development!.batters, ...t.development!.pitchers]) assert.ok(p.number >= 100, p.name);
  }
  const c = clone();
  c.teams[0].development.batters[0].number = 5;
  assert.throws(() => parseTeams(c), TeamDataError);
});

test('6球団すべてに本拠地の球場がある', () => {
  for (const t of parseTeams(raw)) assert.notEqual(parkOf(t.id), DEFAULT_PARK, t.shortName);
  assert.ok(parkOf('akita').fence.center > Math.max(...parseTeams(raw).filter((t) => t.id !== 'akita').map((t) => parkOf(t.id).fence.center)), '秋田雪国ドームが一番広い');
});

test('監督の継投の早さ：teams.json に書けばそれ、なければ監督の名前で決まり、球団ごとにばらける', () => {
  const teams = parseTeams(raw);
  const [t] = teams;
  assert.equal(hookOf(t), hookOf(t));
  assert.equal(hookOf({ ...t, staff: [{ ...managerOf(t), hook: 'patient' }, ...t.staff.slice(1)] }), 'patient');
  assert.ok(new Set(teams.map(hookOf)).size > 1);
  assert.throws(() => parseTeams({ ...raw, teams: [{ ...raw.teams[0], staff: [{ ...raw.teams[0].staff[0], hook: 'slow' }] }] }), TeamDataError);
});
