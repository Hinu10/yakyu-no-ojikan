// 画面の切り替え（メインメニュー → 試合 → 結果）と、毎フレームの更新。
import { GAME_LOGO } from './gameInfo.ts';
import './style.css';
import * as THREE from 'three';
import raw from './data/teams.json' with { type: 'json' };
import { Commentary } from './audio/commentary.ts';
import { Sound } from './audio/sound.ts';
import { batterLines, inningLines, pitchCallLines, pitchLines, resultLines, roarLines, stealStartLines, stealThrowLines, type Line } from './core/commentary.ts';
import { PITCHES } from './core/pitching.ts';
import { batterAnnounce, pinchHitterAnnounce, relieverAnnounce, type Announced } from './core/parkAnnounce.ts';
import { DIFFICULTY_LABEL, STRATEGY_LABEL, type Strategy } from './core/ai.ts';
import { battingTeam, EXTRA_INNINGS, INNINGS_OPTIONS, score, usesDesignatedHitter, type GameState, type Innings, type MatchMode, type TeamIndex } from './core/gameState.ts';
import { conditionedTeam, initialConditions } from './core/condition.ts';
import { restedTeam, randomStarter } from './core/rest.ts';
import { clearPostponed, dayGames, makeupOpponent, makeupPairs, makeupPeriod, postpone, rainedOut } from './core/rain.ts';
import { managedTeam } from './core/manager.ts';
import { registeredTeam } from './core/registration.ts';
import { isFair, parkOf } from './core/field.ts';
import { pickHeroes } from './core/hero.ts';
import { addArchivedRosters, hasRoster, isCurrentSeason, seasonYears, teamsOf } from './core/seasons.ts';
import { hasNpb, isNpbTeam, npbTeams, SP_YEAR } from './core/npb.ts';
import { CHANCE_TENSION, tension } from './core/tension.ts';
import { ALL_STAR, SEASON_GAMES, SEASON_YEAR, setSeasonYear, addGame, advanceDay, calendarDay, emptyPennant, emptyRecord, gamesPlayed, leagues, nextOpponent, scheduledPairs, seasonOpened, seasonOver, standings, syncRosters, type GameResult, type Pennant } from './core/pennant.ts';
import { Match, type BattingControl, type FieldingControl, type Phase, type RunningControl } from './core/match.ts';
import type { PlaySim } from './core/play.ts';
import { accentColor, parseTeams, roleOf, rotationStarter, teamStyle, type TeamData } from './core/teams.ts';
import { InputMap, type InputFrame } from './input/actions.ts';
import { MatchView } from './render/view.ts';
import { HELP_HTML } from './ui/help.ts';
import { Hud, MODE_LABEL } from './ui/hud.ts';
import { MenuList, type MenuItem, type MenuOption } from './ui/menuList.ts';
import { RANK_NOTE, rosterHtml } from './ui/roster.ts';
import { addPastMoves, addPastSeasons, rookiesOf, offseasonHtml, OFFSEASON_TAB, pastPennantTabs, PAST_SEASONS, pennantTabs, pastChampionsHtml, pastPennantHtml, pennantHtml, pennantProgress, pennantSummaryHtml, rankOf, seriesHeadHtml, seriesSummaryHtml } from './ui/pennant.ts';
import { clearMatch, loadMatch, saveMatch } from './ui/matchSave.ts';
import { addSeriesGame, SERIES_NAME, seriesStatus, startPostseason, type Postseason } from './core/postseason.ts';
import { loadPennant, savePennant } from './ui/season.ts';
import { CAMERA_VIEWS, loadSettings, savedLineup, saveSettings, withSavedLineup, type CameraView, type Settings } from './ui/settings.ts';
import { SubstitutionPanel } from './ui/substitution.ts';
import { LineupPanel } from './ui/lineup.ts';
import { mascotName, teamLogoSvg, teamMascotSvg } from './ui/branding.ts';
import { applyLineupEdit } from './core/lineupEdit.ts';
import { applyRecorded, summarizeSeason, type SeriesResult } from './core/history.ts';
import { estimateService, runOffseason } from './core/offseason.ts';
import { playAllStar } from './core/allStar.ts';
import { LAST_RECORDED_YEAR, withEstimatedSaves } from './core/pastSeason.ts';
import { seasonAwards } from './core/awards.ts';
import { farmDay, playPreseason } from './core/farm.ts';
import { applyTransfers, midseasonMoves } from './core/transfers.ts';
import { scriptedOffseason2027 } from './core/scripted2027.ts';
import { loadLeague, saveLeague } from './ui/league.ts';

// オフシーズンで次の年へ進めていれば、その年と名簿、進めた年の記録で始める。
const league = loadLeague();
if (league) {
  setSeasonYear(league.year);
  addPastSeasons(league.seasons);
  addPastMoves(league.movesByYear ?? { [league.year]: league.moves });
  for (const [year, list] of Object.entries(league.rosters)) addArchivedRosters(Number(year), parseTeams({ teams: list }));
}
const teams = league ? parseTeams({ teams: league.teams }) : parseTeams(raw);
// シーズン中の移籍は保存したペナントに残してあるので、名簿に当て直す。
applyTransfers(teams, loadPennant().transfers ?? []);

/** 過去の年度のシーズン成績（2025年の記録など）。記録がなければ空。 */
function pastStats(year: number) {
  const s = PAST_SEASONS.find((x) => x.year === year);
  if (!s?.stats) return { batting: {}, pitching: {} };
  return year <= LAST_RECORDED_YEAR ? { ...s.stats, pitching: withEstimatedSaves(s, teamsOf(year, teams)) } : s.stats;
}

/** 調子がまだなければ（開幕前・以前の保存データ）、開幕時の調子を決める。 */
const withConditions = (p: Pennant): Pennant => (Object.keys(p.condition).length ? p : { ...p, condition: initialConditions(teams) });
/** 開幕前なら、オープン戦を済ませ、順位の同率判定に使う前年の順位を入れる。 */
function withOpening(p: Pennant): Pennant {
  if (p.preseason || p.day) return p;
  const last = PAST_SEASONS.find((s) => s.year === SEASON_YEAR - 1);
  const prevRank = last ? Object.fromEntries(last.leagues.flatMap((l) => l.rows.map((r, i) => [r.team, i + 1]))) : undefined;
  return { ...p, preseason: playPreseason(teams), ...(prevRank && { prevRank }) };
}
/** 1軍の年数の初期値。 */
function initialService(): Record<string, number> {
  const rosters: Record<number, string[]> = {};
  for (let year = 2020; year < SEASON_YEAR; year++) if (hasRoster(year)) rosters[year] = teamsOf(year, teams).flatMap((t) => [...t.batters, ...t.pitchers].map((x) => x.id));
  return estimateService(rosters);
}
/** シーズンが終わっていて、まだポストシーズンが無ければ、CSから始める。 */
const withPostseason = (p: Pennant): Pennant => (seasonOver(p, teams) && !p.postseason ? { ...p, postseason: startPostseason(p, teams) } : p);
const MODES: MatchMode[] = ['manual', 'manager', 'auto'];
const SPEEDS = [1, 2, 4];
const FIELDING_OPTIONS = [
  { value: 'manual', label: '手動' },
  { value: 'auto', label: 'オート' }
];
const RUNNING_OPTIONS = [
  { value: 'manual', label: '手動' },
  { value: 'auto', label: 'オート' }
];
const BATTING_OPTIONS = [
  { value: 'standard', label: '標準' },
  { value: 'easy', label: 'かんたん' }
];
const cycle = <T,>(list: readonly T[], v: T) => list[(list.indexOf(v) + 1) % list.length];

type Screen = 'menu' | 'match' | 'result';

/** 場内アナウンスの優先度。投球の実況・判定・打球の声より上で、盗塁と結果の実況だけが割り込む。 */
const PARK_ANNOUNCE = 2.2;

/** 先発の選択肢の「おまかせ」。 */
const AUTO_STARTER = 'auto';

class App {
  screen: Screen = 'menu';
  match: Match | null = null;
  paused = false;
  helpOpen = false;
  rosterOpen = false;
  pennantOpen = false;
  /** 球場を見る画面と、いま見ている球団（teams の何番目か）。 */
  parksOpen = false;
  parksIndex = 0;
  /** ペナントの画面で表示しているタブ（pennantTabs の添字）。 */
  pennantTab = 0;
  /** 「新しいシーズン」を一度押した（もう一度押すとリセット）。 */
  private resetArmed = false;
  /** オフシーズンへ進むボタンを1回押した（もう一度押すと進む）。 */
  private advanceArmed = false;
  /** メニューで選んだ、あなたのチームの先発（チームを変えたら無効）。試合が終わったら選び直し。 */
  private starterPick: { year: number; team: string; id: string } | null = null;
  /** メニューで選んだ相手の先発（選んでいなければおまかせ）。 */
  private opponentPick: { year: number; team: string; id: string } | null = null;
  /** おまかせで決まった次の試合の先発（年度:球団 → 投手）。 */
  private readonly autoStarters = new Map<string, string>();
  subsOpen = false;
  lineupOpen = false;
  /** 選手・打順の画面を背番号順で見るか。 */
  private rosterByNumber = false;
  /** 選手・打順の画面で表示しているチーム（rosterTeams() の添字）。 */
  rosterIndex = 0;
  private rosterMoveX = 0;
  speed = 1;
  // NPB のデータがない環境（GitHub から取ってきたとき）では、SPモードはいつもオフ。
  settings: Settings = hasNpb ? loadSettings() : { ...loadSettings(), sp: false };

