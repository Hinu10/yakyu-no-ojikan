import assert from 'node:assert/strict';
import { test } from 'node:test';
import raw from '../data/teams.json' with { type: 'json' };
import historyData from '../data/history.json' with { type: 'json' };
import type { Season } from './history.ts';
import { faRightNews, offseasonMoveNews, offseasonNews, prospectNews, seriesNews, titleNews } from './news.ts';
import { RELEASE_SIGNINGS } from './offseason.ts';
import { DRAFT_PROSPECTS, FA_RIGHTS, PAST_ROSTERS, teamsOf } from './seasons.ts';
import { parseTeams } from './teams.ts';

const teams = parseTeams(raw);
const s2025 = (historyData.seasons as unknown as Season[]).find((s) => s.year === 2025)!;
const news = offseasonNews(2026, teamsOf(2025, teams), teamsOf(2026, teams), s2025.stats!, PAST_ROSTERS[2025]);

test('2025-2026のオフ：渕野の海外移籍が先頭で、三冠王の成績が見出しに入る', () => {
  assert.equal(news[0].category, 'overseas');
  assert.ok(news[0].pinned);
  assert.match(news[0].title, /渕野剛臣.*\.418・88本・231打点の三冠王/);
});

test('2025-2026のオフ：福田はFA扱いにせず、寛ブを戦力外になった駆橋の獲得を伝える', () => {
  const fa = news.filter((a) => a.category === 'fa');
  assert.deepEqual(fa.map((a) => a.title.match(/の(\S+?)をFA/)![1]).sort(), ['前田涼平', '原晴馬', '鍋島宗介'].sort());
  const trade = news.filter((a) => a.category === 'trade');
  assert.equal(trade.length, 1);
  assert.match(trade[0].title, /釘宮歳三がサックスへ/);
  for (const a of [...fa, ...trade]) assert.equal(a.teams.length, 2);
  const signing = news.find((a) => a.category === 'release-signing' && a.title.includes('駆橋優'))!;
  assert.match(signing.title, /寛ブから戦力外通告を受けた駆橋優を獲得/);
  assert.deepEqual(signing.teams, ['facrom', 'kanbu']);
  assert.ok(news.find((a) => a.category === 'release')!.body.some((line) => line.includes('駆橋優')));
});

test('2025-2026のオフ：戦力外からの獲得は支配下10人・育成48人で、全員の記事がある', () => {
  const signings = news.filter((a) => a.category === 'release-signing');
  assert.equal(signings.filter((a) => a.lead.includes('支配下契約')).length, RELEASE_SIGNINGS.registered);
  assert.equal(signings.filter((a) => a.lead.includes('育成契約')).length, RELEASE_SIGNINGS.development);
  assert.equal(new Set(signings.map((a) => a.title)).size, signings.length);
  assert.ok(signings.every((a) => a.teams[0] !== 'kanbu'));
});

test('2025-2026のオフ：12球団の新外国人入団が記事になる', () => {
  assert.equal(new Set(news.filter((a) => a.category === 'foreign-in').map((a) => a.teams[0])).size, 12);
});

