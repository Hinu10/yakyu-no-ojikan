// オフシーズンのニュース。オフの動き（FA・移籍・ドラフト・引退など）とシーズンの成績から、ネットニュースのような記事を作る。
// 記事は新しい順。いちばん大きな話題（海外移籍など）は先頭に固定する。
import { battingAverage, earnedRunAverage, type BattingLine, type PitchingLine } from './gameState.ts';
import type { Season } from './history.ts';
import type { OffseasonMove } from './offseason.ts';
import { allBatters, allPitchers, ballPowerOf, managerOf, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';

export type NewsCategory =
  | 'series'
  | 'game'
  | 'title'
  | 'prospect'
  | 'fa-right'
  | 'fa-scout'
  | 'fa-declare'
  | 'fa-talks'
  | 'fa-stay'
  | 'return-scout'
  | 'manager'
  | 'coach'
  | 'overseas'
  | 'fa'
  | 'trade'
  | 'release-signing'
  | 'active-draft'
  | 'foreign-in'
  | 'foreign-out'
  | 'draft'
  | 'retire'
  | 'release'
  | 'opener';
export const NEWS_LABEL: Record<NewsCategory, string> = {
  series: 'クラウンシリーズ',
  game: '試合結果',
  title: 'タイトル',
  prospect: 'ドラフト候補',
  'fa-right': 'FA権取得',
  'fa-scout': 'FA調査',
  'fa-declare': 'FA宣言',
  'fa-talks': 'FA交渉',
  'fa-stay': '残留',
  'return-scout': '国内復帰',
  manager: '監督',
  coach: 'コーチ',
  overseas: '海外移籍',
  fa: 'FA',
  trade: 'トレード',
  'release-signing': '戦力外から獲得',
  'active-draft': '現役ドラフト',
  'foreign-in': '新外国人',
  'foreign-out': '退団',
  draft: 'ドラフト',
  retire: '引退',
  release: '戦力外',
  opener: '開幕投手'
};

export interface NewsArticle {
  id: string;
  /** 2025-11-04 の形。 */
  date: string;
  category: NewsCategory;
  title: string;
  lead: string;
  body: string[];
  /** 記事に出てくる球団（ロゴを出す）。 */
  teams: string[];
  /** 先頭に固定する大きな話題。 */
  pinned?: boolean;
}

/** 選手の成績（前の年のシーズン）。 */
export interface SeasonStats {
  batting: Record<string, BattingLine>;
  pitching: Record<string, PitchingLine>;
}

type Player = Batter | Pitcher;
const isBatter = (p: Player): p is Batter => 'position' in p;
/** 見出しに使う名前（姓名のあいだの空白を詰める）。 */
const tight = (name: string) => name.replace(/\s/g, '');

/** 名前から決まる 0〜n-1 の数（同じ選手ならいつも同じ言い回し・日付になる）。 */
function hash(text: string, n: number): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % n;
}

/** 成績の一文（「打率.332、12本塁打、68打点」「12勝7敗、防御率2.45」）。出番が無ければ null。 */
export function statLine(p: Player, stats: SeasonStats, short = false): string | null {
  if (isBatter(p)) {
    const l = stats.batting[p.id];
    if (!l || l.pa < 20) return null;
    const avg = (battingAverage(l) ?? 0).toFixed(3).replace(/^0/, '');
    return short ? `打率${avg}・${l.hr}本` : `${l.g ?? 0}試合に出場して打率${avg}、${l.hr}本塁打、${l.rbi}打点`;
  }
  const l = stats.pitching[p.id];
  if (!l || l.outs < 9) return null;
  const era = (earnedRunAverage(l) ?? 0).toFixed(2);
  if (roleOf(p) === 'starter') return short ? `${l.w}勝・防御率${era}` : `${l.g ?? 0}試合に登板して${l.w}勝${l.l}敗、防御率${era}`;
  return short ? `${l.g ?? 0}登板・防御率${era}` : `${l.g ?? 0}試合に登板して防御率${era}`;
}

/** 記事の終わりに添える、選手の今季の成績と能力の値。 */
export function playerStatus(id: string, teams: TeamData[], stats?: SeasonStats): string[] {
  const p = teams.flatMap(everyone).find((x) => x.id === id);
  if (!p) return [];
  const line = stats && statLine(p, stats);
  const ability = isBatter(p)
    ? `ミート${p.meet}・パワー${p.power}・走力${p.speed}・肩力${p.arm}・守備${p.fielding}`
    : `球速${p.velocity}キロ・制球${p.control}・スタミナ${p.stamina}・変化球${p.breaking}・球威${ballPowerOf(p)}`;
  return [...(line ? [`【今季の成績】${line}`] : []), `【能力】${ability}`];
}

