import type { Market, Product } from './types.ts';
import { marketConfig, markets } from './markets.ts';

// Brands, competitor grouping and Best Sellers Rank parsing shared by server, UI and export.
export const ownBrands = ['ILIFE', 'EASINE'];
// Spellings of our brands seen on Amazon pages, mapped to the canonical name.
const ownBrandAliases: Record<string, string> = { ILIFE: 'ILIFE', 'アイライフ': 'ILIFE', EASINE: 'EASINE' };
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
    || value.match(/^Visita la tienda de (.+)$/i)
    || value.match(/^(.+?)のストアを表示$/)
    || value.match(/^(?:Brand|Marke|Marca|ブランド)[:：]\s*(.+)$/i);
  let brand = match?.[1].trim() || '';
  // Japanese store names add the Latin brand in brackets: アイライフ(Ilife)
  const latin = brand.match(/[(（]([A-Za-z][A-Za-z0-9 &.-]*)[)）]/);
  if (latin) brand = latin[1];
  return brand ? normalizeBrand(brand) : null;
}
// Fallback for products captured before the byline was recorded: the leading word
// of US titles is the brand, but German titles often start with a model number.
export function brandFromTitle(title: string): string | null {
  const first = title.trim().split(/\s+/)[0] || '';
  return /^[A-Za-z][A-Za-z-]{2,}$/.test(first) ? first : null;
}
export const isOwnBrand = (brand: string) => Boolean(ownBrandAliases[brand.trim().toUpperCase()]);
// Titles are only trusted for our own brands: other titles may start with a product type
// (e.g. "Saugroboter …"), which must not become a brand.
export function ownBrandFromTitle(title: string): string | null {
  const first = title.trim().split(/[\s(（]+/)[0] || '';
  return ownBrandAliases[first.toUpperCase()] || null;
}

export function parseBsr(text: string): BsrRank[] {
  const value = text.replace(/\s+/g, ' ').replace(/\((?:See|Siehe|Ver el) Top 100[^)]*\)|\([^)]*売れ筋ランキングを見る\)/gi, ' ');
  const jp = value.search(/売れ筋ランキング/);
  if (jp >= 0) return [...value.slice(jp).replace(/^売れ筋ランキング\s*/, '').matchAll(/(.+?)\s+-\s+(\d{1,3}(?:,\d{3})+|\d+)位/g)]
    .map(m => ({ rank: Number(m[2].replace(/,/g, '')), category: m[1].trim() })).filter(r => r.rank > 0 && r.category);
  const mx = value.search(/Clasificaci[oó]n en los m[aá]s vendidos/i);
  if (mx >= 0) return [...value.slice(mx).matchAll(/nº\s*(\d{1,3}(?:,\d{3})+|\d+) en (.+?)(?=\s+nº|\s*$)/g)]
    .map(m => ({ rank: Number(m[1].replace(/,/g, '')), category: m[2].trim() })).filter(r => r.rank > 0 && r.category);
  return westernRanks(value);
}
function westernRanks(value: string): BsrRank[] {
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
const roboticNames = new Set(markets.flatMap(m => marketConfig[m].roboticCategories.map(name => name.toLowerCase())));
export function roboticRank(ranks: BsrRank[] | null | undefined): BsrRank | null {
  return ranks?.find(r => roboticNames.has(r.category.toLowerCase())) || null;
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
// Each marketplace has its own ranking, so ranked products are grouped by marketplace.
export function sortByRoboticRank(products: Product[], rankOf: (asin: string) => number | null): Product[] {
  const order = (market: Product['market']) => markets.indexOf(market);
  const ranked = products.filter(p => rankOf(p.asin) != null)
    .sort((a, b) => order(a.market) - order(b.market) || rankOf(a.asin)! - rankOf(b.asin)!);
  return [...ranked, ...products.filter(p => rankOf(p.asin) == null)];
}
// 'group:<name>' is a separately named set of products (for example another category).
export type TableSide = 'own' | 'competitor' | `group:${string}`;
// Products without a recognised brand stay visible in the competitor table.
export function tableProducts(products: Product[], market: Market, side: TableSide): Product[] {
  if (side.startsWith('group:')) return products.filter(p => p.market === market && (p.productGroup || '') === side.slice(6));
  return products.filter(p => p.market === market && !p.productGroup && (side === 'own') === isOwnBrand(p.brand || ''));
}
export function productGroups(products: Product[], market: Market): string[] {
  return [...new Set(products.filter(p => p.market === market && p.productGroup).map(p => p.productGroup!))].sort((a, b) => a.localeCompare(b));
}
