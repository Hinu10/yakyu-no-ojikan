// 架空の12球団の紋章とマスコット。SVGをコードで描き、画面サイズを問わず鮮明に表示する。
import { inkOn, textColor, type TeamData } from '../core/teams.ts';
import { clubLogoSvg } from './logoArt.ts';

interface Brand {
  name: string;
  head: string;
  tail?: string;
}

const BRANDS: Record<string, Brand> = {
  morino: {
    name: 'グリーン・フォックス',
    head: '<path d="M36 36 33 15 49 27 59 24 71 27 87 15 84 36Q92 56 74 65L60 72 46 65Q28 56 36 36Z" fill="#d6b183"/><path d="M39 27 35 18 48 32M81 27 85 18 72 32" fill="#f4dcc0"/><path d="M46 56q14 16 28 0l-14 12z" fill="#f7e7d1"/><circle cx="50" cy="45" r="3"/><circle cx="70" cy="45" r="3"/><path d="m57 55 3 3 3-3z"/>',
    tail: '<path d="M80 84q34-10 25-32Q94 68 80 68" fill="#d6b183" stroke="#f5e8d3" stroke-width="3"/>'
  },
  benisaka: {
    name: 'レッド・ベア',
    head: '<circle cx="38" cy="29" r="10" fill="#9b6546"/><circle cx="82" cy="29" r="10" fill="#9b6546"/><circle cx="60" cy="45" r="29" fill="#b77b54"/><ellipse cx="60" cy="57" rx="14" ry="10" fill="#e2b896"/><circle cx="50" cy="44" r="3"/><circle cx="70" cy="44" r="3"/><ellipse cx="60" cy="54" rx="5" ry="3"/><path d="M60 57v5m-6 0q6 5 12 0" fill="none" stroke="#30251f" stroke-width="2"/>'
  },
  shiomi: {
    name: 'ブルー・マーリン',
    head: '<path d="M29 51q11-29 38-26l8-18 6 23q13 9 10 25L70 69 45 67z" fill="#63a9c6"/><path d="M76 51 106 57 77 59" fill="#b9e6ef"/><path d="M35 59q24 13 44 0l-15 10-25-2z" fill="#d7f3f5"/><circle cx="68" cy="43" r="3"/>'
  },
  sakuraba: {
    name: 'さくら・ラビット',
    head: '<ellipse cx="45" cy="19" rx="8" ry="22" fill="#f2e4e5" transform="rotate(-15 45 19)"/><ellipse cx="76" cy="19" rx="8" ry="22" fill="#f2e4e5" transform="rotate(15 76 19)"/><ellipse cx="45" cy="18" rx="3" ry="14" fill="#dc9caf" transform="rotate(-15 45 18)"/><ellipse cx="76" cy="18" rx="3" ry="14" fill="#dc9caf" transform="rotate(15 76 18)"/><circle cx="60" cy="48" r="27" fill="#f2e4e5"/><circle cx="50" cy="45" r="3"/><circle cx="70" cy="45" r="3"/><path d="m56 55 4 3 4-3M60 58v4" fill="none" stroke="#844456" stroke-width="2"/>'
  },
  tetsumine: {
    name: 'マウンテン・コンドル',
    head: '<path d="M35 31q25-24 50 0l5 26-31 15-28-19z" fill="#8b6b45"/><path d="M43 29q18-12 36 0l-3 16-17 10-17-9z" fill="#f1ead7"/><path d="m61 47 18 5-17 11-5-8z" fill="#e0aa32"/><path d="M47 43h9m12 0h9" stroke="#283345" stroke-width="4"/>'
  },
  aoto: {
    name: 'ボルト・ロボ',
    head: '<rect x="31" y="26" width="58" height="43" rx="10" fill="#bac9dc"/><path d="M60 26V15m-6 0h12" stroke="#9aaed0" stroke-width="5"/><rect x="39" y="38" width="42" height="18" rx="5" fill="#192a50"/><path d="M45 47h10m10 0h10" stroke="#62d7e2" stroke-width="5"/><path d="M52 61h16" stroke="#4d627f" stroke-width="3"/>'
  },
  hirono: {
    name: 'リンクス・ヒロ',
    head: '<path d="M37 30 33 17l16 8q11-5 22 0l16-8-4 13q10 13 3 28L60 72 34 58q-7-15 3-28z" fill="#e7ad45"/><path d="m41 32 8 9-12-3m42-6-8 9 12-3M60 27v13" stroke="#3b3027" stroke-width="5"/><ellipse cx="60" cy="58" rx="12" ry="9" fill="#f2e5c7"/><circle cx="50" cy="48" r="3"/><circle cx="70" cy="48" r="3"/><path d="m56 56 4 3 4-3z"/>'
  },
  hoshigaoka: {
    name: 'ナイト・オウル',
    head: '<path d="M33 30 41 18l7 9q12-5 24 0l7-9 8 12q8 18-2 32L60 74 45 62q-10-14-12-32z" fill="#6f5a45"/><circle cx="48" cy="44" r="10" fill="#f3e6c4"/><circle cx="72" cy="44" r="10" fill="#f3e6c4"/><circle cx="48" cy="44" r="4.5" fill="#1d1a17"/><circle cx="72" cy="44" r="4.5" fill="#1d1a17"/><circle cx="49.5" cy="42.5" r="1.3" fill="#fff"/><circle cx="73.5" cy="42.5" r="1.3" fill="#fff"/><path d="m56 52 4 7 4-7z" fill="#e0b13a"/><path d="M50 64q10 6 20 0" fill="none" stroke="#c9b48f" stroke-width="2"/><path d="m88 18 2 4 4 1-4 2-2 4-2-4-4-2 4-1z" fill="#ffe9b0"/>'
  },
  jonan: {
    name: 'アクア・オッター',
    head: '<circle cx="37" cy="32" r="9" fill="#8a7565"/><circle cx="83" cy="32" r="9" fill="#8a7565"/><ellipse cx="60" cy="49" rx="30" ry="24" fill="#9a816d"/><ellipse cx="60" cy="57" rx="18" ry="11" fill="#d8c4ae"/><circle cx="49" cy="46" r="3"/><circle cx="71" cy="46" r="3"/><path d="m56 54 4 3 4-3zM41 57l-13-3m13 7-13 3m51-7 13-3m-13 7 13 3" stroke="#3e4141" stroke-width="2" fill="none"/>'
  },
  sakyu: {
    name: 'スター・コメット',
    head: '<path d="m60 14 10 21 23 3-17 17 4 22-20-11-20 11 4-22-17-17 23-3z" fill="#e6c457"/><path d="M47 48h9m10 0h9" stroke="#403a32" stroke-width="4"/><path d="M51 58q9 8 18 0" fill="none" stroke="#403a32" stroke-width="2"/>'
  },
  yumemidai: {
    name: 'ドリーム・スクイレル',
    head: '<path d="M37 32 31 17l18 8q11-5 22 0l18-8-6 15q8 17-4 32L60 71 41 64q-12-15-4-32z" fill="#a87343"/><path d="M42 40q18-9 36 0l-4 20-14 9-14-9z" fill="#e4b98a"/><circle cx="49" cy="44" r="3"/><circle cx="71" cy="44" r="3"/><path d="m56 54 4 3 4-3z"/>',
    tail: '<path d="M79 84q31-27 17-42 15 6 10 25-4 21-27 26" fill="#a87343"/>'
  },
  kogane: {
    name: 'ゴールド・ラクーン',
    head: '<path d="M35 31 27 18l19 5q14-8 28 0l19-5-8 13q6 19-8 34L60 72 43 65Q29 50 35 31z" fill="#b49c69"/><path d="M39 42q10-7 19 1l-8 11-13-3m46-9q-10-7-19 1l8 11 13-3" fill="#45423b"/><ellipse cx="60" cy="59" rx="13" ry="9" fill="#eee5cb"/><circle cx="50" cy="45" r="3" fill="#fff"/><circle cx="70" cy="45" r="3" fill="#fff"/><path d="m56 57 4 3 4-3z"/>'
  }
};

