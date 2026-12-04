import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../server/store.ts';
import { failedObservation } from '../server/domain.ts';
import { displayPrice } from '../shared/pricing.ts';

test('daily history prefers a complete capture and retains later failures across restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-store-'));
  let store = new Store(path.join(dir, 'test.sqlite'));
  try {
    store.addProducts(['B0GDXV2KJ4']);
    const first = { ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', '2026-09-18T01:00:00Z'), priceCents: 9900, error: null };
    store.saveObservation(first);
    store.saveObservation({ ...first, status: 'partial', capturedAt: '2026-09-18T02:00:00Z', priceCents: 10000 });
    store.saveObservation(failedObservation('B0GDXV2KJ4', '10001', 'timeout', 'failed', '2026-09-18T03:00:00Z'));
    store.close();
    store = new Store(path.join(dir, 'test.sqlite'));
    const [cell] = store.daily('2026-09-18', '2026-09-18');
    assert.equal(cell.selected?.priceCents, 9900);
    assert.equal(cell.latest.status, 'failed');
    assert.equal(cell.attempts, 3);
    store.updateProduct('B0GDXV2KJ4', { removed: true });
    assert.equal(store.products().length, 0);
    assert.equal(store.observations('B0GDXV2KJ4', '2026-09-18').length, 3);
    store.addProducts(['B0GDXV2KJ4']);
    assert.equal(store.products().length, 1);
    assert.equal(store.observations('B0GDXV2KJ4', '2026-09-18').length, 3);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('each daily cell follows its latest clear stock signal, including a later partial capture', () => {
  const store = new Store(':memory:'); const asin = 'B0G5YDVR99';
  try {
    store.addProducts([asin]);
    const priced = { ...failedObservation(asin, '10001', '', 'complete', '2026-10-01T01:00:00Z'), priceCents: 17999, activity: 'none' as const, error: null };
    store.saveObservation(priced);
    store.saveObservation({ ...failedObservation(asin, '10001', '', 'partial', '2026-10-01T02:00:00Z'), availability: "Currently unavailable. We don't know when or if this item will be back in stock.", error: null });
    store.saveObservation(failedObservation(asin, '10001', 'network error', 'failed', '2026-10-01T03:00:00Z'));
    assert.equal(store.daily('2026-10-01', '2026-10-01')[0].selected?.status, 'complete');
    assert.equal(store.daily('2026-10-01', '2026-10-01')[0].availability?.outOfStock, true);
    assert.equal(store.daily('2026-10-01', '2026-10-01')[0].availability?.capturedAt, '2026-10-01T02:00:00Z');
    store.saveObservation({ ...priced, capturedAt: '2026-10-01T04:00:00Z', availability: '' });
    assert.equal(store.daily('2026-10-01', '2026-10-01')[0].availability?.outOfStock, false);
    store.saveObservation({ ...failedObservation(asin, '10001', '', 'partial', '2026-10-02T01:00:00Z'), availability: 'Currently unavailable.', error: null });
    assert.equal(store.daily('2026-10-01', '2026-10-01')[0].availability?.outOfStock, false);
    assert.equal(store.daily('2026-10-02', '2026-10-02')[0].availability?.outOfStock, true);
  } finally { store.close(); }
});
test('daily activity retains an earlier LD after a later ordinary price, but excludes corrected evidence', () => {
  const store = new Store(':memory:'); const asin = 'B0GDXV2KJ4';
  try {
    store.addProducts([asin]);
    const lightning = store.saveObservation({ ...failedObservation(asin, '10001', '', 'complete', '2026-09-18T01:00:00Z'), priceCents: 10821, currency: 'USD', activity: 'active', promotionTypes: ['LD'], dealText: 'Lightning Deal', error: null });
    const ordinary = store.saveObservation({ ...failedObservation(asin, '10001', '', 'complete', '2026-09-18T03:00:00Z'), priceCents: 12999, currency: 'USD', activity: 'none', error: null });
    store.saveObservation(failedObservation(asin, '10001', 'timeout', 'failed', '2026-09-18T04:00:00Z'));
    store.saveObservation({ ...failedObservation(asin, '10001', 'variant mismatch', 'mismatch', '2026-09-18T04:01:00Z'), activity: 'active', promotionTypes: ['BD'] });
    const [cell] = store.daily('2026-09-18', '2026-09-18');
    assert.equal(cell.selected?.id, ordinary.id);
    assert.equal(cell.lowestPrice?.id, lightning.id);
    assert.equal(cell.latest.status, 'mismatch');
    assert.deepEqual(cell.observedPromotions, [{ type: 'LD', observedAt: lightning.capturedAt, priceCents: 10821, currency: 'USD' }]);
    store.saveObservation({ ...lightning, correctionOf: lightning.id, capturedAt: '2026-09-18T05:00:00Z', activity: 'none', promotionTypes: [], dealText: '', priceCents: 12999 });
    assert.deepEqual(store.daily('2026-09-18', '2026-09-18')[0].observedPromotions, []);
    assert.equal(store.daily('2026-09-18', '2026-09-18')[0].lowestPrice?.priceCents, 12999);
  } finally { store.close(); }
});
test('daily cells reclassify an old Mexican pending badge without changing its saved payload', () => {
  const store = new Store(':memory:'); const asin = 'B0DXPXTD87';
  try {
    store.addProducts([asin], { [asin]: 'MX' });
    const old = store.saveObservation({ ...failedObservation(asin, '06600', '', 'complete', '2026-10-30T01:00:00Z', 'MX'),
      priceCents: 419900, currency: 'MXN', activity: 'active', promotionTypes: ['UNCLASSIFIED'], dealText: 'Promoción', error: null });
    const [cell] = store.daily('2026-10-30', '2026-10-30');
    assert.deepEqual(cell.observedPromotions, [{ type: 'PROMOTION', observedAt: old.capturedAt, priceCents: 419900, currency: 'MXN' }]);
    assert.deepEqual(store.observations(asin, '2026-10-30')[0].promotionTypes, ['UNCLASSIFIED']);
  } finally { store.close(); }
});
test('daily minimum uses valid coupon and checkout evidence across captures, while ratings stay recent', () => {
  const store = new Store(':memory:'); const asin = 'B0HB8ZSCD2';
  try {
    store.addProducts([asin]);
    const base = { ...failedObservation(asin, '90003', '', 'complete', '2026-10-05T01:00:00Z'), priceCents: 14999, currency: 'USD' as const, rating: 4.0, activity: 'active' as const, error: null };
    const oldOffer = store.saveObservation({ ...base, couponText: 'Coupon: Apply $60 coupon Terms Save 41% at checkout Terms', checkoutText: 'Save 41% at checkout Terms' });
    const latest = store.saveObservation({ ...base, capturedAt: '2026-10-05T03:00:00Z', rating: 4.1, couponText: '', checkoutText: '', activity: 'none' });
    store.saveObservation({ ...failedObservation(asin, '90003', 'variant mismatch', 'mismatch', '2026-10-05T04:00:00Z'), priceCents: 100 });
    const [cell] = store.daily('2026-10-05', '2026-10-05');
    assert.equal(cell.selected?.id, latest.id);
    assert.equal(cell.selected?.rating, 4.1);
    assert.equal(cell.lowestPrice?.id, oldOffer.id);
    assert.equal(displayPrice(cell.lowestPrice!).cents, 8849);
  } finally { store.close(); }
});
test('product capacity is checked atomically and duplicates do not consume slots', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(Array.from({ length: 50 }, (_, i) => `B${String(i).padStart(9, '0')}`));
    store.addProducts(['B000000000']);
    assert.equal(store.products().length, 50);
    assert.throws(() => store.addProducts(['B999999998', 'B999999999']));
    assert.equal(store.products().length, 50);
  } finally { store.close(); }
});
test('only one active run is allowed and a scheduled slot is claimed once', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0GDXV2KJ4']);
    const run = store.createRun('scheduled', ['B0GDXV2KJ4'], '2026-09-18');
    assert.throws(() => store.createRun('manual', ['B0GDXV2KJ4'], '2026-09-18'));
    store.updateRun({ ...run, status: 'completed', finishedAt: new Date().toISOString() });
    assert.throws(() => store.createRun('scheduled', ['B0GDXV2KJ4'], '2026-09-18'));
    const next = store.createRun('scheduled', ['B0GDXV2KJ4'], '2026-09-18', '2026-09-18T11:00');
    assert.equal(next.status, 'running');
    assert.equal(store.hasScheduledSlot('2026-09-18T11:00'), true);
    assert.equal(store.lastScheduledDay(), '2026-09-18');
  } finally { store.close(); }
});
test('restart resumes an interrupted current-day run but leaves verification pauses for the user', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0GDXV2KJ4']);
    const run = store.createRun('manual', ['B0GDXV2KJ4']);
    assert.equal(store.recover(), true);
    assert.equal(store.activeRun()?.status, 'paused');
    assert.equal(store.recover(), true);
    store.updateRun({ ...run, status: 'paused', pauseReason: 'verification' });
    assert.equal(store.recover(), false);
    store.updateRun({ ...run, status: 'running', day: '2026-09-18' });
    assert.equal(store.recover(), false);
    assert.equal(store.lastRun()?.status, 'cancelled');
  } finally { store.close(); }
});
test('legacy German seed migration enables four products once and preserves later pause', () => {
  const store = new Store(':memory:');
  try {
    const asins = ['B0H4PYWXWZ', 'B0F2TF7RJP', 'B0GTP9GG42', 'B0H3Z1CSKH'];
    store.seed(asins.map(asin => ({ asin, active: false, note: '德国站，暂不采集' })));
    assert.ok(store.products().every(p => p.market === 'DE' && p.active));
    assert.equal(store.settings().deZip, '10115');
    store.updateProduct(asins[0], { active: false });
    store.seed([]);
    assert.equal(store.products().find(p => p.asin === asins[0])?.active, false);
  } finally { store.close(); }
});
test('existing SQLite database gains market without losing added products or history', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-legacy-')); const file = path.join(dir, 'old.sqlite');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE products (asin TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', image TEXT, active INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''); INSERT INTO meta VALUES ('seeded','true'); INSERT INTO products VALUES ('B0H4PYWXWZ','',NULL,0,0,'2026-09-18','德国站，暂不采集'); INSERT INTO products VALUES ('B0GDXV2KJ4','User product',NULL,1,0,'2026-09-18','');");
  old.close();
  const store = new Store(file);
  try {
    store.seed([]);
    assert.equal(store.products().find(p => p.asin === 'B0H4PYWXWZ')?.market, 'DE');
    assert.equal(store.products().find(p => p.asin === 'B0H4PYWXWZ')?.active, true);
    assert.equal(store.products().find(p => p.asin === 'B0GDXV2KJ4')?.title, 'User product');
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('price summaries backfill legacy offer lines and track edits without changing the evidence', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-price-summaries-'));
  const file = path.join(dir, 'old.sqlite');
  const asin = 'B0GDXV2KJ4';
  const yesterday = '2026-10-01', today = '2026-10-02';
  const coupon = {
    ...failedObservation(asin, '10001', '', 'complete', `${yesterday}T01:00:00Z`),
    activity: 'active', priceCents: 10000, couponText: '10% Coupon · 35% Coupon', error: null,
    raw: { title: 'Full original product page', couponTexts: ['10% Coupon', '35% Coupon'] },
    evidence: { image: 'evidence.jpg', warning: null, sources: {}, ocr: [{ text: 'Original OCR' }] },
  };
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE products (asin TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', image TEXT,
      active INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE observations (id INTEGER PRIMARY KEY, asin TEXT NOT NULL, day TEXT NOT NULL, capturedAt TEXT NOT NULL,
      status TEXT NOT NULL, runId INTEGER, payload TEXT NOT NULL);
  `);
  old.prepare('INSERT INTO products(asin,createdAt) VALUES (?,?)').run(asin, yesterday);
  old.prepare("INSERT INTO observations VALUES (1,?,?,?,'complete',NULL,?)").run(asin, yesterday, coupon.capturedAt, JSON.stringify(coupon));
  old.close();
  const store = new Store(file);
  try {
    const full = store.daily(yesterday, today)[0];
    const summary = store.daily(yesterday, today, [asin], 'summary')[0];
    assert.equal(displayPrice(full.lowestPrice!).cents, 6500);
    assert.deepEqual(displayPrice(summary.lowestPrice!), displayPrice(full.lowestPrice!));
    assert.equal(summary.lowestPrice?.raw?.title, undefined);
    assert.equal(summary.lowestPrice?.evidence?.ocr, undefined);
    assert.deepEqual(store.observations(asin, yesterday)[0].raw, coupon.raw);
    assert.deepEqual(store.observations(asin, yesterday)[0].evidence, coupon.evidence);
    assert.deepEqual(store.dashboardRevisions(yesterday, today, today), { catalog: 0, today: 0, history: 0 });

    const corrected = { ...coupon, activity: 'none', raw: null, priceCents: 7500 };
    store.db.prepare('UPDATE observations SET payload=? WHERE id=1').run(JSON.stringify(corrected));
    assert.equal(store.daily(yesterday, today, undefined, 'summary')[0].lowestPrice?.priceCents, 7500);
    const fresh = store.saveObservation({ ...failedObservation(asin, '10001', '', 'complete', `${today}T01:00:00Z`), error: null, priceCents: 8000, activity: 'none' });
    assert.equal(store.daily(today, today, undefined, 'summary')[0].latest.id, fresh.id);
    store.updateProduct(asin, { title: 'Updated title' });
    assert.deepEqual(store.dashboardRevisions(yesterday, today, today), { catalog: 1, today: 1, history: 1 });
    store.db.prepare('DELETE FROM observations WHERE id=1').run();
    assert.deepEqual(store.daily(yesterday, yesterday, undefined, 'summary'), []);
    assert.equal(store.dashboardRevisions(yesterday, today, today).history, 2);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('legacy daily scheduled runs migrate to distinct slots without losing the old claim', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-schedule-')); const file = path.join(dir, 'old.sqlite');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE runs (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL); CREATE UNIQUE INDEX one_scheduled_day ON runs(day) WHERE kind='scheduled';");
  old.prepare("INSERT INTO runs(kind,day,status,payload) VALUES('scheduled','2026-09-18','completed',?)").run(JSON.stringify({ startedAt: '2026-09-18T01:02:00Z', settings: { time: '09:00' } }));
  old.close();
  const store = new Store(file);
  try {
    store.addProducts(['B0GDXV2KJ4']);
    assert.equal(store.hasScheduledSlot('2026-09-18T09:00'), true);
    assert.throws(() => store.createRun('scheduled', ['B0GDXV2KJ4'], '2026-09-18', '2026-09-18T09:00'));
    assert.equal(store.createRun('scheduled', ['B0GDXV2KJ4'], '2026-09-18', '2026-09-18T11:00').status, 'running');
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('older saved settings default to silent capture and the user can turn it off', () => {
  const store = new Store(':memory:');
  try {
    store.db.prepare("INSERT INTO meta(key,value) VALUES('settings',?)").run(JSON.stringify({ zip: '90003', deZip: '10115', time: '07:00', enabled: true, timezone: 'Asia/Shanghai' }));
    assert.equal(store.settings().silent, true);
    assert.equal(store.settings().priceIntervalHours, 2);
    assert.equal(store.settings().zip, '90003');
    store.setSettings({ ...store.settings(), silent: false });
    assert.equal(store.settings().silent, false);
    assert.throws(() => store.setSettings({ ...store.settings(), silent: 'no' }));
    assert.throws(() => store.setSettings({ ...store.settings(), priceIntervalHours: 3 }));
  } finally { store.close(); }
});

test('failed ASIN selection survives restart and uses the last attempt within its run', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-retry-')); let store = new Store(path.join(dir, 'test.sqlite'));
  try {
    const [recovered, failed] = ['B0GDXV2KJ4', 'B0GGRSMXKN']; store.addProducts([recovered, failed]);
    const run = store.createRun('manual', [recovered, failed]);
    store.saveObservation(failedObservation(recovered, '10001', 'timeout'), run.id);
    store.saveObservation({ ...failedObservation(recovered, '10001', '', 'complete'), error: null }, run.id);
    store.saveObservation(failedObservation(failed, '10001', 'timeout'), run.id);
    store.updateRun({ ...run, status: 'completed', nextIndex: 2, successes: 1, failures: 1 });
    store.close(); store = new Store(path.join(dir, 'test.sqlite'));
    assert.deepEqual(store.failedAsins(run.id), [failed]); assert.equal(store.run(run.id)?.status, 'completed');
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('existing products gain a brand from US titles once, while German titles wait for the store byline', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-brand-')); const file = path.join(dir, 'old.sqlite');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE products (asin TEXT PRIMARY KEY, market TEXT NOT NULL DEFAULT 'US', title TEXT NOT NULL DEFAULT '', image TEXT, active INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''); INSERT INTO meta VALUES ('seeded','true'); INSERT INTO meta VALUES ('german-market-v1','true'); INSERT INTO products VALUES ('B0GGRSMXKN','US','roborock 2026 New Qrevo S Pro',NULL,1,0,'2026-09-18',''); INSERT INTO products VALUES ('B0F2TF7RJP','DE','E3 Saugroboter ohne Wischfunktion',NULL,1,0,'2026-09-18','');");
  old.close();
  let store = new Store(file);
  try {
    store.seed([]);
    assert.deepEqual(store.products().map(p => [p.asin, p.brand, p.brandSource]), [['B0GGRSMXKN', 'roborock', 'auto'], ['B0F2TF7RJP', '', '']]);
    store.updateAutoBrand('B0F2TF7RJP', 'EASINE');
    store.updateProduct('B0GGRSMXKN', { brand: 'Roborock' });
    store.updateAutoBrand('B0GGRSMXKN', 'roborock');
    store.close(); store = new Store(file); store.seed([]);
    assert.deepEqual(store.products().map(p => [p.asin, p.brand, p.brandSource]), [['B0GGRSMXKN', 'Roborock', 'manual'], ['B0F2TF7RJP', 'EASINE', 'auto']]);
    store.updateProduct('B0GGRSMXKN', { brand: '' });
    assert.deepEqual(store.products().find(p => p.asin === 'B0GGRSMXKN')?.brandSource, '');
    store.updateAutoBrand('B0GGRSMXKN', 'roborock');
    assert.equal(store.products().find(p => p.asin === 'B0GGRSMXKN')?.brand, 'roborock');
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});
test('adding products records their marketplace and refuses to move one with history', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0HGG56797', 'B0GDXV2KJ4'], { B0HGG56797: 'DE' });
    assert.deepEqual(store.products().map(p => [p.asin, p.market]), [['B0HGG56797', 'DE'], ['B0GDXV2KJ4', 'US']]);
    store.addProducts(['B0GDXV2KJ4'], { B0GDXV2KJ4: 'DE' });
    assert.equal(store.products().find(p => p.asin === 'B0GDXV2KJ4')?.market, 'DE');
    store.saveObservation(failedObservation('B0HGG56797', '10115', 'timeout', 'failed', '2026-10-13T01:00:00Z', 'DE'));
    assert.throws(() => store.addProducts(['B0HGG56797'], { B0HGG56797: 'US' }), /历史/);
    store.addProducts(['B0HGG56797']);
    assert.equal(store.products().find(p => p.asin === 'B0HGG56797')?.market, 'DE');
  } finally { store.close(); }
});
test('the 50-product limit applies to each marketplace separately and a brand can be set on add', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(Array.from({ length: 50 }, (_, i) => `B${String(i).padStart(9, '0')}`));
    assert.throws(() => store.addProducts(['B999999999']), /美国站最多关注 50 个/);
    store.addProducts(['B0DZ2D6P65'], { B0DZ2D6P65: 'JP' }, 'ILIFE');
    const jp = store.products().find(p => p.asin === 'B0DZ2D6P65')!;
    assert.equal(jp.market, 'JP'); assert.equal(jp.brand, 'ILIFE'); assert.equal(jp.brandSource, 'manual');
    store.updateProduct('B000000001', { removed: true });
    store.addProducts(['B999999999']);
    assert.throws(() => store.addProducts(['B000000001']), /美国站最多关注 50 个/);
  } finally { store.close(); }
});
test('an invalid brand on add is rejected before any product is saved', () => {
  const store = new Store(':memory:');
  try {
    assert.throws(() => store.addProducts(['B0DZ2D6P65'], { B0DZ2D6P65: 'JP' }, 'x'.repeat(41)), /40/);
    assert.equal(store.products().length, 0);
  } finally { store.close(); }
});
test('a product gets its brand from the byline, or from an own-brand title when no byline is known', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0HCY92VP5', 'B0DZ2D6P65', 'B0GWDG6XPC'], { B0HCY92VP5: 'JP', B0DZ2D6P65: 'JP', B0GWDG6XPC: 'JP' });
    store.fillBrand('B0HCY92VP5', '', 'ILIFE アイライフ V2 Pro ロボット掃除機');
    store.fillBrand('B0DZ2D6P65', 'アイライフ(Ilife)のストアを表示', 'アイライフ(ILIFE) ロボット掃除機');
    store.fillBrand('B0GWDG6XPC', '', 'ルンバ(Roomba)205 DustCompactor');
    assert.deepEqual(store.products().map(p => [p.asin, p.brand, p.brandSource]), [['B0HCY92VP5', 'ILIFE', 'auto'], ['B0DZ2D6P65', 'Ilife', 'auto'], ['B0GWDG6XPC', '', '']]);
    store.updateProduct('B0GWDG6XPC', { brand: 'iRobot' });
    store.fillBrand('B0GWDG6XPC', 'アイライフのストアを表示', '');
    assert.equal(store.products().find(p => p.asin === 'B0GWDG6XPC')?.brand, 'iRobot');
  } finally { store.close(); }
});
test('products already added with an own-brand title get their brand once on upgrade', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-brand2-')); const file = path.join(dir, 'old.sqlite');
  let store = new Store(file);
  try {
    store.seed([]);
    store.addProducts(['B0HCY92VP5', 'B0GWDG6XPC'], { B0HCY92VP5: 'JP', B0GWDG6XPC: 'JP' });
    store.updateProduct('B0HCY92VP5', { title: 'ILIFE アイライフ V2 Pro ロボット掃除機' });
    store.updateProduct('B0GWDG6XPC', { title: 'ルンバ(Roomba)205' });
    store.db.prepare("DELETE FROM meta WHERE key='brand-v2'").run();
    store.close(); store = new Store(file); store.seed([]);
    assert.deepEqual(store.products().map(p => [p.asin, p.brand]), [['B0HCY92VP5', 'ILIFE'], ['B0GWDG6XPC', '']]);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});

test('products can be added to a named group and moved between groups', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0B5STCX1L', 'B08Z7Q5LCP'], {}, '', '  Music Stand Lights ');
    store.addProducts(['B0F4DKGRDN']);
    const group = (asin: string) => store.products().find(p => p.asin === asin)?.productGroup;
    assert.deepEqual(['B0B5STCX1L', 'B08Z7Q5LCP', 'B0F4DKGRDN'].map(group), ['Music Stand Lights', 'Music Stand Lights', '']);
    // re-adding without a group keeps the group it has
    store.addProducts(['B0B5STCX1L']); assert.equal(group('B0B5STCX1L'), 'Music Stand Lights');
    store.updateProduct('B08Z7Q5LCP', { productGroup: '' }); assert.equal(group('B08Z7Q5LCP'), '');
    assert.throws(() => store.addProducts(['B09NPJZ7F6'], {}, '', 'x'.repeat(41)));
  } finally { store.close(); }
});

test('products never captured are listed so they can be collected once', () => {
  const store = new Store(':memory:');
  try {
    store.addProducts(['B0B5STCX1L', 'B08Z7Q5LCP', 'B09NPJZ7F6']);
    store.updateProduct('B09NPJZ7F6', { active: false });
    store.saveObservation({ ...failedObservation('B08Z7Q5LCP', '10001', 'x'), status: 'complete', error: null });
    assert.deepEqual(store.neverCaptured(), ['B0B5STCX1L']);
  } finally { store.close(); }
});
