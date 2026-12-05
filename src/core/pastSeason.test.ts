import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import historyData from '../data/history.json' with { type: 'json' };
import type { Season } from './history.ts';
import { extraTitleRaces, pastAwards, pastExtras, pastInterleague, withEstimatedSaves } from './pastSeason.ts';
import { interleagueStandings, interleagueWins, leagues } from './pennant.ts';
import { hasRoster, teamsOf } from './seasons.ts';
import { parseTeams } from './teams.ts';

const base = parseTeams(raw);
const seasons = historyData.seasons as unknown as Season[];

for (const s of seasons) {
  const teams = teamsOf(s.year, base);
  const snapshot = JSON.stringify(s);

  test(`${s.year}年：足した形式は記録を変えず、毎回同じになる`, () => {
    const a = pastInterleague(s, teams);
    assert.deepEqual(a, pastInterleague(s, teams));
    const x = pastExtras(s, teams);
    assert.equal(x.allStar.games.length, 2);
    assert.ok(Object.keys(x.preseason.teams).length === 12);
    for (const r of Object.values(x.interleague.interleague!)) assert.equal(r.w + r.l + r.t, 18);
    for (const row of s.leagues.flatMap((l) => l.rows)) {
      const r = x.interleague.interleague![row.team];
      assert.ok(r.w <= row.w && r.l <= row.l, `${row.team} の交流戦がシーズンの勝敗を超えない`);
    }
    const order = interleagueStandings(x.interleague, teams).map((r) => r.team.id);
    assert.deepEqual(order.slice(0, 2), ['kanbu', 'manyama']);
    const wins = interleagueWins(x.interleague, teams);
    assert.ok(wins.find((w) => w.name === 'ガイア・リーグ')!.wins >= wins.find((w) => w.name === 'コスモ・リーグ')!.wins * 2, JSON.stringify(wins));
    const top = x.interleague.interleague!;
    assert.ok(top.kanbu.w - top.manyama.w >= 2 && top.kanbu.w >= 15, `寛ブ ${top.kanbu.w}勝`);
    assert.equal(JSON.stringify(s), snapshot);
  });

  test(`${s.year}年：セーブ・ホールドは勝敗を変えず、セーブの合計は勝ち数を超えない`, () => {
    const lines = withEstimatedSaves(s, teams);
    const sv = Object.values(lines).reduce((n, l) => n + (l.sv ?? 0), 0);
    const wins = s.leagues.flatMap((l) => l.rows).reduce((n, r) => n + r.w, 0);
    assert.ok(sv > 0 && sv < wins);
    for (const [id, l] of Object.entries(lines)) {
      assert.equal(l.w, s.stats!.pitching[id].w);
      assert.ok((l.sv ?? 0) + (l.hld ?? 0) <= (l.g ?? 0));
    }
    assert.deepEqual(extraTitleRaces(s, teams, leagues(teams)[0].teams).map((r) => r.key), ['sb', 'obp', 'wpct', 'sv', 'hp']);
  });
}

test('2026年：MVPとベストナインは発表済みのニュースのとおり', () => {
  const s = seasons.find((x) => x.year === 2026)!;
  const a = pastAwards(s, teamsOf(2026, base), hasRoster(2025) ? teamsOf(2025, base) : null);
  const of = (league: string) => a.leagues.find((l) => l.name === league)!.winners;
  const tight = (n: string) => n.replace(/\s/g, '');
  assert.equal(tight(of('ガイア・リーグ').find((w) => w.award === 'MVP')!.name), '風嵐柊弥');
  assert.equal(tight(of('コスモ・リーグ').find((w) => w.award === 'MVP')!.name), '本郷弘人');
  assert.equal(of('ガイア・リーグ').filter((w) => w.award === 'ベストナイン 外野手').length, 3);
  assert.ok(of('コスモ・リーグ').some((w) => w.award === 'ベストナイン 一塁手' && tight(w.name) === '有馬創'));
  assert.equal(of('ガイア・リーグ').filter((w) => w.award === 'ベストナイン 外野手' && w.team === 'kanbu').length, 2);
});