test('進行したシーズンのオフ：移籍・外国人の入退団・ドラフト・戦力外をすべて記事にする', () => {
  const moves = [
    { kind: 'fa' as const, team: 'kanbu', from: 'jogawa', name: '移籍 太郎', note: '外野手' },
    { kind: 'trade' as const, team: 'facrom', from: 'kanbu', name: '移籍 二郎', note: '投手' },
    { kind: 'release' as const, team: 'kanbu', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'facrom', from: 'kanbu', name: '再起 次郎', note: '投手' },
    { kind: 'release-signing' as const, team: 'merry', from: 'kanbu', name: '再起 三郎', note: '育成契約・投手' },
    { kind: 'foreign-in' as const, team: 'merry', name: 'ロペス', note: '野手' },
    { kind: 'foreign-out' as const, team: 'merry', name: 'ペレス', note: '投手' },
    { kind: 'draft' as const, team: 'kanbu', name: '新人 三郎', note: '1位・投手' },
    { kind: 'draft-dev' as const, team: 'kanbu', name: '育成 四郎', note: '育成1位・投手' },
    { kind: 'active-draft' as const, team: 'merry', from: 'kanbu', name: '候補 六郎', note: '投手' },
    { kind: 'retire' as const, team: 'kanbu', name: 'ベテラン 五郎', note: '野手' }
  ];
  const before = teams.map((t) => t.id === 'kanbu' ? { ...t, startingPitcher: t.pitchers.find((p) => p.id !== t.startingPitcher)!.id } : t);
  const articles = offseasonMoveNews(2027, moves, teams, before);
  for (const category of ['fa', 'trade', 'release-signing', 'release', 'foreign-in', 'foreign-out', 'draft', 'active-draft', 'retire', 'opener']) assert.ok(articles.some((a) => a.category === category), category);
  assert.ok(articles.some((a) => a.title.startsWith('育成ドラフト')));
  assert.ok(articles.some((a) => a.category === 'release-signing' && a.title.includes('育成で獲得') && a.lead.includes('育成契約')));
  assert.ok(articles.every((a) => a.date >= '2026-09-01' && a.date <= '2027-03-31'));
});

test('2025-2026のオフ：ドラフト・現役ドラフト・戦力外は12球団をまとめた記事、開幕投手が変わった球団の記事がある', () => {
  const draft = news.find((a) => a.category === 'draft' && a.title.startsWith('ドラフト会議'))!;
  assert.equal(draft.body.length, 12);
  const active = news.find((a) => a.category === 'active-draft')!;
  assert.equal(active.body.length, 12);
  assert.ok(news.some((a) => a.category === 'release'));
  const openers = news.filter((a) => a.category === 'opener');
  const changed = teamsOf(2026, teams).filter((t) => {
    const before = teamsOf(2025, teams).find((x) => x.id === t.id)!;
    const name = (x: typeof t) => x.pitchers.find((p) => p.id === x.startingPitcher)!.name;
    return name(t) !== name(before);
  });
  assert.equal(openers.length, changed.length);
});

test('記事は新しい順で、日付はオフ（2025年9月〜2026年3月）の中', () => {
  const rest = news.filter((a) => !a.pinned);
  for (let i = 1; i < rest.length; i++) assert.ok(rest[i - 1].date >= rest[i].date);
  for (const a of news) assert.ok(a.date >= '2025-09-01' && a.date <= '2026-03-31', a.date);
  // 守備位置は「中堅手」のように書く（「中手」にしない）。
  assert.ok(!news.some((a) => /[一二三遊左中右]手/.test(a.lead.replace(/[一二三]塁手|遊撃手|左翼手|中堅手|右翼手/g, ''))));
});

test('現役ドラフト：12球団が1人ずつ出して1人ずつ取り、半分はリーグをまたぐ', () => {
  const active = news.find((a) => a.category === 'active-draft')!;
  const short = new Map(teams.map((t) => [t.shortName, t]));
  const pairs = active.body.map((line) => {
    const [, to, from] = line.match(/^【(.+?)】.*、(.+?)から）$/)!;
    return [short.get(to)!, short.get(from)!];
  });
  assert.equal(new Set(pairs.map(([to]) => to.id)).size, 12);
  assert.equal(new Set(pairs.map(([, from]) => from.id)).size, 12);
  assert.equal(pairs.filter(([to, from]) => to.league !== from.league).length, 6);
});

test('2026年に FA 権を取った選手は、全員がシーズン中（6〜9月）の記事になる', () => {
  const t2026 = teamsOf(2026, teams);
  const list = faRightNews(2026, FA_RIGHTS[2026], t2026).filter((a) => a.category === 'fa-right');
  assert.equal(list.length, FA_RIGHTS[2026].length);
  assert.ok(list.every((a) => a.date >= '2026-06-01' && a.date <= '2026-09-20'));
  assert.deepEqual([...list].sort((a, b) => b.date.localeCompare(a.date)), list);
  // 12球団すべてに、日本人の選手で。
  assert.equal(new Set(list.flatMap((a) => a.teams)).size, 12);
  const ids = new Set(t2026.flatMap((t) => [...t.batters, ...t.pitchers]).map((p) => p.id));
  assert.ok(FA_RIGHTS[2026].every((r) => ids.has(r.id)), '2026年の1軍の選手');
  const overseas = list.find((a) => a.title.includes('ファクロム・加賀美朔'))!;
  assert.ok(overseas.title.includes('海外FA権') && overseas.body.some((b) => b.includes('国内FA権はすでに取得')));
});

