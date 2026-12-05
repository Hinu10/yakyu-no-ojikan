// ネットニュースのような記事の一覧。見出しを押すと本文が開く。
import { NEWS_LABEL, type NewsArticle } from '../core/news.ts';
import type { TeamData } from '../core/teams.ts';
import { teamLogoSvg } from './branding.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** 2025-12-02 → 2025年12月2日 */
const dateJa = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return `${y}年${m}月${day}日`;
};

/** 記事の一覧。you の球団が出てくる記事には印をつける。 */
export function newsHtml(articles: NewsArticle[], teams: TeamData[], you: string, heading: string): string {
  const logos = (ids: string[]) =>
    ids
      .slice(0, 4)
      .map((id) => teams.find((t) => t.id === id))
      .filter((t): t is TeamData => !!t)
      .map((t) => teamLogoSvg(t))
      .join('') + (ids.length > 4 ? `<span class="news-more">ほか${ids.length - 4}球団</span>` : '');
  const items = articles
    .map(
      (a) =>
        `<details class="news-item${a.pinned ? ' pinned' : ''}${a.teams.includes(you) ? ' current' : ''}"><summary><span class="news-cat cat-${a.category}">${NEWS_LABEL[a.category]}</span><span class="news-title">${esc(a.title)}</span><span class="news-meta"><span class="news-logos">${logos(a.teams)}</span>${dateJa(a.date)}</span></summary><div class="news-body"><p class="news-lead">${esc(a.lead)}</p>${a.body.map((p) => `<p>${esc(p)}</p>`).join('')}</div></details>`
    )
    .join('');
  return `<div class="news"><div class="news-head">${esc(heading)}<small>${articles.length}件</small></div>${items || '<p class="empty">ニュースはありません。</p>'}</div>`;
}
