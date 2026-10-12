import type { Product } from './types.ts';

// Brands, competitor grouping and Best Sellers Rank parsing shared by server, UI and export.
export const ownBrands = ['ILIFE', 'EASINE'];
export type BrandGroup = 'all' | 'own' | 'competitor';
export interface BsrRank { rank: number; category: string }

export function normalizeBrand(value: string): string {
  const brand = value.trim().replace(/\s+/g, ' ');
  if (brand.length > 40 || /[\x00-\x1f\x7f]/.test(brand)) throw new Error('品牌名称最多 40 个字符，且不能包含换行或控制字符');
  return brand;
}
export function brandFromByline(text: string): string | null {
  const value = text.trim().replace(/\s+/g, ' ');
  const match = value.match(/^Visit the (.+?) Store$/i)
    || value.match(/^Besuche(?:n Sie)? den (.+?)-Store$/i)
    || value.match(/^(?:Brand|Marke):\s*(.+)$/i);
  return match?.[1].trim() ? normalizeBrand(match[1]) : null;
}
// Fallback for products captured before the byline was recorded: the leading word
// of US titles is the brand, but German titles often start with a model number.
export function brandFromTitle(title: string): string | null {
  const first = title.trim().split(/\s+/)[0] || '';
  return /^[A-Za-z][A-Za-z-]{2,}$/.test(first) ? first : null;
}
export const isOwnBrand = (brand: string) => ownBrands.includes(brand.trim().toUpperCase());

export function parseBsr(text: string): BsrRank[] {
  const value = text.replace(/\s+/g, ' ').replace(/\((?:See|Siehe) Top 100[^)]*\)/gi, ' ');
  const ranks: BsrRank[] = [];
  const pattern = /(?:#|Nr\.\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+) in (.+?)(?=\s+(?:#|Nr\.\s*)?(?:\d{1,3}(?:[.,]\d{3})+|\d+) in |\s*$)/g;
  const start = value.search(/Best Sellers Rank|Bestseller-Rang/i);
  if (start < 0) return ranks;
  const body = value.slice(start).replace(/^(?:Amazon )?(?:Best Sellers Rank|Bestseller-Rang):?\s*/i, '').trim();
  for (const match of body.matchAll(pattern)) {
    const rank = Number(match[1].replace(/[.,]/g, ''));
    const category = match[2].trim();
    if (Number.isSafeInteger(rank) && rank > 0 && category) ranks.push({ rank, category });
  }
  return ranks;
}
export function roboticRank(ranks: BsrRank[] | null | undefined): BsrRank | null {
  return ranks?.find(r => /^(?:Robotic Vacuums|Staubsaugroboter|Saugroboter|Staubsauger-Roboter)$/i.test(r.category)) || null;
}

export function filterProducts(products: Product[], filter: { group: BrandGroup; brand: string }): Product[] {
  const brand = filter.brand.trim().toUpperCase();
  return products.filter(p => {
    const own = isOwnBrand(p.brand || '');
    if (filter.group === 'own' && !own) return false;
    if (filter.group === 'competitor' && (own || !p.brand)) return false;
    return !brand || (p.brand || '').toUpperCase() === brand;
  });
}
// US and German ranks are separate lists, so ranked products are grouped by marketplace.
export function sortByRoboticRank(products: Product[], rankOf: (asin: string) => number | null): Product[] {
  const order = (market: Product['market']) => market === 'US' ? 0 : 1;
  const ranked = products.filter(p => rankOf(p.asin) != null)
    .sort((a, b) => order(a.market) - order(b.market) || rankOf(a.asin)! - rankOf(b.asin)!);
  return [...ranked, ...products.filter(p => rankOf(p.asin) == null)];
}
