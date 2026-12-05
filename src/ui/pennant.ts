// ペナントの画面。順位表と、打撃・投手のタイトル争い、公示、前の年のシーズンを表で見せる。
import { battingAverage, earnedRunAverage } from '../core/gameState.ts';
import { calendarDay, formatRate, gamesPlayed, INTERLEAGUE, interleagueStandings, interleagueWins, isInterleague, leagues, leagueTeams, magicNumber, noticesOn, SEASON_GAMES, SEASON_YEAR, seasonOver, standings, titleRaces, winPct, type Pennant, type TitleRace } from '../core/pennant.ts';
import { seasonAwards, type SeasonAwards } from '../core/awards.ts';
import { extraTitleRaces, LAST_RECORDED_YEAR, pastAwards, pastExtras, pastPennant } from '../core/pastSeason.ts';
import { FARM_LEAGUES, miniStandings, type MiniLeague } from '../core/farm.ts';
import historyData from '../data/history.json' with { type: 'json' };
import { tripleCrowns, type Season } from '../core/history.ts';
import { SERIES_NAME, seriesStatus, type Postseason, type SeriesGame } from '../core/postseason.ts';
import { OFFSEASON_LABEL, type OffseasonKind, type OffseasonMove } from '../core/offseason.ts';
import { faRightNews, offseasonMoveNews, offseasonNews, prospectNews, seriesNews, titleNews, type NewsArticle } from '../core/news.ts';
import { lateNews } from '../core/lateNews.ts';
import { DRAFT_PROSPECTS, FA_RIGHTS, hasRoster, PAST_ROSTERS, teamsOf } from '../core/seasons.ts';
import { newsHtml } from './news.ts';
import { NOTICE_LABEL, type Notice } from '../core/registration.ts';
import { allBatters, allPitchers, ROLE_LABEL, teamStyle, type PitcherRole, type TeamData } from '../core/teams.ts';
import { formatAverage, formatEra, formatInnings } from './season.ts';
import { teamLogoSvg } from './branding.ts';

/** 前の年までのシーズン（新しい年が先）。オフシーズンで進めた年は、起動時に addPastSeasons で足す。 */
export const PAST_SEASONS: Season[] = [...(historyData.seasons as unknown as Season[])].sort((a, b) => b.year - a.year);
export function addPastSeasons(list: Season[]) {
  for (const s of list) if (!PAST_SEASONS.some((x) => x.year === s.year)) PAST_SEASONS.push(s);
  PAST_SEASONS.sort((a, b) => b.year - a.year);
}
const pastMoves = new Map<number, OffseasonMove[]>();
export function addPastMoves(byYear: Record<number, OffseasonMove[]>) {
  for (const [year, moves] of Object.entries(byYear)) pastMoves.set(Number(year), moves);
}
/** オフの動きのタブ。 */
export const OFFSEASON_TAB = 'オフの動き';
/** いまのシーズンのペナントの画面のタブ：順位表・タイトル・公示・シリーズ、ニュース、（オフシーズンを経ていれば）オフの動き。過去の年はメニューの年度で選ぶ。 */
export const pennantTabs = (offseason = false): string[] => ['順位表', '打撃タイトル', '投手タイトル', '公示', SERIES_NAME, NEWS_TAB, '交流戦', 'オールスター', 'ファーム', 'オープン戦', '表彰', ...(offseason ? [OFFSEASON_TAB] : [])];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** 「第12戦」や「シーズン終了」。全球団で一番少ない消化試合数で数える。 */
export function pennantProgress(p: Pennant, teams: TeamData[]): string {
  if (seasonOver(p, teams)) return 'シーズン終了';
  const played = Math.min(...teams.map((t) => (p.teams[t.id] ? gamesPlayed(p.teams[t.id]) : 0)));
  const inter = isInterleague(p.day) ? '・交流戦' : '';
  return played ? `${played} / ${SEASON_GAMES} 試合消化${inter}` : `開幕前（全 ${SEASON_GAMES} 試合）`;
}

/** そのチームのリーグ内の順位（1〜）。 */
export function rankOf(p: Pennant, teams: TeamData[], id: string): number {
  return standings(p, leagueTeams(teams, id)).findIndex((r) => r.team.id === id) + 1;
}

/** あなたのリーグを先にしたリーグの並び。 */
const leaguesFor = (teams: TeamData[], you: string) => {
  const list = leagues(teams);
  const mine = teams.find((t) => t.id === you)?.league;
  return [...list.filter((l) => l.name === mine), ...list.filter((l) => l.name !== mine)];
};

const teamName = (t: TeamData) => `<span class="pennant-team" style="${teamStyle(t.colors)}">${teamLogoSvg(t)}${esc(t.shortName)}</span>`;

function leagueTableHtml(p: Pennant, name: string, teams: TeamData[], you: string): string {
  const rows = standings(p, teams)
    .map((r, i) => {
      const { w, l, t, rs, ra } = r.record;
      const gb = i === 0 ? '-' : r.gamesBehind ? r.gamesBehind.toFixed(1) : '0.0';
      return `<tr class="${r.team.id === you ? 'current' : ''}"><td class="order">${i + 1}</td><td class="name">${teamName(r.team)}</td><td>${gamesPlayed(r.record)}</td><td>${w}</td><td>${l}</td><td>${t}</td><td>${formatRate(winPct(r.record))}</td><td>${gb}</td><td>${rs}</td><td>${ra}</td></tr>`;
    })
    .join('');
  const m = magicNumber(p, teams);
  const magic = m ? `<small>${esc(m.team.shortName)} ${m.magic ? `マジック ${m.magic}` : '優勝'}</small>` : '';
  return `<h3>${esc(name)}${magic}</h3><div class="roster-scroll"><table class="roster-table pennant-table"><tr><th></th><th class="name">チーム</th><th>試合</th><th>勝</th><th>敗</th><th>分</th><th>勝率</th><th>差</th><th>得点</th><th>失点</th></tr>${rows}</table></div>`;
}

