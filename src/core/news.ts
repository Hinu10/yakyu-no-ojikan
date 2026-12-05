// オフシーズンのニュース。前の年と次の年の名簿の違い（だれが抜け、だれが入ったか）と前の年の成績から、ネットニュースのような記事を作る。
// 記事は新しい順。いちばん大きな話題（海外移籍など）は先頭に固定する。シーズン中の FA 権の取得も記事にする（faRightNews）。
import { battingAverage, earnedRunAverage, type BattingLine, type PitchingLine } from './gameState.ts';
import type { Season } from './history.ts';
import type { FaRight, PastRoster, Prospect } from './seasons.ts';
import type { OffseasonMove } from './offseason.ts';
import { allBatters, allPitchers, ballPowerOf, isForeign, managerOf, roleOf, type Batter, type Pitcher, type TeamData } from './teams.ts';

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
  series: 'ニーマシリーズ',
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
const POSITION_NAME: Record<Batter['position'], string> = { P: '投手', C: '捕手', '1B': '一塁手', '2B': '二塁手', '3B': '三塁手', SS: '遊撃手', LF: '左翼手', CF: '中堅手', RF: '右翼手', DH: '指名打者' };
const roleName = (p: Player) => (isBatter(p) ? POSITION_NAME[p.position] : { starter: '先発投手', reliever: '中継ぎ投手', closer: '抑え投手' }[roleOf(p)]);
/** 見出しに使う名前（姓名のあいだの空白を詰める）。 */
const tight = (name: string) => name.replace(/\s/g, '');

/** 名前から決まる 0〜n-1 の数（同じ選手ならいつも同じ言い回し・日付になる）。 */
function hash(text: string, n: number): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % n;
}
const pickBy = <T>(key: string, list: T[]): T => list[hash(key, list.length)];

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

/** 前の年に活躍した選手か（FA の争奪戦になる）。 */
function star(p: Player, stats: SeasonStats): boolean {
  if (isBatter(p)) {
    const l = stats.batting[p.id];
    return !!l && l.pa >= 300 && ((battingAverage(l) ?? 0) >= 0.28 || l.hr >= 20);
  }
  const l = stats.pitching[p.id];
  return !!l && l.outs >= 150 && (earnedRunAverage(l) ?? 99) <= 3;
}

/** 前の年に出番の多かった選手か（引退か戦力外かを分ける）。 */
const regular = (p: Player, stats: SeasonStats) => (isBatter(p) ? (stats.batting[p.id]?.pa ?? 0) >= 150 : (stats.pitching[p.id]?.outs ?? 0) >= 90);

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

const QUOTES_JOIN = ['新しいチームで日本一を目指します', '一日でも早くチームの力になれるよう準備したい', 'ファンの皆さんの前で結果を出したい', '求めてもらえたことがうれしい。全力でプレーします'];
const QUOTES_LEAVE = ['これまで応援してくださった皆さんに感謝しています', 'このチームで野球ができて幸せでした', '最高の仲間に恵まれた野球人生でした'];
const QUOTES_MANAGER_LEAVE = ['結果を出せず、ファンの皆さんに申し訳ない気持ちでいっぱいです', '選手たちはよく戦ってくれた。次の監督のもとで、さらに強いチームになってほしい', 'このチームのユニフォームを着て指揮を執れたことを誇りに思います', '力不足でした。応援してくださった皆さんに感謝しかありません'];
const QUOTES_MANAGER_NEW = ['勝ちにこだわる野球で、ファンの皆さんを喜ばせたい', '選手一人ひとりの力を引き出し、優勝を目指します', '全員で戦うチームをつくりたい。春のキャンプから厳しくいきます', '最下位からの出直し。一つずつ積み上げて、必ず強いチームにします'];
const QUOTES_MANAGER_STAY = ['もう一度、頂点を目指して戦います', '今季の悔しさを来季に必ず晴らしたい', '選手と一緒に、もっと強いチームをつくっていきたい'];

function describeNewcomer(p: Player): string {
  if (isBatter(p)) {
    if (p.power >= 85) return '長打力が持ち味の大砲';
    if (p.meet >= 75) return '広角に打ち分ける好打者';
    if (p.speed >= 80) return '俊足が武器の';
    return '';
  }
  if (p.velocity >= 155) return `最速${p.velocity}キロの剛腕`;
  if (p.control >= 75) return '制球力が持ち味の';
  return '';
}

const teamOf = (list: TeamData[], id: string) => list.find((t) => t.id === id)!;
const everyone = (t: TeamData) => [...allBatters(t), ...allPitchers(t)];
const where = (t: TeamData, p: Player): '1軍' | '2軍' | '育成' =>
  [...t.batters, ...t.pitchers].some((x) => x.id === p.id) ? '1軍' : [...(t.development?.batters ?? []), ...(t.development?.pitchers ?? [])].some((x) => x.id === p.id) ? '育成' : '2軍';

/**
 * 前の年（before）から次の年（after）への名簿の違いで、オフシーズンのニュースを作る。
 * notes はその年の名簿づくりの書きこみ（FA かトレードか、抜け方、現役ドラフト）。stats は前の年の成績。
 */
