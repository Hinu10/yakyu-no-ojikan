import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { tripleCrowns } from '../core/history.ts';
import { emptyPennant } from '../core/pennant.ts';
import type { Postseason } from '../core/postseason.ts';
import type { Notice } from '../core/registration.ts';
import { parseTeams } from '../core/teams.ts';
import { teamsOf } from '../core/seasons.ts';
import { scriptedOffseason2027 } from '../core/scripted2027.ts';
import { addPastMoves, currentNews, NEWS_TAB, PAST_PENNANT_TABS, PAST_SEASONS, pastPennantHtml, pastPennantTabs, pennantHtml, pennantTabs, yearNewsOf } from './pennant.ts';

const teams = parseTeams(raw);

test('現在のペナントのニュースに前年のFA報道と直近の試合結果を表示する', () => {
  const tab = pennantTabs().indexOf(NEWS_TAB);
  assert.ok(tab >= 0);
  const preseason = pennantHtml(emptyPennant(), teams, tab, teams[0].id);
  assert.ok(preseason.includes('FA権取得') && preseason.includes('有馬創争奪戦'));
  assert.ok(!preseason.includes('試合結果'));
  const p = { ...emptyPennant(), day: 1, lastRound: [
    { away: teams[0].id, home: teams[1].id, awayRuns: 5, homeRuns: 3 },
    { away: teams[2].id, home: teams[3].id, awayRuns: 2, homeRuns: 2 }
  ] };
  const articles = currentNews(p, teams);
  const games = articles.filter((a) => a.category === 'game');
  assert.equal(games.length, 2);
  assert.ok(games[0].title.includes('5－3で勝利'));
  assert.ok(games[1].title.includes('引き分け'));
  assert.ok(articles.some((a) => a.category === 'fa-declare'));
  const html = pennantHtml(p, teams, tab, teams[0].id);
  assert.ok(html.includes('試合結果') && html.includes('第1日目') && html.includes('5－3で勝利'));
});

test('2020・2024〜2026年は全球団143試合を終えた記録として残る', () => {
  assert.deepEqual(PAST_SEASONS.map((s) => s.year), [2026, 2025, 2024, 2020]);
  for (const season of PAST_SEASONS) {
    const rows = season.leagues.flatMap((league) => league.rows);
    assert.equal(rows.length, 12);
    assert.ok(rows.every((r) => r.w + r.l + r.t === 143), `${season.year}年に未消化試合がある`);
    assert.ok(season.stats && Object.keys(season.stats.batting).length > 0);
    assert.ok(!pennantTabs().includes(`${season.year}年`), '過去の年はメニューの年度で見る');
  }
});

test('公示のタブ：新しい日から、同じ日は登録・抹消の順に並ぶ', () => {
  const t = teams[0];
  const n = (day: number, kind: Notice['kind'], name: string): Notice => ({ day, team: t.id, kind, id: name, name, number: 1, group: '投手' });
  const p = { ...emptyPennant(), day: 9, notices: [n(3, 'up', '甲'), n(3, 'down', '乙'), n(9, 'sign', '丙')] };
  const html = pennantHtml(p, teams, pennantTabs().indexOf('公示'), t.id);
  assert.ok(html.indexOf('9日目') < html.indexOf('3日目'));
  assert.ok(html.indexOf('甲') < html.indexOf('乙'));
  assert.ok(html.includes('支配下選手登録') && html.includes('出場選手登録抹消'));
  assert.ok(pennantHtml(emptyPennant(), teams, 3, t.id).includes('まだ公示はありません'));
});

test('過去の年度の画面に、ニーマシリーズ・最終順位・タイトルの上位が出る', () => {
  const [standings, titles, series] = PAST_PENNANT_TABS.map((_, i) => pastPennantHtml(2025, teams, i, teams[0].id));
  const s = PAST_SEASONS.find((x) => x.year === 2025)!;
  assert.ok(series.includes('ニーマシリーズ') && series.includes('で優勝'));
  assert.equal((series.match(/第\d戦/g) ?? []).length, s.series.games.length);
  for (const lg of s.leagues) assert.ok(standings.includes(lg.name));
  assert.ok(titles.includes(s.titles[0].leaders[0].name));
  // シリーズの勝ち数は 4 勝。
  assert.equal(Math.max(...s.series.wins), 4);
});