function standingsHtml(p: Pennant, teams: TeamData[], you: string): string {
  const tables = leaguesFor(teams, you).map((l) => leagueTableHtml(p, l.name, l.teams, you)).join('');
  const last = p.lastRound.length
    ? `<h3>直近の結果</h3><div class="pennant-results">${p.lastRound
        .map((g) => {
          const [a, h] = [g.away, g.home].map((id) => teams.find((t) => t.id === id));
          return a && h ? `<div>${teamName(a)}<b>${g.awayRuns} - ${g.homeRuns}</b>${teamName(h)}</div>` : '';
        })
        .join('')}</div>`
    : '';
  return `${tables}${last}`;
}

function raceHtml(race: TitleRace, you: string): string {
  const rows = race.leaders.length
    ? race.leaders
        .map((l, i) => `<tr class="${l.team.id === you ? 'current' : ''}"><td class="order">${i + 1}</td><td class="name">${esc(l.name)}</td><td>${teamName(l.team)}</td><td class="value">${race.format(l.value)}</td></tr>`)
        .join('')
    : '<tr><td colspan="4" class="empty">まだ記録がありません</td></tr>';
  return `<div class="pennant-race"><h3>${race.label}${race.note ? `<small>${race.note}</small>` : ''}</h3><table class="roster-table">${rows}</table></div>`;
}

/** 交流戦の順位（12球団をまとめて）と、リーグの勝ち数。 */
function interleagueHtml(p: Pennant, teams: TeamData[], you: string): string {
  if (!p.interleague) return `<p class="empty">交流戦は${INTERLEAGUE.from + 1}日目から${INTERLEAGUE.days}試合です。</p>`;
  const rows = interleagueStandings(p, teams);
  const done = p.day >= INTERLEAGUE.from + INTERLEAGUE.days;
  const body = rows.map((r, i) => `<tr class="${r.team.id === you ? 'current' : ''}"><td class="order">${i + 1}</td><td class="name">${teamName(r.team)}${done && !i ? ' 🏆' : ''}</td><td>${r.record.w}</td><td>${r.record.l}</td><td>${r.record.t}</td><td>${formatRate(winPct(r.record))}</td><td>${r.record.rs}</td><td>${r.record.ra}</td></tr>`).join('');
  const wins = interleagueWins(p, teams).map((w) => `${esc(w.name)} ${w.wins}勝`).join('　');
  return `${done ? `<p class="pennant-champion">🏆 交流戦優勝　${esc(rows[0].team.nameJa)}</p>` : ''}<p class="note">${wins}（勝ち越したリーグは、ドラフトの2位以下の順番があとになります）</p><div class="roster-scroll"><table class="roster-table pennant-table"><tr><th></th><th class="name">チーム</th><th>勝</th><th>敗</th><th>分</th><th>勝率</th><th>得点</th><th>失点</th></tr>${body}</table></div>`;
}

function allStarHtml(p: Pennant, teams: TeamData[]): string {
  const r = p.allStar;
  if (!r) return '<p class="empty">オールスターはシーズンの中断期間（7月下旬）に2試合行います。</p>';
  const games = r.games.map((g) => {
    const mvp = g.mvp ? `${esc(g.mvp.name)}（${esc(teams.find((t) => t.id === g.mvp!.team)?.shortName ?? '')}）` : '-';
    return `<tr><td class="order">第${g.n}戦</td><td class="name">${esc(g.away)}</td><td class="value">${g.awayRuns} - ${g.homeRuns}</td><td class="name">${esc(g.home)}</td><td>MVP ${mvp}</td></tr>`;
  }).join('');
  const selected = Object.entries(r.selected).map(([league, names]) => `<h3>${esc(league)}選抜</h3><p class="note">${names.map(esc).join('、')}</p>`).join('');
  return `<div class="roster-scroll"><table class="roster-table">${games}</table></div>${selected}<p class="note">オールスターの成績はシーズンの成績には数えません。</p>`;
}

/** 2軍・オープン戦の順位と、打率・防御率の上位。 */
function miniTablesHtml(m: MiniLeague, name: string, teams: TeamData[], you: string): string {
  const rows = miniStandings(m, teams).map((r, i) => `<tr class="${r.team.id === you ? 'current' : ''}"><td class="order">${i + 1}</td><td class="name">${teamName(r.team)}</td><td>${r.record.w}</td><td>${r.record.l}</td><td>${r.record.t}</td><td>${formatRate(winPct(r.record))}</td><td>${r.record.rs}</td><td>${r.record.ra}</td></tr>`).join('');
  const inLeague = (id: string) => teams.some((t) => t.id === m.players[id]?.team);
  const games = Math.max(1, ...teams.map((t) => gamesPlayed(m.teams[t.id] ?? { w: 0, l: 0, t: 0, rs: 0, ra: 0, innings: 0 })));
  const hitters = Object.entries(m.batting).filter(([id, l]) => inLeague(id) && l.pa >= games * 2.5).sort((a, b) => (battingAverage(b[1]) ?? 0) - (battingAverage(a[1]) ?? 0)).slice(0, 5);
  const arms = Object.entries(m.pitching).filter(([id, l]) => inLeague(id) && l.outs >= games).sort((a, b) => (earnedRunAverage(a[1]) ?? 99) - (earnedRunAverage(b[1]) ?? 99)).slice(0, 5);
  const who = (id: string) => `${esc(m.players[id].name)}<small>${esc(teams.find((t) => t.id === m.players[id].team)?.shortName ?? '')}</small>`;
  const bat = hitters.map(([id, l]) => `<tr><td class="name">${who(id)}</td><td class="value">${formatAverage(l)}</td><td>${l.hr}本</td><td>${l.rbi}点</td></tr>`).join('');
  const arm = arms.map(([id, l]) => `<tr><td class="name">${who(id)}</td><td class="value">${formatEra(l)}</td><td>${l.w}勝${l.l}敗</td></tr>`).join('');
  return `<h3 class="league-head">${esc(name)}</h3><div class="roster-scroll"><table class="roster-table pennant-table"><tr><th></th><th class="name">チーム</th><th>勝</th><th>敗</th><th>分</th><th>勝率</th><th>得点</th><th>失点</th></tr>${rows}</table></div><div class="pennant-races"><div class="pennant-race"><h3>打率</h3><table class="roster-table">${bat}</table></div><div class="pennant-race"><h3>防御率</h3><table class="roster-table">${arm}</table></div></div>`;
}