test('有馬創（3球団）・宇佐美鉄平（2球団）・白虎豪真（4球団）には、シーズン後に獲得調査に動く記事が出て、先頭に固定される', () => {
  const s2026 = (historyData.seasons as unknown as Season[]).find((s) => s.year === 2026)!;
  const list = faRightNews(2026, FA_RIGHTS[2026], teamsOf(2026, teams), s2026.stats);
  const top = list.find((a) => a.title.startsWith('花桜・有馬創'))!;
  assert.equal(top.category, 'fa-scout');
  assert.ok(list.slice(0, 3).every((a) => a.category === 'fa-scout'), '調査の記事は先頭');
  assert.ok(list.some((a) => a.title === '神山国・宇佐美鉄平の獲得調査に2球団　スマーリンズ・オネタールが動向注視'));
  assert.ok(list.some((a) => a.title === '万山・白虎豪真の獲得調査に4球団　花桜・ジョガワ・金ノダンク・メリーが動向注視'));
  assert.ok(top.pinned && top.date.startsWith('2026-10-'));
  assert.equal(top.title, '花桜・有馬創の獲得調査に3球団　寛ブ・万山・ジョガワが動向注視');
  assert.deepEqual(top.teams, ['hanazakura', 'kanbu', 'manyama', 'jogawa']);
  assert.ok(top.body[0].includes('37本塁打'), top.body[0]);
});

const s2026 = (historyData.seasons as unknown as Season[]).find((s) => s.year === 2026)!;
const news2026 = offseasonNews(2027, teamsOf(2026, teams), teams, s2026.stats!, PAST_ROSTERS[2026]);

test('2026-2027のオフ：寛ブ・万山の監督は続投、ファクロム・ジョガワ・スマーリンズ・金ノダンクは退任して新監督が就任', () => {
  const manager = news2026.filter((a) => a.category === 'manager');
  const stays = manager.filter((a) => a.title.includes('続投')).map((a) => a.teams[0]);
  assert.ok(stays.includes('kanbu') && stays.includes('manyama'));
  const left = manager.filter((a) => a.title.includes('退任')).map((a) => a.teams[0]).sort();
  assert.deepEqual(left, ['facrom', 'jogawa', 'kanenodunk', 'smarlins']);
  assert.ok(manager.some((a) => a.title === 'ファクロムの新監督に森永和宏投手コーチが昇格'));
  assert.ok(manager.some((a) => a.title === 'ジョガワの新監督に静谷泰明氏が就任'));
  // コーチの入れ替えも記事になる。
  const coach = news2026.find((a) => a.category === 'coach' && a.teams[0] === 'jogawa')!;
  assert.ok(coach.body.some((b) => b.startsWith('【退任】') && b.includes('穂高篤')) && coach.body.some((b) => b.startsWith('【新任】') && b.includes('凪野修')));
});

test('2026-2027のオフ：戦力外は2027年の名簿にいない選手で、12球団を1本にまとめる', () => {
  const release = news2026.filter((a) => a.category === 'release');
  assert.equal(release.length, 1);
  assert.equal(release[0].teams.length, 12);
  assert.ok(release[0].body.some((b) => b.includes('成瀬成太')));
});

test('2026-2027のオフ：外国人の入退団が名簿どおりに増え、11月末までに発表される', () => {
  const arrivals = news2026.filter((a) => a.category === 'foreign-in');
  const departures = news2026.filter((a) => a.category === 'foreign-out');
  assert.equal(arrivals.length, 7);
  assert.equal(departures.length, 7);
  assert.ok(arrivals.every((a) => a.date >= '2026-11-10' && a.date <= '2026-11-30'));
  assert.ok(departures.every((a) => a.date >= '2026-10-29' && a.date <= '2026-11-26'));
  assert.ok(arrivals.some((a) => a.title.includes('クルーズ')));
  assert.ok(departures.some((a) => a.title.includes('ロドニー')));
  assert.ok(departures.every((a) => a.body[0].startsWith('【2026年1軍成績】')), '退団選手の記事に成績を載せる');
  assert.ok(departures.find((a) => a.title.includes('ロドニー'))!.body[0].includes('登板0試合'));
  assert.ok(departures.find((a) => a.title.includes('オルドネス'))!.body[0].includes('出場0試合'));
});