test('2025年：海外に移った渕野（寛ブ）が三冠王で、首位打者・本塁打王・打点王の1位に入る', () => {
  const s = PAST_SEASONS.find((x) => x.year === 2025)!;
  for (const [label, value] of [['首位打者', '.418'], ['本塁打王', '88'], ['打点王', '231']]) {
    const t = s.titles.find((x) => x.league === 'ガイア・リーグ' && x.label === label)!;
    assert.deepEqual(t.leaders[0], { name: '渕野 剛臣', team: 'kanbu', value }, label);
    assert.equal(t.leaders.length, 3);
  }
  const html = pastPennantHtml(2025, teams, PAST_PENNANT_TABS.indexOf('タイトル'), teams[0].id);
  assert.ok(html.includes('三冠王　渕野 剛臣'));
});

test('2025年のニーマシリーズ：寛ブが神山国に4連勝、どの試合も大差', () => {
  const sr = PAST_SEASONS.find((x) => x.year === 2025)!.series;
  assert.equal(sr.winner, 'kanbu');
  assert.deepEqual(sr.wins[sr.teams.indexOf('kanbu')], 4);
  assert.equal(sr.games.length, 4);
  for (const g of sr.games) {
    const [win, lose] = g.away === 'kanbu' ? [g.awayRuns, g.homeRuns] : [g.homeRuns, g.awayRuns];
    assert.ok(win - lose >= 5, `第${g.n}戦`);
  }
});

test('2025年のペナント：寛ブが95勝で優勝し、勝ちと負けの数は全体で釣り合う', () => {
  const s = PAST_SEASONS.find((x) => x.year === 2025)!;
  const gaia = s.leagues.find((l) => l.name === 'ガイア・リーグ')!;
  assert.deepEqual([gaia.rows[0].team, gaia.rows[0].w, gaia.rows[0].gb], ['kanbu', 95, 0]);
  const rows = s.leagues.flatMap((l) => l.rows);
  assert.equal(rows.reduce((n, r) => n + r.w, 0), rows.reduce((n, r) => n + r.l, 0));
  assert.equal(s.series.teams[0], 'kanbu', '勝率の高い寛ブが第1戦の本拠地');
});

test('2025年の記録：得点と失点は全体で釣り合い、寛ブの打点の合計は得点を超えない', () => {
  const s = PAST_SEASONS.find((x) => x.year === 2025)!;
  const rows = s.leagues.flatMap((l) => l.rows);
  assert.equal(rows.reduce((n, r) => n + r.rs, 0), rows.reduce((n, r) => n + r.ra, 0));
  const kanbu = rows.find((r) => r.team === 'kanbu')!;
  // その年に寛ブにいた選手だけ（原は2025年はファクロムにいた）。
  const t = teamsOf(2025, teams).find((x) => x.id === 'kanbu')!;
  const ids = new Set([...t.batters, ...(t.farm?.batters ?? []), ...(t.development?.batters ?? [])].map((b) => b.id));
  const rbi = Object.entries(s.stats!.batting)
    .filter(([id]) => ids.has(id))
    .reduce((n, [, l]) => n + l.rbi, 0);
  assert.ok(rbi <= kanbu.rs, `打点 ${rbi} が得点 ${kanbu.rs} を超えている`);
  // 渕野は三冠王の成績、井崎は15本塁打、川鷺は代打が多く打席が少ない。
  assert.equal(s.stats!.batting['kbt-fuchino'].hr, 88);
  assert.equal(s.stats!.batting['kbt-izaki'].hr, 15);
  assert.ok(s.stats!.batting['kbt-03'].pa < 200);
  // ミラーはこの年いない。
  assert.equal(s.stats!.batting['kbt-16'], undefined);
});

