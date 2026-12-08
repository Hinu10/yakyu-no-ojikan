import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { parseTeams } from './teams.ts';
import { offseasonMoveNews } from './news.ts';

const teams = parseTeams(raw);

test('進行したシーズンのオフ：移籍・外国人の入退団・ドラフト・戦力外をすべて記事にする', () => {
  const moves = [
    { kind: 'fa' as const, team: 'kyoto', from: 'akita', name: '移籍 太郎', note: '外野手' },
    { kind: 'trade' as const, team: 'satsuma', from: 'kyoto', name: '移籍 二郎', note: '投手' },
    { kind: 'release' as const, team: 'kyoto', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'satsuma', from: 'kyoto', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'tosa', from: 'kyoto', name: '再起 三郎', note: '育成契約・投手' },
    { kind: 'foreign-in' as const, team: 'tosa', name: 'ロペス', note: '野手' },
    { kind: 'foreign-out' as const, team: 'tosa', name: 'ペレス', note: '投手' },
    { kind: 'draft' as const, team: 'kyoto', name: '新人 三郎', note: '1位・投手' },
    { kind: 'draft-dev' as const, team: 'kyoto', name: '育成 四郎', note: '育成1位・投手' },
    { kind: 'active-draft' as const, team: 'tosa', from: 'kyoto', name: '候補 六郎', note: '投手' },
    { kind: 'retire' as const, team: 'kyoto', name: 'ベテラン 五郎', note: '野手' }
  ];
  const before = teams.map((t) => t.id === 'kyoto' ? { ...t, startingPitcher: t.pitchers.find((p) => p.id !== t.startingPitcher)!.id } : t);
  const articles = offseasonMoveNews(2027, moves, teams, before);
  for (const category of ['fa', 'trade', 'release-signing', 'release', 'foreign-in', 'foreign-out', 'draft', 'active-draft', 'retire', 'opener']) assert.ok(articles.some((a) => a.category === category), category);
  assert.ok(articles.some((a) => a.title.startsWith('育成ドラフト')));
  assert.ok(articles.some((a) => a.category === 'release-signing' && a.title.includes('育成で獲得') && a.lead.includes('育成契約')));
  assert.ok(articles.every((a) => a.date >= '2026-09-01' && a.date <= '2027-03-31'));
});
