// 6球団のエンブレム。小さな順位表でも読める輪郭と太い主記号を使う。
import { accentColor, type TeamData } from '../core/teams.ts';

interface LogoArt { mark: string }
const SERIF = 'text-anchor="middle" font-family="Georgia,Times New Roman,serif" font-weight="900" paint-order="stroke" stroke-linejoin="round"';

const ART: Record<string, LogoArt> = {
  // 秋田：なまはげの鬼の面。
  akita: { mark: `
    <path d="M40 40 31 15 50 32M80 40l9-25-19 17" fill="ACCENT" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
    <path d="M34 48q0-22 26-22t26 22l-4 22-22 16-22-16Z" fill="PAPER" stroke="INK" stroke-width="3"/>
    <path d="m41 46 14 5m24-5-14 5" stroke="INK" stroke-width="5" stroke-linecap="round"/>
    <circle cx="49" cy="57" r="3.5" fill="MAIN"/><circle cx="71" cy="57" r="3.5" fill="MAIN"/>
    <path d="M46 71q14 8 28 0" fill="none" stroke="INK" stroke-width="3"/>
    <path d="m50 72 3 6 3-5m8 0 3 5 3-6" fill="PAPER" stroke="INK" stroke-width="1.5"/>` },
  // 信州：雪をかぶった山並みと S。
  shinshu: { mark: `
    <path d="M14 82 44 38l12 15 14-24 36 53Z" fill="INK" stroke="PAPER" stroke-width="3" stroke-linejoin="round"/>
    <path d="m44 38-8 12 8-3 5 5 4-4Zm26-9-9 15 8-3 6 5 5-3Z" fill="PAPER"/>
    <text x="60" y="94" font-size="34" fill="ACCENT" stroke="INK" stroke-width="2" ${SERIF}>S</text>` },
  // 駿河：波の上をゆくマグロ。
  suruga: { mark: `
    <path d="M22 58q18-20 50-14 10 3 17 14-7 11-17 14-32 6-50-14Z" fill="PAPER" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
    <path d="m88 58 14-14-4 14 4 14Z" fill="ACCENT" stroke="INK" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="m54 45 8-11 5 12M54 71l8 9 5-10" fill="ACCENT" stroke="INK" stroke-width="2"/>
    <path d="M30 63q26 8 56-2" fill="none" stroke="MAIN" stroke-width="4"/>
    <circle cx="34" cy="55" r="2.5" fill="INK"/>
    <path d="M22 88q8-6 16 0t16 0 16 0 16 0 16 0" fill="none" stroke="ACCENT" stroke-width="4" stroke-linecap="round"/>` },
  // 京都：天狗の羽団扇。
  kyoto: { mark: `
    <g fill="PAPER" stroke="INK" stroke-width="2.5">
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(-66 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(-44 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(-22 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(66 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(44 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22" transform="rotate(22 60 70)"/>
      <ellipse cx="60" cy="42" rx="8" ry="22"/>
    </g>
    <path d="M60 72v24" stroke="ACCENT" stroke-width="7" stroke-linecap="round"/>
    <circle cx="60" cy="70" r="9" fill="ACCENT" stroke="INK" stroke-width="2.5"/>` },
  // 土佐：はね上がるカツオと T。
  tosa: { mark: `
    <g transform="rotate(-24 60 56)">
      <path d="M24 56q18-18 48-13 10 3 16 13-6 10-16 13-30 5-48-13Z" fill="PAPER" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
      <path d="m87 56 13-13-4 13 4 13Z" fill="ACCENT" stroke="INK" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M40 61h34M44 65h28M50 69h18" stroke="MAIN" stroke-width="2.5"/>
      <circle cx="35" cy="53" r="2.5" fill="INK"/>
    </g>
    <text x="60" y="98" font-size="30" fill="ACCENT" stroke="INK" stroke-width="2" ${SERIF}>T</text>` },
  // 薩摩：噴煙を上げる火山。
  satsuma: { mark: `
    <path d="M18 92 46 48h28l28 44Z" fill="INK" stroke="PAPER" stroke-width="3" stroke-linejoin="round"/>
    <path d="M46 48h28l-6 10-8-4-8 6Z" fill="ACCENT"/>
    <path d="m53 55-7 22m15-19 2 16m8-15 7 18" stroke="ACCENT" stroke-width="3.5" stroke-linecap="round"/>
    <g fill="PAPER" stroke="INK" stroke-width="2"><circle cx="54" cy="38" r="9"/><circle cx="67" cy="31" r="11"/><circle cx="80" cy="22" r="8"/></g>` }
};

const ROUND_FRAME = '<circle cx="60" cy="60" r="56" fill="INK" stroke="ACCENT" stroke-width="3"/><circle cx="60" cy="60" r="50" fill="MAIN" stroke="PAPER" stroke-width="1.5"/>';

/** 6球団の球団章。 */
export function clubLogoSvg(team: TeamData): string {
  const art = ART[team.id];
  if (!art) return `<svg class="team-logo" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のロゴ" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="54" fill="${accentColor(team.colors)}"/><text x="60" y="70" text-anchor="middle" font-size="25" fill="#fff">${team.abbr}</text></svg>`;
  const inkByTeam: Record<string, string> = { akita: '#2a1414', shinshu: '#13263b', suruga: '#0b1e36', kyoto: '#24122f', tosa: '#103a2a', satsuma: '#161214' };
  const palette = { INK: inkByTeam[team.id], MAIN: team.colors.primary, ACCENT: team.colors.secondary, PAPER: team.colors.uniform };
  const colorize = (svg: string) => svg.replace(/INK|MAIN|ACCENT|PAPER/g, (key) => palette[key as keyof typeof palette]);
  return `<svg class="team-logo" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のロゴ" xmlns="http://www.w3.org/2000/svg"><title>${team.nameJa}</title>${colorize(ROUND_FRAME + art.mark)}</svg>`;
}