function farmHtml(p: Pennant, teams: TeamData[], you: string): string {
  if (!p.farm) return '<p class="empty">2軍の試合は開幕と同時に始まり、1軍の試合が進むと一緒に進みます。</p>';
  return leagues(teams).map((l, i) => miniTablesHtml(p.farm!, FARM_LEAGUES[i] ?? l.name, l.teams, you)).join('');
}

/** 表彰の表。 */
export function awardsHtml(a: SeasonAwards, teams: TeamData[], you: string): string {
  const name = (id: string) => {
    const t = teams.find((x) => x.id === id);
    return t ? teamName(t) : esc(id);
  };
  const row = (w: SeasonAwards['leagues'][number]['winners'][number]) => `<tr class="${w.team === you ? 'current' : ''}"><td>${esc(w.award)}</td><td class="name">${esc(w.name)}</td><td>${name(w.team)}</td><td>${esc(w.note)}</td></tr>`;
  const sawamura = a.sawamura ? `<p class="pennant-champion">🏅 沢村賞　${esc(a.sawamura.name)}（${esc(a.sawamura.note)}）</p>` : '<p class="note">沢村賞は該当者なし</p>';
  return `<h3 class="league-head">表彰</h3>${sawamura}${a.leagues.map((l) => `<h3>${esc(l.name)}</h3><div class="roster-scroll"><table class="roster-table">${l.winners.map(row).join('')}</table></div>`).join('')}`;
}

/** 公示の一覧（新しい節から、節ごとにまとめる）。 */
function noticesHtml(p: Pennant, teams: TeamData[], you: string, days = 30): string {
  if (!p.notices.length) return '<p class="empty">まだ公示はありません。ペナントが進むと、各球団が出場選手登録を入れ替えます。</p>';
  const byDay = new Map<number, Notice[]>();
  for (const n of p.notices) byDay.set(n.day, [...(byDay.get(n.day) ?? []), n]);
  const sections = [...byDay].reverse().slice(0, days).map(([day, list]) => {
    const rows = list
      .map((n) => {
        const t = teams.find((x) => x.id === n.team);
        return t ? `<tr class="${n.team === you ? 'current' : ''}"><td class="name">${teamName(t)}</td><td class="kind ${n.kind}">${NOTICE_LABEL[n.kind]}${n.reason ? `（${esc(n.reason)}）` : ''}</td><td>${n.group}</td><td class="name">${esc(n.name)}<small>#${n.number}</small></td></tr>` : '';
      })
      .join('');
    return `<h3>${day}日目のあと</h3><table class="roster-table notice-table">${rows}</table>`;
  });
  return `<div class="pennant-notices">${sections.join('')}</div>`;
}

/** ニーマシリーズの勝敗の見出し（優勝、または途中の勝敗と次の試合）。 */
export function seriesHeadHtml(ps: Postseason, teams: TeamData[]): string {
  const st = seriesStatus(ps);
  const short = (id: string) => esc(teams.find((t) => t.id === id)?.shortName ?? id);
  return st.winner
    ? `<p class="pennant-champion">🏆 ${SERIES_NAME}　${esc(teams.find((t) => t.id === st.winner)?.nameJa ?? st.winner)} が ${Math.max(...st.wins)}勝${Math.min(...st.wins)}敗${st.ties ? `${st.ties}分` : ''} で優勝</p>`
    : `<p class="pennant-champion">${SERIES_NAME}　${short(ps.first)} ${st.wins[0]}勝 - ${st.wins[1]}勝 ${short(ps.second)}${st.ties ? `（${st.ties}分）` : ''}　次は第${st.next!.n}戦（${short(st.next!.home)}の本拠地）</p>`;
}