export function offseasonNews(year: number, before: TeamData[], after: TeamData[], stats: SeasonStats, notes: PastRoster[] = []): NewsArticle[] {
  const out: NewsArticle[] = [];
  // 戦力外・現役ドラフト・ドラフトは、球団ごとに集めてからまとめて1本の記事にする。
  const released: { team: string; player: Player }[] = [];
  const activeDraft: { team: string; from: string; player: Player }[] = [];
  const draft: { team: string; rookies: Player[] }[] = [];
  const add = (a: Omit<NewsArticle, 'id'>) => out.push({ ...a, id: `${a.category}-${out.length}` });
  const short = (id: string) => teamOf(after, id).shortName;
  const full = (id: string) => teamOf(after, id).nameJa;
  const note = (team: string) => notes.find((n) => n.team === team);
  // 監督の退任・就任の言葉は、球団ごとに違うものにする。
  let managerChanges = 0;

  // 移籍：前の年はほかの球団にいて、次の年に入った選手。
  const moved = new Map<string, { from: string; to: string; player: Player; how: 'fa' | 'trade' | 'active-draft' | 'release-signing' }>();
  for (const t of after) {
    const had = new Set(everyone(teamOf(before, t.id)).map((p) => p.name));
    for (const p of everyone(t)) {
      if (had.has(p.name)) continue;
      const from = before.find((o) => o.id !== t.id && everyone(o).some((x) => x.name === p.name));
      if (!from) continue;
      const old = everyone(from).find((x) => x.name === p.name)!;
      const oldInMinors = [...(from.farm?.batters ?? []), ...(from.farm?.pitchers ?? []), ...(from.development?.batters ?? []), ...(from.development?.pitchers ?? [])].some((x) => x.id === old.id);
      const how = note(from.id)?.transferred?.find((x) => x.id === p.id || x.id === old.id)?.how ?? (oldInMinors ? 'release-signing' : 'fa');
      moved.set(p.name, { from: from.id, to: t.id, player: old, how });
    }
  }
  for (const { from, to, player: p, how } of moved.values()) {
    // すでに手書きの記事で発表した移籍（core/lateNews.ts）。
    if (note(from)?.transferred?.find((x) => x.id === p.id)?.announced) continue;
    if (how === 'active-draft') {
      activeDraft.push({ team: to, from, player: p });
      continue;
    }
    const line = statLine(p, stats);
    const s = statLine(p, stats, true);
    if (how === 'release-signing') {
      released.push({ team: from, player: p });
      const development = where(teamOf(after, to), everyone(teamOf(after, to)).find((x) => x.name === p.name)!) === '育成';
      add({
        category: 'release-signing',
        date: dateIn(year, '11-05', '12-20', p.name),
        title: `${short(to)}、${short(from)}から戦力外通告を受けた${tight(p.name)}を${development ? '育成で' : ''}獲得`,
        lead: `${full(to)}は、${full(from)}から戦力外通告を受けた${tight(p.name)}${roleName(p)}と${development ? '育成' : '支配下'}契約を結んだ。`,
        body: [line ? `昨季は${line}。` : '昨季は出場機会が限られていた。', `入団後は新天地での再起を目指す。`],
        teams: [to, from]
      });
      continue;
    }
    if (how === 'trade') {
      add({
        category: 'trade',
        date: dateIn(year, '12-01', '12-25', p.name),
        title: `${short(to)}と${short(from)}がトレード成立　${tight(p.name)}が${short(to)}へ`,
        lead: `${full(to)}と${full(from)}は、${tight(p.name)}${roleName(p)}の金銭トレードが成立したと発表した。`,
        body: [line ? `${tight(p.name)}は昨季、${line}。` : `${tight(p.name)}は昨季、出場の機会が限られていた。`, `${short(to)}は内野の層を厚くしたい考えで、${short(from)}は若手の起用を進める。`, `${tight(p.name)}は「${pickBy(p.name, QUOTES_JOIN)}」とコメントした。`],
        teams: [to, from]
      });
      continue;
    }
    add({
      category: 'fa',
      date: dateIn(year, '11-10', '12-24', p.name),
      title: `${short(to)}、${short(from)}の${tight(p.name)}をFAで獲得${s ? `　昨季は${s}` : ''}`,
      lead: `${full(to)}は、${full(from)}から国内FA権を行使していた${tight(p.name)}${roleName(p)}の獲得を発表した。`,
      body: [
        line ? `${tight(p.name)}は昨季、${line}。` : '',
        star(p, stats) ? `複数球団による争奪戦の末、${short(to)}入りを決めた。` : `出場機会を求めて権利を行使し、${short(to)}が手を挙げた。`,
        `入団会見では「${pickBy(p.name, QUOTES_JOIN)}」と意気込みを語った。`
      ].filter(Boolean),
      teams: [to, from]
    });
  }

  for (const t of after) {
    const prev = teamOf(before, t.id);
    const now = new Set(everyone(t).map((p) => p.name));
    const was = new Set(everyone(prev).map((p) => p.name));
    const n = note(t.id);

    // 抜けた選手：海外・外国人の退団・引退・戦力外（移籍は上で扱った）。
    for (const p of everyone(prev)) {
      if (now.has(p.name) || moved.has(p.name) || n?.announced?.includes(p.id)) continue;
      const line = statLine(p, stats);
      const s = statLine(p, stats, true);
      const kind = n?.departed?.[p.id] ?? (isForeign(p) ? 'foreign-out' : regular(p, stats) ? 'retire' : 'release');
      if (kind === 'overseas') {
        const b = isBatter(p) ? stats.batting[p.id] : null;
        const crown = b && b.pa >= 400 ? `打率${(battingAverage(b) ?? 0).toFixed(3).replace(/^0/, '')}・${b.hr}本・${b.rbi}打点` : s;
        add({
          category: 'overseas',
          pinned: true,
          date: dateIn(year, '11-28', '12-08', p.name),
          title: `${short(t.id)}・${tight(p.name)}が海外挑戦へ　昨季は${crown}${b && b.hr >= 50 ? 'の三冠王' : ''}`,
          lead: `${full(t.id)}は、${tight(p.name)}${roleName(p)}の海外移籍を容認したと発表した。球界を代表する打者が、新たな舞台に挑む。`,
          body: [
            line ? `${tight(p.name)}は昨季、${line}。${b && b.hr >= 50 ? '打撃三部門のすべてでリーグの頂点に立った。' : ''}` : '',
            `会見では「育ててもらった球団とファンの皆さんに感謝しています。向こうでも自分の打撃を貫きたい」と語った。`,
            `${short(t.id)}にとっては${isBatter(p) && p.position === 'C' ? '主砲であり正捕手でもある' : '中心'}選手の流出となり、来季はチームの形が大きく変わる。`
          ].filter(Boolean),
          teams: [t.id]
        });
      } else if (kind === 'foreign-out') {
        const seasonYear = year - 1;
        const record = isBatter(p) ? stats.batting[p.id] : stats.pitching[p.id];
        const seasonResult = isBatter(p)
          ? record && 'pa' in record
            ? `【${seasonYear}年1軍成績】${record.g ?? 0}試合、打率${record.ab ? (battingAverage(record) ?? 0).toFixed(3).replace(/^0/, '') : '―'}、${record.hr}本塁打、${record.rbi}打点`
            : `【${seasonYear}年1軍成績】出場0試合`
          : record && 'outs' in record
            ? `【${seasonYear}年1軍成績】${record.g ?? 0}試合登板、${record.w}勝${record.l}敗、防御率${record.outs ? (earnedRunAverage(record) ?? 0).toFixed(2) : '―'}`
            : `【${seasonYear}年1軍成績】登板0試合`;
        add({
          category: 'foreign-out',
          date: dateIn(year, year === 2027 ? '10-29' : '11-01', year === 2027 ? '11-26' : '12-05', p.name),
          title: `${short(t.id)}、${p.name}の退団を発表${s ? `　昨季は${s}` : ''}`,
          lead: `${full(t.id)}は、${p.name}${roleName(p)}と来季の契約を結ばないと発表した。`,
          body: [seasonResult, `球団は新たな外国人選手の獲得を進める。`],
          teams: [t.id]
        });
      } else if (kind === 'retire') {
        add({
          category: 'retire',
          date: dateIn(year, '09-28', '10-15', p.name),
          title: `${short(t.id)}・${tight(p.name)}が現役引退を表明`,
          lead: `${full(t.id)}の${tight(p.name)}${roleName(p)}が、今季限りでの現役引退を表明した。`,
          body: [line ? `今季は${line}。` : '', `会見では「${pickBy(p.name, QUOTES_LEAVE)}」と涙ながらに語った。本拠地での最終戦では、セレモニーが行われる予定だ。`].filter(Boolean),
          teams: [t.id]
        });
      } else {
        // 戦力外はまとめて1本の記事にする（下で）。
        released.push({ team: t.id, player: p });
      }
    }

    // 首脳陣：監督の去就と、コーチの退任・就任（前の年と次の年の首脳陣の違い）。
    const boss = managerOf(prev);
    const newBoss = managerOf(t);
    if (n?.manager?.stays && boss.name === newBoss.name) {
      add({
        category: 'manager',
        date: dateIn(year, '10-03', '10-15', boss.name),
        title: `${short(t.id)}・${tight(boss.name)}監督が来季も続投`,
        lead: `${full(t.id)}は、${tight(boss.name)}監督が来季も指揮を執ると発表した。`,
        body: [n.manager.note, `${tight(boss.name)}監督は「${pickBy(boss.name, QUOTES_MANAGER_STAY)}」と話した。`],
        teams: [t.id]
      });
    }
    if (boss.name !== newBoss.name) {
      add({
        category: 'manager',
        date: dateIn(year, '09-30', '10-08', boss.name),
        title: `${short(t.id)}・${tight(boss.name)}監督が今季限りで退任`,
        lead: `${full(t.id)}は、${tight(boss.name)}監督が今季限りで退任すると発表した。`,
        body: [n?.manager?.note ?? '今季限りでユニフォームを脱ぐ。', `会見では「${QUOTES_MANAGER_LEAVE[managerChanges % QUOTES_MANAGER_LEAVE.length]}」と語った。`],
        teams: [t.id]
      });
      const promoted = prev.staff.find((m) => m.name === newBoss.name);
      add({
        category: 'manager',
        date: dateIn(year, '10-10', '10-22', newBoss.name),
        title: promoted ? `${short(t.id)}の新監督に${tight(newBoss.name)}${promoted.role}が昇格` : `${short(t.id)}の新監督に${tight(newBoss.name)}氏が就任`,
        lead: `${full(t.id)}は、${tight(boss.name)}監督の後任として、${promoted ? `${promoted.role}の` : ''}${tight(newBoss.name)}${promoted ? '' : '氏'}が新監督に就任すると発表した。背番号は${newBoss.number}。`,
        body: [n?.manager?.successor ?? '', `就任会見では「${QUOTES_MANAGER_NEW[managerChanges++ % QUOTES_MANAGER_NEW.length]}」と抱負を語った。`].filter(Boolean),
        teams: [t.id]
      });
    }
    const coaches = (list: TeamData['staff']) => list.slice(1);
    const left = coaches(prev.staff).filter((m) => !t.staff.some((x) => x.name === m.name));
    const joined = coaches(t.staff).filter((m) => !prev.staff.some((x) => x.name === m.name));
    const shifted = coaches(t.staff).filter((m) => prev.staff.some((x) => x.name === m.name && x.role !== m.role));
    if (left.length || joined.length) {
      const names = (list: TeamData['staff']) => list.map((m) => `${m.role} ${tight(m.name)}`).join('、');
      const first = left[0] ?? joined[0];
      add({
        category: 'coach',
        date: dateIn(year, '10-15', '10-27', `${t.id}-coach`),
        title: left.length
          ? `${short(t.id)}、来季のコーチ陣を発表　${tight(first.name)}${first.role}${left.length > 1 ? `ら${left.length}人` : ''}が退任`
          : `${short(t.id)}、来季のコーチ陣を発表　${tight(first.name)}氏が${first.role}に就任`,
        lead: `${full(t.id)}は、来季のコーチングスタッフを発表した。${newBoss.name !== boss.name ? `${tight(newBoss.name)}新監督のもとで、首脳陣を一新する。` : ''}`,
        body: [left.length ? `【退任】${names(left)}` : '', joined.length ? `【新任】${names(joined)}` : '', shifted.length ? `【配置転換】${names(shifted)}` : ''].filter(Boolean),
        teams: [t.id]
      });
    }

    // 海外から戻る元所属選手：獲得調査に動く球団と、提示額。
    for (const r of n?.returning ?? []) {
      const scouts = r.scouted.map(short);
      add({
        category: 'return-scout',
        pinned: true,
        date: dateIn(year, '10-18', '10-23', r.name),
        title: `${r.record}${tight(r.name)}がニーマ球界復帰へ　古巣・${short(t.id)}など${scouts.length}球団が獲得調査`,
        lead: `海外でプレーしていた${tight(r.name)}${r.role}が、来季からニーマ球界に復帰する意向を固めた。古巣の${full(t.id)}をはじめ、${scouts.length}球団が獲得に向けて調査を進めていることが分かった。`,
        body: [...r.body, `【調査に動く球団】${scouts.join('、')}`],
        teams: r.scouted
      });
      if (!r.offers?.length) continue;
      const offers = [...r.offers].sort((a, b) => b.total - a.total);
      const top = offers[0];
      const yen = (x: number) => `${x}億円`;
      add({
        category: 'return-scout',
        pinned: true,
        date: dateIn(year, '10-25', '10-27', r.name),
        title: `${tight(r.name)}争奪戦、提示額が跳ね上がる　${short(top.team)}は${top.years}年総額${yen(top.total)}`,
        lead: `ニーマ球界への復帰を決めた${tight(r.name)}${r.role}をめぐり、各球団の提示額が球界の常識を超える水準に達している。最高額は${full(top.team)}の${top.years}年総額${yen(top.total)}（推定）とみられる。`,
        body: [
          ...offers.map((o) => `【${short(o.team)}】${o.years}年総額${yen(o.total)}（年平均${yen(Math.round((o.total / o.years) * 10) / 10)}）`),
          `年平均で最も高いのは${short([...offers].sort((a, b) => b.total / b.years - a.total / a.years)[0].team)}。${offers.some((o) => o.team === t.id) ? `古巣の${short(t.id)}も球団史上最高の条件を示し、背番号10を空けて帰りを待つ。` : ''}`,
          `交渉の行方は年明けまでもつれる見通しで、${tight(r.name)}は「条件だけでなく、どこで一番自分の打撃を出せるかで決めたい」と話している。`
        ].filter(Boolean),
        teams: offers.map((o) => o.team)
      });
    }

    // 入った選手：新外国人・現役ドラフト・ドラフト（移籍は上で扱った）。
    const rookies: Player[] = [];
    for (const p of everyone(t)) {
      // 海外から戻った選手は新人ではない（記事は獲得調査と手書きの続報）。
      // 手書きの記事で発表した新外国人（core/lateNews.ts）も同じ。
      if (was.has(p.name) || moved.has(p.name) || n?.announced?.includes(p.id) || notes.some((x) => x.returning?.some((r) => r.name === p.name))) continue;
      const desc = describeNewcomer(p);
      if (isForeign(p)) {
        add({
          category: 'foreign-in',
          date: dateIn(year, year === 2027 ? '11-10' : '12-10', year === 2027 ? '11-30' : '01-28', p.name),
          title: `${short(t.id)}、新外国人${p.name}の獲得を発表${desc ? `　${desc}` : ''}`,
          lead: `${full(t.id)}は、${p.name}${roleName(p)}と来季の契約を結んだと発表した。`,
          body: [`${desc ? `${desc}${desc.endsWith('の') ? '選手' : ''}として期待がかかる。` : '即戦力として期待がかかる。'}${isBatter(p) ? '中軸を担う打者として' : '投手陣の柱として'}、開幕からの活躍が見込まれる。`, `球団を通じて「${pickBy(p.name, QUOTES_JOIN)}」とコメントした。`],
          teams: [t.id]
        });
      } else {
        rookies.push(p);
      }
    }
    if (rookies.length) draft.push({ team: t.id, rookies });

    // 開幕投手：前の年と違う投手が投げる。
    const opener = t.pitchers.find((p) => p.id === t.startingPitcher);
    const last = prev.pitchers.find((p) => p.id === prev.startingPitcher);
    if (opener && last && opener.name !== last.name) {
      const s = statLine(everyone(prev).find((x) => x.name === opener.name) ?? opener, stats);
      add({
        category: 'opener',
        date: dateIn(year, '03-05', '03-20', opener.name),
        title: `${short(t.id)}の開幕投手は${tight(opener.name)}　昨季の${tight(last.name)}から交代`,
        lead: `${full(t.id)}の監督は、開幕戦の先発を${tight(opener.name)}に任せると明言した。`,
        body: [s ? `${tight(opener.name)}は昨季、${s}。` : `${tight(opener.name)}は今季、ローテーションの柱として期待される。`, `「任せてもらえる以上、チームに勢いをつける投球をしたい」と意気込んだ。`],
        teams: [t.id]
      });
    }
  }

  // ドラフト会議：12球団の指名をまとめる。1軍に入った新人は別の記事にする。
  if (draft.length) {
    // id に指名順位が入っていれば（「kanbu-d26-1」）その順、なければ力の順。
    const round = (p: Player) => Number(/-d\d+-(\d+)$/.exec(p.id)?.[1] ?? Infinity);
    const rank = (t: TeamData, list: Player[]) => [...list].sort((a, b) => round(a) - round(b) || strength(b) - strength(a)).map((p) => ({ p, dev: where(t, p) === '育成' }));
    const lines = draft.map(({ team, rookies }) => {
      const t = teamOf(after, team);
      const list = rank(t, rookies);
      const main = list.filter((x) => !x.dev).map((x, i) => `${i + 1}位 ${tight(x.p.name)}（${roleName(x.p)}）`);
      const dev = list.filter((x) => x.dev).map((x, i) => `育成${i + 1}位 ${tight(x.p.name)}`);
      return `【${t.shortName}】${[...main, ...dev].join('、')}`;
    });
    const top = draft
      .map(({ team, rookies }) => ({ team, p: rank(teamOf(after, team), rookies).filter((x) => !x.dev)[0]?.p }))
      .filter((x) => x.p)
      .sort((a, b) => strength(b.p!) - strength(a.p!))[0];
    add({
      category: 'draft',
      date: `${year - 1}-10-23`,
      title: `ドラフト会議、12球団の指名選手が決まる${top ? `　注目の${tight(top.p!.name)}は${short(top.team)}へ` : ''}`,
      lead: `プロ野球のドラフト会議が開かれ、12球団が支配下・育成の選手を指名した。`,
      body: lines,
      teams: draft.map((d) => d.team)
    });
    for (const { team, rookies } of draft) {
      const t = teamOf(after, team);
      // 開幕スタメン・先発ローテーション・抑えに入った新人だけ（1軍の控えは一覧の記事に任せる）。
      const key = (x: Player) => (isBatter(x) ? t.lineup.includes(x.id) : roleOf(x) !== 'reliever' && t.pitchers.some((q) => q.id === x.id));
      for (const p of rookies.filter(key)) {
        const starter = isBatter(p);
        add({
          category: 'draft',
          date: dateIn(year, '03-15', '03-26', p.name),
          title: `${t.shortName}のルーキー${tight(p.name)}、${starter ? '開幕スタメンへ' : roleOf(p as Pitcher) === 'closer' ? '新人で抑えに抜てき' : '開幕ローテーション入り'}`,
          lead: `${t.nameJa}のドラフト指名ルーキー、${tight(p.name)}${roleName(p)}が開幕1軍の切符をつかんだ。`,
          body: [`キャンプ・オープン戦でアピールを続け、首脳陣の評価を高めた。${starter ? '開幕戦のスタメンに名を連ねる見込みだ。' : '1年目から大役を任される。'}`, `「${pickBy(p.name, QUOTES_JOIN)}」と目を輝かせた。`],
          teams: [team]
        });
      }
    }
  }

  // 現役ドラフト：まとめて1本。
  if (activeDraft.length) {
    add({
      category: 'active-draft',
      date: `${year - 1}-12-09`,
      title: `現役ドラフト、12球団の獲得選手が決まる`,
      lead: `出場の機会が少ない選手の移籍を活発にする現役ドラフトが行われ、各球団が1人ずつ選手を獲得した。`,
      body: activeDraft.map(({ team, from, player: p }) => `【${short(team)}】${tight(p.name)}（${roleName(p)}、${short(from)}から）`),
      teams: activeDraft.map((x) => x.team)
    });
  }

  // 戦力外通告：まとめて1本。
  if (released.length) {
    add({
      category: 'release',
      date: `${year - 1}-10-08`,
      title: `戦力外通告、12球団で${released.length}人　トライアウトで再起を期す`,
      lead: `各球団が来季の契約を結ばない選手を発表した。`,
      body: [...new Set(released.map((x) => x.team))].map((team) => {
        const t = teamOf(before, team);
        const list = released.filter((x) => x.team === team).map(({ player: p }) => `${tight(p.name)}（${where(t, p) === '育成' ? '育成・' : ''}${roleName(p)}）`);
        return `【${short(team)}】${list.join('、')}`;
      }),
      teams: [...new Set(released.map((x) => x.team))]
    });
  }

  // 新しい順。固定の記事は先頭。
  return out.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.date.localeCompare(a.date));
}

