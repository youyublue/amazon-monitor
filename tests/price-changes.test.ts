import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestPriceChange, priceChangesOn } from '../shared/price-changes.ts';
import type { DailyCell, Observation } from '../shared/types.ts';

const seen = (asin: string, day: string, priceCents: number | null, extra: Partial<Observation> = {}): DailyCell => {
  const o = { id: Math.random(), asin, market: 'US', zip: '10001', currency: 'USD', capturedAt: `${day}T02:00:00.000Z`, status: 'complete', activity: 'none', priceCents, memberPriceCents: null, missing: [], ...extra } as unknown as Observation;
  return { asin, day, selected: o, latest: o, attempts: 1 };
};

test('a price change is measured against the previous recorded day of the same product', () => {
  const cells = [seen('A', '2026-10-19', 17999), seen('A', '2026-10-21', 13899), seen('B', '2026-10-20', 8499), seen('B', '2026-10-21', 8499)];
  assert.deepEqual(priceChangesOn(cells, ['A', 'B'], '2026-10-21'), [{ asin: 'A', day: '2026-10-21', from: 17999, to: 13899, currency: 'USD' }]);
});

test('a different delivery zip or a failed day does not count as a price change', () => {
  const failed = { ...seen('A', '2026-10-20', null), selected: null };
  const cells = [seen('A', '2026-10-19', 17999), failed, seen('A', '2026-10-21', 15999, { zip: '90001' })];
  assert.deepEqual(priceChangesOn(cells, ['A'], '2026-10-21'), []);
  assert.deepEqual(priceChangesOn(cells, ['A'], '2026-10-20'), []);
});

test('only the listed products are compared', () => {
  const cells = [seen('A', '2026-10-20', 100), seen('A', '2026-10-21', 90)];
  assert.deepEqual(priceChangesOn(cells, ['B'], '2026-10-21'), []);
});

test('the latest change is the most recent one up to the given day', () => {
  const cells = [seen('A', '2026-10-17', 17999), seen('A', '2026-10-18', 13899), seen('A', '2026-10-21', 13899),
    seen('B', '2026-10-18', 9000), seen('B', '2026-10-19', 8499), seen('B', '2026-10-22', 7999)];
  assert.deepEqual(latestPriceChange(cells, ['A', 'B'], '2026-10-21'), { asin: 'B', day: '2026-10-19', from: 9000, to: 8499, currency: 'USD' });
  assert.equal(latestPriceChange(cells, ['A'], '2026-10-17'), null);
});