/** 1試合のスコア（イニングごとの得点・R・H）と、各打者のその試合の成績。イニングごとの得点が無い試合は最終スコアだけ。 */
function seriesGameHtml(g: SeriesGame, teams: TeamData[], players: NonNullable<Postseason['players']>): string {
  const team = (id: string) => teams.find((t) => t.id === id);
  const name = (id: string) => {
    const t = team(id);
    return t ? teamName(t) : esc(id);
  };
  const win = g.awayRuns > g.homeRuns ? 'away' : g.homeRuns > g.awayRuns ? 'home' : '';
  const title = `<h4>第${g.n}戦<small>${esc(team(g.home)?.shortName ?? '')}の本拠地</small></h4>`;
  if (!g.innings) {
    return `<div class="series-game">${title}<table class="roster-table"><tr><td class="name ${win === 'away' ? 'won' : ''}">${name(g.away)}</td><td class="value">${g.awayRuns} - ${g.homeRuns}</td><td class="name ${win === 'home' ? 'won' : ''}">${name(g.home)}</td></tr></table><p class="note">この試合は、イニングごとの得点と打者の成績を残すようにする前に行ったので、最終スコアだけです。</p></div>`;
  }
  const cols = Math.max(9, ...g.innings.map((r) => r.length));
  const head = `<tr><th></th>${Array.from({ length: cols }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>R</th><th>H</th></tr>`;
  const rows = ([g.away, g.home] as const)
    .map((id, i) => {
      const runs = g.innings![i];
      // 後攻が勝っていて最終回の裏が無ければ X。
      const cells = Array.from({ length: cols }, (_, c) => `<td>${runs[c] ?? (i === 1 && win === 'home' && c === g.innings![0].length - 1 ? 'X' : '')}</td>`).join('');
      const won = (i === 0 ? 'away' : 'home') === win;
      return `<tr><td class="name ${won ? 'won' : ''}">${name(id)}</td>${cells}<td class="r">${i === 0 ? g.awayRuns : g.homeRuns}</td><td>${g.hits?.[i] ?? ''}</td></tr>`;
    })
    .join('');
  const box = g.batting
    ? ([g.away, g.home] as const)
        .map((id) => {
          const lines = Object.entries(g.batting!)
            .filter(([p]) => players[p]?.team === id)
            .map(([p, l]) => `<tr><td class="name">${esc(players[p].name)}</td><td>${l.pa}</td><td>${l.ab}</td><td>${l.h}</td><td>${l.hr}</td><td>${l.rbi}</td><td>${l.bb ?? 0}</td><td>${l.hbp ?? 0}</td><td>${l.so ?? 0}</td><td>${l.sb ?? 0}</td></tr>`)
            .join('');
          return `<div class="roster-scroll"><table class="roster-table"><tr><th class="name">${name(id)}</th><th>打席</th><th>打数</th><th>安打</th><th>本塁打</th><th>打点</th><th>四球</th><th>死球</th><th>三振</th><th>盗塁</th></tr>${lines}</table></div>`;
        })
        .join('')
    : '';
  return `<div class="series-game">${title}<div class="roster-scroll"><table class="roster-table line-score">${head}${rows}</table></div>${box ? `<details><summary>各打者の成績</summary>${box}</details>` : ''}</div>`;
}

/** 投手の成績は先発・中継ぎ・抑えの順に並べる。 */
const ROLES: PitcherRole[] = ['starter', 'reliever', 'closer'];

/** シリーズの選手の成績（球団ごとに打撃・投手）。投手には先発・中継ぎ・抑えの別を出す。 */
function seriesStatsHtml(ps: Postseason, teams: TeamData[], you: string): string {
  const players = ps.players ?? {};
  if (!Object.keys(players).length) return ps.games.length ? `<h3>シリーズの成績</h3><p class="note">選手の成績は、これから行う試合の分から出ます。</p>` : '';
  const tables = [ps.first, ps.second]
    .map((id) => {
      const t = teams.find((x) => x.id === id);
      const mine = (stats: Record<string, unknown> = {}) => Object.keys(stats).filter((p) => players[p]?.team === id);
      const batting = mine(ps.batting)
        .map((p) => [p, ps.batting![p]] as const)
        .sort((a, b) => b[1].pa - a[1].pa)
        .map(([p, l]) => `<tr><td class="name">${esc(players[p].name)}</td><td>${l.g ?? 0}</td><td>${l.pa}</td><td>${l.ab}</td><td>${l.h}</td><td>${l.hr}</td><td>${l.rbi}</td><td>${l.bb ?? 0}</td><td>${l.hbp ?? 0}</td><td>${l.so ?? 0}</td><td>${l.sb ?? 0}</td><td class="value">${formatAverage(l)}</td></tr>`)
        .join('');
      const pitching = mine(ps.pitching)
        .map((p) => [p, ps.pitching![p]] as const)
        .sort((a, b) => ROLES.indexOf(players[a[0]].role ?? 'starter') - ROLES.indexOf(players[b[0]].role ?? 'starter') || b[1].outs - a[1].outs)
        .map(([p, l]) => `<tr><td class="name">${esc(players[p].name)}</td><td class="role">${ROLE_LABEL[players[p].role ?? 'starter']}</td><td>${l.g ?? 0}</td><td>${formatInnings(l.outs)}</td><td>${l.w}</td><td>${l.l}</td><td>${l.h}</td><td>${l.so}</td><td>${l.bb}</td><td>${l.hbp ?? 0}</td><td>${l.r}</td><td class="value">${formatEra(l)}</td></tr>`)
        .join('');
      return `<h3 class="league-head${id === you ? ' current' : ''}">${t ? teamName(t) : esc(id)}</h3><div class="roster-scroll"><table class="roster-table"><tr><th class="name">打撃</th><th>試合</th><th>打席</th><th>打数</th><th>安打</th><th>本塁打</th><th>打点</th><th>四球</th><th>死球</th><th>三振</th><th>盗塁</th><th>打率</th></tr>${batting}</table></div><div class="roster-scroll"><table class="roster-table"><tr><th class="name">投手</th><th>役割</th><th>登板</th><th>投球回</th><th>勝</th><th>敗</th><th>被安打</th><th>奪三振</th><th>与四球</th><th>与死球</th><th>失点</th><th>防御率</th></tr>${pitching}</table></div>`;
    })
    .join('');
  return `<h3>シリーズの成績</h3>${tables}`;
}

