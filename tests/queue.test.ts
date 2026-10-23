import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../server/store.ts';
import { Queue } from '../server/queue.ts';
import { failedObservation } from '../server/domain.ts';

test('repeated price schedule claims one current slot and skips slots missed while stopped', async () => {
  const store = new Store(':memory:'); const asin = 'B0GDXV2KJ4'; store.addProducts([asin]);
  store.setSettings({ ...store.settings(), time: '00:00', priceIntervalHours: 1 });
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(target, settings) {
    return { ...failedObservation(target, settings.zip, '', 'complete'), error: null, priceCents: 12999 };
  } });
  try {
    const now = new Date();
    queue.tick(now); await queue.processing;
    const first = store.lastRun(); assert.equal(first?.kind, 'scheduled');
    queue.tick(now); assert.equal(store.lastRun()?.id, first?.id);
    queue.tick(new Date(now.getTime() + 4 * 3600000 + 5000)); await queue.processing;
    assert.notEqual(store.lastRun()?.id, first?.id);
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE kind='scheduled'").get()?.n, 2);
  } finally { await queue.stop(); store.close(); }
});

test('temporary network errors retry twice, then defer one last pass until other products finish', async () => {
  const store = new Store(':memory:');
  store.addProducts(['B0GDXV2KJ4', 'B0GGRSMXKN']);
  const visits: string[] = [];
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, s) {
    visits.push(asin);
    if (asin === 'B0GDXV2KJ4') throw new Error('ERR_CONNECTION_RESET');
    return { ...failedObservation(asin, s.zip, '', 'complete'), error: null, priceCents: 49999 };
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.deepEqual(visits, ['B0GDXV2KJ4', 'B0GDXV2KJ4', 'B0GDXV2KJ4', 'B0GGRSMXKN', 'B0GDXV2KJ4', 'B0GDXV2KJ4', 'B0GDXV2KJ4']);
    assert.equal(store.observations('B0GDXV2KJ4', run.day).length, 6);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.failures, 1);
    assert.equal(store.lastRun()?.successes, 1);
  } finally { await queue.stop(); store.close(); }
});
test('captcha moves the ASIN to the end once, then a later success keeps the first screenshot record', async () => {
  const store = new Store(':memory:'); const asins = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0DV53XDDJ']; store.addProducts(asins);
  const visits: string[] = []; let challenged = false;
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, s) {
    visits.push(asin);
    if (asin === asins[0] && !challenged) { challenged = true; return failedObservation(asin, s.zip, 'captcha', 'blocked'); }
    return { ...failedObservation(asin, s.zip, '', 'complete'), error: null, priceCents: 49999 };
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.deepEqual(visits, [asins[0], asins[1], asins[2], asins[0]]);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.deepEqual(store.lastRun()?.asins, [asins[1], asins[2], asins[0]]);
    assert.deepEqual(store.lastRun()?.deferredAsins, [asins[0]]);
    assert.deepEqual(store.observations(asins[0], run.day).map(o => o.status), ['complete', 'blocked']);
    assert.equal(store.lastRun()?.successes, 3);
    assert.equal(store.lastRun()?.failures, 0);
  } finally { await queue.stop(); store.close(); }
});
test('an interrupted current-day run continues from its saved position after restart', async () => {
  const store = new Store(':memory:'); store.addProducts(['B0GDXV2KJ4', 'B0GGRSMXKN']);
  const run = store.createRun('manual', ['B0GDXV2KJ4', 'B0GGRSMXKN']);
  store.updateRun({ ...run, nextIndex: 1, successes: 1, status: 'paused', pauseReason: 'interrupted' });
  const visited: string[] = [];
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, s) {
    visited.push(asin); return { ...failedObservation(asin, s.zip, '', 'complete'), error: null, priceCents: 49999 };
  } });
  try {
    assert.equal(store.recover(), true);
    queue.resume(); await queue.processing;
    assert.deepEqual(visited, ['B0GGRSMXKN']);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.successes, 2);
  } finally { await queue.stop(); store.close(); }
});
test('two persistent captcha items finish as failures without blocking the rest; failed retry includes them', async () => {
  // Japan: a site whose blocked pages fail without pausing for manual verification.
  const store = new Store(':memory:'); const asins = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0DV53XDDJ']; store.addProducts(asins, Object.fromEntries(asins.map(asin => [asin, 'JP' as const])));
  let closeCount = 0; const visits: string[] = [];
  const queue = new Queue(store, { async open() {}, async close() { closeCount++; }, async capture(asin, s) {
    visits.push(asin);
    return failedObservation(asin, s.zip, asin === asins[2] ? '' : 'captcha', asin === asins[2] ? 'complete' : 'blocked');
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.deepEqual(visits, [asins[0], asins[1], asins[2], asins[0], asins[1]]);
    assert.equal(closeCount, 1); assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.failures, 2);
    assert.equal(store.lastRun()?.successes, 1);
    assert.deepEqual(store.failedAsins(run.id), asins.slice(0, 2));
    assert.deepEqual(store.observations(asins[0], run.day).map(o => o.status), ['blocked', 'blocked']);
  } finally { await queue.stop(); store.close(); }
});
test('a German ASIN pauses for one manual verification after its deferred attempt', async () => {
  const store = new Store(':memory:'); const asin = 'B0F2TF7RJP'; store.seed([{ asin, market: 'DE' }]);
  let attempts = 0; let verified = false;
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(target, settings, market) {
    attempts++;
    return failedObservation(target, settings.deZip, verified ? '' : 'captcha', verified ? 'complete' : 'blocked', undefined, market);
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.equal(attempts, 2);
    assert.equal(store.activeRun()?.status, 'paused');
    assert.equal(store.activeRun()?.pauseReason, 'verification');
    assert.equal(store.activeRun()?.nextIndex, 0);
    assert.equal(store.activeRun()?.failures, 0);
    assert.deepEqual(store.activeRun()?.verificationMarkets, ['DE']);
    assert.equal(store.observations(asin, run.day).length, 2);
    verified = true;
    queue.resume(); await queue.processing;
    assert.equal(attempts, 3);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.successes, 1);
    assert.equal(store.lastRun()?.failures, 0);
  } finally { await queue.stop(); store.close(); }
});
test('unresolved German verification becomes a final failure after one pause', async () => {
  const store = new Store(':memory:'); const asin = 'B0F2TF7RJP'; store.seed([{ asin, market: 'DE' }]);
  let attempts = 0;
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(target, settings, market) {
    attempts++;
    return failedObservation(target, settings.deZip, 'captcha', 'blocked', undefined, market);
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.equal(store.activeRun()?.status, 'paused');
    queue.resume(); await queue.processing;
    assert.equal(attempts, 3);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.failures, 1);
    assert.deepEqual(store.failedAsins(run.id), [asin]);
  } finally { await queue.stop(); store.close(); }
});
test('a paused German verification survives restart without asking twice', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'de-verification-'));
  const filename = path.join(dir, 'monitor.sqlite');
  const asin = 'B0F2TF7RJP'; let store = new Store(filename); let queue: Queue | null = null;
  try {
    store.seed([{ asin, market: 'DE' }]);
    const run = store.createRun('manual', [asin]);
    store.saveObservation(failedObservation(asin, '10115', 'challenge', 'blocked', undefined, 'DE'), run.id);
    store.updateRun({ ...run, status: 'paused', pauseReason: 'verification', deferredAsins: [asin], verificationMarkets: ['DE'] });
    store.close(); store = new Store(filename);
    assert.equal(store.recover(), false);
    assert.deepEqual(store.activeRun()?.verificationMarkets, ['DE']);
    queue = new Queue(store, { async open() {}, async close() {}, async capture(target, settings, market) {
      return failedObservation(target, settings.deZip, 'challenge', 'blocked', undefined, market);
    } });
    queue.resume(); await queue.processing;
    assert.equal(store.activeRun(), null);
    assert.equal(store.lastRun()?.failures, 1);
  } finally { await queue?.stop(); store.close(); rmSync(dir, { recursive: true }); }
});
test('German access verification waits until other products have been processed', async () => {
  const store = new Store(':memory:');
  const [de, us, secondDe] = ['B0F2TF7RJP', 'B0GDXV2KJ4', 'B0H4PYWXWZ'];
  store.seed([{ asin: de, market: 'DE' }, { asin: us, market: 'US' }, { asin: secondDe, market: 'DE' }]);
  const visits: string[] = []; let verified = false;
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, settings, market) {
    visits.push(asin);
    const blocked = market === 'DE' && !verified;
    return failedObservation(asin, market === 'DE' ? settings.deZip : settings.zip, blocked ? 'challenge' : '', blocked ? 'blocked' : 'complete', undefined, market);
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.deepEqual(visits, [de, us, secondDe, de]);
    assert.equal(store.activeRun()?.status, 'paused');
    assert.equal(store.activeRun()?.successes, 1);
    assert.deepEqual(store.activeRun()?.asins, [us, de, secondDe]);
    verified = true;
    queue.resume(); await queue.processing;
    assert.deepEqual(visits, [de, us, secondDe, de, de, secondDe]);
    assert.equal(store.lastRun()?.successes, 3);
    assert.equal(store.lastRun()?.failures, 0);
    assert.equal(store.observations(de, run.day).length, 3);
  } finally { await queue.stop(); store.close(); }
});
test('a deferred ASIN stays at the end after a service restart', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-deferred-'));
  const filename = path.join(dir, 'test.sqlite');
  let store = new Store(filename);
  const [blocked, good] = ['B0F2TF7RJP', 'B0GDXV2KJ4'];
  const visits: string[] = [];
  let queue: Queue | null = null;
  try {
    store.addProducts([blocked, good], { [blocked]: 'JP', [good]: 'JP' });
    const run = store.createRun('manual', [blocked, good]);
    store.saveObservation(failedObservation(blocked, '10001', 'captcha', 'blocked'), run.id);
    store.updateRun({ ...run, asins: [good, blocked], deferredAsins: [blocked], status: 'paused', pauseReason: 'interrupted' });
    store.close(); store = new Store(filename);
    assert.equal(store.recover(), true);
    queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, settings) {
      visits.push(asin);
      return failedObservation(asin, settings.zip, asin === blocked ? 'captcha' : '', asin === blocked ? 'blocked' : 'complete');
    } });
    queue.resume(); await queue.processing;
    assert.deepEqual(visits, [good, blocked]);
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.failures, 1);
  } finally { await queue?.stop(); store.close(); rmSync(dir, { recursive: true }); }
});
test('a successful later capture fills a missing product image without changing the observation', async () => {
  const store = new Store(':memory:'); store.addProducts(['B0GDXV2KJ4']);
  const image = 'https://m.media-amazon.com/images/I/example.jpg';
  const screenshot = Buffer.from('image screenshot');
  const queue = new Queue(store, { async open() {}, async close() {}, async captureMainImage() { return screenshot; }, async capture(asin, settings) {
    return { ...failedObservation(asin, settings.zip, '', 'complete'), error: null, raw: {
      url: `https://www.amazon.com/dp/${asin}`, selectedAsin: asin, title: 'Robot vacuum', image,
      locationText: 'New York 10001', priceText: '$99.99', ratingText: '4.5', countText: '1,000 ratings', couponTexts: [], dealTexts: [], availabilityText: 'In Stock', productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false, bylineText: 'Visit the EASINE Store',
    } };
  } }, async (_asin, captured) => { assert.equal(captured, screenshot); return '/product-images/B0GDXV2KJ4.png?v=1'; });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.equal(store.products()[0].image, '/product-images/B0GDXV2KJ4.png?v=1');
    assert.equal(store.products()[0].title, 'Robot vacuum');
    assert.equal(store.products()[0].brand, 'EASINE');
    assert.equal(store.observations('B0GDXV2KJ4', run.day)[0].raw?.image, image);
  } finally { await queue.stop(); store.close(); }
});