test('2026-2027のオフ：渕野・哉田のニーマ球界復帰に獲得調査、渕野は提示額の記事も先頭に固定される', () => {
  const back = news2026.filter((a) => a.category === 'return-scout');
  assert.ok(back.every((a) => a.pinned));
  const fuchino = back.find((a) => a.title.startsWith('メジャーで323本塁打の渕野剛臣'))!;
  assert.ok(fuchino.teams.length >= 8 && fuchino.teams.includes('kanbu'));
  const money = back.find((a) => a.title.startsWith('渕野剛臣争奪戦'))!;
  assert.match(money.title, /万山は10年総額300億円/);
  const yada = back.find((a) => a.title.includes('哉田堅志'))!;
  assert.ok(yada.teams.includes('hanazakura') && yada.lead.includes('先発投手'));
});

test('2026年：FA宣言（有馬・宇佐美）と残留（白虎）、ドラフトの注目選手とニーマシリーズの記事', () => {
  const t2026 = teamsOf(2026, teams);
  const fa = faRightNews(2026, FA_RIGHTS[2026], t2026, s2026.stats);
  assert.ok(fa.some((a) => a.category === 'fa-declare' && a.title.startsWith('花桜・有馬創が国内FA権の行使を表明')));
  assert.ok(fa.some((a) => a.category === 'fa-declare' && a.title.startsWith('神山国・宇佐美鉄平')));
  assert.ok(fa.some((a) => a.category === 'fa-stay' && a.title.startsWith('万山・白虎豪真が国内FA権を行使せず残留')));
  const prospects = prospectNews(2026, DRAFT_PROSPECTS[2026], t2026).filter((a) => a.category === 'prospect');
  assert.equal(prospects.length, DRAFT_PROSPECTS[2026].length);
  assert.ok(prospects.every((a) => a.body.some((b) => b.startsWith('【主な成績】')) && a.date < '2026-10-23'));
  const [series] = seriesNews(s2026, t2026);
  assert.equal(series.title, '寛ブが4連勝でニーマシリーズ制覇　花桜を下し日本一');
});

test('2026年：有馬は二冠の記事と、FA宣言のあとの4球団の条件提示の記事がある（最高は万山の5年総額22億円）', () => {
  const t2026 = teamsOf(2026, teams);
  const titles = titleNews(s2026, t2026);
  const crown = titles.find((a) => a.title.startsWith('花桜・有馬創が本塁打王・打点王の二冠'))!;
  assert.ok(crown.body[0].includes('浅永誠吾と並ぶ'));
  assert.ok(titles.some((a) => a.title.startsWith('寛ブ・風嵐柊弥が投手三冠')));
  const offers = faRightNews(2026, FA_RIGHTS[2026], t2026, s2026.stats).find((a) => a.title.startsWith('有馬創争奪戦'))!;
  assert.equal(offers.title, '有馬創争奪戦、4球団が条件提示　最高は万山の5年総額22億円');
  assert.ok(offers.lead.includes('花桜も残留を求めて4年総額16億円'));
  assert.deepEqual([...offers.teams].sort(), ['hanazakura', 'jogawa', 'kanbu', 'manyama']);
});

test('2026年：有馬の交渉の途中経過（万山が最有力、まだ結論は出ていない）が今日までの日付で出る', () => {
  const talks = faRightNews(2026, FA_RIGHTS[2026], teamsOf(2026, teams), s2026.stats).find((a) => a.title.startsWith('有馬創の移籍先'))!;
  assert.equal(talks.title, '有馬創の移籍先、万山が最有力か　花桜は残留へ条件上積みも');
  assert.ok(talks.lead.includes('まだ結論は出ていない') && talks.date <= '2026-10-27');
  assert.equal(talks.body.length, 5);
});