/** いまのシーズンのポストシーズン：ファイナルの結果と、ニーマシリーズの勝敗・各試合のスコア・選手の成績。 */
export function postseasonHtml(ps: Postseason, teams: TeamData[], you = ''): string {
  const name = (id: string) => {
    const t = teams.find((x) => x.id === id);
    return t ? teamName(t) : esc(id);
  };
  const firstStages = (ps.firstStages ?? []).map((f) => `<p class="note">${esc(f.league)} ファースト：${name(f.winner)} が ${name(f.loser)} に ${f.wins[0]}勝${f.wins[1]}敗で勝ち上がり</p>`).join('');
  const finals = ps.finals
    .map((f) => `<p class="note">${esc(f.league)} ファイナル：${name(f.winner)} が ${name(f.loser)} に ${f.wins[0]}勝${f.wins[1]}敗（1位球団に${f.advantage ?? 1}勝のアドバンテージ）で勝ち上がり</p>`)
    .join('');
  const games = ps.games.length ? `<h3>試合のスコア</h3>${ps.games.map((g) => seriesGameHtml(g, teams, ps.players ?? {})).join('')}` : '<p class="empty">まだ試合はありません。</p>';
  return `<div class="history-series">${firstStages}${finals}${games}${seriesStatsHtml(ps, teams, you)}<p class="note">シリーズの試合はシーズンの成績には数えません。</p></div>`;
}

/** 試合のあとに出す、ニーマシリーズの勝敗。 */
export function seriesSummaryHtml(ps: Postseason, teams: TeamData[]): string {
  const st = seriesStatus(ps);
  const short = (id: string) => esc(teams.find((t) => t.id === id)?.shortName ?? id);
  const tally = `${short(ps.first)} ${st.wins[0]}勝 - ${st.wins[1]}勝 ${short(ps.second)}${st.ties ? `（${st.ties}分）` : ''}`;
  const after = st.winner ? `<b>${esc(teams.find((t) => t.id === st.winner)?.nameJa ?? st.winner)} が優勝！</b>` : `次は第${st.next!.n}戦（${short(st.next!.home)}の本拠地）`;
  return `<div class="pennant-summary"><div>${SERIES_NAME}　${tally}</div><div>${after}</div></div>`;
}

/** 前の年のシーズンの部品：ニーマシリーズ、リーグごとの最終順位、タイトル。 */
function seasonParts(s: Season, teams: TeamData[], you: string) {
  const team = (id: string) => teams.find((t) => t.id === id);
  const name = (id: string) => {
    const t = team(id);
    return t ? teamName(t) : esc(id);
  };
  const sr = s.series;
  const [w, l] = sr.winner === sr.teams[0] ? sr.wins : [sr.wins[1], sr.wins[0]];
  const games = sr.games
    .map((g) => {
      const win = g.awayRuns > g.homeRuns ? 'away' : g.homeRuns > g.awayRuns ? 'home' : '';
      return `<tr><td class="order">第${g.n}戦</td><td class="name ${win === 'away' ? 'won' : ''}">${name(g.away)}</td><td class="value">${g.awayRuns} - ${g.homeRuns}</td><td class="name ${win === 'home' ? 'won' : ''}">${name(g.home)}</td><td>${team(g.home)?.shortName ?? ''}の本拠地</td></tr>`;
    })
    .join('');
  const series = `<div class="history-series"><h3>${esc(sr.name)}</h3><p class="pennant-champion">🏆 ${esc(team(sr.winner)?.nameJa ?? sr.winner)} が ${w}勝${l}敗${sr.ties ? `${sr.ties}分` : ''} で優勝</p><div class="roster-scroll"><table class="roster-table">${games}</table></div></div>`;
  // あなたのリーグを先に。
  const ordered = [...s.leagues].sort((a, b) => Number(b.rows.some((r) => r.team === you)) - Number(a.rows.some((r) => r.team === you)));
  const standings = (lg: Season['leagues'][number]) => {
    const rows = lg.rows
      .map((r, i) => {
        const pct = r.w + r.l ? r.w / (r.w + r.l) : 0;
        return `<tr class="${r.team === you ? 'current' : ''}"><td class="order">${i + 1}</td><td class="name">${name(r.team)}${i === 0 ? ' 🏆' : ''}</td><td>${r.w}</td><td>${r.l}</td><td>${r.t}</td><td>${formatRate(pct)}</td><td>${i === 0 ? '-' : r.gb.toFixed(1)}</td><td>${r.rs}</td><td>${r.ra}</td></tr>`;
      })
      .join('');
    return `<div class="roster-scroll"><table class="roster-table pennant-table"><tr><th></th><th class="name">チーム</th><th>勝</th><th>敗</th><th>分</th><th>勝率</th><th>差</th><th>得点</th><th>失点</th></tr>${rows}</table></div>`;
  };
  const titles = (lg: Season['leagues'][number]) => {
    const rows = s.titles
      .filter((t) => t.league === lg.name)
      .map((t) =>
        t.leaders
          .map((x, i) => `<tr class="${x.team === you ? 'current' : ''}${i === 0 ? ' title-top' : ''}"><td>${i === 0 ? esc(t.label) : ''}</td><td class="order">${i + 1}</td><td class="name">${esc(x.name)}</td><td>${name(x.team)}</td><td class="value">${esc(x.value)}</td></tr>`)
          .join('')
      )
      .join('');
    const crowns = tripleCrowns(s)
      .filter((c) => c.league === lg.name)
      .map((c) => `<p class="pennant-champion">👑 三冠王　${esc(c.name)}（${name(c.team)}）</p>`)
      .join('');
    return `${crowns}<div class="roster-scroll"><table class="roster-table">${rows}</table></div>`;
  };
  return { series, leagues: ordered, standings, titles };
}

