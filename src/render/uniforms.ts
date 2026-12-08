import type { TeamColors, TeamData } from '../core/teams.ts';

export type UniformPattern = 'pinstripe' | 'piping' | 'shoulder' | 'side';

export interface UniformLook extends TeamColors {
  pants: string;
  trim: string;
  pattern: UniformPattern;
  /** 帽子と胸文字を読みやすくする色。 */
  lettering: string;
}

type Design = { home: UniformPattern; visitor: UniformPattern };

/** 6球団それぞれのホーム／ビジター。地色・装飾色・仕立てを独立して定める。 */
const DESIGNS: Record<string, Design> = {
  akita: { home: 'piping', visitor: 'side' },
  shinshu: { home: 'pinstripe', visitor: 'shoulder' },
  suruga: { home: 'shoulder', visitor: 'piping' },
  kyoto: { home: 'pinstripe', visitor: 'piping' },
  tosa: { home: 'side', visitor: 'shoulder' },
  satsuma: { home: 'piping', visitor: 'side' }
};

export function uniformLook(team: TeamData, side: 'home' | 'visitor'): UniformLook {
  const colors = team.colors;
  const selected = DESIGNS[team.id]?.[side];
  const uniform = side === 'home' ? colors.uniform : colors.primary;
  const trim = side === 'home' ? colors.primary : colors.secondary;
  const pattern = selected ?? 'piping';
  const dark = side === 'visitor';
  return {
    ...colors,
    uniform,
    pants: dark ? uniform : '#f3f0e9',
    cap: dark ? uniform : colors.cap,
    trim,
    pattern,
    lettering: dark ? '#f7f5ee' : colors.cap
  };
}
