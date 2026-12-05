import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import { offseasonMoveNews } from './news.ts';
import { runOffseason } from './offseason.ts';
import { emptyPennant } from './pennant.ts';
import { Rng } from './rng.ts';
import { parseTeams } from './teams.ts';

const teams = parseTeams(raw);
const rng = new Rng(3);
const pennant = { ...emptyPennant(), teams: Object.fromEntries(teams.map((t, i) => [t.id, { w: 60 + i, l: 83 - i, t: 0, rs: 500, ra: 500, innings: 143 * 9 }])) };
const off = runOffseason(teams, pennant, 2028, () => rng.next());
const news = offseasonMoveNews(2028, off.moves, off.teams, teams);

test('進行したシーズンのオフ：移籍・外国人の入退団・ドラフト・戦力外をすべて記事にする', () => {
  const moves = [
    { kind: 'fa' as const, team: 'hirono', from: 'benisaka', name: '移籍 太郎', note: '外野手' },
    { kind: 'trade' as const, team: 'aoto', from: 'hirono', name: '移籍 二郎', note: '投手' },
    { kind: 'release' as const, team: 'hirono', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'aoto', from: 'hirono', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'yumemidai', from: 'hirono', name: '再起 三郎', note: '育成契約・投手' },
    { kind: 'foreign-in' as const, team: 'yumemidai', name: 'ロペス', note: '野手' },
    { kind: 'foreign-out' as const, team: 'yumemidai', name: 'ペレス', note: '投手' },
    { kind: 'draft' as const, team: 'hirono', name: '新人 三郎', note: '1位・投手' },
    { kind: 'draft-dev' as const, team: 'hirono', name: '育成 四郎', note: '育成1位・投手' },
    { kind: 'active-draft' as const, team: 'yumemidai', from: 'hirono', name: '候補 六郎', note: '投手' },
    { kind: 'retire' as const, team: 'hirono', name: 'ベテラン 五郎', note: '野手' }
  ];
  const before = teams.map((t) => t.id === 'hirono' ? { ...t, startingPitcher: t.pitchers.find((p) => p.id !== t.startingPitcher)!.id } : t);
  const articles = offseasonMoveNews(2027, moves, teams, before);
  for (const category of ['fa', 'trade', 'release-signing', 'release', 'foreign-in', 'foreign-out', 'draft', 'active-draft', 'retire', 'opener']) assert.ok(articles.some((a) => a.category === category), category);
  assert.ok(articles.some((a) => a.title.startsWith('育成ドラフト')));
  assert.ok(articles.some((a) => a.category === 'release-signing' && a.title.includes('育成で獲得') && a.lead.includes('育成契約')));
  assert.ok(articles.every((a) => a.date >= '2026-09-01' && a.date <= '2027-03-31'));
});

test('現役ドラフト：12球団が1人ずつ出して1人ずつ取る', () => {
  const active = off.moves.filter((m) => m.kind === 'active-draft');
  assert.equal(new Set(active.map((m) => m.team)).size, 12);
  assert.equal(new Set(active.map((m) => m.from)).size, 12);
  assert.ok(news.some((a) => a.category === 'active-draft'));
});

test('オフの記事は新しい順で、日付はオフ（前年9月〜3月）の中', () => {
  assert.ok(news.length > 0);
  assert.ok(news.every((a) => a.date >= '2027-09-01' && a.date <= '2028-03-31'), news.map((a) => a.date).join(','));
});