/** 過去の年度を選んだときのペナントの画面のタブ。その年のニュース（シーズン中の FA 権の取得、シーズンのあとのオフ）があれば足す。 */
export const PAST_PENNANT_TABS = ['順位表', 'タイトル', SERIES_NAME] as const;
export const NEWS_TAB = 'ニュース';
/** 過去の年度にあとから足した形式のタブ（名簿のある年だけ）。 */
export const PAST_FORMAT_TABS = ['交流戦', 'オールスター', 'ファーム', 'オープン戦', '表彰'] as const;
export const pastPennantTabs = (year: number, teams: TeamData[]): string[] => [...PAST_PENNANT_TABS, ...(yearNewsOf(year, teams).articles.length ? [NEWS_TAB] : []), ...(hasRoster(year) ? PAST_FORMAT_TABS : [])];

/** 過去の年度の、形式のタブの中身。遊んだシーズンはそのときの記録、2026年以前は pastSeason.ts で作ったもの。 */
function pastFormatHtml(s: Season, label: string, teams: TeamData[], you: string): string {
  const roster = teamsOf(s.year, teams);
  const estimated = s.year <= LAST_RECORDED_YEAR;
  const x = !estimated ? null : pastExtras(s, roster);
  const p: Pennant = x ? x.interleague : { ...pastPennant(s), ...s.played, day: 999 };
  const allStar = x?.allStar ?? s.played?.allStar;
  const farm = x?.farm ?? s.played?.farm;
  const preseason = x?.preseason ?? s.played?.preseason;
  if (label === '交流戦') return `${interleagueHtml(p, roster, you)}${estimated ? '<p class="note">当時の試合の記録がないので、この年の勝率と得点・失点に合うように作った推定です。シーズンの順位には影響しません。</p>' : ''}`;
  if (label === 'オールスター') return allStarHtml({ ...p, allStar }, roster);
  if (label === 'ファーム') return farmHtml({ ...p, farm }, roster, you);
  if (label === 'オープン戦') return preseason ? miniTablesHtml(preseason, `${s.year}年 オープン戦`, roster, you) : '<p class="empty">オープン戦の記録はありません。</p>';
  const previous = hasRoster(s.year - 1) ? teamsOf(s.year - 1, teams) : null;
  return awardsHtml(s.awards ?? pastAwards(s, roster, previous), roster, you);
}

/** 記録に無いタイトル（2026年以前）。セーブ・ホールドは推定。 */
function pastExtraTitlesHtml(s: Season, teams: TeamData[], you: string): string {
  if (s.year > LAST_RECORDED_YEAR || !hasRoster(s.year)) return '';
  const roster = teamsOf(s.year, teams);
  const sections = leaguesFor(roster, you).map((l) => `<h3 class="league-head">${esc(l.name)}　そのほかのタイトル</h3><div class="pennant-races">${extraTitleRaces(s, roster, l.teams).map((r) => raceHtml(r, you)).join('')}</div>`).join('');
  return `${sections}<p class="note">最多セーブと最優秀中継ぎは、当時の記録がないので登板数と勝ち数から割り振った推定です。</p>`;
}

/**
 * その年のニュース：シーズン中の FA 権の取得とドラフトの注目選手、ニーマシリーズとタイトル（記事のある年だけ）、シーズンのあとのオフシーズン。
 * 先頭に固定する記事のあとは新しい順。見出しは中身に合わせる。
 */
export function yearNewsOf(year: number, teams: TeamData[]): { heading: string; articles: NewsArticle[] } {
  const past = PAST_SEASONS.find((s) => s.year === year);
  const t = teamsOf(year, teams);
  const fa = faRightNews(year, FA_RIGHTS[year] ?? [], t, past?.stats);
  // ニーマシリーズとタイトルの記事は、ほかの記事のある年だけ（記事が数本だけのタブにしない）。
  const season = [...fa, ...prospectNews(year, DRAFT_PROSPECTS[year] ?? [], t), ...(past && fa.length ? [...seriesNews(past, t), ...titleNews(past, t)] : []), ...lateNews(year, t, past?.stats)];
  const off = offseasonNewsOf(year, teams);
  const parts = [season.length ? `${year}年シーズン` : '', off.length ? `${year}-${year + 1} オフシーズン` : ''].filter(Boolean);
  const articles = [...off, ...season].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.date.localeCompare(a.date));
  return { heading: `${parts.join('・')} ニュース`, articles };
}

/** その年のシーズンのあとのオフシーズンのニュース。 */
export function offseasonNewsOf(year: number, teams: TeamData[]): NewsArticle[] {
  const season = PAST_SEASONS.find((s) => s.year === year);
  const moves = pastMoves.get(year + 1);
  // 2026年の確定名簿は、選手成績と発表済みの記事を反映した名簿差分の記事を使う。
  const scripted = !moves?.length || moves.some((m) => m.kind === 'fa' && m.name === '有馬 創' && m.team === 'kanbu');
  if (year === 2026 && scripted && season?.stats && hasRoster(2027)) return offseasonNews(2027, teamsOf(2026, teams), teamsOf(2027, teams), season.stats, PAST_ROSTERS[2026]);
  if (season && moves?.length) return offseasonMoveNews(year + 1, moves, teamsOf(year + 1, teams), teamsOf(year, teams));
  const notes = PAST_ROSTERS[year];
  // 翌年の名簿がなければ（2020年のあとの2021年など）、名簿の違いでオフを書けない。
  if (!season?.stats || !notes || !hasRoster(year + 1)) return [];
  return offseasonNews(year + 1, teamsOf(year, teams), teamsOf(year + 1, teams), season.stats, notes);
}