test('2026年：FA 宣言は有馬・宇佐美・鴻上・能登の4人で、鴻上・能登にも条件提示の記事がある（宣言より後で、今日まで）', () => {
  const fa = faRightNews(2026, FA_RIGHTS[2026], teamsOf(2026, teams), s2026.stats).filter((a) => a.category === 'fa-declare');
  const declared = fa.filter((a) => a.title.includes('の行使を表明')).map((a) => a.title.split('・')[1].split('が')[0]);
  assert.deepEqual(declared.sort(), ['宇佐美鉄平', '有馬創', '能登晃平', '鴻上英寿'].sort());
  for (const name of ['鴻上英寿', '能登晃平']) {
    const declare = fa.find((a) => a.title.includes(`${name}が国内FA権の行使を表明`))!;
    const offers = fa.find((a) => a.title.startsWith(`${name}争奪戦`))!;
    assert.ok(declare.date < offers.date && offers.date <= '2026-10-27', name);
  }
  assert.ok(fa.find((a) => a.title.startsWith('能登晃平争奪戦'))!.body.some((b) => b.includes('計算できる先発投手')));
});

test('2026年：宇佐美にも条件提示、鴻上・宇佐美・能登にも交渉の途中経過、10月27日にFA宣言の4人をまとめた公示の記事がある', () => {
  const fa = faRightNews(2026, FA_RIGHTS[2026], teamsOf(2026, teams), s2026.stats);
  assert.equal(fa.find((a) => a.title.startsWith('宇佐美鉄平争奪戦'))!.title, '宇佐美鉄平争奪戦、3球団が条件提示　最高はスマーリンズの3年総額6億円');
  for (const [name, fav] of [['鴻上英寿', 'メリー'], ['宇佐美鉄平', 'スマーリンズ'], ['能登晃平', '金ノダンク']]) {
    const talks = fa.find((a) => a.title.startsWith(`${name}の移籍先`))!;
    assert.ok(talks.title.includes(`${fav}が最有力か`) && talks.date <= '2026-10-27', name);
  }
  const notice = fa.find((a) => a.title.startsWith('FA宣言選手を公示'))!;
  assert.equal(notice.title, 'FA宣言選手を公示　今オフは4人が権利を行使');
  assert.equal(notice.date, '2026-10-27');
  assert.ok(notice.body.some((b) => b.startsWith('【花桜】有馬創（一塁手、国内FA権）')));
  assert.ok(notice.body.some((b) => b.includes('白虎豪真は権利を行使せずに残留')));
});

test('2026-2027のオフ：ドラフトは12球団が支配下6人・育成3人で、注目の5人は抽選で交渉権を得た球団の1位。引退・戦力外も2025年のオフと同じくらい', () => {
  const draft = news2026.find((a) => a.category === 'draft' && a.title.startsWith('ドラフト会議'))!;
  assert.equal(draft.date, '2026-10-23');
  assert.equal(draft.body.length, 12);
  assert.ok(draft.body.every((b) => b.includes('6位') && b.includes('育成3位') && !b.includes('7位')), draft.body.join('\n'));
  for (const [team, name] of [['金ノダンク', '霧島蒼真'], ['ジョガワ', '竜崎大河'], ['サックス', '葛城隼人'], ['花桜', '天羽颯'], ['神山国', '鳴海湊']]) {
    assert.ok(draft.body.some((b) => b.startsWith(`【${team}】1位 ${name}`)), name);
  }
  const draws = prospectNews(2026, DRAFT_PROSPECTS[2026], teamsOf(2026, teams)).filter((a) => a.category === 'draft');
  assert.equal(draws.length, 5);
  assert.ok(draws.some((a) => a.title === '創成大・霧島蒼真に3球団が1位で競合　抽選で金ノダンクが交渉権'));
  const release = news2026.find((a) => a.category === 'release')!;
  assert.match(release.title, /12球団で(\d+)人/);
  assert.ok(Number(/(\d+)人/.exec(release.title)![1]) >= 70, release.title);
  assert.ok(news2026.filter((a) => a.category === 'retire').length >= 12);
});
