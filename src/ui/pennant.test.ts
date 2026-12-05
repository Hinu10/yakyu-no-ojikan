import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { emptyPennant } from '../core/pennant.ts';
import { SERIES_NAME, type Postseason } from '../core/postseason.ts';
import type { Notice } from '../core/registration.ts';
import { parseTeams } from '../core/teams.ts';
import { addPastMoves, addPastSeasons, currentNews, NEWS_TAB, pastPennantHtml, pastPennantTabs, pennantHtml, pennantTabs } from './pennant.ts';

const teams = parseTeams(raw);

test('現在のペナントのニュースに直近の試合結果を表示する', () => {
  const tab = pennantTabs().indexOf(NEWS_TAB);
  assert.ok(tab >= 0);
  assert.ok(!pennantHtml(emptyPennant(), teams, tab, teams[0].id).includes('試合結果'));
  const p = { ...emptyPennant(), day: 1, lastRound: [
    { away: teams[0].id, home: teams[1].id, awayRuns: 5, homeRuns: 3 },
    { away: teams[2].id, home: teams[3].id, awayRuns: 2, homeRuns: 2 }
  ] };
  const games = currentNews(p, teams).filter((a) => a.category === 'game');
  assert.equal(games.length, 2);
  assert.ok(games[0].title.includes('5－3で勝利'));
  assert.ok(games[1].title.includes('引き分け'));
  const html = pennantHtml(p, teams, tab, teams[0].id);
  assert.ok(html.includes('試合結果') && html.includes('第1日目') && html.includes('5－3で勝利'));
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

test('クラウンシリーズのタブ：各試合のスコア（イニングごと・R・H）と、投手の役割つきの成績が出る', () => {
  const tab = pennantTabs().indexOf('クラウンシリーズ');
  assert.equal(tab, 4);
  assert.ok(pennantHtml(emptyPennant(), teams, tab, 'hirono').includes('シーズンが終わると'));
  const ps: Postseason = {
    finals: [],
    first: 'hirono',
    second: 'tetsumine',
    games: [{ n: 1, away: 'tetsumine', home: 'hirono', awayRuns: 1, homeRuns: 2, innings: [[0, 0, 1, 0, 0, 0, 0, 0, 0], [0, 2, 0, 0, 0, 0, 0, 0]], hits: [5, 7], batting: { a: { pa: 4, ab: 4, h: 2, hr: 1, rbi: 2, bb: 0, so: 1, sb: 1 } } }],
    batting: { a: { pa: 4, ab: 4, h: 2, hr: 1, rbi: 2, g: 1 } },
    pitching: { b: { outs: 27, r: 1, h: 5, so: 9, bb: 1, w: 1, l: 0, g: 1 }, c: { outs: 3, r: 0, h: 0, so: 2, bb: 0, w: 0, l: 0, g: 1 } },
    players: { a: { name: '打者甲', team: 'hirono' }, b: { name: '投手乙', team: 'hirono', role: 'starter' }, c: { name: '投手丙', team: 'tetsumine', role: 'closer' } }
  };
  const p = { ...emptyPennant(), postseason: ps };
  const over = Object.fromEntries(teams.map((t) => [t.id, { w: 72, l: 71, t: 0, rs: 0, ra: 0, innings: 9 * 143 }]));
  const html = pennantHtml({ ...p, teams: over }, teams, tab, 'hirono');
  assert.ok(html.includes('第1戦') && html.includes('<th>R</th><th>H</th>'));
  assert.ok(html.includes('<td>X</td>'), '後攻が勝って9回裏が無ければ X');
  assert.ok(html.includes('打者甲') && html.includes('.500'));
  assert.ok(html.includes('<summary>各打者の成績</summary>') && html.includes('打者甲</td><td>4</td><td>4</td><td>2</td><td>1</td><td>2</td>'), '試合ごとの打者の成績');
  assert.ok(html.includes('投手乙</td><td class="role">先発') && html.includes('投手丙</td><td class="role">抑え'));
});

test('進行した年のオフの動きも、翌年以降にニュースとして読み返せる', () => {
  addPastSeasons([{ year: 2026, leagues: [], titles: [], series: { name: SERIES_NAME, teams: ['aoto', 'hirono'], wins: [4, 0], ties: 0, winner: 'aoto', games: [] } }]);
  addPastMoves({ 2027: [{ kind: 'release-signing', team: 'aoto', from: 'hirono', name: '再起 太郎', note: '投手' }] });
  const tabs = pastPennantTabs(2026, teams);
  assert.ok(tabs.includes(NEWS_TAB));
  const html = pastPennantHtml(2026, teams, tabs.indexOf(NEWS_TAB), 'aoto');
  // ほかのテストに残さない。
  addPastMoves({ 2027: [] });
  assert.ok(html.includes('2026-2027 オフシーズン ニュース'));
  assert.ok(html.includes('再起太郎') && html.includes('戦力外から獲得'));
});

