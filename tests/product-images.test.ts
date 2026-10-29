import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../server/store.ts';
import { ReviewStore } from '../server/review-store.ts';
import { ReviewImageWorker } from '../server/review-images.ts';
import { cacheProductImage, cacheReviewProductImage, ProductImageWorker } from '../server/product-images.ts';

const asin = 'B0GDXV2KJ4';
const screenshot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==', 'base64');

test('newly followed product receives a locally cached main image', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'asin-image-'));
  const store = new Store(':memory:');
  let lookedUp = 0;
  const worker = new ProductImageWorker(store, {
    async lookupImage(requested) { lookedUp++; assert.equal(requested, asin); return { image: screenshot, title: 'Robot vacuum', bylineText: 'Visit the EASINE Store' }; },
    async close() {},
  }, (requested, image) => cacheProductImage(directory, requested, image));
  try {
    store.addProducts([asin]);
    await worker.enqueue([asin]);
    const product = store.products()[0];
    assert.match(product.image || '', /^\/product-images\/B0GDXV2KJ4\.png\?v=\d+$/);
    assert.equal(product.title, 'Robot vacuum');
    assert.equal(product.brand, 'EASINE');
    assert.deepEqual(readFileSync(path.join(directory, 'product-images', `${asin}.png`)), screenshot);
    await worker.enqueue([asin]);
    assert.equal(lookedUp, 1);
  } finally { await worker.stop(); store.close(); rmSync(directory, { recursive: true }); }
});

test('invalid screenshot data is rejected before saving', async () => {
  await assert.rejects(cacheProductImage(tmpdir(), asin, Buffer.from('not an image')));
});
test('German review target gets its own cached image and title for the picker', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'review-image-'));
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  const germanAsin = 'B0H4PYWXWZ'; reviews.addTarget(germanAsin, 'DE', 'S90-DE');
  let lookedUp = 0;
  const worker = new ReviewImageWorker(store, reviews, {
    async lookupImage(requested, market) { lookedUp++; assert.equal(requested, germanAsin); assert.equal(market, 'DE'); return { image: screenshot, title: 'German robot' }; },
    async close() {},
  }, (requested, market, image) => cacheReviewProductImage(directory, requested, market, image));
  try {
    await worker.enqueue([germanAsin]);
    const target = reviews.targets().find(t => t.asin === germanAsin)!;
    assert.match(target.image || '', /^\/review-product-images\/DE-B0H4PYWXWZ\.png\?v=\d+$/);
    assert.equal(target.title, 'German robot'); assert.equal(target.sku, 'S90-DE');
    assert.deepEqual(readFileSync(path.join(directory, 'review-product-images', `DE-${germanAsin}.png`)), screenshot);
    await worker.enqueue([germanAsin]); assert.equal(lookedUp, 1);
  } finally { await worker.stop(); store.close(); rmSync(directory, { recursive: true }); }
});
test('review target reuses a matching price-monitor image without another Amazon visit', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  store.addProducts([asin]); store.updateProduct(asin, { image: `/product-images/${asin}.png?v=123`, title: 'Existing main image' });
  reviews.addTarget(asin, 'US');
  const worker = new ReviewImageWorker(store, reviews, { async lookupImage() { throw new Error('unexpected browser visit'); }, async close() {} }, async () => { throw new Error('unexpected image save'); });
  try {
    await worker.enqueue([asin]);
    assert.equal(reviews.targets().find(t => t.asin === asin)?.image, `/product-images/${asin}.png?v=123`);
    assert.equal(reviews.targets().find(t => t.asin === asin)?.title, 'Existing main image');
  } finally { await worker.stop(); store.close(); }
});
test('review target reuses a seeded JPEG main image without crashing startup', async () => {
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  store.addProducts([asin]); store.updateProduct(asin, { image: `/products/${asin}.jpeg`, title: 'Seeded main image' });
  reviews.addTarget(asin, 'US');
  const worker = new ReviewImageWorker(store, reviews, { async lookupImage() { throw new Error('unexpected browser visit'); }, async close() {} }, async () => { throw new Error('unexpected image save'); });
  try {
    await worker.enqueue([asin]);
    assert.equal(reviews.targets().find(t => t.asin === asin)?.image, `/products/${asin}.jpeg`);
    assert.equal(reviews.targets().find(t => t.asin === asin)?.title, 'Seeded main image');
  } finally { await worker.stop(); store.close(); }
});
test('invalid reused image path falls back to fetching the correct ASIN', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'review-image-fallback-'));
  const store = new Store(':memory:'); const reviews = new ReviewStore(store.db);
  store.addProducts([asin]); store.updateProduct(asin, { image: '/products/B0GZVZZJDL.jpeg' });
  reviews.addTarget(asin, 'US');
  let lookedUp = 0;
  const worker = new ReviewImageWorker(store, reviews, {
    async lookupImage(requested, market) { lookedUp++; assert.equal(requested, asin); assert.equal(market, 'US'); return { image: screenshot, title: 'Correct main image' }; },
    async close() {},
  }, (requested, market, image) => cacheReviewProductImage(directory, requested, market, image));
  try {
    await worker.enqueue([asin]);
    assert.equal(lookedUp, 1);
    assert.match(reviews.targets().find(t => t.asin === asin)?.image || '', /^\/review-product-images\/US-B0GDXV2KJ4\.png\?v=\d+$/);
  } finally { await worker.stop(); store.close(); rmSync(directory, { recursive: true }); }
});

test('the lookup browser is closed only once no other visit holds the browser', async () => {
  const { VisitGate } = await import('../server/visit-gate.ts');
  const store = new Store(':memory:'); const gate = new VisitGate(); const events: string[] = [];
  let release!: () => void; let held!: Promise<void>;
  const worker = new ProductImageWorker(store, {
    // A price run asks for the browser while the lookup is still on it.
    async lookupImage() { events.push('lookup'); held = gate.run(() => { events.push('run'); return new Promise<void>(resolve => { release = resolve; }); }); return null; },
    async close() { events.push('close'); },
  }, async () => '', gate);
  try {
    store.addProducts([asin]);
    const done = worker.enqueue([asin]);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(events, ['lookup', 'run']);
    release(); await held; await done;
    assert.deepEqual(events, ['lookup', 'run', 'close']);
  } finally { store.close(); }
});