  private readonly renderer: THREE.WebGLRenderer;
  readonly view = new MatchView();
  private readonly input = new InputMap(window);
  private readonly sound = new Sound();
  private readonly commentary = new Commentary();
  /** 最後に打席を紹介した打者（回と打順で見分ける）。 */
  private heardBatter = '';
  /** この投球で盗塁のスタートを実況したか。 */
  private heardSteal = false;
  /** 盗塁の場面のどこまで鳴らしたか（1 = 送球、2 = 捕球、3 = 判定）。 */
  private stealStage = 0;
  private pickoffStage = 0;
  /** 場内アナウンスの覚え書き：この試合で背番号を読んだ選手と、いまの投手・打順（交代に気づくため）。 */
  private heardMatch: Match | null = null;
  private readonly heardNumbers = new Set<string>();
  private heardPitchers: { id: string; name: string; number: number }[] = [];
  private heardLineups: ({ id: string } & Announced)[][] = [];
  private heardPlay: PlaySim | null = null;
  private heardEvents = 0;
  private heardRoars = 0;
  /** このプレーでもう沸いたか。 */
  private heardCheer = false;
  /** いまのプレーで攻撃しているチーム（そのファンが沸く）。 */
  private heardTeam: TeamIndex = 0;
  /** ジェット風船の音を鳴らした攻守交代（同じ場面で二度鳴らさない）。 */
  private heardLucky = '';
  /** いまの試合の年度（過去の年度なら練習試合）。 */
  private matchYear: number = SEASON_YEAR;
  /** 直前にあなたの試合が雨で中止になったときの知らせ（メニューに出す）。 */
  private rainNotice = '';
  /** 最後に端末に保存した途中経過の目印（同じ場面を何度も保存しない）。 */
  private savedKey = '';
  /** ペナントレースの経過。試合が終わるたびに、他球場の試合も行って足して保存する。teams.json の1軍の入れ替えは読み込むときに反映する。 */
  private pennant = withPostseason(withOpening(withConditions(syncRosters(loadPennant(), teams))));
  private readonly hud = new Hud();
  private readonly ui = document.getElementById('ui')!;
  private readonly menuEl = document.createElement('div');
  private readonly pauseEl = document.createElement('div');
  private readonly resultEl = document.createElement('div');
  private readonly helpEl = document.createElement('div');
  private readonly rosterEl = document.createElement('div');
  private readonly pennantEl = document.createElement('div');
  private readonly parksEl = document.createElement('div');
  private readonly progressEl = document.createElement('div');
  private readonly brandEl = document.createElement('div');
  private readonly subs = new SubstitutionPanel();
  private readonly lineupPanel = new LineupPanel({
    team: () => this.myBase(),
    edit: () => savedLineup(this.settings),
    setEdit: (e) => this.set({ lineups: withSavedLineup(this.settings, e).lineups, lineup: undefined }),
    starter: () => this.myStarter(),
    setStarter: (id) => (this.starterPick = id ? { year: this.settings.year, team: this.settings.team, id } : null)
  });
  private readonly menu: MenuList;
  private readonly pauseMenu: MenuList;
  private resultMenu: MenuList | null = null;
  private overTime = 0;
  private last = performance.now();