const strength = (p: Player) => (isBatter(p) ? p.meet + p.power + 0.3 * p.speed : p.control + p.breaking + (p.velocity - 130) * 2.5);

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

const QUOTES_FA_RIGHT = ['今はチームの優勝だけを考えてプレーしたい', '権利のことはシーズンが終わってから考えます', 'ここまで1軍でやってこられたのは、支えてくれた皆さんのおかげです', '目の前の1試合に集中するだけです'];

const QUOTES_FA_DECLARE = ['自分の価値を確かめたい。どの球団とも真剣に話をしたい', '野球人生で一度きりの権利。悔いのないように考えたい', '新しい環境で挑戦したい気持ちもある。しっかり話を聞きたい', 'チームには感謝している。そのうえで、ほかの球団の評価も聞いてみたい'];
const QUOTES_FA_OFFER = ['どの球団からも熱意を感じている。年内には結論を出したい', '条件だけでなく、どれだけ必要とされているかを大事にしたい', 'ありがたい評価をいただいた。家族とよく相談して決めます', '一番自分を生かしてくれる場所を選びたい'];

const QUOTES_FA_SCOUT = ['まだ何も決めていません。チームのことも含めて、じっくり考えたい', '評価していただけるのはありがたいこと。家族と相談して決めます', '今はシーズンの疲れを取ることが先。落ち着いてから考えます', 'このチームへの思いもある。悔いのない決断をしたい'];

