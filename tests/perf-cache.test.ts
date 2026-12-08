import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ResponseCache, etagMatches, sendCachedJson } from '../server/response-cache.ts';
import { compactDashboardCell } from '../server/dashboard-compact.ts';
import { Store } from '../server/store.ts';
import { failedObservation } from '../server/domain.ts';
import { displayPrice, promotionColorType } from '../shared/pricing.ts';
import { observedPromotionTypes } from '../shared/promotions.ts';
import { indexDailyCells } from '../shared/dashboard-refresh.ts';
import type { DailyCell, Observation } from '../shared/types.ts';

test('ResponseCache serves pre-gzipped payloads, honors If-None-Match 304, and enforces LRU cap', async () => {
  const cache = new ResponseCache(2, 1024 * 1024);
  let calls = 0;
  const app = express();
  app.get('/data', (req, res) => {
    const ver = String(req.query.v || '1');
    sendCachedJson(req, res, cache, `data:${ver}`, () => {
      calls++;
      return { ver, payload: 'x'.repeat(4000) };
    });
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const first = await fetch(`${base}/data?v=1`, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('vary'), 'Accept-Encoding');
    const etag = first.headers.get('etag');
    assert.ok(etag);
    const body1 = await first.json() as { ver: string; payload: string };
    assert.equal(body1.ver, '1');
    assert.equal(body1.payload.length, 4000);
    assert.equal(calls, 1);

    // Second hit with same key skips compute().
    const second = await fetch(`${base}/data?v=1`, { headers: { 'Accept-Encoding': 'identity' } });
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('etag'), etag);
    assert.equal(calls, 1);

    // Matching If-None-Match returns 304 without body.
    const notMod = await fetch(`${base}/data?v=1`, { headers: { 'If-None-Match': etag! } });
    assert.equal(notMod.status, 304);
    assert.equal(await notMod.text(), '');
    assert.equal(calls, 1);

    // Verify cached gzip buffer decompresses to identical JSON.
    const entry = cache.get('data:1')!;
    assert.ok(entry.gzip && entry.gzip.length < entry.raw.length);
    assert.deepEqual(JSON.parse(gunzipSync(entry.gzip).toString('utf8')), body1);

    // LRU cap of 2 evicts oldest key when a third distinct key is added.
    await fetch(`${base}/data?v=2`);
    await fetch(`${base}/data?v=3`);
    assert.equal(cache.size, 2);
    assert.equal(etagMatches(`W/${etag}`, etag!), true);
    assert.equal(etagMatches('*', etag!), true);
    assert.equal(etagMatches('"other"', etag!), false);
  } finally {
    server.close();
  }
});

test('compactDashboardCell deduplicates lowestPrice, slims latest, and preserves legacy coupon estimates and out-of-stock state', () => {
  const obs: Observation = {
    ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', '2026-10-01T01:00:00Z'),
    id: 101,
    runId: 9,
    error: null,
    activity: 'active',
    priceCents: 10000,
    couponText: '10% Coupon · 35% Coupon',
    promotionTypes: ['COUPON'],
    rating: 4.6,
    ratingsCount: 120,
    bsrText: 'Best Sellers Rank #50 in Robotic Vacuums',
    bsrRanks: [{ rank: 50, category: 'Robotic Vacuums' }],
    availability: 'In Stock',
    raw: {
      url: 'https://www.amazon.com/dp/B0GDXV2KJ4', selectedAsin: 'B0GDXV2KJ4', title: 'Test', image: null,
      locationText: '10001', priceText: '$100.00', ratingText: '4.6', countText: '120',
      couponTexts: ['10% Coupon', '35% Coupon'], dealTexts: [], availabilityText: 'In Stock',
      productLoaded: true, promotionRegionLoaded: true, blocked: false, signedIn: false,
    },
    evidence: { image: '2026-10-01/x.jpg', ocr: [{ text: 'OCR', confidence: 0.9, x: 0, y: 0, width: 10, height: 10 }], warning: null, sources: {} },
  };
  const cell: DailyCell = {
    asin: 'B0GDXV2KJ4',
    day: '2026-10-01',
    selected: obs,
    lowestPrice: obs,
    latest: obs,
    attempts: 2,
    observedPromotions: [{ type: 'COUPON', observedAt: obs.capturedAt, priceCents: 10000, currency: 'USD' }],
    availability: { outOfStock: false, capturedAt: obs.capturedAt, rawText: 'In Stock' },
  };
  const compact = compactDashboardCell(cell);
  assert.equal(compact.lowestPrice, undefined);
  assert.equal(compact.selected?.raw, null);
  assert.equal(compact.selected?.evidence, undefined);
  assert.equal(compact.availability, null);
  assert.equal(compact.latest.status, 'complete');
  assert.equal((compact.latest as unknown as Record<string, unknown>).bsrText, undefined);
  // Display price, promotion color, and types remain identical after stripping raw.
  assert.deepEqual(displayPrice(compact.selected!), displayPrice(obs));
  assert.equal(displayPrice(compact.selected!).cents, 6500);
  assert.equal(promotionColorType(compact.selected!), promotionColorType(obs));
  assert.deepEqual(observedPromotionTypes(compact.selected!), observedPromotionTypes(obs));

  // Out-of-stock cells preserve availability metadata and distinct lowestPrice.
  const earlierLowest: Observation = { ...obs, id: 100, priceCents: 8900, couponText: '', activity: 'none', promotionTypes: [], raw: null };
  const oosCell: DailyCell = {
    ...cell,
    lowestPrice: earlierLowest,
    availability: { outOfStock: true, capturedAt: '2026-10-01T05:00:00Z', rawText: 'Currently unavailable.' },
  };
  const compactOos = compactDashboardCell(oosCell);
  assert.equal(compactOos.lowestPrice?.id, 100);
  assert.equal(compactOos.lowestPrice?.priceCents, 8900);
  assert.equal(compactOos.availability?.outOfStock, true);
  assert.equal(compactOos.availability?.rawText, 'Currently unavailable.');
});