  constructor(canvas: HTMLCanvasElement) {
    this.sound.enabled = this.settings.sound;
    window.addEventListener('pointerdown', () => this.sound.unlock());
    window.addEventListener('keydown', () => this.sound.unlock());
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));

    // 球団はリーグごとにまとめて並べる（A/D で送る順もこの順）。
    const ordered = leagues(teams).flatMap((l) => l.teams);
    const teamOptions = ordered.map((t) => ({ value: t.id, label: t.nameJa, group: t.league }));
    const owner = this;
    const npbOptions = npbTeams.map((t) => ({ value: t.id, label: t.nameJa, group: t.league }));
    const mainItems: MenuItem[] = [
      {
        kind: 'choice',
        label: 'SPモード',
        hidden: () => !hasNpb,
        options: [
          { value: 'off', label: 'オフ' },
          { value: 'on', label: 'オン（NPBと対戦）' }
        ],
        get: () => (this.settings.sp ? 'on' : 'off'),
        set: (v) => this.setSp(v === 'on')
      },
      {
        kind: 'choice',
        label: '年度',
        hidden: () => this.settings.sp,
        options: seasonYears().map((y) => ({ value: String(y), label: isCurrentSeason(y) ? `${y}（ペナント）` : `${y}（練習試合）` })),
        get: () => String(this.settings.year),
        set: (v) => {
          this.set({ year: Number(v) });
          this.renderProgress();
        }
      },
      {
        kind: 'choice',
        label: 'あなたのチーム',
        options: teamOptions,
        get: () => this.settings.team,
        set: (v) => {
          // ニーマシリーズの最中は、出ている2球団のどちらか。
          const ps = this.activeSeries();
          if (ps && v !== ps.first && v !== ps.second) v = this.settings.team === ps.first ? ps.second : ps.first;
          this.set({ team: v });
        }
      },
      {
        kind: 'choice',
        label: '相手',
        options: teamOptions,
        get: () => this.opponent().id,
        hidden: () => this.settings.sp || (this.pennant.scheduleVersion === 2 && this.pennantGame(this.settings.year) && !seasonOver(this.pennant, teams)),
        set: (v) => {
          // ニーマシリーズの相手は決まっている。
          if (this.activeSeries()) return;
          // 自分のチームは選べないので、送った向きにもう1つ進める。
          if (v === this.settings.team) {
            const n = ordered.length;
            const from = ordered.indexOf(this.opponent());
            const at = ordered.findIndex((t) => t.id === v);
            v = ordered[(at + ((at - from + n) % n === 1 ? 1 : -1) + n) % n].id;
          }
          this.set({ opponent: v });
        }
      },
      {
        kind: 'choice',
        label: 'NPB の相手',
        options: npbOptions,
        get: () => this.opponent().id,
        hidden: () => !this.settings.sp,
        set: (v) => this.set({ spOpponent: v })
      },
      {
        kind: 'choice',
        label: '先攻・後攻',
        options: [
          { value: 'away', label: '先攻' },
          { value: 'home', label: '後攻' }
        ],
        // ニーマシリーズは何戦目かで決まる。
        get: () => this.side(this.settings),
        hidden: () => !this.settings.sp && this.pennant.scheduleVersion === 2 && this.pennantGame(this.settings.year) && !seasonOver(this.pennant, teams),
        set: (v) => {
          if (!this.activeSeries()) this.set({ side: v as Settings['side'] });
        }
      },
      {
        kind: 'choice',
        label: '先発投手',
        // 既定はおまかせ（ランダム）で、試合ごとに選び直せる。
        get options() {
          return owner.starterOptions();
        },
        get: () => (this.starterPick?.team === this.settings.team && this.starterPick.year === this.settings.year ? this.myStarter() : AUTO_STARTER),
        set: (v) => (this.starterPick = v === AUTO_STARTER ? null : { year: this.settings.year, team: this.settings.team, id: v })
      },
      {
        kind: 'choice',
        label: '相手の先発',
        // 既定はおまかせ（ランダム）で、試合ごとに選び直せる。
        get options() {
          return owner.opponentStarterOptions();
        },
        get: () => this.pickedOpponentStarter(this.opponent()) ?? AUTO_STARTER,
        set: (v) => (this.opponentPick = v === AUTO_STARTER ? null : { year: this.settings.year, team: this.opponent().id, id: v })
      },
      { kind: 'choice', label: 'モード', options: MODES.map((m) => ({ value: m, label: MODE_LABEL[m] })), get: () => this.settings.mode, set: (v) => this.set({ mode: v as MatchMode }) },
      {
        kind: 'choice',
        label: '守備',
        options: FIELDING_OPTIONS,
        get: () => this.settings.fielding,
        set: (v) => this.set({ fielding: v as FieldingControl }),
        hidden: () => this.settings.mode !== 'manual'
      },
      {
        kind: 'choice',
        label: '打撃',
        options: BATTING_OPTIONS,
        get: () => this.settings.batting,
        set: (v) => this.set({ batting: v as BattingControl }),
        hidden: () => this.settings.mode !== 'manual'
      },
      {
        kind: 'choice',
        label: '走塁',
        options: RUNNING_OPTIONS,
        get: () => this.settings.running,
        set: (v) => this.set({ running: v as RunningControl }),
        hidden: () => this.settings.mode !== 'manual'
      },
      {
        kind: 'choice',
        label: 'CPU の強さ',
        options: (['easy', 'normal', 'hard'] as const).map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] })),
        get: () => this.settings.difficulty,
        set: (v) => this.set({ difficulty: v as Settings['difficulty'] })
      },
      {
        kind: 'choice',
        label: 'イニング',
        options: INNINGS_OPTIONS.map((n) => ({ value: String(n), label: `${n}回（延長${EXTRA_INNINGS[n]}回まで）` })),
        get: () => String(this.settings.innings),
        set: (v) => this.set({ innings: Number(v) as Innings })
      },
      { kind: 'choice', label: '効果音', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.sound ? 'on' : 'off', set: (v) => this.setSound(v === 'on') },
      { kind: 'choice', label: '応援歌', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.ouen ? 'on' : 'off', set: (v) => this.set({ ouen: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: '実況解説', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.commentary ? 'on' : 'off', set: (v) => this.set({ commentary: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: '場内アナウンス', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.parkAnnounce ? 'on' : 'off', set: (v) => this.set({ parkAnnounce: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: 'カメラ（攻撃）', options: CAMERA_VIEWS, get: () => this.settings.cameraOffense, set: (v) => this.set({ cameraOffense: v as CameraView }) },
      { kind: 'choice', label: 'カメラ（守備）', options: CAMERA_VIEWS, get: () => this.settings.cameraDefense, set: (v) => this.set({ cameraDefense: v as CameraView }) },
      {
        kind: 'button',
        // 途中でやめた試合があれば、その続きから。
        get label() {
          return owner.savedMatchLabel();
        },
        primary: true,
        action: () => this.resume(),
        hidden: () => !loadMatch()
      },
      { kind: 'button', label: 'プレイボール！', primary: true, action: () => this.start() },
      { kind: 'button', label: `${SEASON_YEAR}年 開幕`, action: () => this.openSeason(), hidden: () => this.settings.sp || !isCurrentSeason(this.settings.year) || seasonOpened(this.pennant) },
      { kind: 'button', label: 'スタメン・選手を入れ替える', action: () => this.showLineup(true) },
      { kind: 'button', label: 'ペナント（順位・タイトル）', action: () => this.showPennant(true) },
      { kind: 'button', label: '選手・打順', action: () => this.showRoster(true) },
      { kind: 'button', label: '球場を見る', action: () => this.showParks(true) },
      { kind: 'button', label: '操作説明', action: () => this.showHelp(true) }
    ];
    this.menu = new MenuList(mainItems);
    this.menuEl.className = 'screen title-screen';
    this.menuEl.innerHTML = `<div class="title-card"><div class="logo">${GAME_LOGO[0]}<br><span>${GAME_LOGO[1]}</span></div><div class="sub">3・7・9回の CPU 戦 ／ Sky Park Stadium</div></div>`;
    this.progressEl.className = 'pennant-progress';
    this.brandEl.className = 'brand-showcase';
    this.menuEl.querySelector('.title-card')!.append(this.brandEl, this.progressEl, this.menu.el);

    const strategyItem = (key: keyof Strategy, label: string): MenuItem => ({
      kind: 'choice',
      label,
      options: Object.entries(STRATEGY_LABEL[key]).map(([value, l]) => ({ value, label: l })),
      get: () => this.match?.strategy[key] ?? 'normal',
      set: (v) => this.match?.setStrategy({ [key]: v } as Partial<Strategy>)
    });
    const isAuto = () => this.match?.nextMode !== 'auto';
    this.pauseMenu = new MenuList([
      { kind: 'button', label: '試合にもどる', primary: true, action: () => this.setPaused(false) },
      { kind: 'choice', label: 'モード', options: MODES.map((m) => ({ value: m, label: MODE_LABEL[m] })), get: () => this.match?.nextMode ?? 'manual', set: (v) => this.match?.requestMode(v as MatchMode) },
      {
        kind: 'choice',
        label: '守備',
        options: FIELDING_OPTIONS,
        get: () => this.match?.fielding ?? 'manual',
        set: (v) => {
          if (this.match) this.match.fielding = v as FieldingControl;
          this.set({ fielding: v as FieldingControl });
        },
        hidden: () => this.match?.nextMode !== 'manual'
      },
      {
        kind: 'choice',
        label: '打撃',
        options: BATTING_OPTIONS,
        get: () => this.match?.batting ?? 'easy',
        set: (v) => {
          if (this.match) this.match.batting = v as BattingControl;
          this.set({ batting: v as BattingControl });
        },
        hidden: () => this.match?.nextMode !== 'manual'
      },
      {
        kind: 'choice',
        label: '走塁',
        options: RUNNING_OPTIONS,
        get: () => this.match?.running ?? 'auto',
        set: (v) => {
          if (this.match) this.match.running = v as RunningControl;
          this.set({ running: v as RunningControl });
        },
        hidden: () => this.match?.nextMode !== 'manual'
      },
      { kind: 'choice', label: '効果音', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.sound ? 'on' : 'off', set: (v) => this.setSound(v === 'on') },
      { kind: 'choice', label: '応援歌', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.ouen ? 'on' : 'off', set: (v) => this.set({ ouen: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: '実況解説', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.commentary ? 'on' : 'off', set: (v) => this.set({ commentary: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: '場内アナウンス', options: [{ value: 'on', label: 'オン' }, { value: 'off', label: 'オフ' }], get: () => this.settings.parkAnnounce ? 'on' : 'off', set: (v) => this.set({ parkAnnounce: v === 'on' }), hidden: () => !this.settings.sound },
      { kind: 'choice', label: 'カメラ（攻撃）', options: CAMERA_VIEWS, get: () => this.settings.cameraOffense, set: (v) => this.set({ cameraOffense: v as CameraView }) },
      { kind: 'choice', label: 'カメラ（守備）', options: CAMERA_VIEWS, get: () => this.settings.cameraDefense, set: (v) => this.set({ cameraDefense: v as CameraView }) },
      strategyItem('offense', '攻撃方針'),
      strategyItem('pitching', '投球方針'),
      strategyItem('running', '走塁方針'),
      {
        kind: 'choice',
        label: '早送り',
        options: SPEEDS.map((s) => ({ value: String(s), label: `×${s}` })),
        get: () => String(this.speed),
        set: (v) => (this.speed = Number(v)),
        hidden: isAuto
      },
      { kind: 'button', label: '試合終了までスキップ', action: () => this.skip(), hidden: isAuto },
      { kind: 'button', label: '選手交代', action: () => this.substitution() },
      { kind: 'button', label: '選手・打順', action: () => this.showRoster(true) },
      { kind: 'button', label: '操作説明', action: () => this.showHelp(true) },
      { kind: 'button', label: 'メインメニューへ', action: () => this.toMenu() }
    ]);
    this.pauseEl.className = 'screen pause-screen';
    this.pauseEl.innerHTML = '<div class="panel pause-card"><h2>ポーズ</h2><p class="note">モードの切り替えは次の投球から、守備の切り替えは次の打球から反映されます。投球中・プレー中に選手交代を選ぶと、次の投球前に交代画面が開きます。</p></div>';
    this.pauseEl.querySelector('.pause-card')!.append(this.pauseMenu.el);

    this.resultEl.className = 'screen result-screen';
    this.helpEl.className = 'screen help-screen';
    this.helpEl.innerHTML = `<div class="panel help-card">${HELP_HTML}<button class="close">とじる（Esc）</button></div>`;
    this.helpEl.querySelector('.close')!.addEventListener('click', () => this.showHelp(false));

    this.rosterEl.className = 'screen help-screen roster-screen';
    this.pennantEl.className = 'screen help-screen roster-screen';

    this.subs.onClose = () => this.showSubs(false);
    this.lineupPanel.onClose = () => this.showLineup(false);
    this.lineupPanel.el.style.display = 'none';

    this.parksEl.className = 'screen parks-screen';
    this.parksEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.step) this.stepPark(Number(b.dataset.step));
      else if (b?.classList.contains('close')) this.showParks(false);
    });

    this.ui.append(this.hud.el, this.menuEl, this.pauseEl, this.resultEl, this.helpEl, this.rosterEl, this.pennantEl, this.parksEl, this.subs.el, this.lineupPanel.el);
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.showHelp(false);
    this.showRoster(false);
    this.showPennant(false);
    this.showParks(false);
    this.showSubs(false);
    this.showScreen('menu');
    requestAnimationFrame((t) => this.loop(t));
  }

  /** SPモードに入る・抜ける。入るときは年度を SP の年度にし、抜けたら元の年度に戻す。 */
  private setSp(on: boolean) {
    if (on === this.settings.sp) return;
    if (on) this.set({ sp: true, spPrevYear: this.settings.year, year: SP_YEAR });
    else this.set({ sp: false, year: this.settings.spPrevYear ?? SEASON_YEAR });
    this.renderProgress();
  }

  private set(p: Partial<Settings>) {
    this.settings = { ...this.settings, ...p };
    saveSettings(this.settings);
    if (('team' in p || 'opponent' in p || 'side' in p || 'year' in p) && !this.match) this.dressCrowd();
  }

  /** ペナントに数える試合か（いまの年度で、開幕ボタンを押したあと）。開幕前のいまの年度は練習試合。 */
  private pennantGame(year: number): boolean {
    return isCurrentSeason(year) && seasonOpened(this.pennant);
  }

  /** 開幕する。ここからの試合がペナントに数えられ、相手と先攻・後攻は日程どおりになる。 */
  private openSeason() {
    if (seasonOpened(this.pennant)) return;
    this.pennant = { ...this.pennant, opened: true };
    savePennant(this.pennant);
    const me = teams.find((t) => t.id === this.settings.team);
    if (me) this.set({ opponent: nextOpponent(this.pennant, teams, me).id });
    if (this.pennantOpen) this.renderPennant();
    this.menu.render();
    this.renderProgress();
  }

  /** いまのシーズンのニーマシリーズの最中なら、そのシリーズ（まだ始まっていない・終わっていれば null）。 */
  private activeSeries(year = this.settings.year): Postseason | null {
    const ps = this.pennant.postseason;
    return ps && isCurrentSeason(year) && seasonOver(this.pennant, teams) && seriesStatus(ps).next ? ps : null;
  }

  /** あなたのチームの先攻・後攻。ニーマシリーズは何戦目かで決まる。 */
  private side(st: Settings): Settings['side'] {
    if (st.sp) return st.side;
    const ps = this.activeSeries(st.year);
    if (!ps) {
      if (this.pennantGame(st.year) && this.pennant.scheduleVersion === 2 && !seasonOver(this.pennant, teams) && !makeupPeriod(this.pennant, teams)) {
        const pair = scheduledPairs(this.pennant.day, teams)?.find(([a, h]) => a.id === st.team || h.id === st.team);
        if (pair) return pair[1].id === st.team ? 'home' : 'away';
      }
      return st.side;
    }
    return seriesStatus(ps).next!.home === st.team ? 'home' : 'away';
  }

  /** 設定のチームと先攻・後攻から [先攻, 後攻]。ニーマシリーズの最中は次の試合の2球団。 */
  private matchup(st: Settings): [TeamData, TeamData] {
    // SPモード：その年のニーマの国の球団と、NPB の球団。
    if (st.sp) {
      const pool = teamsOf(SP_YEAR, teams);
      const mine = pool.find((t) => t.id === st.team) ?? pool[0];
      const other = npbTeams.find((t) => t.id === st.spOpponent) ?? npbTeams[0];
      return st.side === 'home' ? [other, mine] : [mine, other];
    }
    const ps = this.activeSeries(st.year);
    if (ps) {
      const next = seriesStatus(ps).next!;
      const find = (id: string) => teams.find((t) => t.id === id)!;
      return [find(next.away), find(next.home)];
    }
    if (this.pennantGame(st.year) && this.pennant.scheduleVersion === 2 && !seasonOver(this.pennant, teams) && !makeupPeriod(this.pennant, teams)) {
      const pair = scheduledPairs(this.pennant.day, teams)?.find(([a, h]) => a.id === st.team || h.id === st.team);
      if (pair) return pair;
    }
    const pool = teamsOf(st.year, teams);
    const mine = pool.find((t) => t.id === st.team) ?? pool[0];
    const other = pool.find((t) => t.id === st.opponent && t !== mine) ?? pool.find((t) => t !== mine)!;
    return st.side === 'home' ? [other, mine] : [mine, other];
  }

  private opponent(): TeamData {
    const [away, home] = this.matchup(this.settings);
    return this.side(this.settings) === 'home' ? away : home;
  }

  /** メニューの背景を、次の試合の球場（ホームの本拠地）と2チームのファンにする。 */
  private dressCrowd() {
    const [away, home] = this.matchup(this.settings);
    this.view.setPark(parkOf(home.id), [away.colors, home.colors]);
    const mine = away.id === this.settings.team ? away : home.id === this.settings.team ? home : teams.find((t) => t.id === this.settings.team) ?? home;
    const other = away.id === mine.id ? home : away;
    this.brandEl.innerHTML = `<div class="brand-feature" style="${teamStyle(mine.colors)}">${teamLogoSvg(mine)}<div class="brand-copy"><strong>${mine.nameJa}</strong><small>${mascotName(mine.id)}</small></div>${teamMascotSvg(mine)}</div><div class="brand-opponent" style="${teamStyle(other.colors)}"><span>対戦相手</span>${teamLogoSvg(other)}<strong>${other.shortName}</strong></div>`;
  }

  private setSound(enabled: boolean) {
    this.sound.enabled = enabled;
    this.set({ sound: enabled });
    if (enabled) this.sound.unlock();
  }

  private resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.view.resize(window.innerWidth, window.innerHeight);
  }

  private showScreen(s: Screen) {
    this.screen = s;
    this.menuEl.style.display = s === 'menu' ? '' : 'none';
    this.resultEl.style.display = s === 'result' ? '' : 'none';
    this.hud.el.style.display = s === 'match' ? '' : 'none';
    this.pauseEl.style.display = 'none';
    if (s === 'menu') {
      this.renderProgress();
      this.menu.render();
      this.dressCrowd();
    }
  }

  /** 球場を見る画面。メニューを隠して、球場の上をカメラが回る。閉じたら次の試合の球場にもどす。 */
  private showParks(open: boolean) {
    this.parksOpen = open;
    this.parksEl.style.display = open ? '' : 'none';
    if (this.screen === 'menu') this.menuEl.style.display = open ? 'none' : '';
    if (open) {
      this.parksIndex = Math.max(0, teams.findIndex((t) => t.id === this.matchup(this.settings)[1].id));
      this.renderParks();
    } else if (this.screen === 'menu') this.dressCrowd();
  }

  private stepPark(d: number) {
    this.parksIndex = (this.parksIndex + d + teams.length) % teams.length;
    this.renderParks();
  }

  private renderParks() {
    const t = teams[this.parksIndex];
    const p = parkOf(t.id);
    this.view.setPark(p, [t.colors, t.colors]);
    const size = p.fence.left === p.fence.right ? `両翼 ${p.fence.left}m` : `左翼 ${p.fence.left}m・右翼 ${p.fence.right}m`;
    this.parksEl.innerHTML = `<div class="panel parks-card" style="--team:${accentColor(t.colors)}">
      <button class="step" data-step="-1" aria-label="前の球場">‹</button>
      <div class="parks-info">
        <div class="parks-name">${p.nameJa}</div>
        <div class="parks-team">${t.nameJa}の本拠地</div>
        <div class="parks-size">${size}・中堅 ${p.fence.center}m・${p.dome ? 'ドーム' : '屋外'}</div>
        <div class="parks-count">${this.parksIndex + 1} / ${teams.length}</div>
      </div>
      <button class="step" data-step="1" aria-label="次の球場">›</button>
    </div>
    <div class="parks-hint">A/D・←/→ 球場を切り替え　<button class="close">もどる（Esc）</button></div>`;
  }

  private handleParks(f: InputFrame) {
    if (f.pressed.pause || f.pressed.secondary) {
      this.showParks(false);
      return;
    }
    const x = Math.abs(f.move.x) > 0.5 ? Math.sign(f.move.x) : 0;
    if (x && x !== this.rosterMoveX) this.stepPark(x);
    this.rosterMoveX = x;
  }

  private showHelp(open: boolean) {
    this.helpOpen = open;
    this.helpEl.style.display = open ? '' : 'none';
  }

  /** 選手の今日の調子を反映した球団。先発はローテーションで回し、あなたのチームはメニューで選んだ投手にする。 */
  private today(t: TeamData): TeamData {
    const opponent = t.id === this.opponent().id;
    const starter = t.id === this.settings.team ? this.myStarter() : opponent ? this.opponentStarter() : this.rotation(t);
    // 連投・登板間隔で疲れの残る投手は、この試合のベンチに入れない。
    const team = restedTeam({ ...conditionedTeam(this.registered(t), this.pennant.condition), startingPitcher: starter }, this.pennant.pitched, calendarDay(this.pennant.day), { keepStarter: t.id === this.settings.team || opponent });
    // あなたのチームは試合前に組み替えた打順で出る。ほかは CPU の監督がひどく調子を落とした選手を2軍に落とし、打順を少し組み替える。
    // 相手やほかの球団でも、その球団を自分のチームにしていたときに組んだスタメンがあれば、それで出る。
    const edit = savedLineup(this.settings, this.settings.year, t.id);
    return t.id === this.settings.team || edit ? applyLineupEdit(team, edit).team : managedTeam(team).team;
  }

  /** 組み替える前のあなたのチーム（公示・調子を反映したもの）。 */
  private myBase(): TeamData {
    const pool = teamsOf(this.settings.year, teams);
    const mine = pool.find((t) => t.id === this.settings.team) ?? pool[0];
    return isCurrentSeason(this.settings.year) ? conditionedTeam(this.registered(mine), this.pennant.condition) : mine;
  }

  private showLineup(open: boolean) {
    this.lineupOpen = open;
    this.lineupPanel.el.style.display = open ? '' : 'none';
    if (open) this.lineupPanel.open();
    else this.menu.render();
  }

  /** 出場選手登録（公示）を反映した球団。1軍・2軍・育成が入れ替わっている。 */
  private registered(t: TeamData): TeamData {
    return registeredTeam(t, this.pennant.registrations[t.id], this.pennant.day);
  }

  /** ローテーションで次に投げる先発（その球団のこれまでの試合数で決まる。ニーマシリーズは第1戦を開幕投手からやり直す）。 */
  private rotation(t: TeamData): string {
    const ps = this.activeSeries();
    return rotationStarter(this.registered(t), ps ? ps.games.length : gamesPlayed(this.pennant.teams[t.id] ?? emptyRecord()));
  }

  /** メニューで選んだ、あなたのチームの先発（選んでいなければおまかせ）。 */
  myStarter(): string {
    return this.starterFor(this.settings, this.myBase());
  }

  private starterFor(st: Settings, mine: TeamData): string {
    const pick = this.starterPick;
    return pick && pick.year === st.year && pick.team === mine.id && mine.pitchers.some((p) => p.id === pick.id)
      ? pick.id : this.defaultStarter(mine, st.year);
  }

  /** メニューで選んだ、球団 t の相手の先発（t が相手で、選んであるときだけ）。 */
  private pickedOpponentStarter(t: TeamData): string | null {
    const pick = this.opponentPick;
    return pick && pick.year === this.settings.year && pick.team === t.id && t.pitchers.some((p) => p.id === pick.id) ? pick.id : null;
  }

  /** 相手の先発。 */
  opponentStarter(): string {
    const t = this.opponent();
    return this.pickedOpponentStarter(t) ?? this.defaultStarter(t);
  }

  /** おまかせのときの先発：休みの要らない先発投手からランダムに選ぶ。試合が終わるまで同じ投手のまま。 */
  private defaultStarter(t: TeamData, year = this.settings.year): string {
    const key = `${year}:${t.id}`;
    const current = isCurrentSeason(year);
    const team = current ? this.registered(t) : t;
    const held = this.autoStarters.get(key);
    if (held && team.pitchers.some((p) => p.id === held)) return held;
    const id = randomStarter(team, current ? this.pennant.pitched : undefined, calendarDay(this.pennant.day), Math.random());
    this.autoStarters.set(key, id);
    return id;
  }

  /** 先発の選択肢：先頭が「おまかせ」、続いて先発の投手。 */
  private starterChoices(t: TeamData): MenuOption[] {
    return [
      { value: AUTO_STARTER, label: 'おまかせ' },
      ...t.pitchers.filter((p) => roleOf(p) === 'starter').map((p) => ({ value: p.id, label: p.name.split(' ')[0] }))
    ];
  }

  opponentStarterOptions(): MenuOption[] {
    return this.starterChoices(this.opponent());
  }

  /** あなたのチームの先発の選択肢。 */
  starterOptions(): MenuOption[] {
    return this.starterChoices(this.myBase());
  }

  /** 選手・打順の画面に出すチーム。試合中は先攻・後攻、試合前はあなたのチーム・相手・ほかの球団の順。 */
  private rosterTeams(): TeamData[] {
    if (this.match) return this.match.state.teams.map((t) => t.team);
    // 過去の年度を選んでいれば、その年の顔ぶれ・スタメンを見せる。
    const current = isCurrentSeason(this.settings.year);
    const pool = teamsOf(this.settings.year, teams);
    const mine = pool.find((t) => t.id === this.settings.team) ?? pool[0];
    const other = this.opponent();
    // SPモードでは、ニーマの国の球団のあとに NPB のほかの球団も並べる。
    const extra = this.settings.sp ? npbTeams.filter((t) => t.id !== other.id) : [];
    return [mine, other, ...pool.filter((t) => t.id !== mine.id && t.id !== other.id), ...extra].map((t) =>
      current ? this.today(t) : t.id === mine.id ? { ...applyLineupEdit(t, savedLineup(this.settings)).team, startingPitcher: this.myStarter() } : applyLineupEdit(t, savedLineup(this.settings, this.settings.year, t.id)).team);
  }

  /** 選手・打順の画面に出している年度（試合中はその試合の年度）。 */
  private rosterYear(): number {
    return this.match ? this.matchYear : this.settings.year;
  }

  private showRoster(open: boolean) {
    this.rosterOpen = open;
    this.rosterEl.style.display = open ? '' : 'none';
    if (!open) return;
    // 試合中はあなたのチームから見せる。
    this.rosterIndex = this.match ? this.match.humanTeam : 0;
    this.renderRoster();
  }

  private renderRoster() {
    const list = this.rosterTeams();
    const team = list[this.rosterIndex];
    const m = this.match;
    const live = m ? { state: m.state, index: this.rosterIndex as 0 | 1 } : undefined;
    const you = m ? m.state.teams[m.humanTeam].team : list[0];
    const tabs = list
      .map((t, i) => `<button class="${i === this.rosterIndex ? 'selected' : ''}" data-i="${i}" style="${teamStyle(t.colors)}">${teamLogoSvg(t)}${t.shortName}${t === you ? '<small>あなた</small>' : ''}</button>`)
      .join('');
    // 過去の年度は、その年の顔ぶれと、その年のシーズン成績を出す。
    const year = this.rosterYear();
    const current = isCurrentSeason(year);
    const title = current ? '選手・打順' : `選手・打順<small>${year}年</small>`;
    const stats = current ? '成績はペナントの通算（今日の試合は終わってから加わる）' : `${year}年の顔ぶれ・スタメンと、${year}年のシーズン成績`;
    const season = current ? this.pennant : pastStats(year);
    this.rosterEl.innerHTML = `<div class="panel help-card roster-card"><h2>${title}</h2><div class="roster-tabs">${tabs}</div><div class="roster-sort"><span>並び順</span><button class="${this.rosterByNumber ? '' : 'selected'}" data-number="">打順</button><button class="${this.rosterByNumber ? 'selected' : ''}" data-number="1">背番号順</button></div><div class="roster-brand" style="${teamStyle(team.colors)}">${teamLogoSvg(team)}<div><strong>${team.nameJa}</strong><small>マスコット：${mascotName(team.id)}</small></div>${teamMascotSvg(team)}</div>${rosterHtml(team, live, season, current ? '今季' : `${year}年`, this.rosterByNumber)}<p class="note">${RANK_NOTE}　${stats}　A/D でチーム切り替え</p><button class="close">とじる（Esc）</button></div>`;
    this.rosterEl.querySelectorAll<HTMLButtonElement>('.roster-tabs button').forEach((b) =>
      b.addEventListener('click', () => {
        this.rosterIndex = Number(b.dataset.i);
        this.renderRoster();
      })
    );
    this.rosterEl.querySelectorAll<HTMLButtonElement>('.roster-sort button').forEach((b) =>
      b.addEventListener('click', () => {
        this.rosterByNumber = !!b.dataset.number;
        this.renderRoster();
      })
    );
    this.rosterEl.querySelector('.close')!.addEventListener('click', () => this.showRoster(false));
  }

  private handleRoster(f: InputFrame) {
    if (f.pressed.pause || f.pressed.secondary || f.pressed.primary) {
      this.showRoster(false);
      return;
    }
    const x = Math.abs(f.move.x) > 0.5 ? Math.sign(f.move.x) : 0;
    if (x && x !== this.rosterMoveX) {
      const n = this.rosterTeams().length;
      this.rosterIndex = (this.rosterIndex + x + n) % n;
      this.renderRoster();
    }
    this.rosterMoveX = x;
  }

  /** メニューに出す、ペナントの進み具合とあなたのチームの順位。 */
  private renderProgress() {
    const mine = teams.find((t) => t.id === this.settings.team) ?? teams[0];
    const rank = this.pennant.teams[mine.id] ? `　${mine.shortName} ${mine.league} ${rankOf(this.pennant, teams, mine.id)}位` : '';
    const ps = isCurrentSeason(this.settings.year) && seasonOver(this.pennant, teams) ? this.pennant.postseason : undefined;
    const st = ps && seriesStatus(ps);
    const short = (id: string) => teams.find((t) => t.id === id)?.shortName ?? id;
    const series = ps && st ? `　${SERIES_NAME} ${short(ps.first)} ${st.wins[0]}勝-${st.wins[1]}勝 ${short(ps.second)}${st.next ? `（次は第${st.next.n}戦）` : `　${short(st.winner!)} 優勝`}` : '';
    const left = (this.pennant.postponed ?? []).length;
    const makeup = isCurrentSeason(this.settings.year) && makeupPeriod(this.pennant, teams) && left ? `　振替試合 残り${left}` : '';
    if (this.settings.sp) {
      this.progressEl.textContent = `SPモード：${SP_YEAR}年のニーマの国の球団 vs NPB 1軍の特別試合（ペナントの記録には残りません）`;
      return;
    }
    if (isCurrentSeason(this.settings.year) && !seasonOpened(this.pennant)) {
      this.progressEl.textContent = `${SEASON_YEAR} 開幕前の練習試合（ペナントの記録には残りません。「${SEASON_YEAR}年 開幕」を押すとペナントが始まります）`;
      return;
    }
    this.progressEl.textContent = isCurrentSeason(this.settings.year)
      ? `${this.rainNotice ? `${this.rainNotice}　／　` : ''}${SEASON_YEAR} ペナント ${pennantProgress(this.pennant, teams)}${series || rank}${makeup}`
      : `${this.settings.year} 練習試合（先発メンバーを変更できます。ペナントの記録には残りません）`;
    if (isCurrentSeason(this.settings.year) && (!seasonOver(this.pennant, teams) || this.activeSeries())) {
      const [away, home] = this.matchup(this.settings);
      const starterName = (t: TeamData) => {
        const today = this.today(t);
        return today.pitchers.find((p) => p.id === today.startingPitcher)?.name ?? '未定';
      };
      const travel = this.pennant.day > 0 && this.pennant.day % 6 === 0 ? '　移動日明け' : '';
      this.progressEl.textContent += `${travel}　予告先発 ${away.shortName} ${starterName(away)}／${home.shortName} ${starterName(home)}`;
    }
  }

  private showPennant(open: boolean) {
    this.pennantOpen = open;
    this.pennantEl.style.display = open ? '' : 'none';
    this.resetArmed = false;
    this.advanceArmed = false;
    if (open) this.renderPennant();
    else if (this.screen === 'menu') this.renderProgress();
  }

  /** ペナントの画面のタブ。過去の年度なら、その年の記録のタブ。 */
  private pennantTabs(): readonly string[] {
    const year = this.rosterYear();
    return isCurrentSeason(year) ? pennantTabs(!!league?.moves.length) : pastPennantTabs(year, teams);
  }

  private renderPennant() {
    const you = this.match ? this.match.state.teams[this.match.humanTeam].team.id : this.settings.team;
    const year = this.rosterYear();
    if (this.pennantTab >= this.pennantTabs().length) this.pennantTab = 0;
    if (!isCurrentSeason(year)) {
      // 過去の年度は、その年のシーズンの最終結果（順位・タイトル・ニーマシリーズ）を見せる。
      const tabs = this.pennantTabs().map((label, i) => `<button class="${i === this.pennantTab ? 'selected' : ''}" data-i="${i}">${label}</button>`).join('');
      this.pennantEl.innerHTML = `<div class="panel help-card roster-card pennant-card"><h2>${year} ペナント<small>シーズン終了</small></h2>${pastChampionsHtml(year, teams)}<div class="roster-tabs pennant-tabs">${tabs}</div>${pastPennantHtml(year, teams, this.pennantTab, you)}<p class="note">${year}年シーズンの最終結果です。選手ごとの成績は「選手・打順」で見られます。いまのペナントは年度で ${SEASON_YEAR} を選ぶと出ます。　A/D でタブ切り替え</p><div class="pennant-buttons"><button class="close">とじる（Esc）</button></div></div>`;
      this.bindPennant();
      return;
    }
    const labels = this.pennantTabs();
    const tabs = labels.map((label, i) => `<button class="${i === this.pennantTab ? 'selected' : ''}" data-i="${i}">${label}</button>`).join('');
    const over = seasonOver(this.pennant, teams);
    const ps = this.pennant.postseason;
    const champion = over ? `<p class="pennant-champion">${leagues(teams).map((l) => `🏆 ${l.name} ${standings(this.pennant, l.teams)[0].team.nameJa} 優勝！`).join('　')}</p>${ps ? seriesHeadHtml(ps, teams) : ''}` : '';
    const reset = this.resetArmed ? 'もう一度押すとリセット' : '新しいシーズンを始める';
    // シーズンとニーマシリーズが終わったら、オフシーズンへ進んで翌年の名簿を作れる。
    const ready = over && !!ps && !!seriesStatus(ps).winner;
    const opening = seasonOpened(this.pennant) ? '' : `<button class="open-season">${SEASON_YEAR}年 開幕</button>`;
    const advance = ready ? `<button class="advance${this.advanceArmed ? ' armed' : ''}">${this.advanceArmed ? `もう一度押すと${SEASON_YEAR + 1}年へ` : `オフシーズンへ（${SEASON_YEAR + 1}年へ進む）`}</button>` : '';
    const body = labels[this.pennantTab] === OFFSEASON_TAB ? offseasonHtml(league?.moves ?? [], teams, you, SEASON_YEAR, league?.rosters[SEASON_YEAR - 1] ?? []) : pennantHtml(this.pennant, teams, this.pennantTab, you);
    this.pennantEl.innerHTML = `<div class="panel help-card roster-card pennant-card"><h2>${SEASON_YEAR} ペナント<small>${pennantProgress(this.pennant, teams)}</small></h2>${champion}<div class="roster-tabs pennant-tabs">${tabs}</div>${body}<p class="note">あなたの試合が終わるたびに、ほかの10球団も1試合ずつ行い（ふだんは同じリーグどうし、交流戦の期間は他リーグと）、各球団はたまに出場選手登録を入れ替えます（公示）。勝率は引き分けを除いて計算し、防御率は失策がからんだ失点を除いた自責点で計算します。　A/D でタブ切り替え</p><div class="pennant-buttons">${opening}${advance}<button class="reset${this.resetArmed ? ' armed' : ''}">${reset}</button><button class="close">とじる（Esc）</button></div></div>`;
    this.pennantEl.querySelector('.reset')!.addEventListener('click', () => this.resetPennant());
    this.pennantEl.querySelector('.advance')?.addEventListener('click', () => this.advanceSeason());
    this.pennantEl.querySelector('.open-season')?.addEventListener('click', () => this.openSeason());
    this.bindPennant();
  }

  private bindPennant() {
    this.pennantEl.querySelectorAll<HTMLButtonElement>('.pennant-tabs button').forEach((b) =>
      b.addEventListener('click', () => {
        this.pennantTab = Number(b.dataset.i);
        this.renderPennant();
      })
    );
    this.pennantEl.querySelector('.close')!.addEventListener('click', () => this.showPennant(false));
  }

  /**
   * オフシーズンへ進む：終わったシーズンを過去の年として残し、オフの動きで翌年の名簿を作って、翌年のペナントで始め直す。
   * 押し間違えないよう、2回押して決める。
   */
  private advanceSeason() {
    if (!this.advanceArmed) {
      this.advanceArmed = true;
      this.renderPennant();
      return;
    }
    const ps = this.pennant.postseason!;
    const st = seriesStatus(ps);
    const series: SeriesResult = {
      name: SERIES_NAME,
      teams: [ps.first, ps.second],
      wins: st.wins,
      ties: st.ties,
      winner: st.winner!,
      games: ps.games.map((g) => ({ n: g.n, away: g.away, home: g.home, awayRuns: g.awayRuns, homeRuns: g.homeRuns }))
    };
    const season = applyRecorded({ ...summarizeSeason(SEASON_YEAR, this.pennant, teams, series, 10), postseason: ps, awards: seasonAwards(this.pennant, teams, rookiesOf(teams)), played: { interleague: this.pennant.interleague, headToHead: this.pennant.headToHead, allStar: this.pennant.allStar, farm: this.pennant.farm, preseason: this.pennant.preseason } });
    const service = league?.service ?? initialService();
    const scripted = SEASON_YEAR === 2026 ? scriptedOffseason2027() : null;
    const next = scripted ? { ...scripted, service } : runOffseason(teams, this.pennant, SEASON_YEAR + 1, Math.random, service);
    saveLeague({
      year: SEASON_YEAR + 1,
      teams: next.teams,
      moves: next.moves,
      movesByYear: { ...(league?.movesByYear ?? (league ? { [league.year]: league.moves } : {})), [SEASON_YEAR + 1]: next.moves },
      seasons: [season, ...(league?.seasons ?? [])],
      rosters: { ...(league?.rosters ?? {}), [SEASON_YEAR]: teams },
      service: next.service
    });
    this.settings = { ...this.settings, year: SEASON_YEAR + 1 };
    saveSettings(this.settings);
    clearMatch();
    // 年・名簿・記録は起動時に読むので、読み込み直して新しい年で始める。
    location.reload();
  }

  private resetPennant() {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.renderPennant();
      return;
    }
    const moved = !!this.pennant.transfers?.length;
    this.pennant = withOpening(withConditions(emptyPennant()));
    savePennant(this.pennant);
    // シーズン中の移籍を名簿から戻すには、読み込み直す。
    if (moved) location.reload();
    this.hud.season = this.pennant.batting;
    this.hud.seasonPitching = this.pennant.pitching;
    this.resetArmed = false;
    this.renderPennant();
  }

  private handlePennant(f: InputFrame) {
    if (f.pressed.pause || f.pressed.secondary || f.pressed.primary) {
      this.showPennant(false);
      return;
    }
    const x = Math.abs(f.move.x) > 0.5 ? Math.sign(f.move.x) : 0;
    if (x && x !== this.rosterMoveX) {
      const n = this.pennantTabs().length;
      this.pennantTab = (this.pennantTab + x + n) % n;
      this.renderPennant();
    }
    this.rosterMoveX = x;
  }

  /**
   * 終わった試合をペナントに足し、同じ節の他球場の試合も自動で行う。
   * シーズンが終わっていれば数えない。数えたら true。
   */
  private recordPennant(): boolean {
    const s = this.match!.state;
    if (seasonOver(this.pennant, teams)) return false;
    this.playDay(s, s.innings);
    return true;
  }

  /**
   * ペナントの1日（節）を進める。mine はあなたの試合（雨天中止なら null で、rained にその組み合わせ）。
   * ふだんは残りの球団どうしの試合を組み、屋外の球場の試合はたまに雨で中止になる（振替に残す）。
   * どこかの球団が規定の試合数を終えたら振替の期間で、振替に残った試合だけを行う。
   * あなたの球団が先に全試合を終えたら、ほかの球団の振替試合を最後まで自動で進める。
   */
  private playDay(mine: GameState | null, innings: number, rained?: [TeamData, TeamData]) {
    const result = (g: GameState): GameResult => ({ away: g.teams[0].team.id, home: g.teams[1].team.id, awayRuns: score(g, 0), homeRuns: score(g, 1) });
    // その日の組み合わせは、あなたの試合を足す前の状態で決める（あなたが規定の試合数に届いた日も、ほかの球団はふだんの試合をする）。
    const makeup = makeupPeriod(this.pennant, teams);
    const busy = mine ? [mine.teams[0].team.id, mine.teams[1].team.id] : (rained?.map((t) => t.id) ?? []);
    const day = dayGames(this.pennant, teams, busy);
    let p = day.pennant;
    const round: GameResult[] = [];
    const games: GameState[] = [];
    if (mine) {
      p = addGame(p, mine);
      if (makeup) p = clearPostponed(p, busy[0], busy[1]);
      round.push(result(mine));
      games.push(mine);
    } else if (rained) {
      p = postpone(p, busy[0], busy[1]);
    }
    for (const [away, home] of day.games) {
      const other = new Match({ away: this.today(away), home: this.today(home), innings, mode: 'auto', difficulty: 'normal' });
      other.skipToEnd();
      p = addGame(p, other.state);
      if (makeup) p = clearPostponed(p, away.id, home.id);
      round.push(result(other.state));
      games.push(other.state);
    }
    // 1日が終わったら、その日の出来も踏まえて全選手の調子が変わり、たまに出場選手登録が入れ替わる（公示）。
    let today = advanceDay({ ...p, lastRound: round }, teams, games);
    // 2軍の試合、シーズン中の移籍、オールスターの中断。
    today = { ...today, farm: farmDay(today.farm, teams, today.registrations, today.day) };
    const transfer = midseasonMoves(today, teams);
    applyTransfers(teams, transfer.moves);
    today = transfer.pennant;
    if (today.day >= ALL_STAR.afterDay && !today.allStar) today = { ...today, allStar: playAllStar(today, teams, SEASON_YEAR * 10) };
    this.pennant = withPostseason(today);
    const me = teams.find((t) => t.id === this.settings.team);
    const done = (t: TeamData) => gamesPlayed(this.pennant.teams[t.id] ?? emptyRecord()) >= SEASON_GAMES;
    if (me && done(me) && !seasonOver(this.pennant, teams) && makeupPairs(this.pennant, teams).length) {
      this.playDay(null, innings);
      return;
    }
    savePennant(this.pennant);
    // 次の相手は日程どおり（振替の期間は、振替に残ったあなたの試合）。メニューで変えることもできる。
    if (me) {
      const m = makeupPeriod(this.pennant, teams) ? makeupOpponent(this.pennant, me.id) : null;
      this.settings = m ? { ...this.settings, opponent: m.opponent, side: m.home ? 'home' : 'away' } : { ...this.settings, opponent: nextOpponent(this.pennant, teams, me).id };
    }
    saveSettings(this.settings);
  }

  /** 終わった試合が次のニーマシリーズの試合なら、シリーズに足す。足したら true。 */
  private recordSeries(): boolean {
    const ps = this.activeSeries(this.matchYear);
    const s = this.match!.state;
    const next = ps && seriesStatus(ps).next;
    if (!ps || !next || s.teams[0].team.id !== next.away || s.teams[1].team.id !== next.home) return false;
    // シリーズの試合はシーズンの成績には数えない（調子・公示もシーズン最後の日のまま）。
    this.pennant = { ...this.pennant, postseason: addSeriesGame(ps, { away: next.away, home: next.home, awayRuns: score(s, 0), homeRuns: score(s, 1) }, s) };
    savePennant(this.pennant);
    return true;
  }

  private showSubs(open: boolean) {
    this.subsOpen = open;
    this.subs.el.style.display = open ? '' : 'none';
    if (open && this.match) this.subs.open(this.match);
  }

  /** ポーズの「選手交代」。投球前ならすぐ開き、そうでなければタイムをかけて試合にもどる。 */
  private substitution() {
    const m = this.match;
    if (!m || m.phase === 'over') return;
    if (m.canSubstitute) {
      this.showSubs(true);
      return;
    }
    m.requestTimeout();
    this.setPaused(false);
  }

  private setPaused(p: boolean) {
    this.paused = p;
    this.pauseEl.style.display = p ? '' : 'none';
    if (p) this.pauseMenu.render();
  }

  /** メニューの設定で試合を始める。 */
  start(overrides: Partial<Settings> & { seed?: number } = {}) {
    const st = { ...this.settings, ...overrides };
    const humanTeam = this.side(st) === 'home' ? 1 : 0;
    // 過去の年度はその年の登録選手から試合を作り、あなたの選手変更だけを反映する。
    const current = isCurrentSeason(st.year);
    // ペナントの試合が屋外の球場なら、たまに雨で中止。ほかの球場の試合だけ進めて、メニューに知らせる。
    if (this.pennantGame(st.year) && !overrides.seed && !this.activeSeries(st.year) && !seasonOver(this.pennant, teams)) {
      const [a, h] = this.matchup(st);
      if (rainedOut(this.pennant, teams, h.id)) {
        this.rainNotice = `☔ ${a.shortName} - ${h.shortName}（${parkOf(h.id).nameJa}）は雨天中止。振替試合はシーズンの終わりに行います`;
        this.playDay(null, st.innings, [a, h]);
        this.menu.render();
        this.renderProgress();
        return;
      }
    }
    this.rainNotice = '';
    const [away, home] = this.matchup(st).map((t) => {
      if (current) return this.today(t);
      if (t.id !== st.team) return { ...applyLineupEdit(t, savedLineup(st, st.year, t.id)).team, startingPitcher: this.pickedOpponentStarter(t) ?? this.defaultStarter(t, st.year) };
      return { ...applyLineupEdit(t, savedLineup(st, st.year, t.id)).team, startingPitcher: this.starterFor(st, t) };
    });
    clearMatch();
    const series = this.activeSeries(st.year);
    const extraInnings = series?.rulesVersion === 2 && (seriesStatus(series).next?.n ?? 0) >= 8 ? 1000 : undefined;
    this.begin(new Match({ away, home, innings: series ? 9 : st.innings, extraInnings, dh: st.sp || usesDesignatedHitter(st.year, home), mode: st.mode, fielding: st.fielding, batting: st.batting, running: st.running, humanTeam, difficulty: st.difficulty, seed: overrides.seed }), st.year);
  }

  /** 途中でやめた試合の続きから。 */
  private resume() {
    const saved = loadMatch();
    if (!saved) return;
    this.begin(Match.restore(saved.snapshot), saved.year);
  }

  /** 続きからのボタンの文字（「つづきから　寛ブ 3-0 花桜　4回表」）。 */
  savedMatchLabel(): string {
    const saved = loadMatch();
    if (!saved) return '';
    const s = saved.snapshot.state;
    return `つづきから　${s.teams[0].team.shortName} ${score(s, 0)}-${score(s, 1)} ${s.teams[1].team.shortName}　${s.inning}回${s.half === 'top' ? '表' : '裏'}`;
  }

  private begin(match: Match, year: number) {
    const current = isCurrentSeason(year);
    this.matchYear = year;
    this.match = match;
    this.savedKey = '';
    this.heardPlay = null;
    this.heardEvents = 0;
    this.heardRoars = 0;
    this.heardCheer = false;
    // 打者・投手のカードの通算成績：いまのシーズンはペナントの通算、過去の年度はその年のシーズン成績。
    const season = current ? this.pennant : pastStats(year);
    this.hud.season = season.batting;
    this.hud.seasonPitching = season.pitching;
    // ニーマシリーズの試合はシーズンの成績に足さないので、カードもシーズンの成績のまま出す。
    this.hud.countToday = this.pennantGame(year) && !this.activeSeries(year);
    this.view.attach(this.match);
    this.speed = 1;
    this.overTime = 0;
    this.setPaused(false);
    this.showHelp(false);
    this.showSubs(false);
    this.showScreen('match');
  }

  /** 投球前の場面になるたびに、途中経過を端末に保存する。 */
  private autosave() {
    const m = this.match!;
    if (m.phase !== 'pre-pitch') return;
    const s = m.state;
    const key = `${s.log.length}:${s.inning}${s.half}:${s.outs}:${s.balls}:${s.strikes}:${s.teams.map((t) => `${t.pitcher.id}/${t.pitchCount}/${t.battingIndex}`).join(',')}:${s.mode}`;
    if (key === this.savedKey) return;
    const snapshot = m.snapshot();
    if (!snapshot) return;
    this.savedKey = key;
    saveMatch({ year: this.matchYear, snapshot });
  }

  private skip() {
    this.setPaused(false);
    this.match?.skipToEnd();
  }

  private toMenu() {
    this.setPaused(false);
    this.showSubs(false);
    this.match = null;
    this.heardPlay = null;
    this.showScreen('menu');
  }

  private showResult() {
    // 先発は試合ごとに選ぶので、次の試合はローテーションの順番に戻す。
    this.starterPick = null;
    this.opponentPick = null;
    this.autoStarters.clear();
    const m = this.match!;
    const s = m.state;
    // 最後まで終わった試合だけペナントに数える（途中でメニューに戻った試合と、過去の年度の練習試合は数えない）。
    clearMatch();
    const sp = s.teams.some((t) => isNpbTeam(t.team.id));
    const exhibition = sp || !this.pennantGame(this.matchYear);
    const series = !exhibition && this.recordSeries();
    const counted = !exhibition && !series && this.recordPennant();
    const a = score(s, 0);
    const h = score(s, 1);
    const winner = s.winner === null ? null : s.teams[s.winner].team;
    const you = s.teams[m.humanTeam].team;
    const headline = winner === null ? '引き分け' : `${winner.nameJa}の勝ち！`;
    const extra = s.inning > s.innings ? `延長${s.inning}回` : `${s.inning}回`;
    const sub = winner === null ? `${extra}終了で同点` : winner === you ? 'あなたの勝ちです！' : 'あなたの負けです…';
    const reason = s.endReason === 'walkoff' ? `（${extra}サヨナラ）` : s.endReason === 'skip-bottom' ? `（${s.inning}回裏は行いません）` : s.inning > s.innings ? `（${extra}）` : '';
    const lines = this.hudLines();
    this.resultEl.innerHTML = `<div class="panel result-card"><div class="result-head">試合終了${reason}</div><div class="result-title">${headline}</div><div class="result-sub">${sub}</div>
      <div class="result-score"><span style="--team:${accentColor(s.teams[0].team.colors)}">${s.teams[0].team.nameJa}</span><b>${a} - ${h}</b><span style="--team:${accentColor(s.teams[1].team.colors)}">${s.teams[1].team.nameJa}</span></div>
      ${lines}${this.heroHtml()}${sp ? '<div class="pennant-summary">SPモードの特別試合（ニーマの国 vs NPB）です。ペナントの記録には残りません。</div>' : exhibition ? `<div class="pennant-summary">${this.matchYear}年の練習試合です。ペナントの記録には残りません。${isCurrentSeason(this.matchYear) ? `「${SEASON_YEAR}年 開幕」を押すとペナントが始まります。` : ''}</div>` : series ? seriesSummaryHtml(this.pennant.postseason!, teams) : counted ? pennantSummaryHtml(this.pennant, teams, you) : '<div class="pennant-summary">シーズンは終了しています。ペナントの画面から新しいシーズンを始めると、また順位がつきます。</div>'}<div class="result-log">${s.log
        .filter((e) => e.runs > 0)
        .map((e) => `<div>${e.inning}回${e.half === 'top' ? '表' : '裏'}　${e.text.replace(/　.*/, '')}（${e.runs}点）</div>`)
        .join('')}</div></div>`;
    this.resultMenu = new MenuList([
      { kind: 'button', label: 'もう一度', primary: true, action: () => this.start() },
      { kind: 'button', label: 'ペナント（順位・タイトル）', action: () => this.showPennant(true) },
      { kind: 'button', label: 'メインメニューへ', action: () => this.toMenu() }
    ]);
    this.resultEl.querySelector('.result-card')!.append(this.resultMenu.el);
    this.showScreen('result');
  }

  /** ヒーローインタビュー（勝ったチームの活躍した選手。引き分けなら出さない）。 */
  private heroHtml(): string {
    const s = this.match!.state;
    const heroes = pickHeroes(s);
    if (!heroes.length) return '';
    const team = s.teams[s.winner!].team;
    return `<div class="hero-interview" style="--team:${accentColor(team.colors)}"><div class="hero-title">ヒーローインタビュー</div>${heroes
      .map((h) => `<div class="hero"><div class="hero-name"><span class="hero-number">${h.number}</span>${h.name}<small>${h.kind === 'pitcher' ? '投手' : ''}</small></div><div class="hero-line">${h.line}</div><div class="hero-quote">「${h.quote}」</div></div>`)
      .join('')}<div class="hero-quote hero-end">「明日も応援よろしくお願いします！」</div></div>`;
  }

  private hudLines() {
    const table = this.hud.el.querySelector('table');
    return table ? `<table class="result-lines">${table.innerHTML}</table>` : '';
  }

  /** あなたのチームが攻撃中か。 */
  private attacking(m: Match): boolean {
    return battingTeam(m.state) === m.humanTeam;
  }

  /** いまのカメラ：あなたのチームが攻撃中なら攻撃のカメラ、守備中なら守備のカメラ。 */
  private cameraView(m: Match): CameraView {
    return this.attacking(m) ? this.settings.cameraOffense : this.settings.cameraDefense;
  }

  private handleMatchKeys(f: InputFrame) {
    const m = this.match!;
    if (f.pressed.mode) m.requestMode(cycle(MODES, m.nextMode));
    if (f.pressed.fast && m.mode === 'auto') this.speed = cycle(SPEEDS, this.speed);
    // C は、いま（攻撃か守備か）のカメラを切り替える。
    if (f.pressed.camera) {
      const key = this.attacking(m) ? 'cameraOffense' : 'cameraDefense';
      this.set({ [key]: cycle(CAMERA_VIEWS.map((c) => c.value), this.settings[key]) });
    }
    if (f.pressed.tactic1) m.setStrategy({ offense: cycle(['normal', 'aggressive', 'careful'] as const, m.strategy.offense) });
    if (f.pressed.tactic2) m.setStrategy({ pitching: cycle(['normal', 'strike', 'corner'] as const, m.strategy.pitching) });
    if (f.pressed.tactic3) m.setStrategy({ running: cycle(['normal', 'aggressive', 'careful'] as const, m.strategy.running) });
  }

  /** 観客が沸く（歓声と、観客席の動き）。 */
  private cheer(strength: number, hold = 0) {
    this.heardCheer = true;
    this.sound.cheer(strength, hold);
    this.view.crowd.cheer(strength, this.heardTeam);
  }

  private atBatKey(m: Match): string {
    const s = m.state;
    return `${s.inning}${s.half}${s.teams[battingTeam(s)].battingIndex}`;
  }

  /** 同じ打席が続いているか。ボール・ストライク・ファウルでは続き、打球がフェアになるか打者が替わると終わる。 */
  private atBatGoesOn(m: Match): boolean {
    if (m.phase === 'pre-pitch' || m.phase === 'windup' || m.phase === 'pitch') return true;
    if (m.phase === 'play') return !!m.play && !isFair(m.play.path.landing?.pos ?? m.play.ball.pos);
    return m.phase === 'result' && !m.trot && !m.brawl && this.atBatKey(m) === this.heardBatter;
  }

  /** 盗塁の場面：送球・捕球・判定の音と実況。 */
  private hearSteal() {
    const m = this.match!;
    const scene = m.stealScene;
    if (!scene) {
      this.stealStage = 0;
      return;
    }
    const t = m.phaseTime;
    if (this.stealStage < 1 && t >= scene.popTime) {
      this.stealStage = 1;
      this.sound.play('throw');
      this.call(stealThrowLines(scene.base), 2.5);
    }
    if (this.stealStage < 2 && t >= scene.arrive) {
      this.stealStage = 2;
      this.sound.play('glove');
    }
    if (this.stealStage < 3 && t >= scene.call) {
      this.stealStage = 3;
      this.sound.play(scene.safe ? 'safe' : 'out');
      if (scene.safe) this.cheer(0.6);
      this.call(resultLines(scene.final, '', Math.random(), Math.random()), 3);
    }
  }

  /** 牽制の場面：送球・捕球・判定の音と実況。 */
  private hearPickoff() {
    const scene = this.match!.pickoffScene;
    if (!scene) {
      this.pickoffStage = 0;
      return;
    }
    const t = this.match!.phaseTime;
    if (this.pickoffStage < 1 && t >= scene.turnTime) {
      this.pickoffStage = 1;
      this.sound.play('throw');
    }
    if (this.pickoffStage < 2 && t >= scene.arrive) {
      this.pickoffStage = 2;
      this.sound.play('glove');
    }
    if (this.pickoffStage < 3 && t >= scene.call) {
      this.pickoffStage = 3;
      if (scene.out) this.sound.play('out');
      this.call(resultLines(scene.final, '', Math.random(), Math.random()), 3);
    }
  }

  /** 実況解説のせりふを話す。 */
  private call(lines: Line[], priority: number) {
    if (this.settings.commentary) this.commentary.say(lines, priority);
  }

  /** 実況解説：結果と攻守交代のひとこと。場内アナウンス：打者の紹介と、投手・打者の交代。 */
  private hearCommentary(before: Phase) {
    const m = this.match!;
    const s = m.state;
    const team = s.teams[battingTeam(s)];
    if (m !== this.heardMatch) {
      this.heardMatch = m;
      this.heardNumbers.clear();
      this.heardPitchers = s.teams.map((t) => t.pitcher);
      this.heardLineups = s.teams.map((t) => [...t.lineup]);
    }
    if (before !== m.phase && m.phase === 'change') this.call(inningLines(s.inning, s.half, team.team.nameJa), 3);
    if (before !== m.phase && m.phase === 'result' && m.message) {
      const name = m.play?.batterRunner.name ?? team.lineup[team.battingIndex].name;
      this.call(resultLines(m.message, name, Math.random(), Math.random()), 3);
      // ボール・ストライクなどは、場内アナウンスを遮らない。
      if (m.message.kind === 'call' && m.pitch) this.call(pitchCallLines(m.message.text, Math.round(m.pitch.speedKmh), PITCHES[m.pitch.type].label), 1.2);
    }
    if (before === 'pre-pitch' && m.phase === 'windup') {
      this.heardSteal = false;
      this.call(pitchLines({ balls: s.balls, strikes: s.strikes }, s.bases.some(Boolean), Math.random()), 1);
    }
    if (!this.heardSteal && m.stealers.some((b) => m.stealPosition(b) !== null)) {
      this.heardSteal = true;
      this.call(stealStartLines(m.stealers), 2.5);
    }
    this.hearSteal();
    this.hearPickoff();
    const announce = this.settings.parkAnnounce;
    s.teams.forEach((t, i) => {
      const out = this.heardPitchers[i];
      if (out.id === t.pitcher.id) return;
      this.heardPitchers[i] = t.pitcher;
      this.heardNumbers.add(t.pitcher.id);
      if (announce) this.commentary.say(relieverAnnounce(out, t.pitcher), 3);
    });
    const atBat = this.atBatKey(m);
    if (m.phase !== 'pre-pitch' || atBat === this.heardBatter) return;
    this.heardBatter = atBat;
    const slot = team.battingIndex;
    const batter = team.lineup[slot];
    const order = this.heardLineups[battingTeam(s)];
    const out = order[slot];
    order[slot] = batter;
    if (!announce) this.call(batterLines(slot + 1, batter.name), 1);
    else if (out.id !== batter.id && team.positions[slot] !== 'P') this.commentary.say(pinchHitterAnnounce(out, batter), PARK_ANNOUNCE);
    else this.commentary.say(batterAnnounce(slot + 1, team.positions[slot], batter, !this.heardNumbers.has(batter.id)), PARK_ANNOUNCE);
    this.heardNumbers.add(batter.id);
  }

  private hearTick(before: Phase) {
    const m = this.match!;
    const play = m.play;
    if (before === 'windup' && m.phase === 'pitch') this.sound.play('pitch');
    this.hearCommentary(before);
    // ラッキーセブン：画面で風船が上がるのと同時に鳴らす。
    const lucky = m.phase === 'change' && m.luckySeven !== null ? `${m.state.inning}${m.state.half}` : '';
    if (lucky && lucky !== this.heardLucky && m.phaseTime > 0.8) {
      this.heardLucky = lucky;
      this.sound.play('balloon');
    }
    if (before === 'pitch' && m.phase === 'play' && play) {
      this.heardTeam = battingTeam(m.state);
      const speed = Math.hypot(play.ball.vel.x, play.ball.vel.y, play.ball.vel.z);
      this.sound.play(m.swing?.bunt ? 'bunt' : 'bat', speed / 34);
    }
    if (play !== this.heardPlay) {
      this.heardPlay = play;
      this.heardEvents = 0;
      this.heardRoars = 0;
      this.heardCheer = false;
    }
    if (play) {
      for (const roar of play.roars.slice(this.heardRoars)) {
        this.cheer(roar.strength, roar.hold);
        this.call(roarLines(roar.stage, Math.random()), 2);
      }
      this.heardRoars = play.roars.length;
      for (const event of play.events.slice(this.heardEvents)) {
        switch (event.type) {
          case 'catch': this.sound.play('glove'); break;
          case 'drop':
          case 'error': this.sound.play('glove', 0.55); break;
          case 'bounce': this.sound.play('bounce'); break;
          case 'throw': this.sound.play('throw'); break;
          case 'fence': this.sound.play('fence'); break;
          case 'out': this.sound.play('out'); break;
          case 'safe': this.sound.play('safe'); break;
          case 'score':
            this.sound.play('score');
            // 飛球が捕られる前の生還は取り消しになるかもしれないので、まだ沸かない。
            if (play.ballMode !== 'live' || play.ball.bounces > 0) this.cheer(0.85);
            break;
          case 'homerun':
            this.sound.play('homerun');
            this.cheer(1.2);
            break;
        }
      }
      this.heardEvents = play.events.length;
    }
    if (before === 'pitch' && m.phase === 'result') this.sound.play(m.swingDone && m.lastSwingMissed ? 'miss' : 'call');
    // 死球：観客席からブーイング。
    if (before === 'pitch' && m.phase === 'result' && m.brawl) this.sound.boo();
    // ふつうはプレーの途中で沸く。内野安打のように途中で沸かなかったときだけ、結果が出たところで沸く。
    if (before === 'play' && m.phase === 'result' && !this.heardCheer) {
      if (m.message?.kind === 'run') this.cheer(0.85);
      else if (m.message?.kind === 'hit') this.cheer(0.5);
    }
  }

  private loop(now: number) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const f = this.input.frame();
    const w = window.innerWidth;
    const h = window.innerHeight;

    if (this.helpOpen) {
      if (f.pressed.pause || f.pressed.secondary || f.pressed.primary) this.showHelp(false);
    } else if (this.rosterOpen) {
      this.handleRoster(f);
    } else if (this.pennantOpen) {
      this.handlePennant(f);
    } else if (this.parksOpen) {
      this.handleParks(f);
    } else if (this.subsOpen) {
      this.subs.handle(f, dt);
    } else if (this.lineupOpen) {
      this.lineupPanel.handle(f, dt);
    } else if (this.screen === 'menu') {
      this.menu.handle(f, dt);
    } else if (this.screen === 'result') {
      this.resultMenu?.handle(f, dt);
    } else if (this.match) {
      // タイムの要求があれば、投球前になったところで交代画面を開く。
      if (this.match.timeoutRequested && this.match.canSubstitute && !this.paused) {
        this.match.timeoutRequested = false;
        this.showSubs(true);
      } else if (f.pressed.pause) this.setPaused(!this.paused);
      else if (this.paused) this.pauseMenu.handle(f, dt);
      else {
        this.handleMatchKeys(f);
        const scale = this.match.mode === 'auto' ? this.speed : 1;
        // 投手側のカメラは画面の左右が本塁側から見たときと逆になるので、コース・カーソル・立ち位置の左右を入れ替える。
        const flip = this.cameraView(this.match) === 'pitcher' && this.view.rig.mode === 'A';
        // 早送りでも 1 回の更新は小さく刻む。
        for (let i = 0; i < scale; i++) {
          const before = this.match.phase;
          this.match.tick(dt, { move: flip ? { x: -f.move.x, y: f.move.y } : f.move, shift: flip ? -f.shift : f.shift, primary: f.pressed.primary && i === 0, secondary: f.pressed.secondary && i === 0, switch: f.pressed.switch && i === 0, steal: f.pressed.steal && i === 0 });
          this.hearTick(before);
        }
        this.autosave();
        if (this.match.phase === 'over') {
          this.overTime += dt;
          if (this.overTime > 1.6) this.showResult();
        }
      }
    }

    // 歓声は試合を見ている間だけ。ポーズ・交代・説明の画面、結果、メニューでは絞る。
    const watching = this.screen === 'match' && !!this.match && !this.paused && !this.helpOpen && !this.rosterOpen && !this.pennantOpen && !this.subsOpen;
    this.sound.setCrowd(watching);
    // 早送りのときとメニュー・ポーズでは話さない。
    const talking = watching && this.settings.sound && (this.settings.commentary || this.settings.parkAnnounce) && this.speed === 1;
    if (this.commentary.enabled && !talking) this.commentary.stop();
    this.commentary.enabled = talking;
    // ざわめきは盛り上がりに合わせ、応援は打席のあいだ攻撃中のチームのものを鳴らし続ける（チャンスではチャンステーマ。設定でオフにできる）。
    const m = this.match;
    const level = m ? tension(m.state) : 0;
    this.sound.setMurmur(level);
    this.sound.duckOuen(this.commentary.speaking);
    this.sound.setOuen(watching && !!m && this.atBatGoesOn(m) && this.settings.ouen ? m!.state.teams[battingTeam(m!.state)].team.id : null, level >= CHANCE_TENSION);
    if (this.match) {
      this.view.rig.view = this.cameraView(this.match);
      this.view.update(this.paused ? 0 : dt);
      if (this.screen === 'match') this.hud.update(this.match, this.view, w, h, this.speed);
    } else {
      this.view.idle(dt, this.parksOpen);
    }
    this.renderer.render(this.view.scene, this.view.camera);
    requestAnimationFrame((t) => this.loop(t));
  }
}

const app = new App(document.getElementById('view') as HTMLCanvasElement);
// スモークテスト・デバッグ用。
(window as unknown as { __bb: unknown }).__bb = {
  app,
  get match() {
    return app.match;
  },
  get camera() {
    return app.view.rig.mode;
  }
};