test('ニーマシリーズのタブ：各試合のスコア（イニングごと・R・H）と、投手の役割つきの成績が出る', () => {
  const tab = pennantTabs().indexOf('ニーマシリーズ');
  assert.equal(tab, 4);
  assert.ok(pennantHtml(emptyPennant(), teams, tab, 'kanbu').includes('シーズンが終わると'));
  const ps: Postseason = {
    finals: [],
    first: 'kanbu',
    second: 'kamiyama',
    games: [{ n: 1, away: 'kamiyama', home: 'kanbu', awayRuns: 1, homeRuns: 2, innings: [[0, 0, 1, 0, 0, 0, 0, 0, 0], [0, 2, 0, 0, 0, 0, 0, 0]], hits: [5, 7], batting: { a: { pa: 4, ab: 4, h: 2, hr: 1, rbi: 2, bb: 0, so: 1, sb: 1 } } }],
    batting: { a: { pa: 4, ab: 4, h: 2, hr: 1, rbi: 2, g: 1 } },
    pitching: { b: { outs: 27, r: 1, h: 5, so: 9, bb: 1, w: 1, l: 0, g: 1 }, c: { outs: 3, r: 0, h: 0, so: 2, bb: 0, w: 0, l: 0, g: 1 } },
    players: { a: { name: '打者甲', team: 'kanbu' }, b: { name: '投手乙', team: 'kanbu', role: 'starter' }, c: { name: '投手丙', team: 'kamiyama', role: 'closer' } }
  };
  const p = { ...emptyPennant(), postseason: ps };
  const over = Object.fromEntries(teams.map((t) => [t.id, { w: 72, l: 71, t: 0, rs: 0, ra: 0, innings: 9 * 143 }]));
  const html = pennantHtml({ ...p, teams: over }, teams, tab, 'kanbu');
  assert.ok(html.includes('第1戦') && html.includes('<th>R</th><th>H</th>'));
  assert.ok(html.includes('<td>X</td>'), '後攻が勝って9回裏が無ければ X');
  assert.ok(html.includes('打者甲') && html.includes('.500'));
  assert.ok(html.includes('<summary>各打者の成績</summary>') && html.includes('打者甲</td><td>4</td><td>4</td><td>2</td><td>1</td><td>2</td>'), '試合ごとの打者の成績');
  assert.ok(html.includes('投手乙</td><td class="role">先発') && html.includes('投手丙</td><td class="role">抑え'));
});

test('過去の年度のペナントの画面：順位表・タイトル・ニーマシリーズをタブで分けて見せる', () => {
  for (const s of PAST_SEASONS) {
    const [standings, titles, series] = PAST_PENNANT_TABS.map((_, i) => pastPennantHtml(s.year, teams, i, teams[0].id));
    for (const lg of s.leagues) assert.ok(standings.includes(lg.name) && titles.includes(lg.name));
    assert.ok(standings.includes('勝率') && !standings.includes(s.titles[0].label));
    assert.ok(titles.includes(s.titles[0].leaders[0].name));
    for (const g of s.series.games) assert.ok(series.includes(`第${g.n}戦`));
    // 遊んだシーズンは、各試合のスコアと選手の成績まで出す。
    if (s.postseason) assert.ok(series.includes('試合のスコア') && series.includes('シリーズの成績'));
  }
  assert.ok(pastPennantHtml(1999, teams, 0, teams[0].id).includes('記録はありません'));
});

test('2026年はゲームで遊んだシーズン：寛ブが花桜を4連勝で破り、タイトルはそのときのもの', () => {
  const s = PAST_SEASONS.find((x) => x.year === 2026)!;
  assert.deepEqual([...s.series.teams].sort(), ['hanazakura', 'kanbu']);
  assert.equal(s.series.winner, 'kanbu');
  assert.equal(Math.max(...s.series.wins), 4);
  const kanbu = s.leagues.flatMap((l) => l.rows).find((r) => r.team === 'kanbu')!;
  assert.equal(kanbu.w, 95);
  assert.deepEqual(s.leagues.find((l) => l.name === 'ガイア・リーグ')!.rows.map((r) => r.team), ['kanbu', 'onetar', 'manyama', 'sackstars', 'merry', 'kanenodunk']);
  assert.equal(s.titles.find((t) => t.league === 'ガイア・リーグ' && t.label === '最多勝')!.leaders[0].name, '風嵐 柊弥');
});

