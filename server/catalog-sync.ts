import type { Store } from './store.ts';
import type { ReviewStore } from './review-store.ts';
import { isOwnBrand, ownBrandFromTitle } from '../shared/catalog.ts';

// Own-brand (ILIFE / EASINE) products are kept on both lists: the price watch list (main catalogue,
// not separate groups) and review monitoring (US and Germany only). Only additions are synced:
// a product removed from the watch list is not put back.
export function syncOwnCatalog(store: Store, reviews: ReviewStore) {
  const products = store.products(true); const targets = reviews.targets();
  const reviewed = new Set(targets.map(t => t.asin)); const listed = new Set(products.map(p => p.asin));
  const toReviews = reviews.importTargets(products
    .filter(p => !p.removed && p.active && !p.productGroup && isOwnBrand(p.brand || '') && !reviewed.has(p.asin))
    .map(p => ({ asin: p.asin, market: p.market })));
  const toPrices: string[] = [];
  for (const t of targets) {
    const brand = t.brand || ownBrandFromTitle(t.title) || '';
    if (listed.has(t.asin) || !isOwnBrand(brand)) continue;
    try { store.addProducts([t.asin], { [t.asin]: t.market }, brand); toPrices.push(t.asin); }
    catch (error) { console.warn(`${t.asin} 未能加入关注清单：${error instanceof Error ? error.message : error}`); }
  }
  return { toReviews, toPrices };
}