test('retry selects only final failures, preserves history and keeps the correct market', async () => {
  const store = new Store(':memory:');
  const [good, transient, failed, mismatch, partial, paused, removed] = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0DV53XDDJ', 'B0H4PYWXWZ', 'B0DSJF7ZDJ', 'B0GHWNW6D1', 'B0F4DKGRDN'];
  store.seed([good, transient, failed, mismatch, partial, paused, removed].map(asin => ({ asin, ...(asin === mismatch ? { market: 'DE' } : {}) })));
  let retry = false; let transientAttempts = 0; const visits: { asin: string; market: string }[] = [];
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, settings, market) {
    visits.push({ asin, market });
    if (!retry && asin === transient && transientAttempts++ === 0) throw new Error('ERR_CONNECTION_RESET');
    const status = retry || [good, transient].includes(asin) ? 'complete' : asin === partial ? 'partial' : asin === mismatch ? 'mismatch' : 'failed';
    return { ...failedObservation(asin, market === 'DE' ? settings.deZip : settings.zip, status === 'failed' ? 'HTTP 404' : status === 'mismatch' ? '币种不符' : '', status, undefined, market), error: ['complete', 'partial'].includes(status) ? null : 'failed' };
  } });
  try {
    const first = queue.start('manual'); await queue.processing;
    assert.deepEqual(store.failedAsins(first.id), [failed, mismatch, paused, removed]);
    assert.equal(store.lastRun()?.failures, 4);
    store.updateProduct(paused, { active: false }); store.updateProduct(removed, { removed: true });
    assert.deepEqual(store.failedAsins(first.id), [failed, mismatch]);
    visits.length = 0; retry = true;
    const next = queue.retryFailed(first.id);
    assert.deepEqual(next.asins, [failed, mismatch]); assert.equal(next.kind, 'manual');
    assert.throws(() => queue.retryFailed(first.id), /当前采集/);
    await queue.processing;
    assert.deepEqual(visits, [{ asin: failed, market: 'US' }, { asin: mismatch, market: 'DE' }]);
    assert.equal(store.lastRun()?.successes, 2); assert.equal(store.lastRun()?.failures, 0);
    assert.deepEqual(store.failedAsins(next.id), []);
    assert.equal(store.run(first.id)?.failures, 4);
    assert.deepEqual(store.observations(failed, first.day).map(o => o.status), ['complete', 'failed', 'failed']);
    assert.throws(() => queue.retryFailed(first.id), /已更新/);
    assert.throws(() => queue.retryFailed(next.id), /没有可重采/);
    assert.throws(() => queue.retryFailed(1.5), /编号/);
    assert.throws(() => queue.retryFailed(999), /不存在/);
  } finally { await queue.stop(); store.close(); }
});

