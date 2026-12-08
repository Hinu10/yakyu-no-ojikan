// 架空の6球団の紋章とマスコット。SVGをコードで描き、画面サイズを問わず鮮明に表示する。
import { inkOn, textColor, type TeamData } from '../core/teams.ts';
import { clubLogoSvg } from './logoArt.ts';

interface Brand {
  name: string;
  head: string;
  tail?: string;
}

const BRANDS: Record<string, Brand> = {
  akita: {
    name: 'レッド・オーガ',
    head: '<path d="M30 42q-7-15 4-23 2 10 8 12M90 42q7-15-4-23-2 10-8 12" fill="#e9d29a"/><path d="M41 26 36 9l13 13M79 26l5-17-13 13" fill="#f3e9c9"/><circle cx="60" cy="47" r="27" fill="#c8413a"/><path d="m44 38 10 4m22-4-10 4" stroke="#302b2a" stroke-width="4"/><circle cx="51" cy="48" r="3.5" fill="#fff"/><circle cx="69" cy="48" r="3.5" fill="#fff"/><circle cx="51" cy="48" r="1.6"/><circle cx="69" cy="48" r="1.6"/><path d="M47 60q13 7 26 0" fill="none" stroke-width="2.5"/><path d="m51 61 2 5 2-4m10 0 2 4 2-5" fill="#fff"/>'
  },
  shinshu: {
    name: 'スノー・モンキー',
    head: '<circle cx="60" cy="47" r="28" fill="#9a7a5c"/><circle cx="33" cy="49" r="7" fill="#e7a697"/><circle cx="87" cy="49" r="7" fill="#e7a697"/><path d="M42 47q0-14 18-14t18 14q0 18-18 20-18-2-18-20Z" fill="#ef9f92"/><circle cx="52" cy="46" r="3"/><circle cx="68" cy="46" r="3"/><path d="M57 54h6m-9 5q6 4 12 0" fill="none" stroke-width="2"/><path d="M37 27q23-15 46 0-6 7-23 6-17 1-23-6Z" fill="#fbfdff"/>'
  },
  suruga: {
    name: 'ブルー・ツナ',
    head: '<path d="M26 52q12-28 44-26 18 2 26 22-8 20-26 22-32 2-44-18Z" fill="#3a6fa8"/><path d="M30 58q20 12 62-4-8 14-24 16-24 2-38-12Z" fill="#dfe9f2"/><path d="m58 28 10-12 4 14" fill="#2c5683"/><circle cx="76" cy="44" r="4" fill="#fff"/><circle cx="77" cy="44" r="2"/><path d="M88 56q-4 3-8 2M60 42q-4 8 0 14" fill="none" stroke-width="2"/>'
  },
  kyoto: {
    name: 'からす・テング',
    head: '<circle cx="60" cy="48" r="26" fill="#d0473c"/><path d="M42 62q18 22 36 0-4 18-18 20-14-2-18-20Z" fill="#f4f1ea"/><path d="M56 47q4-3 8 0l11 18q-6 6-15 4z" fill="#e0574b"/><circle cx="50" cy="45" r="3"/><circle cx="70" cy="45" r="3"/><path d="m42 37 13 4m23-4-13 4" stroke="#f4f1ea" stroke-width="5"/><path d="M52 19h16l-2 11H54Z" fill="#222"/>'
  },
  tosa: {
    name: 'しま・カツオ',
    head: '<path d="M94 52q-12-28-44-26-18 2-26 22 8 20 26 22 32 2 44-18Z" fill="#45607a"/><path d="M90 58q-20 12-62-4 8 14 24 16 24 2 38-12Z" fill="#e8eef0"/><path d="M48 60h30m-26 5h24m-18 5h12" stroke="#45607a" stroke-width="2"/><circle cx="44" cy="44" r="4" fill="#fff"/><circle cx="43" cy="44" r="2"/><path d="M62 28 52 16l-4 14" fill="#33495e"/>'
  },
  satsuma: {
    name: 'マグマ・ボルケ',
    head: '<path d="M28 74 44 26h32l16 48Z" fill="#6a5a55"/><path d="M44 26h32l-4 9-8-4-8 6-6-4-4 5Z" fill="#f26b21"/><path d="m50 32-3 12m24-12 3 10" stroke="#f26b21" stroke-width="3"/><circle cx="52" cy="52" r="3.5" fill="#fff"/><circle cx="68" cy="52" r="3.5" fill="#fff"/><circle cx="52" cy="52" r="1.7"/><circle cx="68" cy="52" r="1.7"/><path d="M52 63q8 6 16 0" fill="none" stroke-width="2.5"/><g fill="#ddd6cf"><circle cx="54" cy="16" r="6"/><circle cx="64" cy="11" r="7"/><circle cx="74" cy="6" r="5"/></g>'
  }
};

export const mascotName = (id: string): string => BRANDS[id]?.name ?? 'チームマスコット';

/** 6球団の紋章。 */
export function teamLogoSvg(team: TeamData): string {
  return clubLogoSvg(team);
}

/** 球団ごとに違う、その土地にちなんだマスコット。 */
export function teamMascotSvg(team: TeamData): string {
  const brand = BRANDS[team.id];
  const base = textColor(team.colors);
  const accent = team.colors.secondary;
  const id = `mascot-${team.id}`;
  return `<svg class="team-mascot" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のキャラクター ${mascotName(team.id)}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}-jersey" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></linearGradient></defs><ellipse cx="60" cy="116" rx="34" ry="3" fill="#302b2a" opacity=".15"/><g stroke="#302b2a" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${brand?.tail ?? ''}<path d="M38 77q22-14 44 0l8 35H30z" fill="${base}"/><path d="M38 77q22-14 44 0l8 35H30z" fill="url(#${id}-jersey)" stroke="none"/><path d="M39 78 28 91m53-13 11 13" fill="none" stroke="${accent}" stroke-width="10"/><path d="M34 81l-7 9m59-9 7 9" fill="none" stroke="${base}" stroke-width="5"/><path d="M47 75l13 9 13-9" fill="none" stroke="${accent}" stroke-width="3"/><path d="M54 78l6 6 6-6M60 85v25" fill="none" stroke="#302b2a" stroke-opacity=".45" stroke-width="1.5"/><circle cx="60" cy="91" r="1" fill="${accent}"/><circle cx="60" cy="104" r="1" fill="${accent}"/><path d="M30 112h60M39 106v10m42-10v10" fill="none" stroke="${base}" stroke-width="9"/>${brand?.head ?? '<circle cx="60" cy="48" r="27" fill="#d6b183"/>'}<path d="M42 25q18-15 36 0" fill="none" stroke="${base}" stroke-width="6"/><circle cx="95" cy="92" r="7.5" fill="#fffdf7"/><path d="M92 87q5 4 0 9m6-9q-5 4 0 9" fill="none" stroke="#c74d4a" stroke-width="1"/></g><text x="60" y="99" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="900" fill="${inkOn(base)}">${team.abbr}</text></svg>`;
}
