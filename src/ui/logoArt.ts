// 12球団のエンブレム。小さな順位表でも読める輪郭と太い主記号を使う。
import { accentColor, type TeamData } from '../core/teams.ts';

interface LogoArt { name: string; mark: string }
const SERIF = 'text-anchor="middle" font-family="Georgia,Times New Roman,serif" font-weight="900" paint-order="stroke" stroke-linejoin="round"';
const BLOCK = 'text-anchor="middle" font-family="Arial Black,Impact,system-ui,sans-serif" font-weight="1000"';

const ART: Record<string, LogoArt> = {
  morino: { name: 'MORINO FOXIES', mark: `
    <path d="M28 38 35 20 47 31 60 28 73 31 85 20 92 38 86 60 60 78 34 60Z" fill="MAIN" stroke="INK" stroke-width="3"/>
    <path d="m38 30 10 9-13 3m47-12-10 9 13 3" fill="PAPER"/>
    <path d="m40 51 15-5 5 5 5-5 15 5-8 10-12 4-12-4Z" fill="PAPER"/>
    <path d="m50 51 5 3-5 2m20-5-5 3 5 2" fill="INK"/>
    <path d="M39 70q21 20 42 0" fill="none" stroke="PAPER" stroke-width="3"/>` },
  benisaka: { name: 'BENISAKA BEARS', mark: `
    <path d="M31 27 88 88m1-61L32 88" stroke="PAPER" stroke-width="9" stroke-linecap="round"/>
    <path d="M31 27 88 88m1-61L32 88" stroke="INK" stroke-width="3" stroke-linecap="round"/>
    <circle cx="60" cy="58" r="28" fill="MAIN" stroke="PAPER" stroke-width="4"/>
    <text x="60" y="76" font-size="52" fill="PAPER" stroke="INK" stroke-width="2" ${SERIF}>B</text>` },
  shiomi: { name: 'SHIOMI SAILORS', mark: `
    <path d="M20 77q25-31 65-39L74 49l22-2-21 11q-20 0-38 21Z" fill="PAPER" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
    <path d="M48 52 58 27l7 17M39 68l-19 4 18 7" fill="MAIN" stroke="PAPER" stroke-width="2"/>
    <path d="M36 70q25-21 53-19" fill="none" stroke="ACCENT" stroke-width="5" stroke-linecap="round"/>
    <circle cx="77" cy="44" r="2.5" fill="INK"/>` },
  sakuraba: { name: 'SAKURABA RABBITS', mark: `
    <g fill="MAIN" stroke="PAPER" stroke-width="2.5">
      <ellipse cx="60" cy="40" rx="11" ry="20"/>
      <ellipse cx="60" cy="40" rx="11" ry="20" transform="rotate(72 60 60)"/>
      <ellipse cx="60" cy="40" rx="11" ry="20" transform="rotate(144 60 60)"/>
      <ellipse cx="60" cy="40" rx="11" ry="20" transform="rotate(216 60 60)"/>
      <ellipse cx="60" cy="40" rx="11" ry="20" transform="rotate(288 60 60)"/>
    </g>
    <circle cx="60" cy="60" r="20" fill="INK" stroke="PAPER" stroke-width="3"/>
    <text x="60" y="72" font-size="33" fill="PAPER" ${SERIF}>S</text>` },
  tetsumine: { name: 'TETSUMINE CONDORS', mark: `
    <path d="M16 42q24 10 40-15l4-9 4 9q16 25 40 15L82 67 60 59 38 67Z" fill="PAPER" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
    <path d="M22 47 46 53 34 60m64-13-24 6 12 7" fill="none" stroke="MAIN" stroke-width="5"/>
    <path d="m54 37 6 8 6-8-6 20Z" fill="MAIN"/>
    <path d="M28 87 45 63l13 13 18-25 17 36Z" fill="INK" stroke="PAPER" stroke-width="3"/>
    <path d="m45 63 5 13 8 0m18-25 6 20" fill="none" stroke="MAIN" stroke-width="3"/>` },
  aoto: { name: 'AOTO VOLTS', mark: `
    <path d="M28 22 60 49 92 22 100 31 68 60 100 89 92 98 60 71 28 98 20 89 52 60 20 31Z" fill="PAPER" stroke="INK" stroke-width="4" stroke-linejoin="round"/>
    <path d="M32 29 60 54 88 29m0 62L60 66 32 91" fill="none" stroke="ACCENT" stroke-width="5"/>
    <circle cx="60" cy="60" r="9" fill="INK" stroke="PAPER" stroke-width="2"/><circle cx="60" cy="60" r="3.5" fill="MAIN"/>` },
  hirono: { name: 'HIRONO LYNXES', mark: `
    <path d="M32 27q28-16 56 0l-6 44-22 20-22-20Z" fill="MAIN" stroke="PAPER" stroke-width="3"/>
    <path d="m39 30 14 18-17-4m45-14L67 48l17-4M55 27l5 25 5-25M41 57l14 11-12-3m36-8L65 68l12-3" fill="INK"/>
    <path d="M48 72q12 12 24 0l-5 9H53Z" fill="PAPER"/>
    <path d="m49 55 8 3m14-3-8 3" stroke="PAPER" stroke-width="3" stroke-linecap="round"/>` },
  hoshigaoka: { name: 'HOSHIGAOKA OWLS', mark: `
    <path d="M60 93q-26-4-27-31-1-20 9-33l6 9q12-6 24 0l6-9q10 13 9 33-1 27-27 31Z" fill="PAPER" stroke="INK" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="48" cy="55" r="11" fill="ACCENT" stroke="INK" stroke-width="2.5"/><circle cx="72" cy="55" r="11" fill="ACCENT" stroke="INK" stroke-width="2.5"/>
    <circle cx="48" cy="55" r="4.5" fill="INK"/><circle cx="72" cy="55" r="4.5" fill="INK"/>
    <path d="m55 66 5 9 5-9Z" fill="ACCENT" stroke="INK" stroke-width="1.5"/>
    <path d="m86 22 2.5 5.5 6 .8-4.4 4 1.1 6-5.2-3-5.2 3 1.1-6-4.4-4 6-.8Z" fill="ACCENT"/>
    <circle cx="30" cy="30" r="2" fill="ACCENT"/><circle cx="96" cy="46" r="1.6" fill="ACCENT"/>` },
  jonan: { name: 'JONAN OTTERS', mark: `
    <circle cx="60" cy="57" r="29" fill="none" stroke="PAPER" stroke-width="12"/>
    <circle cx="60" cy="57" r="29" fill="none" stroke="MAIN" stroke-width="5"/>
    <path d="M20 76q10-10 20 0t20 0 20 0 20 0v13q-10-10-20 0t-20 0-20 0-20 0Z" fill="INK" stroke="PAPER" stroke-width="2"/>
    <text x="60" y="66" font-size="34" fill="PAPER" ${BLOCK}>J</text>` },
  sakyu: { name: 'SAKYU COMETS', mark: `
    <path d="m60 23 11 25 27 4-20 19 5 27-23-13-23 13 5-27-20-19 27-4Z" fill="MAIN" stroke="PAPER" stroke-width="3" stroke-linejoin="round"/>
    <path d="m60 32 8 20 22 3-16 15 4 20-18-10-18 10 4-20-16-15 22-3Z" fill="INK"/>
    <text x="60" y="76" font-size="47" fill="PAPER" stroke="MAIN" stroke-width="1.5" ${SERIF}>S</text>` },
  yumemidai: { name: 'YUMEMIDAI SQUIRRELS', mark: `
    <path d="M37 41q6-19 23-19t23 19l-5 32-18 16-18-16Z" fill="MAIN" stroke="PAPER" stroke-width="3"/>
    <path d="M36 40q-15-4-13 17 2 18 21 15" fill="none" stroke="ACCENT" stroke-width="9" stroke-linecap="round"/>
    <path d="M44 39q16-12 32 0" fill="none" stroke="INK" stroke-width="3"/>
    <text x="60" y="75" font-size="48" fill="PAPER" stroke="INK" stroke-width="2" ${SERIF}>Y</text>` },
  kogane: { name: 'KOGANE RACCOONS', mark: `
    <path d="m27 45 13 9 20-24 20 24 13-9-7 31H34Z" fill="MAIN" stroke="PAPER" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="26" cy="42" r="3" fill="PAPER"/><circle cx="60" cy="27" r="3" fill="PAPER"/><circle cx="94" cy="42" r="3" fill="PAPER"/>
    <text x="60" y="91" font-size="47" fill="PAPER" stroke="INK" stroke-width="2" ${SERIF}>K</text>` }
};