/** 過去の年度のペナントの画面（タブは PAST_PENNANT_TABS）。その年の記録が無ければ空の案内。 */
export function pastPennantHtml(year: number, teams: TeamData[], tab: number, you: string): string {
  const s = PAST_SEASONS.find((x) => x.year === year);
  if (!s) return `<p class="empty">${year}年の記録はありません。</p>`;
  const label = pastPennantTabs(year, teams)[tab];
  if (label === NEWS_TAB) {
    const news = yearNewsOf(year, teams);
    return newsHtml(news.articles, teams, you, news.heading);
  }
  if ((PAST_FORMAT_TABS as readonly string[]).includes(label)) return pastFormatHtml(s, label, teams, you);
  const { series, leagues: list, standings, titles } = seasonParts(s, teams, you);
  // 遊んだシーズンなら、ファイナルと各試合のスコア・選手の成績まで出す。
  if (tab === 2) return s.postseason ? `${series}${postseasonHtml(s.postseason, teams, you)}` : series;
  return list.map((lg) => `<h3 class="league-head">${esc(lg.name)}</h3>${tab === 0 ? standings(lg) : titles(lg)}`).join('') + (tab === 1 ? pastExtraTitlesHtml(s, teams, you) : '');
}

/** 過去の年度の優勝チーム（両リーグとシリーズ）の見出し。 */
export function pastChampionsHtml(year: number, teams: TeamData[]): string {
  const s = PAST_SEASONS.find((x) => x.year === year);
  if (!s) return '';
  const nameJa = (id: string) => esc(teams.find((t) => t.id === id)?.nameJa ?? id);
  return `<p class="pennant-champion">${s.leagues.map((l) => `🏆 ${esc(l.name)} ${nameJa(l.rows[0].team)} 優勝`).join('　')}　🏆 ${esc(s.series.name)} ${nameJa(s.series.winner)}</p>`;
}

const FA_NEWS_CATEGORIES = new Set<NewsArticle['category']>(['fa-right', 'fa-scout', 'fa-declare', 'fa-talks', 'fa-stay', 'fa', 'return-scout', 'foreign-in', 'foreign-out']);

/** 前年オフのFA報道と手書きのニュース、今年発生したFA関連の記事、直近の試合結果をまとめる。 */
export function currentNews(p: Pennant, teams: TeamData[]): NewsArticle[] {
  const date = p.day ? new Date(Date.UTC(SEASON_YEAR, 2, 28 + calendarDay(p.day - 1))).toISOString().slice(0, 10) : `${SEASON_YEAR}-03-27`;
  const currentDate = p.postseason && seriesStatus(p.postseason).winner ? `${SEASON_YEAR}-10-27` : date;
  const events: NewsArticle[] = [];
  if (p.day >= INTERLEAGUE.from + INTERLEAGUE.days && p.interleague) {
    const top = interleagueStandings(p, teams)[0];
    events.push({ id: 'interleague-champion', date: `${SEASON_YEAR}-06-20`, category: 'game', title: `${top.team.shortName}が交流戦優勝`, lead: `交流戦の全日程が終わり、${top.team.nameJa}が${top.record.w}勝${top.record.l}敗${top.record.t ? `${top.record.t}分` : ''}で優勝した。`, body: [interleagueWins(p, teams).map((w) => `${w.name} ${w.wins}勝`).join('、')], teams: [top.team.id] });
  }
  if (p.allStar) {
    const body = p.allStar.games.map((g) => `【第${g.n}戦】${g.away} ${g.awayRuns}－${g.homeRuns} ${g.home}${g.mvp ? `（MVP ${g.mvp.name}）` : ''}`);
    events.push({ id: 'all-star', date: `${SEASON_YEAR}-07-24`, category: 'game', title: 'オールスターが閉幕', lead: `${SEASON_YEAR}年のオールスターの2試合が終わった。`, body, teams: [] });
  }
  const fa = [
    ...yearNewsOf(SEASON_YEAR - 1, teams).articles.filter((a) => FA_NEWS_CATEGORIES.has(a.category) || a.id.startsWith('late-')),
    ...faRightNews(SEASON_YEAR, FA_RIGHTS[SEASON_YEAR] ?? [], teams, { batting: p.batting, pitching: p.pitching }).filter((a) => a.date <= currentDate)
  ];
  const team = (id: string) => teams.find((t) => t.id === id);
  const games: NewsArticle[] = p.day ? p.lastRound.flatMap((g, i) => {
    const away = team(g.away);
    const home = team(g.home);
    if (!away || !home) return [];
    const tie = g.awayRuns === g.homeRuns;
    const winner = g.awayRuns > g.homeRuns ? away : home;
    const loser = winner === away ? home : away;
    const score = `${away.shortName} ${g.awayRuns}－${g.homeRuns} ${home.shortName}`;
    return [{
      id: `game-${p.day}-${i}`,
      date,
      category: 'game' as const,
      title: tie ? `${away.shortName}と${home.shortName}、${g.awayRuns}－${g.homeRuns}で引き分け` : `${winner.shortName}が${loser.shortName}に${Math.max(g.awayRuns, g.homeRuns)}－${Math.min(g.awayRuns, g.homeRuns)}で勝利`,
      lead: `${SEASON_YEAR}年ペナント第${p.day}日目、${home.nameJa}の本拠地で行われた${away.nameJa}との試合は${tie ? '引き分けに終わった' : `${winner.nameJa}が勝利した`}。`,
      body: [`【試合結果】${score}`, tie ? '両チームとも譲らず、勝敗はつかなかった。' : `${winner.shortName}は${Math.abs(g.awayRuns - g.homeRuns)}点差で${loser.shortName}を下した。`],
      teams: [away.id, home.id]
    }];
  }) : [];
  return [...games, ...events.filter((a) => a.date <= date), ...fa].sort((a, b) => b.date.localeCompare(a.date));
}