test('indexDailyCells matches O(N^2) previous-day scan across gaps and failed captures', () => {
  const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05'];
  const mk = (asin: string, day: string, priceCents: number | null): DailyCell => ({
    asin,
    day,
    selected: priceCents == null ? null : ({ ...failedObservation(asin, '10001', '', 'complete', `${day}T01:00:00Z`), priceCents, error: null }),
    latest: failedObservation(asin, '10001', '', priceCents == null ? 'failed' : 'complete', `${day}T01:00:00Z`),
    attempts: 1,
  });
  const cells: DailyCell[] = [
    mk('A', '2026-10-01', 10000),
    mk('A', '2026-10-02', null), // failed day (no selected)
    // gap on 2026-10-03
    mk('A', '2026-10-04', 9500),
    mk('A', '2026-10-05', 9000),
    mk('B', '2026-10-02', 5000),
    mk('B', '2026-10-05', 5500),
  ];
  const naivePrevious = (asin: string, day: string) =>
    cells.filter(c => c.asin === asin && c.day < day && c.selected).sort((a, b) => b.day.localeCompare(a.day))[0] || null;
  const { cellMap, prevCellMap, latestReadingMap } = indexDailyCells(cells, days, '2026-10-04');
  for (const asin of ['A', 'B']) {
    for (const day of days) {
      assert.equal(prevCellMap.get(`${asin}:${day}`) ?? null, naivePrevious(asin, day), `${asin}:${day}`);
    }
  }
  assert.equal(cellMap.get('A:2026-10-04')?.selected?.priceCents, 9500);
  assert.equal(latestReadingMap.get('A')?.priceCents, 9500); // respects `to = 2026-10-04`
  assert.equal(latestReadingMap.get('B')?.priceCents, 5000);
});

test('Store per-day summary cache invalidates on same-connection and cross-connection writes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'asin-daycache-'));
  const file = path.join(dir, 'test.sqlite');
  const store = new Store(file);
  try {
    store.addProducts(['B0GDXV2KJ4']);
    const d1 = '2026-10-01', d2 = '2026-10-02';
    store.saveObservation({ ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', `${d1}T01:00:00Z`), priceCents: 10000, error: null });
    store.saveObservation({ ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', `${d2}T01:00:00Z`), priceCents: 12000, error: null });

    const first = store.daily(d1, d2, undefined, 'summary');
    assert.equal(first.length, 2);
    // Warm read returns identical values.
    const second = store.daily(d1, d2, undefined, 'summary');
    assert.equal(second.find(c => c.day === d1)?.lowestPrice?.priceCents, 10000);
    assert.equal(second.find(c => c.day === d2)?.lowestPrice?.priceCents, 12000);

    // Same-connection write on d2 invalidates d2 immediately.
    store.saveObservation({ ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', `${d2}T05:00:00Z`), priceCents: 8800, error: null });
    assert.equal(store.daily(d1, d2, undefined, 'summary').find(c => c.day === d2)?.lowestPrice?.priceCents, 8800);

    // Cross-connection write detected via PRAGMA data_version invalidates cache immediately.
    const other = new DatabaseSync(file);
    try {
      const obs = { ...failedObservation('B0GDXV2KJ4', '10001', '', 'complete', `${d1}T06:00:00Z`), priceCents: 7700, error: null };
      other.prepare("INSERT INTO observations(asin,day,capturedAt,status,runId,payload) VALUES(?,?,?,'complete',NULL,?)")
        .run(obs.asin, obs.day, obs.capturedAt, JSON.stringify(obs));
    } finally {
      other.close();
    }
    assert.equal(store.daily(d1, d2, undefined, 'summary').find(c => c.day === d1)?.lowestPrice?.priceCents, 7700);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
