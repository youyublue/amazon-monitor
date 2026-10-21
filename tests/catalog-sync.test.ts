import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { syncOwnCatalog } from '../server/catalog-sync.ts';

test('own-brand products added on either side appear on the other; competitors, groups and removed ones do not', () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  try {
    store.addProducts(['B0F4DKGRDN', 'B0DSJF7ZDJ', 'B0B5STCX1L', 'B0HCY92VP5', 'B0F2TF7RJP'], { B0HCY92VP5: 'JP', B0F2TF7RJP: 'DE' }, '', '');
    store.updateProduct('B0F4DKGRDN', { brand: 'ILIFE' }); store.updateProduct('B0DSJF7ZDJ', { brand: 'Lefant' });
    store.updateProduct('B0B5STCX1L', { brand: 'ILIFE', productGroup: 'Music Stand Lights' }); store.updateProduct('B0HCY92VP5', { brand: 'ILIFE' });
    store.updateProduct('B0F2TF7RJP', { brand: 'EASINE' });
    // a review target with a recognised own brand that is not on the watch list yet
    reviews.addTarget('B0HGG56797', 'DE'); reviews.setTargetBrand('B0HGG56797', 'EASINE');
    // one the user removed from the watch list stays removed
    store.addProducts(['B0H9XG84HY']); store.updateProduct('B0H9XG84HY', { brand: 'ILIFE', removed: true }); reviews.addTarget('B0H9XG84HY', 'US'); reviews.setTargetBrand('B0H9XG84HY', 'ILIFE');
    const result = syncOwnCatalog(store, reviews);
    assert.deepEqual(result.toReviews.sort(), ['B0F2TF7RJP', 'B0F4DKGRDN', 'B0HCY92VP5']);
    assert.deepEqual(result.toPrices, ['B0HGG56797']);
    const added = store.products().find(p => p.asin === 'B0HGG56797')!;
    assert.deepEqual([added.market, added.brand], ['DE', 'EASINE']);
    assert.equal(store.products(true).find(p => p.asin === 'B0H9XG84HY')?.removed, true);
    assert.deepEqual(syncOwnCatalog(store, reviews), { toReviews: [], toPrices: [] });
  } finally { store.close(); }
});