export const mascotName = (id: string): string => BRANDS[id]?.name ?? 'チームマスコット';

/** 12球団の紋章。 */
export function teamLogoSvg(team: TeamData): string {
  return clubLogoSvg(team);
}

/** 球団ごとに違う動物・ロボット・星のマスコット。 */
export function teamMascotSvg(team: TeamData): string {
  const brand = BRANDS[team.id];
  const base = textColor(team.colors);
  const accent = team.colors.secondary;
  const id = `mascot-${team.id}`;
  return `<svg class="team-mascot" viewBox="0 0 120 120" role="img" aria-label="${team.nameJa}のキャラクター ${mascotName(team.id)}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}-jersey" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></linearGradient></defs><ellipse cx="60" cy="116" rx="34" ry="3" fill="#302b2a" opacity=".15"/><g stroke="#302b2a" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${brand?.tail ?? ''}<path d="M38 77q22-14 44 0l8 35H30z" fill="${base}"/><path d="M38 77q22-14 44 0l8 35H30z" fill="url(#${id}-jersey)" stroke="none"/><path d="M39 78 28 91m53-13 11 13" fill="none" stroke="${accent}" stroke-width="10"/><path d="M34 81l-7 9m59-9 7 9" fill="none" stroke="${base}" stroke-width="5"/><path d="M47 75l13 9 13-9" fill="none" stroke="${accent}" stroke-width="3"/><path d="M54 78l6 6 6-6M60 85v25" fill="none" stroke="#302b2a" stroke-opacity=".45" stroke-width="1.5"/><circle cx="60" cy="91" r="1" fill="${accent}"/><circle cx="60" cy="104" r="1" fill="${accent}"/><path d="M30 112h60M39 106v10m42-10v10" fill="none" stroke="${base}" stroke-width="9"/>${brand?.head ?? '<circle cx="60" cy="48" r="27" fill="#d6b183"/>'}<path d="M42 25q18-15 36 0" fill="none" stroke="${base}" stroke-width="6"/><circle cx="95" cy="92" r="7.5" fill="#fffdf7"/><path d="M92 87q5 4 0 9m6-9q-5 4 0 9" fill="none" stroke="#c74d4a" stroke-width="1"/></g><text x="60" y="99" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="900" fill="${inkOn(base)}">${team.abbr}</text></svg>`;
}