/**
 * シーズン中に FA 権を取った選手の記事（6〜9月）。teams はその年の名簿。
 * 獲得調査に動く球団（scouted）があれば、シーズン後（10月）にその記事も出して先頭に固定する。stats はその年の成績。
 */
export function faRightNews(year: number, rights: FaRight[], teams: TeamData[], stats?: SeasonStats): NewsArticle[] {
  const out: NewsArticle[] = [];
  // FA 宣言した選手の言葉は、選手ごとに違うものにする。
  let declared = 0;
  for (const r of rights) {
    const team = teams.find((t) => everyone(t).some((p) => p.id === r.id));
    if (!team) continue;
    const p = everyone(team).find((x) => x.id === r.id)!;
    const right = r.kind === 'domestic' ? '国内FA権' : '海外FA権';
    const start = Date.UTC(year, 5, 1);
    const date = new Date(start + hash(p.name, Math.round((Date.UTC(year, 8, 20) - start) / 86400000) + 1) * 86400000).toISOString().slice(0, 10);
    out.push({
      id: `fa-right-${out.length}`,
      category: 'fa-right',
      date,
      title: `${team.shortName}・${tight(p.name)}が${right}を取得`,
      lead: `${team.nameJa}の${tight(p.name)}${roleName(p)}が、出場選手登録の日数が規定に達し、${right}を取得した。`,
      body: [
        `プロ入りから1軍での出場を重ね、主力の${roleName(p)}としてチームを支えてきた。「${pickBy(p.name, QUOTES_FA_RIGHT)}」と話した。`,
        r.kind === 'domestic' ? '権利を行使するかどうかは、シーズン後に判断する見通し。' : '国内FA権はすでに取得しており、海外挑戦の可能性にも注目が集まる。'
      ],
      teams: [team.id]
    });
    if (!r.scouted?.length) continue;
    const names = r.scouted.map((id) => teams.find((t) => t.id === id)?.shortName ?? id);
    const line = stats && statLine(p, stats);
    out.push({
      id: `fa-scout-${out.length}`,
      category: 'fa-scout',
      date: `${year}-10-${String(10 + hash(p.name, 15)).padStart(2, '0')}`,
      title: `${team.shortName}・${tight(p.name)}の獲得調査に${names.length}球団　${names.join('・')}が動向注視`,
      lead: `今季、${right}を取得した${team.nameJa}の${tight(p.name)}${roleName(p)}について、${names.join('、')}の${names.length}球団が獲得調査を進めていることが分かった。`,
      body: [
        line ? `今季は${line}。` : `今季も主力の${roleName(p)}としてチームを支えた。`,
        `${names.length === 2 ? '両球団とも' : 'いずれの球団も'}${isBatter(p) ? '打線の強化' : '投手陣の強化'}を課題にしており、権利を行使すれば${names.length >= 3 ? '争奪戦となる可能性がある' : '獲得に乗り出す見通し'}。${team.shortName}は残留を求めて交渉する方針。`,
        `${tight(p.name)}は「${pickBy(p.id, QUOTES_FA_SCOUT)}」と話している。`
      ],
      teams: [team.id, ...r.scouted],
      pinned: true
    });
    // FA 宣言・残留は10月24〜26日。条件の提示は宣言の2日後（27日まで）。
    const decided = 24 + hash(p.name, 3);
    if (r.decision === 'declare') {
      out.push({
        id: `fa-declare-${out.length}`,
        category: 'fa-declare',
        date: `${year}-10-${decided}`,
        title: `${team.shortName}・${tight(p.name)}が${right}の行使を表明　${names.join('・')}が獲得へ`,
        lead: `${team.nameJa}の${tight(p.name)}${roleName(p)}が、今季取得した${right}を行使すると球団に伝えた。`,
        body: [
          `調査を進めていた${names.join('、')}が、本格的に獲得へ乗り出す見通し。${team.shortName}も残留を求めて交渉を続ける。`,
          `${tight(p.name)}は「${QUOTES_FA_DECLARE[declared % QUOTES_FA_DECLARE.length]}」と語った。`,
          ...playerStatus(p.id, teams, stats)
        ],
        teams: [team.id, ...r.scouted]
      });
    }
    if (r.decision === 'declare' && r.offers?.length) {
      const offers = [...r.offers].sort((a, b) => b.total - a.total);
      const top = offers[0];
      const own = offers.find((o) => o.team === team.id);
      const shortOf = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
      const yen = (x: number) => `${x}億円`;
      out.push({
        id: `fa-declare-${out.length}`,
        category: 'fa-declare',
        date: `${year}-10-${Math.min(27, decided + 2)}`,
        title: `${tight(p.name)}争奪戦、${offers.length}球団が条件提示　最高は${shortOf(top.team)}の${top.years}年総額${yen(top.total)}`,
        lead: `${right}を行使した${team.nameJa}の${tight(p.name)}${roleName(p)}をめぐり、${offers.length}球団が条件を示したことが分かった。${own ? `${team.shortName}も残留を求めて${own.years}年総額${yen(own.total)}を提示している。` : ''}`,
        body: [
          ...offers.map((o) => `【${shortOf(o.team)}】${o.years}年総額${yen(o.total)}（年平均${yen(Math.round((o.total / o.years) * 10) / 10)}）${o.team === team.id ? '・残留の条件' : ''}`),
          line ? `今季は${line}。${isBatter(p) ? (p.power >= 75 ? '長打力のある' : '実績のある') : '計算できる'}${roleName(p)}は各球団の補強の目玉となっている。` : '',
          `${tight(p.name)}は「${QUOTES_FA_OFFER[declared % QUOTES_FA_OFFER.length]}」と話した。`
        ].filter(Boolean),
        teams: offers.map((o) => o.team)
      });
    }
    if (r.decision === 'declare' && r.talks) {
      const shortOf = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
      const fav = r.talks.favorite;
      const offer = r.offers?.find((o) => o.team === fav);
      out.push({
        id: `fa-declare-${out.length}`,
        category: 'fa-declare',
        date: `${year}-10-${Math.min(27, decided + 3)}`,
        title: `${tight(p.name)}の移籍先、${shortOf(fav)}が最有力か　${team.shortName}は残留へ条件上積みも`,
        lead: `${right}を行使した${team.nameJa}の${tight(p.name)}${roleName(p)}の交渉が本格化している。${offer ? `${offer.years}年総額${offer.total}億円を示した` : ''}${teams.find((t) => t.id === fav)?.nameJa ?? fav}が一歩リードしているとみられるが、まだ結論は出ていない。`,
        body: [...r.talks.stances.map((x) => `【${shortOf(x.team)}】${x.text}`), `${tight(p.name)}は「まだ何も決めていない。それぞれの話をしっかり聞いてから決めたい」と話している。`],
        teams: [team.id, ...r.talks.stances.map((x) => x.team).filter((id) => id !== team.id)]
      });
    }
    if (r.decision === 'declare') declared++;
    if (r.decision === 'stay') {
      out.push({
        id: `fa-stay-${out.length}`,
        category: 'fa-stay',
        date: `${year}-10-${decided}`,
        title: `${team.shortName}・${tight(p.name)}が${right}を行使せず残留　${names.length}球団の調査も`,
        lead: `${team.nameJa}の${tight(p.name)}${roleName(p)}が、${right}を行使せずに残留すると発表した。`,
        body: [`${names.join('、')}の${names.length}球団が獲得を調査していたが、${tight(p.name)}はチームに残る道を選んだ。`, `「このチームで優勝したい。その思いがいちばん強かった」と話した。`],
        teams: [team.id]
      });
    }
  }
  // FA 宣言の締め切りのあと（10月27日）に、宣言した選手の公示をまとめて1本にする。
  const holder = (r: FaRight) => {
    const team = teams.find((t) => everyone(t).some((p) => p.id === r.id));
    return team && { team, p: everyone(team).find((x) => x.id === r.id)!, right: r.kind === 'domestic' ? '国内FA権' : '海外FA権' };
  };
  const listed = rights.filter((r) => r.decision === 'declare').flatMap((r) => holder(r) ?? []);
  if (listed.length) {
    const stayed = rights.filter((r) => r.decision === 'stay').flatMap((r) => holder(r) ?? []);
    const others = rights.filter((r) => !r.decision).length;
    const shortOf = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
    out.push({
      id: `fa-declare-${out.length}`,
      category: 'fa-declare',
      date: `${year}-10-27`,
      title: `FA宣言選手を公示　今オフは${listed.length}人が権利を行使`,
      lead: `ニーマ野球機構は、今オフにFA権を行使した${listed.length}選手を公示した。各選手はすでに複数の球団と交渉を進めており、今後は移籍先の決定が焦点となる。`,
      body: [
        ...listed.map(({ team, p, right }) => {
          const r = rights.find((x) => x.id === p.id)!;
          return `【${team.shortName}】${tight(p.name)}（${roleName(p)}、${right}）${r.offers?.length ? `・${r.offers.filter((o) => o.team !== team.id).map((o) => shortOf(o.team)).join('、')}が条件提示` : r.scouted?.length ? `・${r.scouted.map(shortOf).join('、')}が調査` : ''}`;
        }),
        stayed.length ? `${stayed.map(({ team, p }) => `${team.shortName}の${tight(p.name)}`).join('、')}は権利を行使せずに残留を決めた。` : '',
        others ? `今季FA権を取得したほかの${others}選手は、いずれも権利を行使しなかった。` : ''
      ].filter(Boolean),
      teams: [...new Set(listed.map(({ team }) => team.id))]
    });
  }
  return out.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.date.localeCompare(a.date));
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