/** オフの日付（前の年の10月〜次の年の3月）。from・to は「10-02」の形、key で間の日が決まる。 */
function dateIn(year: number, from: string, to: string, key: string): string {
  const parse = (md: string) => {
    const [m, d] = md.split('-').map(Number);
    return new Date(Date.UTC(m >= 7 ? year - 1 : year, m - 1, d));
  };
  const a = parse(from).getTime();
  const b = parse(to).getTime();
  const days = Math.round((b - a) / 86400000);
  const d = new Date(a + hash(key, days + 1) * 86400000);
  return d.toISOString().slice(0, 10);
}


const everyone = (t: TeamData) => [...allBatters(t), ...allPitchers(t)];

/** 進行したシーズンのオフの動きから、契約・移籍・退団を欠かさず記事にする。 */
export function offseasonMoveNews(year: number, moves: OffseasonMove[], teams: TeamData[], before: TeamData[] = []): NewsArticle[] {
  const out: NewsArticle[] = [];
  const short = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
  const full = (id: string) => teams.find((t) => t.id === id)?.nameJa ?? id;
  const add = (category: NewsCategory, date: string, title: string, lead: string, body: string[], ids: string[]) =>
    out.push({ id: `${category}-${out.length}`, category, date, title, lead, body, teams: ids });
  for (const m of moves) {
    // 2026年の確定移籍・退団は lateNews に会見と成績を含む記事がある。
    if (year === 2027 && ((m.kind === 'fa' && ['有馬 創', '鴻上 英寿'].includes(m.name)) || (m.kind === 'foreign-out' && m.name === 'ミラー'))) continue;
    const name = tight(m.name);
    if (m.kind === 'fa') add('fa', dateIn(year, '11-10', '12-24', m.name), `${short(m.team)}、${short(m.from!)}の${name}をFAで獲得`, `${full(m.team)}は${full(m.from!)}からFAで${name}を獲得した。`, [`${m.note}として新天地での活躍が期待される。`], [m.team, m.from!]);
    if (m.kind === 'fa-declare') add('fa-declare', dateIn(year, '10-28', '11-08', m.name), `${short(m.team)}・${name}がFA権を行使`, `${full(m.team)}の${name}が${m.note}。`, ['他球団との交渉が解禁される。'], [m.team]);
    if (m.kind === 'fa-stay') add('fa-stay', dateIn(year, '11-10', '12-20', m.name), `${short(m.team)}・${name}が残留`, `FA権を行使した${name}が、${full(m.team)}に残留すると発表した。`, [`${m.note}としてチームに残る。`], [m.team]);
    if (m.kind === 'fa-overseas') add('overseas', dateIn(year, '11-10', '12-24', m.name), `${short(m.team)}・${name}が海外へ`, `${full(m.team)}の${name}が海外FA権を行使し、海外の球団と契約した。`, [`${m.note}として新たな舞台に挑む。`], [m.team]);
    if (m.kind === 'compensation') add('fa', dateIn(year, '12-01', '12-28', m.name), `${short(m.team)}、FAの人的補償で${short(m.from!)}の${name}を獲得`, `${full(m.team)}はFAの補償として${full(m.from!)}から${name}を獲得した。`, [`${m.note}としてチームに加わる。`], [m.team, m.from!]);
    if (m.kind === 'trade') add('trade', dateIn(year, '11-20', '12-25', m.name), `${short(m.team)}と${short(m.from!)}が金銭トレード　${name}が移籍`, `${full(m.team)}と${full(m.from!)}は${name}の金銭トレードを発表した。`, [`${m.note}として新天地で出場機会を求める。`], [m.team, m.from!]);
    if (m.kind === 'release-signing') {
      const development = m.note.startsWith('育成契約');
      const contract = development ? '育成契約' : '支配下契約';
      add('release-signing', dateIn(year, '11-05', '12-20', m.name), `${short(m.team)}、${short(m.from!)}から戦力外の${name}を${development ? '育成で' : ''}獲得`, `${full(m.team)}は${full(m.from!)}から戦力外通告を受けた${name}と${contract}を結んだ。`, [`${m.note.split('・').at(-1)}として再起を目指す。`], [m.team, m.from!]);
    }
    if (m.kind === 'foreign-in') add('foreign-in', dateIn(year, year === 2027 ? '11-10' : '12-10', year === 2027 ? '11-30' : '02-15', m.name), `${short(m.team)}、新外国人${m.name}を獲得`, `${full(m.team)}は新外国人${m.name}との契約を発表した。`, [`${m.note}としてチームに加わる。`], [m.team]);
    if (m.kind === 'foreign-out') add('foreign-out', dateIn(year, '10-10', year === 2027 ? '11-26' : '12-05', m.name), `${short(m.team)}、${m.name}が退団`, `${full(m.team)}は${m.name}と来季の契約を結ばないと発表した。`, [`${m.note}として在籍していた。`], [m.team]);
    if (m.kind === 'retire') add('retire', dateIn(year, '09-28', '10-20', m.name), `${short(m.team)}・${name}が現役引退`, `${full(m.team)}の${name}が現役引退を表明した。`, [`${m.note}としてプレーした。`], [m.team]);
  }
  for (const kind of ['release', 'draft', 'draft-dev'] as const) {
    const list = moves.filter((m) => m.kind === kind);
    if (!list.length) continue;
    const ids = [...new Set(list.map((m) => m.team))];
    const body = ids.map((id) => `【${short(id)}】${list.filter((m) => m.team === id).map((m) => `${tight(m.name)}（${m.note}）`).join('、')}`);
    const category: NewsCategory = kind === 'release' ? 'release' : 'draft';
    const title = kind === 'release' ? `戦力外通告、${ids.length}球団で${list.length}人` : kind === 'draft' ? `ドラフト会議、${ids.length}球団の指名選手が決まる` : `育成ドラフト、${ids.length}球団の指名選手が決まる`;
    const date = kind === 'release' ? `${year - 1}-10-08` : kind === 'draft' ? `${year - 1}-10-23` : `${year - 1}-10-24`;
    add(category, date, title, title, body, ids);
  }
  const active = moves.filter((m) => m.kind === 'active-draft');
  if (active.length) {
    add('active-draft', `${year - 1}-12-09`, `現役ドラフト、${active.length}球団の獲得選手が決まる`, '各球団が出場機会を求める選手を指名した。', active.map((m) => `【${short(m.team)}】${tight(m.name)}（${m.note}、${short(m.from!)}から）`), active.map((m) => m.team));
  }
  for (const t of teams) {
    const previous = before.find((x) => x.id === t.id);
    const currentPitcher = t.pitchers.find((p) => p.id === t.startingPitcher);
    const previousPitcher = previous?.pitchers.find((p) => p.id === previous.startingPitcher);
    if (!currentPitcher || !previousPitcher || currentPitcher.name === previousPitcher.name) continue;
    add('opener', dateIn(year, '03-05', '03-20', currentPitcher.name), `${short(t.id)}の開幕投手は${tight(currentPitcher.name)}`, `${full(t.id)}は開幕投手に${tight(currentPitcher.name)}を指名した。`, [`昨季の${tight(previousPitcher.name)}から交代する。`], [t.id]);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}


const QUOTES_TITLE = ['チームのみんなのおかげで取れたタイトル。来季はもっといい数字を残したい', '最後まで競り合えたのが自信になった', '一年間けがなく戦えたことがいちばんうれしい', '取れるとは思っていなかった。支えてくれた皆さんに感謝したい', 'この数字に満足せず、来季も先頭に立って戦いたい'];
/** タイトルの単位（「37本」「打率.297」）。 */
const TITLE_VALUE: Record<string, (v: string) => string> = {
  首位打者: (v) => `打率${v}`,
  本塁打王: (v) => `${v}本`,
  打点王: (v) => `${v}打点`,
  最多安打: (v) => `${v}安打`,
  最優秀防御率: (v) => `防御率${v}`,
  最多勝: (v) => `${v}勝`,
  最多奪三振: (v) => `${v}奪三振`,
  最多盗塁: (v) => `${v}盗塁`,
  最高出塁率: (v) => `出塁率${v}`,
  最高勝率: (v) => `勝率${v}`,
  最多セーブ: (v) => `${v}セーブ`,
  最優秀中継ぎ: (v) => `${v}ホールドポイント`
};

/** 1人で2つ以上のタイトルを取った選手の記事（シーズンが終わった10月の初め）。並んで1位の選手がいれば書く。 */
export function titleNews(s: Season, teams: TeamData[]): NewsArticle[] {
  const won = new Map<string, { league: string; name: string; team: string; titles: { label: string; value: string; tied: string[] }[] }>();
  for (const t of s.titles) {
    const top = t.leaders[0];
    if (!top) continue;
    const firsts = t.leaders.filter((x) => x.value === top.value);
    for (const x of firsts) {
      const key = `${t.league}:${x.team}:${x.name}`;
      const w = won.get(key) ?? { league: t.league, name: x.name, team: x.team, titles: [] };
      w.titles.push({ label: t.label, value: x.value, tied: firsts.filter((y) => y !== x).map((y) => tight(y.name)) });
      won.set(key, w);
    }
  }
  const pitching = ['最優秀防御率', '最多勝', '最多奪三振'];
  const batting = ['首位打者', '本塁打王', '打点王'];
  return [...won.values()]
    .filter((w) => w.titles.length >= 2)
    .map((w, i) => {
      const team = teams.find((t) => t.id === w.team);
      const labels = w.titles.map((x) => x.label);
      const crown = batting.every((l) => labels.includes(l)) ? '三冠王' : pitching.every((l) => labels.includes(l)) ? '投手三冠' : `${labels.join('・')}の${['', '', '二', '三', '四'][labels.length] ?? labels.length}冠`;
      const value = (x: (typeof w.titles)[number]) => `${x.label}（${(TITLE_VALUE[x.label] ?? ((v: string) => v))(x.value)}${x.tied.length ? `、${x.tied.join('・')}と並ぶ` : ''}）`;
      return {
        id: `title-${i}`,
        category: 'title' as const,
        date: `${s.year}-10-0${1 + hash(w.name, 5)}`,
        title: `${team?.shortName ?? w.team}・${tight(w.name)}が${crown}に輝く　${w.titles.map((x) => (TITLE_VALUE[x.label] ?? ((v: string) => v))(x.value)).join('・')}`,
        lead: `${w.league}の個人タイトルが確定し、${team?.nameJa ?? w.team}の${tight(w.name)}が${crown}に輝いた。`,
        body: [`【獲得したタイトル】${w.titles.map(value).join('、')}`, `「${QUOTES_TITLE[i % QUOTES_TITLE.length]}」と喜びを語った。`],
        teams: [w.team]
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** クラウンシリーズの結果の記事（優勝した球団の日本一）。 */
export function seriesNews(s: Season, teams: TeamData[]): NewsArticle[] {
  const r = s.series;
  const team = (id: string) => teams.find((t) => t.id === id);
  const winner = team(r.winner);
  const loserId = r.teams.find((id) => id !== r.winner)!;
  const loser = team(loserId);
  if (!winner || !loser) return [];
  const w = r.wins[r.teams.indexOf(r.winner)];
  const l = r.wins[r.teams.indexOf(loserId)];
  const sweep = l === 0 && !r.ties;
  const row = s.leagues.flatMap((x) => x.rows).find((x) => x.team === r.winner);
  return [
    {
      id: 'series-0',
      category: 'series',
      date: `${s.year}-10-${String(20 + hash(winner.id, 3)).padStart(2, '0')}`,
      title: `${winner.shortName}が${sweep ? `${w}連勝で` : `${w}勝${l}敗で`}${r.name}制覇　${loser.shortName}を下し日本一`,
      lead: `${r.name}は${winner.nameJa}が${loser.nameJa}を${w}勝${l}敗${r.ties ? `${r.ties}分` : ''}で破り、日本一に輝いた。`,
      body: [
        ...r.games.map((g) => `第${g.n}戦　${team(g.away)?.shortName ?? g.away} ${g.awayRuns}-${g.homeRuns} ${team(g.home)?.shortName ?? g.home}`),
        row ? `${winner.shortName}はレギュラーシーズンを${row.w}勝${row.l}敗で制しており、${sweep ? '短期決戦でも1度も負けない圧倒的な強さを見せた。' : '短期決戦でも力を示した。'}` : '',
        `${tight(managerOf(winner).name)}監督は「選手たちが最後まで自分たちの野球を貫いてくれた」とたたえた。`
      ].filter(Boolean),
      teams: [winner.id, loser.id],
      pinned: true
    }
  ];
}