/** タブ（0 = 順位表、1 = 打撃、2 = 投手、3 = 公示、4 = ニーマシリーズ、5 = ニュース、6 = 交流戦、7 = オールスター、8 = ファーム、9 = オープン戦、10 = 表彰）の中身。 */
export function pennantHtml(p: Pennant, teams: TeamData[], tab: number, you: string): string {
  if (tab === 6) return interleagueHtml(p, teams, you);
  if (tab === 7) return allStarHtml(p, teams);
  if (tab === 8) return farmHtml(p, teams, you);
  if (tab === 9) return p.preseason ? miniTablesHtml(p.preseason, `${SEASON_YEAR}年 オープン戦`, teams, you) : '<p class="empty">オープン戦の記録はありません。</p>';
  if (tab === 10) return seasonOver(p, teams) ? awardsHtml(seasonAwards(p, teams, rookiesOf(teams)), teams, you) : '<p class="empty">表彰はシーズンが終わると発表されます。</p>';
  if (tab === 0) return standingsHtml(p, teams, you);
  if (tab === 3) return noticesHtml(p, teams, you);
  if (tab === 4) return p.postseason && seasonOver(p, teams) ? postseasonHtml(p.postseason, teams, you) : `<p class="empty">シーズンが終わるとクライマックスシリーズを行い、勝ち上がった2球団で${SERIES_NAME}を戦います。試合のスコアと選手の成績はここに出ます。</p>`;
  if (tab === 5) return newsHtml(currentNews(p, teams), teams, you, `${SEASON_YEAR}年ペナント ニュース`);
  // タイトルはリーグごと。
  return leaguesFor(teams, you)
    .map((l) => {
      const races = titleRaces(p, l.teams);
      const list = tab === 1 ? races.batting : races.pitching;
      return `<h3 class="league-head">${esc(l.name)}</h3><div class="pennant-races">${list.map((r) => raceHtml(r, you)).join('')}</div>`;
    })
    .join('');
}

/** 今年の新人：前の年の名簿にいなかった選手。 */
export function rookiesOf(teams: TeamData[]): Set<string> {
  const ids = (list: TeamData[]) => list.flatMap((t) => [...allBatters(t), ...allPitchers(t)].map((x) => x.id));
  const before = new Set(ids(teamsOf(SEASON_YEAR - 1, teams)));
  return new Set(ids(teams).filter((id) => !before.has(id)));
}

/** 試合結果の画面に出す、あなたのチームの順位と他球場の結果。 */
export function pennantSummaryHtml(p: Pennant, teams: TeamData[], you: TeamData): string {
  const r = p.teams[you.id];
  if (!r) return '';
  const others = p.lastRound
    .slice(1)
    .map((g) => {
      const [a, h] = [g.away, g.home].map((id) => teams.find((t) => t.id === id));
      return a && h ? `<span>${esc(a.shortName)} ${g.awayRuns}-${g.homeRuns} ${esc(h.shortName)}</span>` : '';
    })
    .join('');
  const short: Record<string, string> = { up: '登録', down: '抹消', sign: '支配下', trade: 'トレード', foreign: '新外国人' };
  const notices = noticesOn(p, p.day)
    .map((n) => `<span>${esc(teams.find((t) => t.id === n.team)?.shortName ?? '')} ${short[n.kind]}${n.reason ? `（${esc(n.reason)}）` : ''} ${esc(n.name)}</span>`)
    .join('');
  return `<div class="pennant-summary"><div>ペナント ${esc(you.league)} <b>${rankOf(p, teams, you.id)}位</b>　${r.w}勝${r.l}敗${r.t ? `${r.t}分` : ''}（${pennantProgress(p, teams)}）</div>${others ? `<div class="others">他球場　${others}</div>` : ''}${notices ? `<div class="others">公示　${notices}</div>` : ''}</div>`;
}

/** オフの動き：FA・外国人の出入り・ドラフト・引退・戦力外を、種類ごとに表で見せる。you の球団の行を強調する。 */
export function offseasonHtml(moves: OffseasonMove[], teams: TeamData[], you: string, year: number, before: TeamData[] = []): string {
  const team = (id?: string) => teams.find((t) => t.id === id);
  const name = (id?: string) => {
    const t = team(id);
    return t ? teamName(t) : esc(id ?? '');
  };
  const order: OffseasonKind[] = ['fa-declare', 'fa', 'compensation', 'fa-stay', 'fa-overseas', 'trade', 'release-signing', 'active-draft', 'foreign-in', 'foreign-out', 'draft', 'draft-dev', 'retire', 'release'];
  const sections = order
    .map((kind) => {
      const list = moves.filter((m) => m.kind === kind);
      if (!list.length) return '';
      const rows = list
        .map((m) => `<tr class="${m.team === you || m.from === you ? 'current' : ''}"><td class="name">${esc(m.name)}</td><td>${m.from ? `${name(m.from)} → ` : ''}${name(m.team)}</td><td>${esc(m.note)}</td></tr>`)
        .join('');
      return `<h3>${OFFSEASON_LABEL[kind]}<small>${list.length}人</small></h3><div class="roster-scroll"><table class="roster-table">${rows}</table></div>`;
    })
    .join('');
  const recorded = PAST_SEASONS.find((s) => s.year === year - 1);
  const scripted = moves.some((m) => m.kind === 'fa' && m.name === '有馬 創' && m.team === 'kanbu');
  const articles = year === 2027 && scripted && before.length && recorded?.stats
    ? offseasonNews(year, before, teams, recorded.stats, PAST_ROSTERS[2026])
    : offseasonMoveNews(year, moves, teams, before);
  return `<p class="note">${year - 1}年のシーズンのあとのオフシーズン。${year}年の名簿は、この動きのあとで各球団が1軍を選び直したもの。</p>${newsHtml(articles, teams, you, `${year - 1}-${year} オフシーズン ニュース`)}${sections}`;
}