/** ニーマシリーズの結果の記事（優勝した球団の日本一）。 */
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

/** ドラフトの注目選手の記事（ドラフト会議の前、9〜10月）。year はドラフトの年。 */
export function prospectNews(year: number, list: Prospect[], teams: TeamData[]): NewsArticle[] {
  const short = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
  return list
    .map((x, i): NewsArticle => {
      const names = x.teams.map(short);
      return {
        id: `prospect-${i}`,
        category: 'prospect',
        date: `${year}-${hash(x.name, 2) ? '10' : '09'}-${String(5 + hash(x.name, 15)).padStart(2, '0')}`,
        title: `ドラフト注目の${x.school}・${tight(x.name)}（${x.position}）　${x.stats.split('、')[0]}${names.length >= 3 ? `、${names.length}球団が1位候補に` : ''}`,
        lead: `今秋のドラフト会議で上位指名が確実視される${x.school}の${tight(x.name)}${x.position}に、${names.join('・')}が熱視線を送っている。`,
        body: [x.note, `【主な成績】${x.stats}`, `【1位指名を検討している球団】${names.join('、')}`, names.length >= 3 ? '1位で重複すれば抽選となる可能性が高い。' : '指名順位の駆け引きにも注目が集まる。'],
        teams: x.teams
      };
    })
    .concat(list.flatMap((x, i) => (x.won ? [drawNews(year, x, i, short)] : [])))
    .sort((a, b) => b.date.localeCompare(a.date));
}