const ROUND_FRAME = '<circle cx="60" cy="60" r="56" fill="INK" stroke="ACCENT" stroke-width="3"/><circle cx="60" cy="60" r="50" fill="MAIN" stroke="PAPER" stroke-width="1.5"/>';

/** 12球団の球団章。 */
export function clubLogoSvg(team: TeamData): string {
  const art = ART[team.id];
  if (!art) return `<svg class="team-logo" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のロゴ" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="60" r="54" fill="${accentColor(team.colors)}"/><text x="60" y="70" text-anchor="middle" font-size="25" fill="#fff">${team.abbr}</text></svg>`;
  const inkByTeam: Record<string, string> = { morino: '#183f19', benisaka: '#171717', shiomi: '#123d5b', sakuraba: '#56243c', tetsumine: '#1f2a44', aoto: '#08142e', hirono: '#151515', hoshigaoka: '#050506', jonan: '#0e4d5a', sakyu: '#192c43', yumemidai: '#3d2518', kogane: '#171717' };
  const palette = { INK: inkByTeam[team.id], MAIN: team.colors.primary, ACCENT: team.colors.secondary, PAPER: team.colors.uniform };
  const colorize = (svg: string) => svg.replace(/INK|MAIN|ACCENT|PAPER/g, (key) => palette[key as keyof typeof palette]);
  return `<svg class="team-logo" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のロゴ" xmlns="http://www.w3.org/2000/svg"><title>${team.nameJa} ${art.name}</title>${colorize(ROUND_FRAME + art.mark)}</svg>`;
}