test('オフのニュースは、2025年のペナントの画面（2025年のシーズンのあと）で見られる', () => {
  assert.ok(pastPennantTabs(2025, teams).includes(NEWS_TAB));
  const html = pastPennantHtml(2025, teams, pastPennantTabs(2025, teams).indexOf(NEWS_TAB), teams[0].id);
  assert.ok(html.includes('2025-2026 オフシーズン ニュース') && html.includes('渕野剛臣が海外挑戦へ'));
});

test('2026年のペナントの画面では、シーズン中に FA 権を取った選手と、シーズンのあとのオフのニュースが見られる', () => {
  assert.ok(pastPennantTabs(2026, teams).includes(NEWS_TAB));
  const html = pastPennantHtml(2026, teams, pastPennantTabs(2026, teams).indexOf(NEWS_TAB), 'kanbu');
  assert.ok(html.includes('2026年シーズン・2026-2027 オフシーズン ニュース') && html.includes('寛ブ・中座玲が国内FA権を取得') && html.includes('FA権取得'));
  assert.ok(html.includes('寛ブが4連勝でニーマシリーズ制覇') && html.includes('渕野剛臣がニーマ球界復帰へ'));
});

test('2026年のオフは、FA・退団した外国人の移籍先がすべて決まる（能登は金ノダンク、ミラーはスマーリンズ）', () => {
  const { articles } = yearNewsOf(2026, teams);
  assert.ok(articles.some((a) => a.title.startsWith('能登晃平、金ノダンク入りが決定')));
  assert.ok(articles.some((a) => a.title.startsWith('ミラー、スマーリンズ入りが決定')));
  const where = (name: string) => teams.find((t) => [...t.batters, ...t.pitchers].some((p) => p.name === name))?.id;
  assert.equal(where('能登 晃平'), 'kanenodunk');
  assert.equal(where('ミラー'), 'smarlins');
  // 手書きの記事を出した新外国人は、名簿の違いから作る記事と重ならない。
  for (const name of ['テイラー', 'ベイカー', 'ハリス', 'ドミンゲス', 'ロハス']) assert.equal(articles.filter((a) => a.title.includes(`新外国人${name}`)).length, 1, name);
  assert.ok(articles.some((a) => a.category === 'active-draft'));
  assert.ok(articles.filter((a) => a.category === 'release-signing').length >= 6);
});