const QUOTES_DRAW = ['名前を呼ばれた瞬間、鳥肌が立ちました。1年目から1軍で戦力になりたい', '評価していただいた球団すべてに感謝しています。引き当ててくれた球団で日本一を目指したい', 'ずっと夢見ていた舞台。まだ実感はないですが、一日でも早くチームの力になりたい'];

/** ドラフト会議で注目選手の交渉権が決まった記事。1位で重複すれば抽選。 */
function drawNews(year: number, x: Prospect, i: number, short: (id: string) => string): NewsArticle {
  const won = x.won!;
  const lost = x.teams.filter((id) => id !== won);
  const draw = x.teams.length >= 2;
  return {
    id: `draft-draw-${i}`,
    category: 'draft',
    date: `${year}-10-23`,
    title: draw
      ? `${x.school}・${tight(x.name)}に${x.teams.length}球団が1位で競合　抽選で${short(won)}が交渉権`
      : `${short(won)}、${x.school}・${tight(x.name)}を1位で単独指名`,
    lead: draw
      ? `ドラフト会議で、${x.school}の${tight(x.name)}${x.position}を${x.teams.map(short).join('・')}の${x.teams.length}球団が1位で指名し、抽選の結果、${short(won)}が交渉権を獲得した。`
      : `ドラフト会議で、${short(won)}が${x.school}の${tight(x.name)}${x.position}を1位で単独指名した。`,
    body: [
      x.note,
      draw ? `抽選を外した${lost.map(short).join('、')}は、外れ1位で別の選手を指名した。` : '',
      `指名のあと会見した${tight(x.name)}は「${QUOTES_DRAW[hash(x.name, QUOTES_DRAW.length)]}」と喜びを語った。`
    ].filter(Boolean),
    teams: [won, ...lost]
  };
}