test('cancelled runs do not list deferred but unfinished or unvisited ASINs as final failures', async () => {
  const store = new Store(':memory:'); const asins = ['B0GDXV2KJ4', 'B0GGRSMXKN', 'B0DV53XDDJ']; store.addProducts(asins);
  let cancelAfterFirst = true;
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(asin, settings) {
    if (cancelAfterFirst && asin === asins[1]) await queue.cancel();
    return failedObservation(asin, settings.zip, 'failed', asin === asins[0] ? 'failed' : 'blocked');
  } });
  try {
    const first = queue.start('manual'); await queue.processing;
    assert.equal(store.lastRun()?.status, 'cancelled');
    assert.deepEqual(store.failedAsins(first.id), []);
    cancelAfterFirst = false;
    assert.throws(() => queue.retryFailed(first.id), /没有可重采/);
    assert.equal(store.observations(asins[2], first.day).length, 0);
  } finally { await queue.stop(); store.close(); }
});
test('a Japanese ASIN that stays blocked becomes a failure without pausing the run', async () => {
  const store = new Store(':memory:'); const asin = 'B0DZ2D6P65'; store.addProducts([asin], { [asin]: 'JP' });
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(target, _settings, market) {
    return failedObservation(target, '100-0001', 'captcha', 'blocked', undefined, market);
  } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.equal(store.lastRun()?.status, 'completed');
    assert.equal(store.lastRun()?.failures, 1);
    assert.deepEqual(store.lastRun()?.verificationMarkets, []);
    assert.equal(store.observations(asin, run.day).length, 2);
  } finally { await queue.stop(); store.close(); }
});
test('a Japanese capture that throws records its failure with the Japanese postal code', async () => {
  const store = new Store(':memory:'); const asin = 'B0DZ2D6P65'; store.addProducts([asin], { [asin]: 'JP' });
  const queue = new Queue(store, { async open() {}, async close() {}, async capture() { throw new Error('page crashed'); } });
  try {
    const run = queue.start('manual'); await queue.processing;
    assert.ok(store.observations(asin, run.day).every(o => o.zip === '100-0001' && o.market === 'JP'));
  } finally { await queue.stop(); store.close(); }
});

test('newly added ASINs are collected right away, or right after the run in progress', async () => {
  const store = new Store(':memory:'); store.addProducts(['B0GDXV2KJ4']);
  let release: () => void = () => {}; const gate = new Promise<void>(resolve => { release = resolve; });
  const visited: string[] = [];
  const queue = new Queue(store, { async open() {}, async close() {}, async capture(target, settings) {
    visited.push(target); if (target === 'B0GDXV2KJ4') await gate;
    return { ...failedObservation(target, settings.zip, '', 'complete'), error: null, priceCents: 12999 };
  } });
  try {
    // nothing running: the new product starts its own run at once
    assert.deepEqual(queue.collectNew(['B0GDXV2KJ4']), { started: true });
    // another product added while that run is still going waits for it
    store.addProducts(['B0HB8ZSCD2']);
    assert.deepEqual(queue.collectNew(['B0HB8ZSCD2']), { started: false });
    release();
    while (queue.processing) await queue.processing;
    assert.deepEqual(visited, ['B0GDXV2KJ4', 'B0HB8ZSCD2']);
    assert.deepEqual(store.lastRun()?.asins, ['B0HB8ZSCD2']);
    assert.equal(queue.waiting.size, 0);
  } finally { await queue.stop(); store.close(); }
});