test('FA の続報：交渉の記事が先頭に並び、今のペナントのニュースにも出る。オフのまとめが最後', () => {
  const { articles } = yearNewsOf(2026, teams);
  assert.ok(articles[0].title.startsWith('2026-27オフの補強まとめ'));
  assert.ok(articles.some((a) => a.pinned && a.title.startsWith('渕野剛臣、古巣・寛ブ復帰が決定')));
  assert.ok(articles.some((a) => a.date === '2026-11-01' && a.title.startsWith('哉田堅志が古巣・花桜に復帰')));
  const hanazakura = teams.find((t) => t.id === 'hanazakura')!;
  const yada = hanazakura.pitchers.find((p) => p.name === '哉田 堅志')!;
  assert.ok(yada.limitBreak && yada.stamina === 145 && yada.velocity === 160);
  assert.ok(!articles.some((a) => a.category === 'draft' && a.body.some((b) => b.includes('哉田堅志'))), '新人の扱いにしない');
  assert.ok(articles.filter((a) => a.category === 'fa-talks').length >= 5);
  for (const a of articles.filter((x) => x.date >= '2026-10-28')) {
    assert.ok(a.teams.length && a.teams.every((id) => teams.some((t) => t.id === id)), a.title);
  }
  const current = currentNews(emptyPennant(), teams).map((a) => a.title);
  assert.ok(current.some((t) => t.startsWith('万山・ジョガワ・花桜が有馬創から撤退')));
  assert.ok(current.some((t) => t.startsWith('寛ブ、渕野剛臣に8年総額320億円')));
  assert.equal(articles.filter((a) => a.title.includes('有馬創をFAで獲得')).length, 1);
  assert.deepEqual([...new Set(articles.filter((a) => a.category === 'fa' && a.date >= '2026-10-28').map((a) => a.teams[0]))].sort(), ['kanbu', 'kanenodunk', 'merry']);
  assert.ok(current.some((t) => t.startsWith('MVPは寛ブ・風嵐柊弥')), '手書きのニュースは FA 以外も今のペナントに出る');
  assert.ok(current.some((t) => t.includes('新外国人クルーズ')));
  assert.ok(current.some((t) => t.startsWith('花桜、哉田堅志に3年総額7.2億円')));
  assert.ok(current.some((t) => t.startsWith('哉田堅志にガイア・リーグからも条件提示')));
  assert.ok(current.some((t) => t.startsWith('哉田堅志、花桜と金ノダンクの2球団に絞る')));
  // ミラーは退団・争奪戦2本・スマーリンズ入りの手書きの記事（と、ロハスの記事・オフのまとめで名前が出る）で、名簿の違いからの記事は出ない。2027年はスマーリンズにいる。
  assert.deepEqual(
    articles.filter((a) => a.title.includes('ミラー')).map((a) => a.title.split('　')[0]).sort(),
    ['ミラー争奪戦、ヤマ場は12月へ', 'ミラー争奪戦が始まる', '寛ブ、ミラーの退団を発表', 'ミラー、スマーリンズ入りが決定', '寛ブ、新外国人ロハスの獲得を発表', '2026-27オフの補強まとめ'].sort()
  );
  assert.ok(articles.find((a) => a.title.startsWith('寛ブ、ミラーの退団を発表'))!.body.some((line) => line.includes('11本塁打、60打点')));
  assert.deepEqual(teams.filter((t) => [...t.batters, ...(t.farm?.batters ?? [])].some((b) => b.name === 'ミラー')).map((t) => t.id), ['smarlins']);
  const arima = articles.find((a) => a.title.startsWith('万山・ジョガワ・花桜が有馬創から撤退'))!;
  assert.ok(arima.body.includes('【能力】ミート72・パワー92・走力40・肩力68・守備66'));
  assert.ok(arima.body.some((b) => b.startsWith('【今季の成績】141試合に出場して') && b.includes('37本塁打、98打点')));
  const noto = articles.find((a) => a.title.startsWith('能登晃平争奪戦、マイカイ'))!;
  assert.ok(noto.body.includes('【能力】球速150キロ・制球71・スタミナ70・変化球77・球威56'));
  assert.ok(articles.find((a) => a.title.includes('能登晃平が国内FA権の行使を表明'))!.body.some((b) => b.startsWith('【能力】')));
  const home = (id: string) => teams.find((t) => [...t.batters, ...t.pitchers].some((p) => p.id === id))?.id;
  assert.deepEqual(['hnz-04', 'kmy-02', 'ont-01', 'sks-p2'].map(home), ['kanbu', 'kamiyama', 'merry', 'kanenodunk']);
});

test('進行した年のオフの動きも、翌年以降にニュースとして読み返せる', () => {
  addPastMoves({ 2027: [{ kind: 'release-signing', team: 'facrom', from: 'kanbu', name: '再起 太郎', note: '投手' }] });
  const tabs = pastPennantTabs(2026, teams);
  assert.ok(tabs.includes(NEWS_TAB));
  const html = pastPennantHtml(2026, teams, tabs.indexOf(NEWS_TAB), 'facrom');
  // ほかのテストに残さない。
  addPastMoves({ 2027: [] });
  assert.ok(html.includes('2026年シーズン・2026-2027 オフシーズン ニュース'));
  assert.ok(html.includes('再起太郎') && html.includes('戦力外から獲得') && html.includes('FA権を取得'));
});

test('確定2027年名簿から読んだニュースに有馬の重複と未来日の記事がない', () => {
  const { moves } = scriptedOffseason2027();
  addPastMoves({ 2027: moves });
  const articles = yearNewsOf(2026, teams).articles;
  addPastMoves({ 2027: [] });
  assert.equal(articles.filter((a) => a.title.includes('有馬創をFAで獲得')).length, 1);
  assert.ok(articles.some((a) => a.category === 'foreign-out' && a.body.some((line) => line.startsWith('【2026年1軍成績】'))));
});

test('三冠王は2025年の渕野だけ（ほかの年の記録には出さない）', () => {
  for (const season of PAST_SEASONS) {
    const crowns = tripleCrowns(season).map((c) => c.name);
    assert.deepEqual(crowns, season.year === 2025 ? ['渕野 剛臣'] : [], `${season.year}年`);
  }
});
